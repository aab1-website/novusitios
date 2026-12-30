import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Guiones de nube (scripts/gcp): sin --aplicar no escriben, la segunda corrida hace 0 cambios y ningún rol propio
// permite borrar, importar, restaurar ni clonar. Todo corre con un `gcloud` falso: ninguna prueba toca la nube.

const root = path.resolve(import.meta.dirname, "..");
const scriptsDir = path.join(root, "scripts/gcp");
const scripts = readdirSync(scriptsDir).filter((f) => f.endsWith(".sh"));
const PROJECT = "ejemplo-staging";
const PERSON = "persona.ficticia@example.com";
const PROJECT_NUMBER = "123456789012";
const COMPUTE = `serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com`;
const TIMEOUT = 120_000;

type Call = { program: string; kind: "lectura" | "escritura" | "error" | "desconocida"; args: string[] };
type Binding = { role: string; members: string[]; condition?: { title: string; expression: string } };
type State = {
  project: string;
  projectNumber: string;
  databases: { name: string; locationId: string; deleteProtectionState: string; schedules: { retention: string }[] }[];
  roles: { name: string; includedPermissions: string[]; deleted?: boolean }[];
  accounts: { email: string; policy: { bindings?: Binding[] } }[];
  policy: { bindings: Binding[] };
  predefined: Record<string, string[]>;
  services: unknown[];
};

let dir: string;

function manifest(project: string): string {
  const block = (name: string, id: string) => `      ${name}:\n        proyecto: ${id}\n        region: us-east1\n`;
  return `version: 1\ncomponentes:\n  - nombre: x\n    ambientes:\n${block("staging", project)}${block("production", "ejemplo-prod")}`;
}

function initialState(): State {
  return {
    project: PROJECT,
    projectNumber: PROJECT_NUMBER,
    databases: [],
    roles: [],
    accounts: [{ email: `sitios-run@${PROJECT}.iam.gserviceaccount.com`, policy: {} }],
    policy: {
      bindings: [
        { role: "roles/editor", members: [COMPUTE] },
        { role: "roles/owner", members: [`user:${PERSON}`] },
      ],
    },
    predefined: {
      "roles/editor": ["datastore.entities.delete", "iam.serviceAccounts.actAs"],
      "roles/owner": ["datastore.databases.clone", "resourcemanager.projects.setIamPolicy"],
      "roles/iam.serviceAccountTokenCreator": ["iam.serviceAccounts.getAccessToken"],
    },
    services: [{ spec: { template: { spec: { serviceAccountName: `sitios-run@${PROJECT}.iam.gserviceaccount.com` } } } }],
  };
}

const readState = (): State => JSON.parse(readFileSync(path.join(dir, "estado.json"), "utf8")) as State;
const saveState = (state: State): void => writeFileSync(path.join(dir, "estado.json"), JSON.stringify(state));

function run(script: string, ...args: string[]): { code: number | null; output: string; calls: Call[]; writes: string[] } {
  const log = path.join(dir, "llamadas.jsonl");
  rmSync(log, { force: true });
  const { NOVUSITIOS_PERSONA: _person, ...env } = process.env;
  void _person;
  const result = spawnSync("bash", [path.join(dir, "scripts/gcp", script), ...args], {
    encoding: "utf8",
    env: { ...env, PATH: `${path.join(dir, "bin")}:${process.env.PATH}`, GCLOUD_FALSO_DIR: dir },
  });
  const calls = existsSync(log)
    ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Call)
    : [];
  return {
    code: result.status,
    output: result.stdout + result.stderr,
    calls,
    writes: calls.filter((c) => c.kind === "escritura").map((c) => c.args.join(" ")),
  };
}

const person = `--persona=${PERSON}`;
/** Cada guion que puede escribir, con sus variantes. */
const WRITERS: [string, string[]][] = [
  ["1-bases.sh", []],
  ["1-bases.sh", ["--solo=publicacion"]],
  ["1-bases.sh", ["--solo=sitios"]],
  ["1-bases.sh", ["--solo=estado"]],
  ["2-roles.sh", [person]],
  ["2-roles.sh", ["--solo=servicio"]],
  ["2-roles.sh", ["--solo=operador", person]],
  ["3-respaldos.sh", []],
  ["4-vencimiento.sh", []],
  ["5-prueba-consola.sh", [person]],
  ["5-prueba-consola.sh", ["--borrar"]],
  ["6-cuenta-computo.sh", []],
];
const READERS: [string, string[]][] = [
  ["quien-puede.sh", []],
  ["verificar.sh", []],
  ["verificar.sh", ["--como-operador"]],
];

