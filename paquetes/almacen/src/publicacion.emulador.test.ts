// Pruebas contra el emulador de Firestore (`npm run test:rules`). Los permisos IAM no se prueban aquí: el emulador no los replica.
import type { Firestore } from "@google-cloud/firestore";
import { demoCommerceA } from "@novusitios/comercio/fixtures";
import { canonicalJson, type TenantConfig } from "@novusitios/esquema";
import { demoSiteA } from "@novusitios/esquema/fixtures";
import { sha256Hex } from "@novusitios/esquema/hash";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { contentDatabaseId, PUBLICATION_DATABASE, STATE_DATABASE } from "./bases.ts";
import { createClient } from "./cliente.ts";
import { createContent, MAX_CONTENT_BYTES, readContent } from "./contenido.ts";
import { readPointers } from "./lectura.ts";
import { AuditDoc, PointerDoc, type ContentKind } from "./modelo.ts";
import { applyChange, planChange, RejectedChangeError, type Change, type Deps } from "./publicacion.ts";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
const TENANT = "demo-a";
const BY = "operador-prueba";
const DATABASES = [PUBLICATION_DATABASE, STATE_DATABASE, "sitio-demo-a", "sitio-demo-a--r1", "sitio-demo-b"];

if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

const clients = new Map<string, Firestore>();
function db(databaseId: string): Firestore {
  let client = clients.get(databaseId);
  if (client === undefined) {
    client = createClient({ databaseId, env: "local", projectId: PROJECT });
    clients.set(databaseId, client);
  }
  return client;
}

/** Reloj adelantado: la espera de 10 s entre movimientos se prueba aparte. */
const deps: Deps = { publication: db(PUBLICATION_DATABASE), content: db, now: () => new Date(Date.now() + 60_000) };

const config = (tenantId = TENANT): TenantConfig => ({
  tenantId,
  domains: [`${tenantId}.example`],
  canonicalOrigin: `https://${tenantId}.example`,
  commerce: { provider: "simulated", leads: true },
  acceptedContrastPairs: [],
});

const site = (description: string) => ({ ...demoSiteA, seo: { ...demoSiteA.seo, defaultDescription: description } });

async function put(kind: ContentKind, value: unknown, tenantId = TENANT, base = contentDatabaseId(tenantId)) {
  return (await createContent(db(base), kind, { tenantId, value, createdBy: BY, note: "prueba" })).hash;
}

async function seed(tenantId = TENANT) {
  return {
    revision: await put("revisiones", demoSiteA, tenantId),
    catalogo: await put("catalogos", demoCommerceA, tenantId),
    medios: await put("medios", {}, tenantId),
  };
}

/** Escribe un documento sin pasar por `createContent`, para probar lo que la lectura y el plan rechazan por sí solos. */
async function putRaw(kind: ContentKind, value: unknown, tenantId = TENANT, base = contentDatabaseId(TENANT)) {
  const json = canonicalJson(value, { allowNull: true });
  const hash = sha256Hex(json);
  await db(base).collection(kind).doc(hash).create({ v: 1, tenantId, json, bytes: Buffer.byteLength(json), creadoPor: BY, nota: "prueba" });
  return hash;
}

const change = (fields: Partial<Change> & Pick<Change, "action">): Change => ({ tenantId: TENANT, by: BY, reason: "Cambio de prueba", ...fields });

const publish = async (fields: Partial<Change> & Pick<Change, "action">) => applyChange(deps, await planChange(deps, change(fields)));

async function register(tenantId = TENANT) {
  const content = await seed(tenantId);
  await publish({ action: "alta", tenantId, config: config(tenantId), ...content });
  return content;
}

const pointer = async (tenantId = TENANT) => PointerDoc.parse((await db(PUBLICATION_DATABASE).collection("comercios").doc(tenantId).get()).data());
const audits = async () => (await db(PUBLICATION_DATABASE).collection("auditoria").get()).docs.map((doc) => AuditDoc.parse(doc.data()));

async function rejects(promise: Promise<unknown>, message: string) {
  await expect(promise).rejects.toThrow(RejectedChangeError);
  await expect(promise).rejects.toThrow(message);
}

