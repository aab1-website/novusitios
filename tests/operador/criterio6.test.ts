// La medición del criterio 6 con dobles y reloj simulado: ninguna prueba espera de verdad.
import { describe, expect, it } from "vitest";
import { parseCommand } from "../../scripts/operador/cli.mts";
import { UsageError } from "../../scripts/operador/comun.mts";
import {
  countRegressions,
  describeEvidence,
  exitCodeOf,
  markOf,
  marksFor,
  newEvidence,
  pageReader,
  parseCriterionArguments,
  rescueCommand,
  runCriterion6,
  serviceUrl,
  traffic,
  type Ports,
  type Publisher,
} from "../../scripts/operador/criterio6.mts";

const MARKS: [string, string] = ["medicion-1", "medicion-2"];
const BRAND = "Demo Cerámica B";

type Options = {
  /** Instancias que responden en cada instante. */
  instances?: (now: number) => string[];
  /** Lo que tarda cada instancia en ver un movimiento, en ms. */
  lag?: (instance: string) => number;
  /** Cambia la revisión que muestra una respuesta (para simular que una instancia vuelve atrás). */
  view?: (instance: string, revision: string, sinceMove: number) => string;
  status?: (request: number) => number;
  /** Respuestas sin la cabecera de instancia. */
  anonymous?: (request: number) => boolean;
  failMove?: (movement: number) => boolean;
  /** Movimiento que da error pero se aplica pasados unos segundos. */
  lateMove?: number;
  /** Revisión anterior a la original antes de medir. */
  earlier?: string | null;
  onMove?: (movement: number) => void;
};

function fake({ instances = () => ["x", "y", "z"], lag = () => 5000, view, status = () => 200, failMove, lateMove, earlier = null, anonymous = () => false, onMove }: Options = {}) {
  let clock = 0;
  let requests = 0;
  let movements = 0;
  const history: { at: number; revision: string }[] = [earlier, "original"].flatMap((revision) => (revision === null ? [] : [{ at: -Infinity, revision }]));
  const moves: string[] = [];
  const published = () => [...history].reverse().find((entry) => entry.at <= clock)!.revision;
  const description: Record<string, string> = { original: "Sitio de ejemplo", p: "Sitio anterior", a: MARKS[0], b: MARKS[1] };
  const previous = () => [...history].reverse().find((entry) => entry.revision !== published())?.revision ?? null;

  const move = async (kind: string, revision: string) => {
    movements++;
    if (failMove?.(movements)) throw new Error("fallo simulado");
    history.push({ at: clock + (movements === lateMove ? 3000 : 0), revision });
    moves.push(`${kind}:${revision}`);
    onMove?.(movements);
    if (movements === lateMove) throw new Error("se cortó la red");
  };
  const publisher: Publisher = {
    current: async () => published(),
    previous: async () => previous(),
    prepare: async () => ({ original: "original", previous: earlier, a: "a", b: "b" }),
    publish: (revision) => move("publicar", revision),
    revert: () => move("revertir", previous()!),
  };
  const ports: Ports = {
    now: () => clock,
    async sleep(ms) {
      clock += ms;
      await new Promise((resolve) => setImmediate(resolve));
    },
    random: () => 0,
    async get() {
      const present = instances(clock);
      const instance = present[requests++ % present.length]!;
      const seen = [...history].reverse().find((entry) => clock - entry.at >= lag(instance))?.revision ?? "original";
      const shown = view?.(instance, seen, clock - history.at(-1)!.at) ?? seen;
      return { status: status(requests), instance: anonymous(requests) ? null : instance, body: `<meta content="${description[shown]}"><h1>${BRAND}</h1>` };
    },
    publisher,
    log: () => {},
  };
  return { ports, moves, published, previous, elapsed: () => clock };
}

async function measure(options: Options = {}, repetitions = 4, signal?: AbortSignal) {
  const cloud = fake(options);
  const evidence = newEvidence("2026-01-01T00:00:00.000Z", MARKS);
  await runCriterion6(cloud.ports, evidence, { repetitions, signal });
  return { ...cloud, evidence };
}