/** Estado tras aplicar todo una vez; se calcula en el primer uso y se reutiliza, porque cada guion tarda. */
let applied: State | undefined;
function applyAll(): void {
  if (applied !== undefined) return saveState(applied);
  for (const [script, args] of [["1-bases.sh", []], ["3-respaldos.sh", []], ["2-roles.sh", [person]], ["4-vencimiento.sh", []], ["6-cuenta-computo.sh", []]] as [string, string[]][]) {
    const result = run(script, ...args, "--aplicar");
    expect(result.code, `${script}\n${result.output}`).toBe(0);
  }
  applied = readState();
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "guiones-gcp-"));
  cpSync(scriptsDir, path.join(dir, "scripts/gcp"), { recursive: true });
  writeFileSync(path.join(dir, ".devsecops.yml"), manifest(PROJECT));
  mkdirSync(path.join(dir, "bin"));
  for (const program of ["gcloud", "curl"]) {
    const file = path.join(dir, "bin", program);
    writeFileSync(file, `#!/usr/bin/env bash\nexec "${process.execPath}" "${path.join(root, "tests/guiones-gcp/gcloud-falso.mjs")}" ${program} "$@"\n`);
    chmodSync(file, 0o755);
  }
  saveState(initialState());
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("texto de los guiones", () => {
  const FORBIDDEN = /entities\.delete|databases\.(import|clone|bulkDelete|delete|restore)|restoreDatabase|bulkDelete|datastore\.[a-zA-Z.]*(import|clone)/;
  const code = (file: string): string =>
    readFileSync(path.join(scriptsDir, file), "utf8").split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
  const roleTable = (text: string): Record<string, string[]> =>
    Object.fromEntries([...text.matchAll(/^\s*(novusitios\w+)\) echo "(datastore\.[^"]+)" ;;$/gm)].map((m) => [m[1], m[2].split(",")]));

  it("los roles propios tienen exactamente los permisos aprobados", () => {
    expect(roleTable(code("comun.sh"))).toEqual({
      novusitiosLector: ["datastore.entities.get", "datastore.entities.list"],
      novusitiosEstado: ["datastore.databases.get", "datastore.entities.create", "datastore.entities.get", "datastore.entities.list", "datastore.entities.update"],
      novusitiosCrearRevisiones: ["datastore.entities.create", "datastore.entities.get", "datastore.entities.list"],
      novusitiosPublicador: ["datastore.entities.create", "datastore.entities.get", "datastore.entities.list", "datastore.entities.update"],
    });
  });

  it("ningún guion nombra un permiso de borrar, importar, restaurar o clonar", () => {
    // quien-puede.sh los nombra porque los busca; no crea roles ni escribe.
    for (const file of scripts.filter((f) => f !== "quien-puede.sh")) expect(code(file), file).not.toMatch(FORBIDDEN);
    expect(code("quien-puede.sh")).not.toMatch(/ejecutar|--permissions/);
    for (const permission of ["entities.delete", "databases.import", "backups.restoreDatabase", "databases.clone", "databases.bulkDelete"]) {
      expect(`datastore.${permission}`).toMatch(FORBIDDEN);
    }
  });

  it("los permisos de un rol salen solo de la tabla, y no se otorgan roles predefinidos de datos", () => {
    for (const file of scripts) {
      const text = code(file);
      for (const [, value] of text.matchAll(/--(?:add-)?permissions=(\S+)/g)) expect(value, file).toBe('"$permisos"');
      expect(text, file).not.toMatch(/roles\/(datastore|firestore|firebase|owner)\b/);
      if (file !== "6-cuenta-computo.sh") expect(text, file).not.toContain("roles/editor");
    }
    expect(code("6-cuenta-computo.sh")).not.toContain("add-iam-policy-binding");
  });

  it("no contiene correos, números de proyecto ni cambios de configuración de gcloud", () => {
    for (const file of scripts) {
      const text = readFileSync(path.join(scriptsDir, file), "utf8");
      expect(text, file).not.toMatch(/[\w.+-]+@(gmail|hotmail|outlook)\./);
      expect(text, file).not.toMatch(/\b\d{9,}\b/);
      expect(text, file).not.toMatch(/gcloud config/);
    }
  });
});

