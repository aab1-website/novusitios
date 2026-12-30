import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantStore } from "@/lib/tenancy/almacen";
import type { TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { captureCleanContext } from "@/lib/contexto-limpio";
import { contractRecords } from "./contrato-almacen";
import { fakeCloud } from "./dobles-firestore";

// Comportamiento del almacén de Firestore en el tiempo y ante fallos, con un doble en memoria y reloj simulado.

let errors: string[] = [];
beforeEach(() => {
  captureCleanContext();
  errors = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void errors.push(line));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function published() {
  const cloud = fakeCloud();
  const records = await contractRecords();
  for (const record of records) cloud.publish(record);
  return { cloud, records };
}

/** El registro de un comercio con otro precio y otro nombre de marca. */
function changed(record: TenantRecord, mark: number): TenantRecord {
  const copy = structuredClone(record);
  (copy.site as { brand: { name: string } }).brand.name = `Marca ficticia ${mark}`;
  (copy.commerce.catalog as { products: { priceCents: number }[] }).products[0]!.priceCents = 1000 * mark;
  return copy;
}

const price = (store: TenantStore, id = "demo-a") => store.commerceData(id)!.catalog.products[0]!.priceCents;
const faults = () => errors.flatMap((line) => (JSON.parse(line) as { faults?: unknown[] }).faults ?? []);

describe("vigencia y lecturas simultáneas", () => {
  it("80 consultas simultáneas con la memoria vencida hacen una sola lectura de punteros", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    await source.current();
    cloud.state.now = 5_000;
    cloud.state.pointerReads = 0;
    const stores = await Promise.all(Array.from({ length: 80 }, (_, i) => source.current({ fresh: i % 2 === 0 })));
    expect(cloud.state.pointerReads).toBe(1);
    expect(new Set(stores).size).toBe(1);
  });

  it("dentro de la vigencia no lee; vencida, lee y sin cambios devuelve el mismo objeto sin descargar contenido", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    const first = await source.current();
    const contentReads = cloud.state.contentReads;
    cloud.state.now = 4_999;
    expect(await source.current()).toBe(first);
    expect(cloud.state.pointerReads).toBe(1);
    cloud.state.now = 5_000;
    expect(await source.current()).toBe(first);
    expect(cloud.state.pointerReads).toBe(2);
    expect(cloud.state.contentReads).toBe(contentReads);
  });

  it("`fresh` no fuerza más de una lectura por segundo", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    await source.current();
    for (let i = 0; i < 50; i++) {
      cloud.state.now = i * 19;
      await source.current({ fresh: true });
    }
    expect(cloud.state.pointerReads).toBe(1);
    cloud.state.now = 1_000;
    await source.current({ fresh: true });
    await source.current({ fresh: true });
    expect(cloud.state.pointerReads).toBe(2);
  });

  it("mover el puntero cambia sitio, precio e instancia en 5 s; solo descarga lo que cambió", async () => {
    const { cloud, records } = await published();
    const source = cloud.source();
    const before = await source.current();
    cloud.publish(changed(records[0]!, 7));
    const contentReads = cloud.state.contentReads;
    cloud.state.now = 5_000;
    const after = await source.current();
    expect(after).not.toBe(before);
    expect(after.site("demo-a")!.site.brand.name).toBe("Marca ficticia 7");
    expect(price(after)).toBe(7_000);
    // Sitio y catálogo nuevos; los medios no cambiaron, pero se piden bajo la misma base y ya estaban.
    expect(cloud.state.contentReads - contentReads).toBe(2);
    expect(price(before)).not.toBe(7_000);
  });
});

describe("lectura fuera de la petición", () => {
  it("ni la primera ni la `fresh` heredan el contexto asíncrono de quien las pide", async () => {
    const { cloud } = await published();
    const request = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const publication = cloud.publication.collection("comercios");
    const source = cloud.source({
      publication: { collection: () => ({ get: () => (seen.push(request.getStore()), publication.get()) }) } as never,
    });
    await request.run("página", () => source.current());
    cloud.state.now = 1_000;
    await request.run("página", () => source.current({ fresh: true }));
    expect(seen).toEqual([undefined, undefined]);
  });
});