describe("criterio 6", () => {
  it("cumple: alterna publicar y revertir, mide hasta la última instancia y restaura", async () => {
    const { evidence, moves, published } = await measure({ lag: (instance) => ({ x: 1000, y: 3000, z: 6000 })[instance] ?? 0 });
    expect(moves).toEqual(["publicar:a", "publicar:b", "revertir:a", "publicar:b", "revertir:a", "publicar:original"]);
    expect(published()).toBe("original");
    expect(evidence).toMatchObject({ veredicto: "SI", restaurado: true, motivoDeCorte: null, instanciasAlEmpezar: 3 });
    expect(evidence.repeticiones.map((r) => [r.accion, r.valida, r.segundos, r.instanciasVistas, r.regresiones])).toEqual([
      ["publicar", true, 6, 3, 0],
      ["revertir", true, 6, 3, 0],
      ["publicar", true, 6, 3, 0],
      ["revertir", true, 6, 3, 0],
    ]);
    expect(evidence.resumen).toMatchObject({ maximoSegundos: 6, medianaSegundos: 6, repeticionesInvalidas: 0, respuestasNo200: 0 });
    expect(exitCodeOf(evidence)).toBe(0);
  });

  it("son 20 repeticiones válidas por omisión", async () => {
    const cloud = fake({ lag: () => 0 });
    const evidence = newEvidence("f", MARKS);
    await runCriterion6(cloud.ports, evidence);
    expect(evidence.resumen.repeticionesValidas).toBe(20);
    expect(evidence.veredicto).toBe("SI");
  });

  it("no cumple si una instancia tarda más de 30 s", async () => {
    const { evidence } = await measure({ lag: (instance) => (instance === "z" ? 33_000 : 1000) }, 1);
    expect(evidence.repeticiones[0]!.segundos).toBeGreaterThan(30);
    expect(evidence).toMatchObject({ veredicto: "NO", restaurado: true });
    expect(exitCodeOf(evidence)).toBe(1);
  });

  it("no cumple si una instancia que ya mostró lo nuevo vuelve a lo viejo", async () => {
    const view = (instance: string, revision: string, sinceMove: number) => (instance === "y" && revision === "b" && sinceMove === 8000 ? "a" : revision);
    const { evidence } = await measure({ view }, 2);
    expect(evidence.repeticiones[0]!.regresiones).toBeGreaterThan(0);
    expect(evidence.repeticiones[1]!.regresiones).toBe(0);
    expect(evidence.veredicto).toBe("NO");
  });

  it("no cumple con una sola respuesta distinta de 200", async () => {
    const { evidence } = await measure({ status: (request) => (request === 500 ? 503 : 200) }, 2);
    expect(evidence.resumen.respuestasNo200).toBe(1);
    expect(evidence.veredicto).toBe("NO");
  });

  it("no cumple con un solo 200 sin la cabecera de instancia", async () => {
    const { evidence } = await measure({ anonymous: (request) => request === 500 }, 2);
    expect(evidence.resumen).toMatchObject({ respuestasSinInstancia: 1, respuestasNo200: 0 });
    expect(evidence.veredicto).toBe("NO");
  });

  it("una repetición sin las 3 instancias es inválida, se repite y se cuenta", async () => {
    let silent = false;
    const { evidence } = await measure({
      onMove: (movement) => (silent = movement === 3),
      instances: () => (silent ? ["x", "y"] : ["x", "y", "z"]),
    });
    expect(evidence.repeticiones.map((r) => r.valida)).toEqual([true, false, true, true, true]);
    expect(evidence.resumen).toMatchObject({ repeticionesValidas: 4, repeticionesInvalidas: 1 });
    expect(evidence.veredicto).toBe("SI");
  });

  it("una instancia que no llega en una repetición inválida hace fallar el criterio", async () => {
    let pair = false;
    const { evidence } = await measure({
      onMove: (movement) => (pair = movement === 3),
      instances: () => (pair ? ["x", "y"] : ["x", "y", "z"]),
      lag: (instance) => (pair && instance === "y" ? Infinity : 1000),
    });
    expect(evidence.repeticiones[1]).toMatchObject({ valida: false, segundos: null, instanciasVistas: 2 });
    expect(evidence.resumen).toMatchObject({ repeticionesValidas: 4, sinLlegar: 1 });
    expect(evidence.veredicto).toBe("NO");
  });

  it("el máximo incluye las repeticiones inválidas", async () => {
    let pair = false;
    const { evidence } = await measure({
      // En la primera repetición: «b» aún no estuvo publicada.
      onMove: (movement) => (pair = movement === 2),
      instances: () => (pair ? ["x", "y"] : ["x", "y", "z"]),
      lag: (instance) => (pair && instance === "y" ? 33_000 : 1000),
    });
    expect(evidence.resumen.maximoSegundos).toBeGreaterThan(30);
    expect(evidence.veredicto).toBe("NO");
  });

  it("abandona si las repeticiones siguen siendo inválidas, y restaura", async () => {
    let silent = false;
    const { evidence, published } = await measure({
      onMove: (movement) => (silent = movement > 1),
      instances: () => (silent ? ["x"] : ["x", "y", "z"]),
    });
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true, motivoDeCorte: expect.stringContaining("inválidas") });
    expect(published()).toBe("original");
  });

  it.each([
    ["sin 3 instancias", { instances: () => ["x", "y"] }, "hacen falta 3"],
    ["sin 200", { status: () => 404 }, "comercio de prueba"],
  ])("%s no escribe nada", async (_name, options, motive) => {
    const { evidence, moves } = await measure(options);
    expect(moves).toEqual([]);
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true, revisiones: null });
    expect(evidence.motivoDeCorte).toContain(motive);
  });

  it("abandona si la versión de partida no llega, y restaura", async () => {
    const { evidence, published } = await measure({ lag: () => Infinity });
    expect(evidence.motivoDeCorte).toContain("no llegó");
    expect(published()).toBe("original");
    expect(evidence.restaurado).toBe(true);
  });

  it("restaura el contenido original ante un fallo al mover el puntero", async () => {
    const { evidence, published } = await measure({ failMove: (movement) => movement === 4 });
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true, motivoDeCorte: "Error: fallo simulado" });
    expect(evidence.repeticiones).toHaveLength(2);
    expect(published()).toBe("original");
  });

  it("insiste en restaurar y, si no puede, lo declara", async () => {
    let attempts = 0;
    const recovered = await measure({ failMove: (movement) => movement >= 3 && ++attempts < 4 }, 4);
    expect(recovered.published()).toBe("original");
    expect(recovered.evidence.restaurado).toBe(true);

    const stuck = await measure({ failMove: (movement) => movement >= 3 });
    expect(stuck.published()).toBe("b");
    expect(stuck.evidence.restaurado).toBe(false);
    expect(exitCodeOf(stuck.evidence)).toBe(1);
  });

  it("sin revisión anterior avisa que queda una de medición", async () => {
    const { evidence } = await measure({}, 2);
    expect(evidence).toMatchObject({ movimientoExtra: false, revisionAnteriorDeMedicion: true });
  });

  it("con revisión anterior, la publica antes de restaurar y «revertir» vuelve a ella", async () => {
    const { evidence, moves, published, previous } = await measure({ earlier: "p" }, 2);
    expect(moves.slice(-2)).toEqual(["publicar:p", "publicar:original"]);
    expect([published(), previous()]).toEqual(["original", "p"]);
    expect(evidence).toMatchObject({ veredicto: "SI", movimientoExtra: true, revisionAnteriorDeMedicion: false });
  });

  it("si el movimiento extra no se puede hacer, restaura igual", async () => {
    let refused = 0;
    const { evidence, published } = await measure({ earlier: "p", failMove: (movement) => movement >= 4 && ++refused <= 6 }, 2);
    expect(published()).toBe("original");
    expect(evidence).toMatchObject({ restaurado: true, movimientoExtra: false, revisionAnteriorDeMedicion: true });
  });

  it("una escritura que falla por la red y se aplica después no se da por restaurada", async () => {
    // La primera escritura: al releer enseguida, el puntero todavía muestra la original.
    const { evidence, published, elapsed } = await measure({ lateMove: 1 }, 2);
    expect(elapsed()).toBeGreaterThan(3000);
    expect(published()).toBe("original");
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true, motivoDeCorte: "Error: se cortó la red" });
  });

  it.each([401, 403])("un %i a mitad de la medición aborta con un mensaje claro y restaura", async (code) => {
    const { evidence, published } = await measure({ status: (request) => (request >= 600 ? code : 200) }, 20);
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true });
    expect(evidence.motivoDeCorte).toContain("NOVUSITIOS_TOKEN");
    expect(evidence.resumen.sinLlegar).toBe(0);
    expect(published()).toBe("original");
  });

  it("con 401 desde el principio no escribe nada y lo dice", async () => {
    const { evidence, moves } = await measure({ status: () => 401 });
    expect(moves).toEqual([]);
    expect(evidence.motivoDeCorte).toContain("NOVUSITIOS_TOKEN");
  });

  it("interrumpido, restaura", async () => {
    const interruption = new AbortController();
    const { evidence, published, moves } = await measure({ onMove: (movement) => movement === 3 && interruption.abort() }, 20, interruption.signal);
    expect(moves.at(-1)).toBe("publicar:original");
    expect(published()).toBe("original");
    expect(evidence).toMatchObject({ veredicto: "INCOMPLETA", motivoDeCorte: "Interrumpido", restaurado: true });
  });
});

