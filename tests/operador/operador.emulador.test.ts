// La herramienta de operador contra el emulador (`npm run test:rules`): cada orden, sin --aplicar no escribe, y las
// peticiones REST del criterio 5 están bien formadas (el emulador no aplica permisos, así que aquí todas se admiten).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { demoSiteA } from "@novusitios/esquema/fixtures";
import { hashJson } from "@novusitios/esquema/hash";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createClient, PUBLICATION_DATABASE, type Deps } from "../../paquetes/almacen/src/index.ts";
import { createMemoryStore } from "@/lib/tenancy/almacen-memoria";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { versionOf } from "../../paquetes/almacen/src/version.ts";
import { parseCommand, runCommand } from "../../scripts/operador/cli.mts";
import { describeError } from "../../scripts/operador/comun.mts";
import { DEMO_TENANTS } from "../../scripts/operador/datos-demo.mts";
import { seed } from "../../scripts/operador/sembrar-demo.mts";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
const DATABASES = [PUBLICATION_DATABASE, "plataforma-estado", "sitio-demo-a", "sitio-demo-a--r1", "sitio-demo-b", "sitio-demo-c"];
const TENANT = "demo-a";

if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

type Firestore = ReturnType<typeof createClient>;
const clients = new Map<string, Firestore>();
function db(databaseId: string): Firestore {
  let client = clients.get(databaseId);
  if (client === undefined) {
    client = createClient({ databaseId, env: "local", projectId: PROJECT });
    clients.set(databaseId, client);
  }
  return client;
}

/** Reloj adelantado: la espera de 10 s entre movimientos la prueba el paquete. */
const deps: Deps = { publication: db(PUBLICATION_DATABASE), content: db, now: () => new Date(Date.now() + 60_000) };
const folder = mkdtempSync(path.join(tmpdir(), "operador-"));

function file(name: string, value: unknown): string {
  const target = path.join(folder, name);
  writeFileSync(target, JSON.stringify(value));
  return target;
}

async function run(...argv: string[]) {
  const lines: string[] = [];
  try {
    const code = await runCommand(deps, parseCommand([...argv, "--comercio", TENANT], {}), (line) => lines.push(line));
    return { code, text: lines.join("\n") };
  } catch (error) {
    const { code, message } = describeError(error);
    return { code, text: [...lines, message].join("\n") };
  }
}

const write = (...argv: string[]) => run(...argv, "--por", "ana");
const apply = (...argv: string[]) => write(...argv, "--aplicar");

/** Identificadores y contenido de todas las colecciones: sirve para comprobar que algo no escribió. */
async function everything(): Promise<string> {
  const found: string[] = [];
  for (const database of DATABASES) {
    for (const collection of ["comercios", "auditoria", "revisiones", "catalogos", "medios"]) {
      const { docs } = await db(database).collection(collection).get();
      for (const doc of docs) found.push(`${database}/${collection}/${doc.id} ${doc.updateTime.toMillis()}`);
    }
  }
  return found.sort().join("\n");
}

const seeded = () => seed(deps, DEMO_TENANTS, { by: "sitios-operador.ana", apply: true }, () => {});
const newSite = { ...demoSiteA, seo: { ...demoSiteA.seo, defaultDescription: "Otra descripción" } };
const newHash = hashJson(newSite);
const oldHash = hashJson(demoSiteA);
const current = async () => (await db(PUBLICATION_DATABASE).collection("comercios").doc(TENANT).get()).data()!;