describe("lectura desde la página", () => {
  it("con la versión ya en memoria no refresca, aunque la vigencia haya vencido", async () => {
    vi.resetModules();
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("NOVUSITIOS_STORE", "firestore");
    const { cloud } = await published();
    const source = cloud.source();
    vi.doMock("@/lib/tenancy/almacen-firestore", () => ({ createEnvironmentSource: () => source }));
    const scope = globalThis as Record<symbol, unknown>;
    delete scope[Symbol.for("novusitios.almacen.firestore")];
    const { contextFromInternalRoute } = await import("@/lib/tenancy/resolucion");
    const version = (await source.current()).version("demo-a")!;
    cloud.state.now = 60_000;
    expect(await contextFromInternalRoute("demo-a", version)).not.toBeNull();
    expect(cloud.state.pointerReads).toBe(1);
    // Una versión que no está en memoria sí pide una lectura.
    expect(await contextFromInternalRoute("demo-a", "0".repeat(64))).toBeNull();
    expect(cloud.state.pointerReads).toBe(2);
    delete scope[Symbol.for("novusitios.almacen.firestore")];
    vi.doUnmock("@/lib/tenancy/almacen-firestore");
  });
});

describe("versiones conservadas", () => {
  it("la `anterior` del puntero se carga en un proceso recién arrancado", async () => {
    const { cloud, records } = await published();
    const old = (await cloud.source().current()).version("demo-a")!;
    cloud.publish(changed(records[0]!, 2));
    const cold = await cloud.source().current();
    expect(cold.version("demo-a")).not.toBe(old);
    expect(price(cold.at("demo-a", old)!)).toBe(price((await cloud.source().current()).at("demo-a", old)!));
    expect(cold.at("demo-a", old)!.version("demo-a")).toBe(old);
    expect(cold.at("demo-b", old)).toBeNull();
  });

  it("se retienen las últimas 4 instantáneas además de la vigente y la `anterior`", async () => {
    const { cloud, records } = await published();
    const source = cloud.source();
    const versions: string[] = [(await source.current()).version("demo-a")!];
    let store!: TenantStore;
    for (let mark = 1; mark <= 6; mark++) {
      cloud.publish(changed(records[0]!, mark));
      cloud.state.now = mark * 5_000;
      store = await source.current();
      versions.push(store.version("demo-a")!);
    }
    // Vigente (6), `anterior` (5) e historial (5, 4, 3 y 2).
    expect(versions.map((version) => store.at("demo-a", version) !== null)).toEqual([false, false, true, true, true, true, true]);
    const retained = store.at("demo-a", versions[2]!)!;
    expect(price(retained)).toBe(2_000);
    // El mismo objeto en cada consulta: así se conserva la instancia del comercio.
    expect(store.at("demo-a", versions[2]!)).toBe(retained);
  });

  it("un comercio retirado no se sirve en ninguna versión", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    const version = (await source.current()).version("demo-b")!;
    cloud.pointers.delete("demo-b");
    cloud.state.now = 5_000;
    const store = await source.current();
    expect(store.byId("demo-b")).toBeNull();
    expect(store.at("demo-b", version)).toBeNull();
  });
});