describe("salida y evidencia", () => {
  it("dice que quedó restaurado y la evidencia no lleva el proyecto", async () => {
    const { evidence } = await measure({}, 1);
    expect(describeEvidence(evidence, "sitios-operador.ana")).toContain("Restaurado: contenido original publicado");
    expect(evidence).not.toHaveProperty("proyecto");
  });

  it("sin restaurar, da la orden de rescate en lugar de esa línea", async () => {
    const { evidence } = await measure({ failMove: (movement) => movement >= 3 }, 4);
    const lines = describeEvidence(evidence, "sitios-operador.ana");
    expect(lines).not.toContain("Restaurado: contenido original publicado");
    expect(lines).toContain(rescueCommand("original", "sitios-operador.ana"));
  });
});

describe("memoria", () => {
  it("de cada respuesta guarda solo la marca, no el cuerpo", async () => {
    const load = traffic({ ...fake().ports, get: async () => ({ status: 200, instance: "x", body: `${MARKS[0]} ${BRAND}` }) });
    await load.tick();
    await load.drain();
    expect(load.samples).toHaveLength(12);
    expect(load.samples[0]).toEqual({ status: 200, instance: "x", mark: MARKS[0], brand: true, sentAt: 0, receivedAt: expect.any(Number) });
  });
});