describe("simulación", () => {
  it("la lista de guiones probados está completa", () => {
    const covered = new Set(["comun.sh", ...WRITERS.map(([s]) => s), ...READERS.map(([s]) => s)]);
    expect([...covered].sort()).toEqual([...scripts].sort());
  });

  it.each([...WRITERS, ...READERS])("%s %j no escribe, ni con staging vacío ni con todo creado", (script, args) => {
    for (const prepared of [false, true]) {
      if (prepared) {
        applyAll();
        expect(run("5-prueba-consola.sh", person, "--aplicar").code).toBe(0);
      }
      const before = readState();
      const result = run(script, ...args);
      expect(result.calls.length).toBeGreaterThan(0);
      expect(result.calls.filter((c) => c.kind !== "lectura"), result.output).toEqual([]);
      expect(readState()).toEqual(before);
      if (script !== "verificar.sh") expect(result.code, result.output).toBe(0);
    }
  }, TIMEOUT);
});

describe("aplicación", () => {
  it("la segunda corrida hace 0 cambios y verificar.sh queda en verde", () => {
    applyAll();
    for (const [script, args] of WRITERS.filter(([s]) => s !== "5-prueba-consola.sh")) {
      const second = run(script, ...args, "--aplicar");
      expect(second.writes, script).toEqual([]);
      expect(second.output).toContain("# Cambios aplicados: 0");
    }
    const check = run("verificar.sh", "--como-operador");
    expect(check.output).toContain("# Fallas: 0");
    expect(check.output).not.toContain("token-ficticio");
    expect(check.code).toBe(0);
  }, TIMEOUT);

  it("crea primero plataforma-publicacion, con protección contra borrado", () => {
    const { writes } = run("1-bases.sh", "--aplicar");
    expect(writes.map((w) => /--database=(\S+)/.exec(w)?.[1])).toEqual(["plataforma-publicacion", "sitio-demo-a", "sitio-demo-b", "sitio-demo-c", "plataforma-estado"]);
    for (const w of writes) expect(w).toContain("--delete-protection");
  }, TIMEOUT);

  it("no crea otra base antes que plataforma-publicacion ni acepta una en otra región", () => {
    expect(run("1-bases.sh", "--solo=sitios", "--aplicar")).toMatchObject({ code: 1, writes: [] });
    run("1-bases.sh", "--aplicar");
    const state = readState();
    state.databases[1].locationId = "nam5";
    saveState(state);
    expect(run("1-bases.sh", "--aplicar")).toMatchObject({ code: 1, writes: [] });
  }, TIMEOUT);

  it("corrige lo que difiere: protección, retención y permisos de un rol", () => {
    applyAll();
    const state = readState();
    state.databases[0].deleteProtectionState = "DELETE_PROTECTION_DISABLED";
    state.databases[0].schedules[0].retention = "604800s";
    state.roles[0].includedPermissions.push("datastore.entities.delete");
    saveState(state);
    expect(run("verificar.sh").output).toContain("# Fallas: 3");
    expect(run("1-bases.sh", "--aplicar").writes).toHaveLength(1);
    expect(run("3-respaldos.sh", "--aplicar").writes).toHaveLength(1);
    expect(run("2-roles.sh", person, "--aplicar").writes).toHaveLength(1);
    expect(run("verificar.sh").code).toBe(0);
  }, TIMEOUT);

  it("verificar.sh detecta un permiso sin condición o de más", () => {
    applyAll();
    const state = readState();
    state.policy.bindings.push({ role: `projects/${PROJECT}/roles/novusitiosPublicador`, members: [`serviceAccount:sitios-run@${PROJECT}.iam.gserviceaccount.com`] });
    saveState(state);
    const check = run("verificar.sh");
    expect(check.code).toBe(1);
    expect(check.output).toContain("FALLA  ningún permiso de más");
  }, TIMEOUT);

  it("prueba-consola se crea y se borra sin dejar rastro", () => {
    applyAll();
    const before = readState();
    expect(run("5-prueba-consola.sh", person, "--aplicar").writes).toHaveLength(3);
    expect(run("5-prueba-consola.sh", person, "--aplicar").writes).toEqual([]);
    expect(run("5-prueba-consola.sh", "--borrar", "--aplicar").writes).toHaveLength(2);
    expect(readState()).toEqual(before);
    expect(run("5-prueba-consola.sh", "--borrar", "--aplicar").writes).toEqual([]);
  }, TIMEOUT);

  it("quitar el permiso de la cuenta de cómputo no toca nada más y se niega si algo la usa", () => {
    const state = initialState();
    state.services.push({ spec: { template: { spec: {} } } });
    saveState(state);
    expect(run("6-cuenta-computo.sh", "--aplicar")).toMatchObject({ code: 1, writes: [] });

    saveState(initialState());
    const result = run("6-cuenta-computo.sh", "--aplicar");
    expect(result.writes).toHaveLength(1);
    expect(result.output).not.toContain(PROJECT_NUMBER);
    const expected = initialState();
    expected.policy.bindings = expected.policy.bindings.filter((b) => b.role !== "roles/editor");
    expect(readState()).toEqual(expected);
  }, TIMEOUT);
});