beforeEach(async () => {
  for (const database of DATABASES) {
    const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${database}/documents`, { method: "DELETE" });
    if (!response.ok) throw new Error(`No se pudo vaciar ${database}: ${response.status}`);
  }
});

afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await Promise.all([...clients.values()].map((client) => client.terminate()));
});

describe("sembrar-demo", () => {
  it("sin --aplicar no escribe; aplicado, es idempotente y deja los tres comercios verificables", async () => {
    await seed(deps, DEMO_TENANTS, { by: "sitios-operador.ana", apply: false }, () => {});
    expect(await everything()).toBe("");
    await seeded();
    const after = await everything();
    expect(after).toContain("comercios/demo-c");
    await seeded();
    expect(await everything()).toBe(after);
    for (const { config } of DEMO_TENANTS) {
      const lines: string[] = [];
      expect(await runCommand(deps, parseCommand(["verificar", "--comercio", config.tenantId]), (l) => lines.push(l))).toBe(0);
    }
  });
});

describe("sembrar-demo sobre comercios ya dados de alta", () => {
  const again = async () => {
    const lines: string[] = [];
    const code = await seed(deps, DEMO_TENANTS, { by: "sitios-operador.ana", apply: true }, (line) => lines.push(line));
    return { code, text: lines.join("\n") };
  };

  it("lo sembrado tiene la versión del almacén en memoria y repetir no avisa", async () => {
    await seeded();
    const store = createMemoryStore(await testRecords("staging"), "staging");
    for (const { config } of DEMO_TENANTS) {
      const data = (await db(PUBLICATION_DATABASE).collection("comercios").doc(config.tenantId).get()).data()!;
      expect(versionOf(data as Parameters<typeof versionOf>[0])).toBe(store.version(config.tenantId));
    }
    expect((await again()).code).toBe(0);
  });

  it("avisa y sale con 1 si lo publicado difiere o falta contenido", async () => {
    await seeded();
    await apply("importar", "--tipo", "sitio", "--archivo", file("sitio.json", newSite));
    expect((await apply("publicar", "--revision", newHash, "--motivo", "Prueba local")).code).toBe(0);
    await db("sitio-demo-b").collection("catalogos").doc(hashJson(DEMO_TENANTS[1]!.catalog)).delete();
    const before = await everything();
    const result = await again();
    expect(result.code).toBe(1);
    expect(result.text).toContain("AVISO demo-a: la versión publicada no es la de los datos de prueba");
    expect(result.text).toContain("AVISO demo-b: No existe catalogos/");
    expect(result.text).toContain("demo-c: ya está dado de alta");
    expect(await everything()).toBe(before);
  });
});

describe("destino", () => {
  it.each([
    ["cli.mts", ["listar", "--comercio", TENANT]],
    ["sembrar-demo.mts", ["--por", "ana"]],
  ])("%s imprime primero el destino", (name, args) => {
    const result = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../../scripts/operador", name), ...args], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, GCLOUD_PROJECT: PROJECT },
    });
    expect([result.status, result.stdout.split("\n")[0]]).toEqual([0, "Destino: emulador"]);
  }, 70_000);
});

describe("órdenes", () => {
  it("importar, publicar, revertir, configurar y cambiar-base: simulan sin escribir y luego aplican", async () => {
    await seeded();
    const site = file("sitio.json", newSite);
    const config = file("config.json", { ...DEMO_TENANTS[0]!.config, acceptedContrastPairs: ["text-on-surface"] });
    const catalog = DEMO_TENANTS[0]!.catalog;
    await db("sitio-demo-a--r1").collection("revisiones").doc("x").set({});
    for (const kind of ["revisiones", "catalogos", "medios"]) {
      for (const doc of (await db("sitio-demo-a").collection(kind).get()).docs) await db("sitio-demo-a--r1").collection(kind).doc(doc.id).set(doc.data());
    }

    let before = await everything();
    expect(await write("importar", "--tipo", "sitio", "--archivo", site)).toMatchObject({ code: 0, text: expect.stringContaining("se crearía") });
    expect(await everything()).toBe(before);
    expect((await apply("importar", "--tipo", "sitio", "--archivo", site)).code).toBe(0);
    expect((await apply("importar", "--tipo", "sitio", "--archivo", site)).text).toContain("Ya existía");
    expect((await apply("importar", "--tipo", "catalogo", "--archivo", file("catalogo.json", catalog))).code).toBe(0);

    const orders: string[][] = [
      ["publicar", "--revision", newHash, "--motivo", "Prueba local"],
      ["revertir", "--motivo", "Prueba local"],
      ["revertir", "--a", newHash, "--motivo", "Prueba local"],
      ["configurar", "--config", config, "--motivo", "Prueba local"],
    ];
    for (const order of orders) {
      before = await everything();
      const simulated = await write(...order);
      expect(simulated).toMatchObject({ code: 0, text: expect.stringContaining("no se escribió nada") });
      expect(await everything()).toBe(before);
      expect((await apply(...order)).code).toBe(0);
    }
    expect((await current()).revision).toBe(newHash);

    // La base restaurada no tiene la revisión nueva: se vuelve antes a la original.
    expect((await apply("revertir", "--a", oldHash, "--motivo", "Prueba local")).code).toBe(0);
    before = await everything();
    expect((await write("cambiar-base", "--base", "sitio-demo-a--r1", "--motivo", "Prueba local")).code).toBe(0);
    expect(await everything()).toBe(before);
    expect((await apply("cambiar-base", "--base", "sitio-demo-a--r1", "--motivo", "Prueba local")).code).toBe(0);
    expect((await current()).base).toBe("sitio-demo-a--r1");

    before = await everything();
    const listed = await run("listar");
    expect(listed.text).toContain("sitio-demo-a--r1/revisiones");
    const audited = await run("auditoria");
    expect(audited.text).toContain("cambiar-base");
    expect(`${listed.text}\n${audited.text}`).not.toContain("sitios-operador");
    expect(await run("verificar")).toMatchObject({ code: 0, text: expect.stringContaining("sin fallas") });
    expect(await everything()).toBe(before);
  });

  it("alta da el primer puntero y rechaza lo que no cumple", async () => {
    const tenant = DEMO_TENANTS[0]!;
    const hashes: string[] = [];
    for (const [type, value] of [["sitio", tenant.site], ["catalogo", tenant.catalog], ["medios", tenant.media]] as const) {
      expect((await apply("importar", "--tipo", type, "--archivo", file(`${type}.json`, value))).code).toBe(0);
      hashes.push(hashJson(value));
    }
    const order = ["alta", "--config", file("config.json", tenant.config), "--revision", hashes[0]!, "--catalogo", hashes[1]!, "--medios", hashes[2]!];
    const before = await everything();
    expect((await write(...order)).code).toBe(0);
    expect(await everything()).toBe(before);
    expect((await apply(...order)).code).toBe(0);
    expect(await apply(...order)).toMatchObject({ code: 1, text: expect.stringContaining("ya existe") });
  });

  it("devuelve 1 si rechaza y 2 si el uso es incorrecto", async () => {
    await seeded();
    expect((await apply("revertir", "--motivo", "Prueba local")).code).toBe(1);
    expect((await apply("publicar", "--revision", "0".repeat(64), "--motivo", "Prueba local")).code).toBe(1);
    expect((await apply("importar", "--tipo", "sitio", "--archivo", file("malo.json", { a: 1 }))).code).toBe(1);
    expect((await apply("importar", "--tipo", "otro", "--archivo", file("malo.json", {}))).code).toBe(2);
    expect((await apply("importar", "--tipo", "sitio", "--archivo", path.join(folder, "falta.json"))).code).toBe(2);
    expect((await apply("publicar", "--motivo", "Prueba local")).code).toBe(2);
    expect((await apply("publicar", "--revision", newHash)).code).toBe(2);
  });

  it("verificar detecta «revisionAnterior» y «anterior» cambiados a mano", async () => {
    await seeded();
    await apply("importar", "--tipo", "sitio", "--archivo", file("sitio.json", newSite));
    expect((await apply("publicar", "--revision", newHash, "--motivo", "Prueba local")).code).toBe(0);
    expect((await run("verificar")).code).toBe(0);
    const pointer = db(PUBLICATION_DATABASE).collection("comercios").doc(TENANT);
    const { revisionAnterior, anterior } = await current();
    expect(revisionAnterior).toBe(oldHash);
    await pointer.update({ revisionAnterior: "0".repeat(64) });
    expect(await run("verificar")).toMatchObject({ code: 1, text: expect.stringContaining("La revisión anterior del puntero") });
    await pointer.update({ revisionAnterior, anterior: { ...anterior, revision: newHash } });
    expect(await run("verificar")).toMatchObject({ code: 1, text: expect.stringContaining("El estado anterior del puntero") });
  });

  it("verificar detecta un puntero movido a mano y una auditoría ausente", async () => {
    await seeded();
    expect((await run("verificar")).code).toBe(0);
    await db(PUBLICATION_DATABASE).collection("comercios").doc(TENANT).update({ revision: newHash });
    expect(await run("verificar")).toMatchObject({ code: 1, text: expect.stringContaining("no es el de la última auditoría") });
    await db(PUBLICATION_DATABASE).collection("auditoria").doc(`${TENANT}--1`).delete();
    expect(await run("verificar")).toMatchObject({ code: 1, text: expect.stringContaining("Hay puntero y no hay auditoría") });
  });
});