describe("fallos", () => {
  it("con datos previos sirve lo último, registra un ERROR por minuto y no reintenta antes de 5 s", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    const first = await source.current();
    cloud.state.failure = new Error("detalle privado del SDK");
    cloud.state.now = 5_000;
    expect(await source.current()).toBe(first);
    cloud.state.now = 9_999;
    expect(await source.current({ fresh: true })).toBe(first);
    expect(cloud.state.pointerReads).toBe(2);
    cloud.state.now = 10_000;
    expect(await source.current()).toBe(first);
    expect(cloud.state.pointerReads).toBe(3);
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain("privado");
    cloud.state.now = 65_000;
    await source.current();
    expect(errors).toHaveLength(2);
  });

  it("sin datos rechaza y se recupera sola", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    cloud.state.failure = new Error("caída");
    await expect(source.current()).rejects.toThrow("El almacén de Firestore no se pudo leer");
    cloud.state.failure = null;
    cloud.state.now = 4_999;
    await expect(source.current()).rejects.toThrow("no se pudo leer");
    expect(cloud.state.pointerReads).toBe(1);
    cloud.state.now = 5_000;
    expect((await source.current()).byId("demo-a")).not.toBeNull();
  });

  it.each([
    ["con datos", 2_000, true],
    ["sin datos", 8_000, false],
  ])("%s, el plazo de lectura es de %i ms", async (_case, millis, warm) => {
    vi.useFakeTimers();
    const { cloud } = await published();
    const source = cloud.source();
    const first = warm ? await source.current() : undefined;
    cloud.state.now = 5_000;
    cloud.state.gate = new Promise(() => {});
    let outcome: unknown;
    void source.current().then(
      (store) => (outcome = store),
      (error: Error) => (outcome = error.message),
    );
    await vi.advanceTimersByTimeAsync(millis - 1);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toBe(warm ? first : "El almacén de Firestore no se pudo leer");
  });

  it.each<[string, string, (cloud: ReturnType<typeof fakeCloud>) => void]>([
    ["puntero que no cumple el modelo", "puntero", (c) => void (c.pointers.get("demo-b")!.numero = 0)],
    ["puntero de otro comercio", "puntero", (c) => void c.pointers.set("demo-b", { ...c.pointers.get("demo-a")! })],
    ["base de otro comercio", "base", (c) => void (c.pointers.get("demo-b")!.base = "sitio-demo-a")],
    ["contenido que falta", "contenido", (c) => void (c.pointers.get("demo-b")!.revision = "f".repeat(64))],
    ["sitio que no cumple el esquema", "validacion", (c) => void (c.pointers.get("demo-b")!.revision = c.put("sitio-demo-b", "demo-b", "revisiones", { dato: "privado" }))],
    ["medios que no son un registro", "validacion", (c) => void (c.pointers.get("demo-b")!.medios = c.put("sitio-demo-b", "demo-b", "medios", { med_x: "privado" }))],
    ["configuración que declara otro comercio", "validacion", (c) => void (c.pointers.get("demo-b")!.config = c.pointers.get("demo-b")!.config.replaceAll('"demo-b"', '"demo-z"'))],
  ])("un comercio corrupto (%s) no afecta a los otros dos", async (_case, causa, corrupt) => {
    const { cloud } = await published();
    corrupt(cloud);
    const store = await cloud.source().current();
    expect(store.byId("demo-b")).toBeNull();
    expect(store.byDomain("demo-b.example")).toBeNull();
    expect(store.byId("demo-a")).not.toBeNull();
    expect(store.byId("demo-c")).not.toBeNull();
    expect(faults()).toEqual([{ tenantId: "demo-b", causa }]);
    expect(errors.join()).not.toContain("privado");
  });

  it("un comercio que se corrompe después conserva su último estado válido", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    const before = (await source.current()).version("demo-b");
    cloud.pointers.get("demo-b")!.revision = "f".repeat(64);
    cloud.state.now = 5_000;
    expect((await source.current()).version("demo-b")).toBe(before);
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "contenido", antiguedadSegundos: 5 }]);
  });

  it("una `anterior` ilegible no impide servir la vigente", async () => {
    const { cloud, records } = await published();
    cloud.publish(changed(records[0]!, 3));
    (cloud.pointers.get("demo-a")!.anterior as { revision: string }).revision = "f".repeat(64);
    const store = await cloud.source().current();
    expect(price(store)).toBe(3_000);
    expect(faults()).toEqual([{ tenantId: "demo-a", causa: "anterior" }]);
  });

  it("con comercios publicados y ninguno válido, sin datos previos, falla cerrado", async () => {
    const { cloud } = await published();
    cloud.documents.clear();
    await expect(cloud.source().current()).rejects.toThrow("no se pudo leer");
  });

  it("un dominio repetido excluye a todos los comercios implicados, también sus versiones conservadas", async () => {
    const { cloud, records } = await published();
    const source = cloud.source();
    const version = (await source.current()).version("demo-a")!;
    const copy = structuredClone(records[1]!);
    copy.config.domains = ["demo-b.example", "demo-a.example"];
    cloud.publish(copy);
    cloud.state.now = 5_000;
    const store = await source.current();
    for (const id of ["demo-a", "demo-b"]) expect(store.byId(id)).toBeNull();
    expect(store.byDomain("demo-a.example")).toBeNull();
    expect(store.at("demo-a", version)).toBeNull();
    expect(store.byId("demo-c")).not.toBeNull();
    expect(faults()).toEqual([
      { tenantId: "demo-a", causa: "dominio-repetido" },
      { tenantId: "demo-b", causa: "dominio-repetido" },
    ]);
  });
});