describe("salvaguardas", () => {
  it.each(WRITERS)("%s %j se niega a aplicar fuera de staging, sin llamar a gcloud", (script, args) => {
    writeFileSync(path.join(dir, ".devsecops.yml"), manifest("ejemplo-prod"));
    expect(run(script, ...args, "--aplicar")).toMatchObject({ code: 1, calls: [] });
  }, TIMEOUT);

  it("rechaza argumentos desconocidos, también --aplicar en los de solo lectura", () => {
    for (const [script] of WRITERS) expect(run(script, "--otra"), script).toMatchObject({ code: 2, calls: [] });
    for (const [script] of READERS) expect(run(script, "--aplicar"), script).toMatchObject({ code: 2, calls: [] });
  }, TIMEOUT);

  it("exige la persona para aplicar y no la imprime", () => {
    expect(run("2-roles.sh", "--aplicar")).toMatchObject({ code: 2, calls: [] });
    expect(run("2-roles.sh", "--persona=no-es-correo", "--aplicar")).toMatchObject({ code: 2, calls: [] });
    for (const [script, args] of [["2-roles.sh", [person, "--aplicar"]], ["quien-puede.sh", []], ["verificar.sh", []]] as [string, string[]][]) {
      const { output } = run(script, ...args);
      expect(output, script).not.toContain(PERSON);
      expect(output, script).not.toContain(PROJECT_NUMBER);
    }
  }, TIMEOUT);

  it("un fallo de lectura detiene el guion: no se confunde con «no existe»", () => {
    const file = path.join(dir, "bin/gcloud");
    writeFileSync(file, `#!/usr/bin/env bash\necho "ERROR: sin permiso (${PERSON})" >&2\nexit 1\n`);
    for (const [script, args] of [...WRITERS, ...READERS]) {
      const result = run(script, ...args);
      expect(result.code, script).not.toBe(0);
      expect(result.output, script).not.toContain("+ gcloud");
      expect(result.output, script).not.toContain(PERSON);
    }
  }, TIMEOUT);

  it("una escritura que falla detiene el guion", () => {
    const real = path.join(dir, "bin/gcloud");
    const wrapped = readFileSync(real, "utf8").replace("\nexec", '\ncase "$*" in *" create "*) echo falla >&2; exit 1 ;; esac\nexec');
    writeFileSync(real, wrapped);
    const result = run("1-bases.sh", "--aplicar");
    expect(result.code).not.toBe(0);
    expect(result.output.match(/\+ gcloud/g)).toHaveLength(1);
    expect(result.output).not.toContain("Cambios aplicados");
  }, TIMEOUT);
});