describe("cálculo de regresiones", () => {
  const sample = (instance: string, mark: string, sentAt: number, receivedAt = sentAt + 100) => ({
    instance,
    status: 200,
    mark,
    brand: true,
    sentAt,
    receivedAt,
  });

  it("cuenta lo pedido después de haber recibido lo nuevo, por instancia", () => {
    const [before, after] = MARKS;
    expect(countRegressions([sample("x", after, 0), sample("x", before, 200), sample("y", before, 200)], after)).toBe(1);
  });

  it("no cuenta respuestas que se cruzaron ni las de otra instancia", () => {
    const [before, after] = MARKS;
    expect(countRegressions([sample("x", after, 0, 100), sample("x", before, 50, 300), sample("y", before, 500)], after)).toBe(0);
  });
});

describe("entradas", () => {
  it("la orden de rescate está completa y la herramienta la admite tal cual", () => {
    const revision = "a".repeat(64);
    const line = rescueCommand(revision, "sitios-operador.ana");
    const [node, script, ...argv] = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
    expect([node, script]).toEqual(["node", "scripts/operador/cli.mts"]);
    expect(parseCommand(argv)).toMatchObject({
      order: "revertir",
      tenantId: "demo-b",
      apply: true,
      by: "sitios-operador.ana",
      values: { a: revision, motivo: "Restaurar tras la medicion" },
    });
  });

  it("las marcas son dos y distintas", () => {
    const [a, b] = marksFor(1_700_000_000_000);
    expect([markOf(`x ${a} y`), markOf(b), markOf("nada")]).toEqual([a, b, null]);
    expect(a).not.toBe(b);
  });

  it("simula por omisión; aplicar exige --salida y quién opera", () => {
    expect(parseCriterionArguments([])).toEqual({ output: null, apply: false, by: null });
    expect(parseCriterionArguments(["--aplicar", "--salida", "e.json", "--por", "ana"])).toMatchObject({ apply: true, by: "sitios-operador.ana" });
    expect(() => parseCriterionArguments(["--aplicar", "--por", "ana"])).toThrow(UsageError);
    expect(() => parseCriterionArguments(["--aplicar", "--salida", "e.json"])).toThrow(UsageError);
    expect(() => parseCriterionArguments(["--comercio", "demo-a"])).toThrow(UsageError);
  });

  it("no repite la dirección al rechazarla", () => {
    expect(serviceUrl({ NOVUSITIOS_URL_B: "https://ejemplo.example" }).host).toBe("ejemplo.example");
    expect(serviceUrl({ NOVUSITIOS_URL_B: "http://demo-b.localhost:3000" }).port).toBe("3000");
    for (const value of [undefined, "", "secreto", "http://secreto.example", "https://secreto.example/ruta", "https://u:p@secreto.example"]) {
      expect(() => serviceUrl({ NOVUSITIOS_URL_B: value })).toThrow(UsageError);
      expect(() => serviceUrl({ NOVUSITIOS_URL_B: value })).not.toThrow("secreto");
    }
  });

  it("pide la portada con el token y lee la instancia, sin seguir redirecciones", async () => {
    const calls: [URL, RequestInit][] = [];
    const get = pageReader(new URL("https://ejemplo.example"), "t0k", (async (url: URL, init: RequestInit) => {
      calls.push([url, init]);
      return new Response("cuerpo", { status: 200, headers: { "x-novusitios-instancia": "i-1" } });
    }) as unknown as typeof fetch);
    expect(await get()).toEqual({ status: 200, instance: "i-1", body: "cuerpo" });
    expect(calls[0]![1]).toMatchObject({ redirect: "manual", headers: { authorization: "Bearer t0k" } });
  });
});
