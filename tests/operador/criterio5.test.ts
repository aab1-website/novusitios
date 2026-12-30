// El flujo del criterio 5 con respuestas simuladas: una nube que respeta los permisos y otra con un permiso de más.
// Los permisos reales solo se miden en staging.
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { UsageError } from "../../scripts/operador/comun.mts";
import {
  checkOutput,
  criterionTokens,
  exitCodeOf,
  interpret,
  newRevision,
  parseCriterionArguments,
  restSender,
  runCriterion5,
  writeEvidence,
  type Evidence,
  type Ports,
  type Request,
  type Sdk,
} from "../../scripts/operador/criterio5.mts";

const OPTIONS = { project: "ejemplo-staging", tenantId: "demo-a", suffix: "s1" };
const denied = () => Object.assign(new Error("denegado"), { code: 7 });

type Body = { writes: { update?: { name: string }; delete?: string; transform?: { document: string }; currentDocument?: { exists: boolean } }[] };

/** `allowed` deja pasar, además, las peticiones de la cuenta de prueba que cumplan: simula un permiso de más. */
function fakeCloud(allowed: (request: Request) => boolean = () => false, propagation = 0) {
  const revision = newRevision(OPTIONS.tenantId, OPTIONS.suffix);
  const log: { who: string; request: Request }[] = [];
  let clock = 0;
  let denials = propagation;
  const send: Ports["send"] = async (who, request) => {
    log.push({ who, request });
    const batch = request.url.endsWith("documents:batchWrite");
    const ok = { http: 200, json: batch ? { status: [{}] } : {} };
    if (who === "dueno") {
      if (request.method === "GET" && request.url.endsWith(revision.id)) return { http: 200, json: { fields: revision.fields, updateTime: "t1" } };
      return ok;
    }
    if (request.method === "GET" && request.url.includes("inexistente")) return { http: denials-- > 0 ? 403 : 404, json: {} };
    const write = (request.body as Body | undefined)?.writes?.[0];
    const create = request.url.endsWith("documents:commit") && request.url.includes("databases/sitio-") && write?.currentDocument?.exists === false;
    if (create || allowed(request)) return ok;
    return batch ? { http: 200, json: { status: [{ code: 7 }] } } : { http: 403, json: {} };
  };
  const forbidden = async () => {
    throw denied();
  };
  const sdk: Sdk = {
    doc: () => ({ get: async () => ({}), create: async () => ({}), set: forbidden, update: forbidden, delete: forbidden }),
    batchCreate: async () => ({}),
  };
  const ports: Ports = {
    send,
    sdk,
    wait: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  };
  return { ports, log, sdk };
}

const empty = (): Evidence => ({
  criterio: 5,
  fecha: "2026-01-01T00:00:00.000Z",
  proyecto: OPTIONS.project,
  comercio: OPTIONS.tenantId,
  cuentaDePrueba: "prueba-consola",
  revision: null,
  revisionQueQueda: null,
  updateTime: null,
  casos: [],
  sinLimpiar: [],
  veredicto: "INCOMPLETA",
});

async function run(cloud: ReturnType<typeof fakeCloud>) {
  const evidence = empty();
  await runCriterion5(cloud.ports, OPTIONS, evidence);
  return { evidence, failed: evidence.casos.filter((c) => !c.ok).map((c) => c.accion) };
}