describe("un comercio colgado", () => {
  /** La base de B no responde nunca mientras `hung` sea verdadero. */
  function hangingB(cloud: ReturnType<typeof fakeCloud>) {
    const control = { hung: true };
    const contentClient = ((databaseId: string) =>
      databaseId === "sitio-demo-b" && control.hung
        ? { databaseId, collection: () => ({ doc: () => ({ get: () => new Promise(() => {}) }) }) }
        : cloud.contentClient(databaseId)) as never;
    return { control, contentClient };
  }

  it("en frío, los otros dos cargan antes del plazo global y el registro lo nombra", async () => {
    vi.useFakeTimers();
    const { cloud } = await published();
    const source = cloud.source({ contentClient: hangingB(cloud).contentClient });
    let store: TenantStore | undefined;
    void source.current().then((value) => (store = value));
    await vi.advanceTimersByTimeAsync(3_999);
    expect(store).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(store!.byId("demo-a")).not.toBeNull();
    expect(store!.byId("demo-c")).not.toBeNull();
    expect(store!.byId("demo-b")).toBeNull();
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "plazo" }]);
  });

  it("en caliente, los otros reciben su publicación nueva y el colgado conserva la última válida", async () => {
    vi.useFakeTimers();
    const { cloud, records } = await published();
    const { control, contentClient } = hangingB(cloud);
    control.hung = false;
    const source = cloud.source({ contentClient });
    const oldB = (await source.current()).version("demo-b");
    control.hung = true;
    cloud.publish(changed(records[0]!, 4));
    cloud.publish(changed(records[1]!, 4));
    cloud.state.now = 5_000;
    let store: TenantStore | undefined;
    void source.current().then((value) => (store = value));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(price(store!)).toBe(4_000);
    expect(store!.version("demo-b")).toBe(oldB);
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "plazo", antiguedadSegundos: 5 }]);
  });
});

describe("tamaño y reutilización", () => {
  it("un catálogo con 440 000 registros basura se rechaza rápido, sin validar uno por uno", async () => {
    const { cloud } = await published();
    const catalogo = cloud.put("sitio-demo-b", "demo-b", "catalogos", { categories: [], products: Array<number>(440_000).fill(0) });
    cloud.pointers.get("demo-b")!.catalogo = catalogo;
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const source = cloud.source();
    const started = performance.now();
    const store = await source.current();
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(store.byId("demo-b")).toBeNull();
    expect(store.byId("demo-a")).not.toBeNull();
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "validacion" }]);
    expect(warnings).not.toHaveBeenCalled();
  }, 30_000);

  it("cada comercio se valida una sola vez, también al armar el almacén conjunto", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { cloud, records } = await published();
    const withBadRecord = structuredClone(records[1]!);
    (withBadRecord.commerce.catalog as { products: unknown[] }).products.push({ malo: 1 });
    cloud.publish(withBadRecord);
    const source = cloud.source();
    await source.current();
    cloud.publish(changed(records[0]!, 6));
    cloud.state.now = 5_000;
    expect(price(await source.current())).toBe(6_000);
    expect(warnings).toHaveBeenCalledTimes(1);
  });
});