beforeEach(async () => {
  for (const database of DATABASES) {
    const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${database}/documents`, { method: "DELETE" });
    if (!response.ok) throw new Error(`No se pudo vaciar ${database}: ${response.status}`);
  }
});

afterAll(async () => {
  await Promise.all([...clients.values()].map((client) => client.terminate()));
});

describe("contenido", () => {
  it("repetir la creación con igual contenido no crea otra", async () => {
    const input = { tenantId: TENANT, value: demoSiteA, createdBy: BY, note: "prueba" };
    const first = await createContent(db("sitio-demo-a"), "revisiones", input);
    expect(first.created).toBe(true);
    await expect(createContent(db("sitio-demo-a"), "revisiones", { ...input, note: "otra nota" })).resolves.toEqual({ hash: first.hash, created: false });
    await expect(readContent(db("sitio-demo-a"), "revisiones", TENANT, first.hash)).resolves.toEqual(demoSiteA);
  });

  it("con el documento alterado a mano, crear lanza y leer lanza", async () => {
    const hash = await put("revisiones", demoSiteA);
    await db("sitio-demo-a").collection("revisiones").doc(hash).update({ json: "{}" });
    await expect(put("revisiones", demoSiteA)).rejects.toThrow("Ya existe un documento distinto");
    await expect(readContent(db("sitio-demo-a"), "revisiones", TENANT, hash)).rejects.toThrow("no corresponde a su hash");
  });

  it("la lectura rechaza un documento de otro comercio y uno ausente", async () => {
    await expect(put("revisiones", demoSiteA, "demo-b", "sitio-demo-a")).rejects.toThrow("La base no es de este comercio");
    const hash = await putRaw("revisiones", demoSiteA, "demo-b");
    await expect(readContent(db("sitio-demo-a"), "revisiones", TENANT, hash)).rejects.toThrow("es de otro comercio");
    await expect(readContent(db("sitio-demo-a"), "revisiones", TENANT, "0".repeat(64))).rejects.toThrow("No existe");
  });

  it("rechaza más de 900 000 bytes antes de escribir", async () => {
    const value = "x".repeat(MAX_CONTENT_BYTES);
    await expect(put("medios", value)).rejects.toThrow("supera 900000 bytes");
    expect((await db("sitio-demo-a").collection("medios").get()).size).toBe(0);
  });
});

describe("publicación", () => {
  it("el alta crea puntero y auditoría", async () => {
    const content = await register();
    expect(await pointer()).toMatchObject({ numero: 1, base: "sitio-demo-a", ...content, anterior: null, revisionAnterior: null, por: BY });
    expect(await audits()).toMatchObject([{ numero: 1, accion: "alta", de: null, a: { revision: content.revision }, motivo: "Cambio de prueba" }]);
    expect((await readPointers(db(PUBLICATION_DATABASE))).map((entry) => entry.id)).toEqual([TENANT]);
  });

  it("dos aplicaciones del mismo plan: una gana, la otra falla y queda una auditoría", async () => {
    await register();
    const plan = await planChange(deps, change({ action: "publicar", revision: await put("revisiones", site("Segunda")) }));
    const results = await Promise.allSettled([applyChange(deps, plan), applyChange(deps, plan)]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await pointer()).numero).toBe(2);
    expect((await audits()).map((audit) => audit.numero).sort()).toEqual([1, 2]);
  });

  it("con el número de auditoría ocupado, el puntero no se mueve", async () => {
    const content = await register();
    const plan = await planChange(deps, change({ action: "publicar", revision: await put("revisiones", site("Segunda")) }));
    await db(PUBLICATION_DATABASE).collection("auditoria").doc(`${TENANT}--2`).create({ ocupado: true });
    await expect(applyChange(deps, plan)).rejects.toThrow();
    expect(await pointer()).toMatchObject({ numero: 1, revision: content.revision });
  });

  it("si el puntero se movió desde el plan, no queda auditoría", async () => {
    await register();
    const plan = await planChange(deps, change({ action: "publicar", revision: await put("revisiones", site("Segunda")) }));
    await db(PUBLICATION_DATABASE).collection("comercios").doc(TENANT).update({ por: "otro-operador-prueba" });
    await expect(applyChange(deps, plan)).rejects.toThrow();
    expect(await audits()).toHaveLength(1);
    expect((await pointer()).numero).toBe(1);
  });

  it("no aplica un plan armado a mano ni uno modificado", async () => {
    await register();
    const revision = await put("revisiones", site("Segunda"));
    const issue = () => planChange(deps, change({ action: "publicar", revision }));
    const plan = await issue();
    const forged = { tenantId: "demo-b", to: { ...plan.to, base: "sitio-demo-a" }, numero: 99, by: "" };
    await rejects(applyChange(deps, { ...plan, ...forged }), "Solo se aplican los planes que emite planChange");
    await rejects(applyChange(deps, { ...plan }), "Solo se aplican los planes que emite planChange");

    const cases: [(tampered: typeof plan) => void, string][] = [
      [(p) => void (p.tenantId = "demo-b"), "no es de este comercio"],
      [(p) => void (p.tenantId = "demo-a/x"), "Identificador de comercio inválido"],
      [(p) => void (p.to.base = "sitio-demo-b"), "no es de este comercio"],
      [(p) => void (p.numero = 1), "El número del plan no es válido"],
      [(p) => void (p.numero = 99), "se modificó después de emitirse"],
      [(p) => void (p.by = ""), "Identificador de quien hace el cambio inválido"],
      [(p) => void (p.reason = "no"), "de 5 a 200 caracteres"],
      [(p) => void (p.to.revision = "0".repeat(64)), "se modificó después de emitirse"],
    ];
    for (const [tamper, message] of cases) {
      const tampered = await issue();
      tamper(tampered);
      await rejects(applyChange(deps, tampered), message);
    }
    expect(await audits()).toHaveLength(1);
    expect((await pointer()).numero).toBe(1);
    await expect(applyChange(deps, plan)).resolves.toMatchObject({ numero: 2 });
  });

  it("revertir tras cambiar el catálogo conserva el catálogo nuevo", async () => {
    const first = await register();
    const second = await put("revisiones", site("Segunda"));
    await publish({ action: "publicar", revision: second });
    const catalogo = await put("catalogos", { ...demoCommerceA, products: demoCommerceA.products.slice(0, 1) });
    await publish({ action: "publicar", catalogo });
    expect((await pointer()).revisionAnterior).toBe(first.revision);
    await publish({ action: "revertir" });
    expect(await pointer()).toMatchObject({
      numero: 4,
      revision: first.revision,
      catalogo,
      revisionAnterior: second,
      anterior: { revision: second, catalogo },
    });
  });

  it("configurar cambia solo la configuración, y cambiar de base conserva el contenido", async () => {
    const content = await register();
    await publish({ action: "configurar", config: { ...config(), commerce: { provider: "simulated", leads: false } } });
    expect(JSON.parse((await pointer()).config).commerce.leads).toBe(false);
    await put("revisiones", demoSiteA, TENANT, "sitio-demo-a--r1");
    await put("catalogos", demoCommerceA, TENANT, "sitio-demo-a--r1");
    await put("medios", {}, TENANT, "sitio-demo-a--r1");
    await publish({ action: "cambiar-base", base: "sitio-demo-a--r1" });
    expect(await pointer()).toMatchObject({ numero: 3, base: "sitio-demo-a--r1", ...content, anterior: { base: "sitio-demo-a" } });
    await rejects(planChange(deps, change({ action: "cambiar-base", base: "sitio-demo-a--r1" })), "ya es la vigente");
  });

  it("contraste insuficiente: se rechaza; con el par aceptado, pasa", async () => {
    const content = await seed();
    const colors = { ...demoSiteA.theme.colors, text: "#555555", background: "#ffffff", surface: "#777777" };
    const revision = await put("revisiones", { ...demoSiteA, theme: { ...demoSiteA.theme, colors } });
    const alta = { action: "alta", ...content, revision } as const;
    await rejects(planChange(deps, change({ ...alta, config: config() })), "Contraste insuficiente y no aceptado: text-on-surface");
    await expect(publish({ ...alta, config: { ...config(), acceptedContrastPairs: ["text-on-surface"] } })).resolves.toMatchObject({ numero: 1 });
  });

  it("cada regla rechaza con su propio mensaje", async () => {
    const content = await seed();
    const alta = { action: "alta", config: config(), ...content } as const;
    await rejects(planChange(deps, change({ action: "publicar", revision: content.revision })), "El comercio no existe");
    await rejects(planChange(deps, change({ ...alta, reason: "no" })), "de 5 a 200 caracteres");
    for (const by of ["", "con espacio", "x".repeat(129)]) await rejects(planChange(deps, change({ ...alta, by })), "Identificador de quien hace el cambio inválido");
    await rejects(planChange(deps, change({ ...alta, reason: "x".repeat(201) })), "de 5 a 200 caracteres");
    await rejects(planChange(deps, change({ ...alta, config: config("demo-b") })), "declara otro comercio");
    await rejects(planChange(deps, change({ ...alta, base: "sitio-demo-b" })), "no es de este comercio");
    await rejects(planChange(deps, change({ ...alta, medios: "0".repeat(64) })), "No existe medios/");
    const invalidSite = await putRaw("revisiones", { ...demoSiteA, extra: 1 });
    await rejects(planChange(deps, change({ ...alta, revision: invalidSite })), "El sitio no cumple el esquema");
    const invalidCatalog = await put("catalogos", { categories: [], products: [{ slug: "incompleto" }] });
    await rejects(planChange(deps, change({ ...alta, catalogo: invalidCatalog })), "registro(s) inválido(s)");

    await publish(alta);
    await rejects(planChange(deps, change(alta)), "El comercio ya existe");
    await rejects(planChange(deps, change({ action: "publicar", revision: content.revision })), "No hay cambios");
    await rejects(planChange(deps, change({ action: "revertir" })), "No hay una revisión anterior");
    await rejects(planChange(deps, change({ action: "revertir", catalogo: content.catalogo })), "no admite «catalogo»");
    await rejects(
      planChange({ ...deps, now: () => new Date() }, change({ action: "publicar", revision: invalidSite })),
      "Espere 10 segundos",
    );
    const other = await seed("demo-b");
    await rejects(
      planChange(deps, change({ action: "alta", tenantId: "demo-b", config: { ...config("demo-b"), domains: ["demo-b.example", "demo-a.example"] }, ...other })),
      "El dominio demo-a.example pertenece a otro comercio",
    );
  });

  it("rechaza un registro de medios mal formado, aunque se haya escrito sin createContent", async () => {
    const content = await seed();
    const json = '{"logo":{}}';
    const medios = sha256Hex(json);
    await db("sitio-demo-a").collection("medios").doc(medios).create({ v: 1, tenantId: TENANT, json, bytes: json.length, creadoPor: BY, nota: "prueba" });
    await rejects(planChange(deps, change({ action: "alta", config: config(), ...content, medios })), "El registro de medios no cumple el esquema");
  });

  // Límite conocido (README): el lote solo protege el puntero del propio comercio.
  it("dos altas planificadas a la vez pueden repetir un dominio", async () => {
    const shared = "compartido.example";
    const plans = [];
    for (const tenantId of [TENANT, "demo-b"]) {
      const content = await seed(tenantId);
      plans.push(await planChange(deps, change({ action: "alta", tenantId, config: { ...config(tenantId), domains: [`${tenantId}.example`, shared] }, ...content })));
    }
    await expect(Promise.all(plans.map((plan) => applyChange(deps, plan)))).resolves.toHaveLength(2);
    for (const tenantId of [TENANT, "demo-b"]) expect(JSON.parse((await pointer(tenantId)).config).domains).toContain(shared);
    // Después, ninguno de los dos puede publicar mientras conserve el dominio repetido.
    const revision = await put("revisiones", site("Segunda"));
    await rejects(planChange(deps, change({ action: "publicar", revision })), `El dominio ${shared} pertenece a otro comercio`);
  });

  it("un catálogo sin la forma esperada no se publica como catálogo vacío", async () => {
    const content = await seed();
    for (const value of [demoSiteA, [], "catalogo", { categories: [] }, { categories: [], products: [], extra: [] }]) {
      const catalogo = await putRaw("catalogos", value);
      await rejects(planChange(deps, change({ action: "alta", config: config(), ...content, catalogo })), "El catálogo debe ser un objeto");
    }
  });

  it("un fallo del SDK al leer el contenido no se presenta como rechazo", async () => {
    const content = await seed();
    const failure = new Error("7 PERMISSION_DENIED: detalle interno");
    const broken = { databaseId: "sitio-demo-a", collection: () => ({ doc: () => ({ get: () => Promise.reject(failure) }) }) } as unknown as Firestore;
    const plan = planChange({ ...deps, content: () => broken }, change({ action: "alta", config: config(), ...content }));
    await expect(plan).rejects.toBe(failure);
    expect(failure).not.toBeInstanceOf(RejectedChangeError);
  });

  it("el alta exige las cuatro partes", async () => {
    const alta = { action: "alta", config: config(), ...(await seed()) } as const;
    for (const field of ["config", "revision", "catalogo", "medios"] as const) {
      await rejects(planChange(deps, change({ ...alta, [field]: undefined })), "El alta exige configuración, revisión, catálogo y medios");
    }
  });

  it("configurar y cambiar de base exigen su dato", async () => {
    await register();
    await rejects(planChange(deps, change({ action: "configurar" })), "Falta la configuración");
    await rejects(planChange(deps, change({ action: "cambiar-base" })), "Falta la base");
  });

  it("con el puntero vigente fuera del modelo o de otro comercio, no planifica", async () => {
    await register();
    const revision = await put("revisiones", site("Segunda"));
    const ref = db(PUBLICATION_DATABASE).collection("comercios").doc(TENANT);
    for (const damage of [{ tenantId: "demo-b" }, { tenantId: TENANT, extra: 1 }]) {
      await ref.update(damage);
      await rejects(planChange(deps, change({ action: "publicar", revision })), "El puntero vigente no cumple el modelo");
    }
  });

  it("si no puede leer los dominios de otro comercio, no publica", async () => {
    const content = await seed();
    const ref = db(PUBLICATION_DATABASE).collection("comercios").doc("demo-b");
    for (const broken of [{}, { config: "no es JSON" }, { config: "{}" }, { config: '{"domains":[1]}' }]) {
      await ref.set(broken);
      await rejects(planChange(deps, change({ action: "alta", config: config(), ...content })), "No se pueden leer los dominios de otro comercio");
    }
  });

  it("planificar no escribe", async () => {
    const content = await seed();
    await planChange(deps, change({ action: "alta", config: config(), ...content }));
    expect(await readPointers(db(PUBLICATION_DATABASE))).toEqual([]);
    expect(await audits()).toEqual([]);
  });
});

describe("reglas de Firestore", () => {
  it("un cliente web no lee ni escribe", async () => {
    await register();
    const hash = sha256Hex("{}");
    for (const [database, path] of [
      [PUBLICATION_DATABASE, `comercios/${TENANT}`],
      ["sitio-demo-a", `medios/${hash}`],
      [STATE_DATABASE, "ajustes/sal"],
      ["(default)", "comercios/x"],
    ]) {
      const url = `http://${HOST}/v1/projects/${PROJECT}/databases/${database}/documents/${path}`;
      expect((await fetch(url)).status, `leer ${database}`).toBe(403);
      const write = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: '{"fields":{}}' });
      expect(write.status, `escribir ${database}`).toBe(403);
    }
    // Control: la misma dirección responde con la identidad de administración del emulador.
    const url = `http://${HOST}/v1/projects/${PROJECT}/databases/${PUBLICATION_DATABASE}/documents/comercios/${TENANT}`;
    expect((await fetch(url, { headers: { authorization: "Bearer owner" } })).status).toBe(200);
  });
});
