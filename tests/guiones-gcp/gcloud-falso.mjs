// `gcloud` y `curl` falsos para probar scripts/gcp sin nube: registran cada llamada y guardan un estado en un JSON.
// Uso: node gcloud-falso.mjs <gcloud|curl> <argumentos...>, con GCLOUD_FALSO_DIR apuntando a una carpeta temporal.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [program, ...args] = process.argv.slice(2);
const dir = process.env.GCLOUD_FALSO_DIR;
const statePath = path.join(dir, "estado.json");
const state = JSON.parse(readFileSync(statePath, "utf8"));

const positional = args.filter((a) => !a.startsWith("--"));
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const has = (name) => args.includes(`--${name}`);
const project = flag("project") ?? positional.find((a) => a === state.project);
const databaseName = (id) => `projects/${state.project}/databases/${id}`;

const record = (kind) => appendFileSync(path.join(dir, "llamadas.jsonl"), `${JSON.stringify({ program, kind, args })}\n`);
const reply = (value) => {
  record("lectura");
  process.stdout.write(typeof value === "string" ? value : JSON.stringify(value));
  process.exit(0);
};
const write = (change) => {
  record("escritura");
  change();
  writeFileSync(statePath, JSON.stringify(state));
  process.exit(0);
};
const fail = (message) => {
  record("error");
  // Como el real: el mensaje de error nombra la cuenta activa.
  process.stderr.write(`ERROR: ${message} This command is authenticated as persona.ficticia@example.com\n`);
  process.exit(1);
};

if (program === "curl") {
  const input = args.includes("@-") ? readFileSync(0, "utf8") : "";
  const base = /databases\/([^/]+)\//.exec(args.at(-1))[1];
  reply(input.includes("Bearer") && base !== "plataforma-estado" ? "404" : "403");
}

const parseCondition = (text) => {
  if (text === undefined) return fail("falta --condition");
  if (text === "None") return undefined;
  const [, expression, title] = /^expression=(.*),title=(.*)$/.exec(text);
  return { expression, title };
};
const sameBinding = (condition) => (b) =>
  b.role === flag("role") && b.condition?.expression === condition?.expression && b.condition?.title === condition?.title;
const addBinding = (policy) => {
  const role = flag("role");
  // Como el real: no se puede otorgar un rol propio que no existe o está borrado.
  if (role.startsWith("projects/") && !state.roles.some((r) => r.name === role && !r.deleted)) return fail("rol inexistente");
  const condition = parseCondition(flag("condition"));
  policy.bindings ??= [];
  const found = policy.bindings.find(sameBinding(condition));
  if (found) found.members.push(flag("member"));
  else policy.bindings.push({ role: flag("role"), members: [flag("member")], ...(condition && { condition }) });
};
const removeBinding = (policy) => {
  const found = policy.bindings.find(sameBinding(parseCondition(flag("condition"))));
  if (!found?.members.includes(flag("member"))) return fail("binding inexistente");
  found.members = found.members.filter((m) => m !== flag("member"));
  policy.bindings = policy.bindings.filter((b) => b.members.length > 0);
};
const account = (email) => state.accounts.find((a) => a.email === email) ?? fail("cuenta inexistente");
const database = () => state.databases.find((d) => d.name === databaseName(flag("database"))) ?? fail("base inexistente");

const commands = {
  "firestore databases list": () => reply(state.databases),
  "firestore databases create": () =>
    write(() => {
      state.databases.push({
        name: databaseName(flag("database")),
        type: flag("type") === "firestore-native" ? "FIRESTORE_NATIVE" : "OTRO",
        databaseEdition: flag("edition").toUpperCase(),
        locationId: flag("location"),
        deleteProtectionState: has("delete-protection") ? "DELETE_PROTECTION_ENABLED" : "DELETE_PROTECTION_DISABLED",
        schedules: [],
        ttls: [],
      });
    }),
  "firestore databases update": () =>
    write(() => {
      database().deleteProtectionState = "DELETE_PROTECTION_ENABLED";
    }),
  "firestore backups list": () => reply([]),
  "firestore backups schedules list": () => reply(database().schedules),
  "firestore backups schedules create": () =>
    write(() => {
      const db = database();
      db.schedules.push({ name: `${db.name}/backupSchedules/uno`, dailyRecurrence: {}, retention: `${parseInt(flag("retention"), 10) * 86400}s` });
    }),
  "firestore backups schedules update": () =>
    write(() => {
      const found = database().schedules.find((s) => s.name.endsWith(`/${flag("backup-schedule")}`)) ?? fail("programa inexistente");
      found.retention = `${parseInt(flag("retention"), 10) * 86400}s`;
    }),
  "firestore fields ttls list": () => reply(database().ttls),
  "firestore fields ttls update": () =>
    write(() => {
      const db = database();
      db.ttls.push({ name: `${db.name}/collectionGroups/${flag("collection-group")}/fields/${positional[4]}`, ttlConfig: { state: "ACTIVE" } });
    }),
  "iam roles list": () => reply(state.roles.map(({ name, deleted }) => ({ name, deleted }))),
  "iam roles describe": () => {
    const id = positional[3];
    if (id.startsWith("roles/")) return project ? fail("--project no se admite en un rol predefinido") : reply({ name: id, includedPermissions: state.predefined[id] ?? [] });
    return reply(state.roles.find((r) => r.name === `projects/${project}/roles/${id}`) ?? fail("rol inexistente"));
  },
  "iam roles create": () =>
    write(() => {
      state.roles.push({ name: `projects/${project}/roles/${positional[3]}`, includedPermissions: flag("permissions").split(",") });
    }),
  "iam roles update": () =>
    write(() => {
      state.roles.find((r) => r.name.endsWith(`/${positional[3]}`)).includedPermissions = flag("permissions").split(",");
    }),
  "iam service-accounts list": () => reply(state.accounts.map(({ email }) => ({ email }))),
  "iam service-accounts create": () =>
    write(() => {
      state.accounts.push({ email: `${positional[3]}@${project}.iam.gserviceaccount.com`, policy: {} });
    }),
  "iam service-accounts delete": () =>
    write(() => {
      const found = account(positional[3]);
      state.accounts = state.accounts.filter((a) => a !== found);
    }),
  "iam service-accounts get-iam-policy": () => reply(account(positional[3]).policy),
  "iam service-accounts add-iam-policy-binding": () => write(() => addBinding(account(positional[3]).policy)),
  "iam service-accounts keys list": () => reply([]),
  "projects get-iam-policy": () => reply(state.policy),
  "projects add-iam-policy-binding": () => write(() => addBinding(state.policy)),
  "projects remove-iam-policy-binding": () => write(() => removeBinding(state.policy)),
  "projects describe": () => reply(state.projectNumber),
  "projects get-ancestors": () => reply([{ id: state.project, type: "project" }]),
  "run services list": () => reply(state.services),
  "run jobs list": () => reply(state.jobs),
  "run worker-pools list": () => reply(state.workerPools),
  "auth print-access-token": () => reply("token-ficticio"),
};

const command = [4, 3, 2].map((n) => positional.slice(0, n).join(" ")).find((c) => Object.hasOwn(commands, c));
if (command === undefined) {
  record("desconocida");
  process.stderr.write(`gcloud falso: orden no prevista: ${args.join(" ")}\n`);
  process.exit(99);
}
// Toda llamada nombra el proyecto; la única excepción es describir un rol predefinido, que gcloud no permite.
if (project !== state.project && !(command === "iam roles describe" && positional[3].startsWith("roles/"))) fail(`falta --project en ${command}`);
commands[command]();