describe("contenido inválido", () => {
  /** Cuenta las lecturas de la base de B. */
  function countingB(cloud: ReturnType<typeof fakeCloud>, fail?: () => boolean) {
    const reads = { b: 0 };
    const contentClient = ((databaseId: string) => {
      const real = cloud.contentClient(databaseId);
      if (databaseId !== "sitio-demo-b") return real;
      return {
        databaseId,
        collection: (kind: string) => ({
          doc: (hash: string) => ({
            get: () => {
              reads.b += 1;
              return fail?.() ? Promise.reject(new Error("servicio caído")) : real.collection(kind).doc(hash).get();
            },
          }),
        }),
      };
    }) as never;
    return { reads, contentClient };
  }

  /** Segundos, entre 0 y `until`, en que un ciclo de 5 s volvió a leer la base de B. */
  async function readTimes(cloud: ReturnType<typeof fakeCloud>, source: ReturnType<ReturnType<typeof fakeCloud>["source"]>, reads: { b: number }, until: number) {
    const times: number[] = [];
    for (let second = 0; second <= until; second += 5) {
      cloud.state.now = second * 1_000;
      const before = reads.b;
      await source.current();
      if (reads.b > before) times.push(second);
    }
    return times;
  }

  it("no se descarga en cada ciclo: la espera crece hasta 5 minutos", async () => {
    const { cloud } = await published();
    cloud.pointers.get("demo-b")!.revision = cloud.put("sitio-demo-b", "demo-b", "revisiones", { malo: true });
    const { reads, contentClient } = countingB(cloud);
    const source = cloud.source({ contentClient });
    expect(await readTimes(cloud, source, reads, 1_300)).toEqual([0, 5, 15, 35, 75, 155, 315, 615, 915, 1215]);
  });

  it("una publicación nueva se carga en el ciclo siguiente", async () => {
    const { cloud, records } = await published();
    cloud.pointers.get("demo-b")!.revision = "f".repeat(64);
    const source = cloud.source();
    await source.current();
    cloud.publish(records[1]!);
    cloud.state.now = 5_000;
    expect((await source.current()).byId("demo-b")).not.toBeNull();
  });

  it("un fallo del servicio se reintenta en cada ciclo", async () => {
    const { cloud } = await published();
    const { reads, contentClient } = countingB(cloud, () => true);
    const source = cloud.source({ contentClient });
    expect(await readTimes(cloud, source, reads, 20)).toEqual([0, 5, 10, 15, 20]);
  });
});

describe("antigüedad de lo servido", () => {
  it("crece mientras Firestore falla, queda en el registro y vuelve a cero al recuperarse", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    expect(source.ageSeconds()).toBeNull();
    await source.current();
    cloud.state.failure = new Error("caída");
    cloud.state.now = 90_000;
    await source.current();
    expect(source.ageSeconds()).toBe(90);
    expect(JSON.parse(errors[0]!)).toMatchObject({ causa: "lectura", antiguedadSegundos: 90 });
    cloud.state.failure = null;
    cloud.state.now = 95_000;
    await source.current();
    expect(source.ageSeconds()).toBe(0);
  });

  it("crece también sin tráfico: el primer fallo tras una hora inactiva ya informa una hora", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    await source.current();
    cloud.state.now = 3_600_000;
    expect(source.ageSeconds()).toBe(3_600);
    cloud.state.failure = new Error("caída");
    await source.current();
    expect(JSON.parse(errors[0]!)).toMatchObject({ antiguedadSegundos: 3_600 });
  });

  it("cuenta el comercio más viejo cuando solo uno no se actualiza", async () => {
    const { cloud } = await published();
    const source = cloud.source();
    await source.current();
    cloud.pointers.get("demo-b")!.revision = "f".repeat(64);
    cloud.state.now = 70_000;
    await source.current();
    expect(source.ageSeconds()).toBe(70);
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "contenido", antiguedadSegundos: 70 }]);
  });
});