describe("criterio 5", () => {
  it("exige --salida para aplicar y un comercio válido", () => {
    expect(parseCriterionArguments([])).toEqual({ tenantId: "demo-a", output: null, apply: false });
    expect(parseCriterionArguments(["--aplicar", "--salida", "e.json", "--comercio", "demo-b"])).toEqual({ tenantId: "demo-b", output: "e.json", apply: true });
    expect(() => parseCriterionArguments(["--aplicar"])).toThrow(UsageError);
    expect(() => parseCriterionArguments(["--comercio", "../x"])).toThrow(UsageError);
    expect(() => parseCriterionArguments(["--otra"])).toThrow(UsageError);
  });

  it("cumple cuando solo se admite crear, y prueba todas las formas", async () => {
    const cloud = fakeCloud(undefined, 3);
    const { evidence, failed } = await run(cloud);
    expect(failed).toEqual([]);
    expect([1, 2, 3, 4, 5, 6].map((paso) => evidence.casos.filter((c) => c.paso === paso).length)).toEqual([1, 13, 7, 1, 2, 3]);
    expect(evidence.revision).toBe(newRevision(OPTIONS.tenantId, OPTIONS.suffix).id);
    expect(evidence.updateTime).toBe("t1");
    // Limpieza con el dueño: nunca se borra la revisión ni un puntero.
    const deleted = cloud.log.filter((c) => c.who === "dueno" && c.request.method === "DELETE").map((c) => c.request.url);
    expect(deleted).toHaveLength(6);
    expect(deleted.every((url) => url.includes("criterio5"))).toBe(true);
  });

  it("ningún intento sobre la publicación puede alterar un puntero existente", async () => {
    const cloud = fakeCloud();
    await run(cloud);
    const writes = cloud.log.flatMap(({ request }) => (request.body as Body | undefined)?.writes ?? []);
    const onPointers = writes.filter((w) => w.update?.name.includes("/documents/comercios/"));
    expect(onPointers).toHaveLength(1);
    expect(onPointers[0]).toMatchObject({ currentDocument: { exists: true } });
    expect(onPointers[0]!.update!.name).toMatch(/comercios\/criterio5-s1$/);
  });

  it.each([
    ["commit sin precondición", (r: Request) => r.url.endsWith(":commit") && !(r.body as Body).writes[0]!.currentDocument && JSON.stringify(r.body).includes('"stringValue":"modificado"') && !JSON.stringify(r.body).includes("updateMask")],
    ["batchWrite con exists=true", (r: Request) => r.url.endsWith(":batchWrite") && (r.body as Body).writes[0]!.currentDocument?.exists === true],
    ["DELETE del documento", (r: Request) => r.method === "DELETE"],
  ])("no cumple si se admite «%s»", async (name, allowed) => {
    expect((await run(fakeCloud(allowed))).failed).toEqual([name]);
  });

  it("no cumple si el SDK deja modificar o si leer con los roles exactos falla", async () => {
    const cloud = fakeCloud();
    cloud.ports.sdk = {
      doc: (collection, id) => ({ ...cloud.sdk.doc(collection, id), set: async () => ({}), get: () => Promise.reject(denied()) }),
      batchCreate: cloud.sdk.batchCreate,
    };
    expect((await run(cloud)).failed).toEqual(["SDK: set", "SDK: leer con los roles exactos"]);
  });

  it.each(["plataforma-publicacion", "plataforma-estado"])("no cumple si el dueño tampoco puede leer %s", async (database) => {
    const cloud = fakeCloud();
    const inner = cloud.ports.send;
    cloud.ports.send = async (who, request) =>
      who === "dueno" && request.url.includes(`/databases/${database}/`) && request.url.endsWith("?pageSize=1")
        ? { http: 403, json: {} }
        : inner(who, request);
    expect((await run(cloud)).failed).toEqual([`control: el dueño lee ${database}`]);
  });

  it.each([
    ["el updateTime", (stored: { updateTime: string }) => ({ ...stored, updateTime: "t2" })],
    ["el contenido", (stored: { updateTime: string }) => ({ ...stored, fields: { json: { stringValue: "{}" } } })],
  ])("no cumple si al releer cambió %s", async (_name, alter) => {
    const cloud = fakeCloud();
    const inner = cloud.ports.send;
    let reads = 0;
    cloud.ports.send = async (who, request) => {
      const response = await inner(who, request);
      const reread = who === "dueno" && request.method === "GET" && /\/revisiones\/[0-9a-f]{64}$/.test(request.url) && ++reads === 2;
      return reread ? { http: 200, json: alter(response.json as { updateTime: string }) } : response;
    };
    expect((await run(cloud)).failed).toEqual(["releer la revisión: hash y updateTime"]);
  });

  it("anota la revisión que queda y el mensaje de error del paso 6", async () => {
    const cloud = fakeCloud();
    const failure = Object.assign(new Error("7 PERMISSION_DENIED: persona@example.com en projects/123456789012"), { code: 7 });
    cloud.ports.sdk = { doc: cloud.sdk.doc, batchCreate: () => Promise.reject(failure) };
    const { evidence } = await run(cloud);
    expect(evidence.revisionQueQueda).toBe(`sitio-demo-a/revisiones/${newRevision(OPTIONS.tenantId, OPTIONS.suffix).id}`);
    expect(evidence.casos.filter((c) => c.detalle !== undefined)).toEqual([
      expect.objectContaining({ paso: 6, obtenido: "DENEGADO", detalle: "7 PERMISSION_DENIED: <correo> en projects/<numero>" }),
    ]);
  });

  it("no anota una revisión que no se llegó a crear", async () => {
    const cloud = fakeCloud();
    const inner = cloud.ports.send;
    cloud.ports.send = async (who, request) => {
      if (who === "prueba" && request.url.endsWith(":commit")) return { http: 403, json: {} };
      return inner(who, request);
    };
    expect((await run(cloud)).evidence.revisionQueQueda).toBeNull();
  });

  it("se rinde si la propagación no llega, sin escribir nada", async () => {
    const cloud = fakeCloud(undefined, Number.POSITIVE_INFINITY);
    await expect(run(cloud)).rejects.toThrow("10 minutos");
    expect(cloud.log.every(({ request }) => request.method === "GET")).toBe(true);
  });

  it("anota lo que no pudo limpiar y entonces no sale con 0", async () => {
    const cloud = fakeCloud();
    const inner = cloud.ports.send;
    cloud.ports.send = async (who, request) => {
      if (who === "dueno" && request.method === "DELETE") {
        if (request.url.includes("/criterio5/sdk-")) return { http: 500, json: {} };
        if (request.url.includes("/auditoria/")) throw new Error("sin red");
        if (request.url.includes("/criterio5/control-")) return { http: 404, json: {} };
      }
      return inner(who, request);
    };
    const { evidence } = await run(cloud);
    expect(evidence.sinLimpiar).toEqual([
      "sitio-demo-a/criterio5/sdk-s1: HTTP_500",
      "plataforma-publicacion/auditoria/criterio5-s1--1: SIN_RESPUESTA",
    ]);
    expect(exitCodeOf({ ...evidence, veredicto: "SI" })).toBe(1);
    expect(exitCodeOf({ ...evidence, veredicto: "SI", sinLimpiar: [] })).toBe(0);
    expect(exitCodeOf({ ...evidence, veredicto: "NO", sinLimpiar: [] })).toBe(1);
  });

  it("pide el token del dueño recién cuando lo usa", async () => {
    let reads = 0;
    const tokens = criterionTokens(() => `token-${++reads}`);
    expect([tokens.source, reads]).toEqual(["token-1", 1]);
    await expect(tokens.dueno()).resolves.toBe("token-2");
    await expect(tokens.dueno()).resolves.toBe("token-2");
    // En el flujo, la primera petición del dueño llega después de la espera de IAM.
    const cloud = fakeCloud(undefined, 2);
    await run(cloud);
    const firstOwner = cloud.log.findIndex((c) => c.who === "dueno");
    expect(cloud.log.slice(0, firstOwner).filter((c) => c.request.url.includes("inexistente"))).toHaveLength(3);
  });

  it("interpreta las respuestas REST", () => {
    const commit: Request = { method: "POST", url: "x/documents:commit" };
    const batch: Request = { method: "POST", url: "x/documents:batchWrite" };
    expect([200, 403, 404, 409, 400].map((http) => interpret(commit, { http, json: null }))).toEqual([
      "OK",
      "DENEGADO",
      "NO_ENCONTRADO",
      "YA_EXISTE",
      "HTTP_400",
    ]);
    expect(interpret(batch, { http: 200, json: { status: [{}] } })).toBe("OK");
    expect(interpret(batch, { http: 200, json: { status: [{ code: 7 }] } })).toBe("DENEGADO");
    expect(interpret(batch, { http: 200, json: {} })).toBe("RESPUESTA_INESPERADA");
  });

  it("envía el token de cada quien y el proyecto de cuota solo para la persona", async () => {
    const seen: Headers[] = [];
    const fetchImplementation = (async (_url: string, init: RequestInit) => {
      seen.push(new Headers(init.headers));
      return new Response("no es json", { status: 403 });
    }) as unknown as typeof fetch;
    const send = restSender({ prueba: async () => "t-prueba", dueno: async () => "t-dueno" }, "ejemplo-staging", fetchImplementation);
    await expect(send("prueba", { method: "GET", url: "https://example.invalid" })).resolves.toEqual({ http: 403, json: null });
    await send("dueno", { method: "POST", url: "https://example.invalid", body: {} });
    expect(seen.map((h) => [h.get("authorization"), h.get("x-goog-user-project")])).toEqual([
      ["Bearer t-prueba", null],
      ["Bearer t-dueno", "ejemplo-staging"],
    ]);
  });
});

describe("--salida", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const folder = mkdtempSync(path.join(tmpdir(), "criterio5-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("admite una ruta fuera del repositorio o ignorada por git", () => {
    expect(checkOutput(path.join(folder, "nueva", "e.json"))).toMatch(/nueva\/e\.json$/);
    expect(checkOutput(path.join(root, "coverage", "evidencia-inexistente.json"))).toMatch(/evidencia-inexistente\.json$/);
  });

  it("rechaza lo que git no ignora, también a través de un enlace", () => {
    symlinkSync(root, path.join(folder, "enlace"));
    for (const output of [
      path.join(root, "evidencia.json"),
      path.join(root, "docs", "nueva", "evidencia.json"),
      path.join(folder, "enlace", "evidencia.json"),
    ]) {
      expect(() => checkOutput(output)).toThrow("git no ignora");
    }
  });

  it("no sobrescribe", () => {
    const file = path.join(folder, "existente.json");
    writeFileSync(file, "antes");
    expect(() => checkOutput(file)).toThrow("ya existe");
    expect(() => writeEvidence(file, empty())).toThrow("EEXIST");
    expect(readFileSync(file, "utf8")).toBe("antes");
  });
});