describe("catálogo guardado con registros que la aplicación descarta", () => {
  it("el comercio carga con los válidos y queda un aviso que lo nombra, sin contenido", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { cloud, records } = await published();
    const copy = structuredClone(records[1]!);
    const { products } = copy.commerce.catalog as { products: unknown[] };
    const valid = products.length;
    products.push({ slug: "registro-privado" });
    cloud.publish(copy);
    const store = await cloud.source().current();
    expect(store.commerceData("demo-b")!.catalog.products).toHaveLength(valid);
    expect(warnings.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([
      { severity: "WARNING", message: "Registros de catálogo descartados", tenantId: "demo-b", count: 1 },
    ]);
  });
});

describe("lecturas colgadas o lentas", () => {
  /** La base de B responde a los `delay()` ms; con `Infinity`, nunca. */
  function slowB(cloud: ReturnType<typeof fakeCloud>, delay: () => number) {
    const reads = { b: 0 };
    const contentClient = ((databaseId: string) => {
      const real = cloud.contentClient(databaseId);
      if (databaseId !== "sitio-demo-b") return real;
      return {
        databaseId,
        collection: (kind: string) => ({
          doc: (hash: string) => ({
            get: async () => {
              reads.b += 1;
              const millis = delay();
              if (millis > 0) await new Promise((resolve) => (millis === Infinity ? undefined : setTimeout(resolve, millis)));
              return real.collection(kind).doc(hash).get();
            },
          }),
        }),
      };
    }) as never;
    return { reads, contentClient };
  }

  /** Ciclos de 5 s con el reloj y los temporizadores a la par. */
  async function cycles(cloud: ReturnType<typeof fakeCloud>, source: ReturnType<ReturnType<typeof fakeCloud>["source"]>, count: number) {
    let store!: TenantStore;
    for (let i = 0; i < count; i++) {
      const reading = source.current();
      await vi.advanceTimersByTimeAsync(5_000);
      store = await reading;
      cloud.state.now += 5_000;
    }
    return store;
  }

  it("un comercio colgado no acumula más de 6 lecturas pendientes en 10 minutos, y los demás siguen", async () => {
    vi.useFakeTimers();
    const { cloud, records } = await published();
    const { reads, contentClient } = slowB(cloud, () => Infinity);
    const source = cloud.source({ contentClient });
    await cycles(cloud, source, 60);
    cloud.publish(changed(records[0]!, 8));
    const store = await cycles(cloud, source, 60);
    expect(reads.b).toBe(6);
    expect(price(store)).toBe(8_000);
    expect(store.byId("demo-b")).toBeNull();
  });

  it("en frío, un comercio con lecturas de 5,5 s termina cargando sin pedirlas de nuevo", async () => {
    vi.useFakeTimers();
    const { cloud } = await published();
    const { reads, contentClient } = slowB(cloud, () => 5_500);
    const store = await cycles(cloud, cloud.source({ contentClient }), 3);
    expect(store.byId("demo-b")).not.toBeNull();
    expect(reads.b).toBe(3);
  });

  it("en caliente, su publicación nueva con lecturas de 5,5 s termina llegando", async () => {
    vi.useFakeTimers();
    const { cloud, records } = await published();
    let millis = 0;
    const { contentClient } = slowB(cloud, () => millis);
    const source = cloud.source({ contentClient });
    const before = (await cycles(cloud, source, 1)).version("demo-b");
    millis = 5_500;
    cloud.publish(changed(records[1]!, 9));
    const store = await cycles(cloud, source, 3);
    expect(store.version("demo-b")).not.toBe(before);
    expect(price(store, "demo-b")).toBe(9_000);
  });
});

describe("plazo del ciclo", () => {
  it("con los punteros lentos, un comercio colgado no agota el plazo global: los demás reciben lo nuevo", async () => {
    vi.useFakeTimers();
    const { cloud, records } = await published();
    let hung = false;
    const contentClient = ((databaseId: string) =>
      hung && databaseId === "sitio-demo-b"
        ? { databaseId, collection: () => ({ doc: () => ({ get: () => new Promise(() => {}) }) }) }
        : cloud.contentClient(databaseId)) as never;
    const source = cloud.source({ contentClient });
    await source.current();
    hung = true;
    cloud.publish(changed(records[0]!, 4));
    cloud.publish(changed(records[1]!, 4));
    cloud.state.now = 5_000;
    cloud.state.gate = new Promise((resolve) => setTimeout(resolve, 1_500));
    let store: TenantStore | undefined;
    void source.current().then((value) => (store = value));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(price(store!)).toBe(4_000);
    expect(store!.byId("demo-b")).not.toBeNull();
    expect(faults()).toEqual([{ tenantId: "demo-b", causa: "plazo", antiguedadSegundos: 5 }]);
  });
});

describe("elección del almacén", () => {
  it("un `NOVUSITIOS_STORE` desconocido es un error, también en producción", async () => {
    vi.resetModules();
    vi.stubEnv("NOVUSITIOS_STORE", "otro");
    const { getStore } = await import("@/lib/tenancy/almacen");
    await expect(getStore("staging")).rejects.toThrow("NOVUSITIOS_STORE");
    await expect(getStore("production")).rejects.toThrow("NOVUSITIOS_STORE");
  });

  it("en producción el almacén sigue vacío y no carga el de Firestore", async () => {
    vi.resetModules();
    vi.stubEnv("NOVUSITIOS_STORE", "firestore");
    vi.doMock("@/lib/tenancy/almacen-firestore", () => {
      throw new Error("no debe cargarse");
    });
    const { getStore } = await import("@/lib/tenancy/almacen");
    expect((await getStore("production")).byId("demo-a")).toBeNull();
    vi.doUnmock("@/lib/tenancy/almacen-firestore");
  });

  it("con firestore, un origen por ambiente y proceso, que recibe `fresh`", async () => {
    vi.resetModules();
    vi.stubEnv("NOVUSITIOS_STORE", "firestore");
    const current = vi.fn(async () => "almacén");
    const create = vi.fn(() => ({ current }));
    vi.doMock("@/lib/tenancy/almacen-firestore", () => ({ createEnvironmentSource: create }));
    const scope = globalThis as Record<symbol, unknown>;
    delete scope[Symbol.for("novusitios.almacen.firestore")];
    const { getStore } = await import("@/lib/tenancy/almacen");
    await getStore("staging");
    await getStore("staging", { fresh: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(current.mock.calls).toEqual([[undefined], [{ fresh: true }]]);
    delete scope[Symbol.for("novusitios.almacen.firestore")];
    vi.doUnmock("@/lib/tenancy/almacen-firestore");
  });

  it("los secretos ficticios salen del identificador completo: `demo-x` y `x` no coinciden", async () => {
    const { testSecretsFor } = await import("@/lib/tenancy/datos-prueba");
    expect(testSecretsFor("demo-x").expectedApiKey).not.toBe(testSecretsFor("x").expectedApiKey);
  });

  it("los secretos ficticios no se entregan en producción", async () => {
    const { testSecretsFor } = await import("@/lib/tenancy/datos-prueba");
    vi.stubEnv("APP_ENV", "production");
    expect(() => testSecretsFor("demo-a")).toThrow("no se sirven en producción");
  });
});
