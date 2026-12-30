// Criterio 6: un cambio publicado o revertido llega a todas las instancias en 30 s o menos, sin que ninguna vuelva atrás
// y sin respuestas distintas de 200. Se mide contra staging, sobre la portada de `demo-b`.
//
//   node scripts/operador/criterio6.mts --salida <ruta.json> [--por <alias>] [--aplicar]
//
// Usa NOVUSITIOS_URL_B y, si el servicio es privado, NOVUSITIOS_TOKEN (como scripts/aislamiento/verificar.mts); ninguno se
// imprime ni se guarda. Sin --aplicar solo enumera los pasos: no hace ninguna llamada.
// El guion no cambia la cantidad de instancias: solo comprueba que respondan 3 distintas y, si no, no escribe nada.
// Al terminar, también si falla o se interrumpe (Ctrl+C), deja publicada la revisión original. Las dos revisiones de
// medición quedan creadas: son inmutables. Si antes había una revisión anterior, publica un momento esa y después la
// original (un movimiento extra), para que «revertir» no publique una de medición.
// --salida no sobrescribe un archivo y, dentro del repositorio, solo admite una ruta que git ignore.
//
// Códigos de salida: 0 cumple y quedó restaurado, 1 no cumple, no terminó o no se restauró, 2 uso incorrecto.

import { realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  applyChange,
  createContent,
  planChange,
  PointerDoc,
  POINTERS_COLLECTION,
  readContent,
  type Change,
  type Deps,
} from "../../paquetes/almacen/src/index.ts";
import type { Site } from "../../paquetes/esquema/src/index.ts";
import { demoSiteB } from "../../paquetes/esquema/src/fixtures/index.ts";
import { checkOutput, writeEvidence } from "./criterio5.mts";
import {
  connect,
  describeError,
  EXIT_OK,
  EXIT_REJECTED,
  operatorId,
  preflight,
  UsageError,
  type Environment,
} from "./comun.mts";

export const TENANT = "demo-b";
export const REQUIRED_INSTANCES = 3;
export const REPETITIONS = 20;
export const LIMIT_MS = 30_000;
const BURST_SIZE = 12;
const BURST_EVERY_MS = 500;
const PAUSE_MIN_MS = 12_000;
const PAUSE_MAX_MS = 20_000;
/** Se sigue observando algo más que el límite para anotar cuánto tardó una instancia lenta. */
const OBSERVE_LIMIT_MS = 45_000;
const PRECHECK_LIMIT_MS = 30_000;
const SETUP_LIMIT_MS = 60_000;
/** Repeticiones inválidas tras las que se abandona. */
const MAX_INVALID = 20;
const RESTORE_ATTEMPTS = 20;
/** Intentos del movimiento extra antes de dejarlo y restaurar directamente. */
const DETOUR_ATTEMPTS = 6;
/** El puntero exige 10 s entre dos movimientos. */
const RESTORE_WAIT_MS = 3_000;
/** Una escritura que falló por la red puede aplicarse después: antes de darlo por restaurado se vuelve a leer. */
const CONFIRM_WAIT_MS = 10_000;
const INSTANCE_HEADER = "x-novusitios-instancia";
const MARK = /medicion-(\d+)/;

export type Page = { status: number; instance: string | null; body: string };
/** De cada respuesta solo se guarda lo que se juzga, nunca el cuerpo: son miles. */
export type Sample = { status: number; instance: string | null; mark: string | null; brand: boolean; sentAt: number; receivedAt: number };

export type Publisher = {
  /** Revisión publicada ahora. */
  current(): Promise<string>;
  /** La revisión a la que volvería «revertir». */
  previous(): Promise<string | null>;
  /**
   * Crea dos revisiones que difieren de la publicada solo en la descripción, con las marcas dadas. No mueve el puntero.
   * `previous` es la revisión anterior a la publicada, si existe y no es de una medición.
   */
  prepare(marks: readonly [string, string]): Promise<{ original: string; previous: string | null; a: string; b: string }>;
  publish(revision: string, reason: string): Promise<void>;
  revert(reason: string): Promise<void>;
};

export type Ports = {
  now(): number;
  sleep(ms: number): Promise<unknown>;
  /** De 0 a 1, para la pausa entre repeticiones. */
  random(): number;
  /** Pide la portada. */
  get(): Promise<Page>;
  publisher: Publisher;
  log(line: string): void;
};

export type Repetition = {
  numero: number;
  accion: "publicar" | "revertir";
  valida: boolean;
  /** Desde que respondió la escritura del puntero hasta que la última instancia mostró lo nuevo; `null` si alguna no llegó. */
  segundos: number | null;
  instanciasVistas: number;
  regresiones: number;
  porInstancia: { instancia: string; segundos: number | null }[];
};

export type Summary = {
  repeticionesValidas: number;
  repeticionesInvalidas: number;
  sinLlegar: number;
  maximoSegundos: number | null;
  medianaSegundos: number | null;
  regresiones: number;
  peticiones: number;
  respuestasNo200: number;
  /** Respuestas 200 sin `x-novusitios-instancia`: no se sabe quién las sirvió. */
  respuestasSinInstancia: number;
};

export type Evidence = {
  criterio: 6;
  fecha: string;
  comercio: string;
  marcas: [string, string];
  revisiones: { original: string; previous: string | null; a: string; b: string } | null;
  instanciasAlEmpezar: number;
  repeticiones: Repetition[];
  resumen: Summary;
  /** `true` si quedó publicada la revisión original (o no se llegó a mover el puntero). */
  restaurado: boolean;
  /** Se publicó la revisión anterior antes de la original, para que «revertir» no publique una de medición. */
  movimientoExtra: boolean;
  /** `true`: «revertir» sin --a publicaría una revisión de medición; `null`: no se pudo comprobar o no se llegó a escribir. */
  revisionAnteriorDeMedicion: boolean | null;
  motivoDeCorte: string | null;
  veredicto: "SI" | "NO" | "INCOMPLETA";
};

/** La evidencia no lleva el nombre del proyecto: se ve en pantalla al empezar. */
export function newEvidence(date: string, marks: [string, string]): Evidence {
  return {
    criterio: 6,
    fecha: date,
    comercio: TENANT,
    marcas: marks,
    revisiones: null,
    instanciasAlEmpezar: 0,
    repeticiones: [],
    resumen: {
      repeticionesValidas: 0,
      repeticionesInvalidas: 0,
      sinLlegar: 0,
      maximoSegundos: null,
      medianaSegundos: null,
      regresiones: 0,
      peticiones: 0,
      respuestasNo200: 0,
      respuestasSinInstancia: 0,
    },
    restaurado: true,
    movimientoExtra: false,
    revisionAnteriorDeMedicion: null,
    motivoDeCorte: null,
    veredicto: "INCOMPLETA",
  };
}

/** Marcas distintas en cada corrida, para que las revisiones no estén ya en ninguna caché. */
export function marksFor(now: number): [string, string] {
  const first = Math.floor(now / 1000);
  return [`medicion-${first}`, `medicion-${first + 1}`];
}

export const markOf = (body: string): string | null => MARK.exec(body)?.[0] ?? null;

/**
 * Respuestas que vuelven atrás: por instancia, las pedidas después de haber recibido de ella lo nuevo y que ya no lo
 * muestran. Comparar el envío con la recepción evita contar como regresión dos respuestas que se cruzaron.
 */
export function countRegressions(samples: readonly Sample[], target: string): number {
  const firstNew = new Map<string, number>();
  for (const { instance, status, mark, receivedAt } of samples) {
    if (instance === null || status !== 200 || mark !== target) continue;
    firstNew.set(instance, Math.min(receivedAt, firstNew.get(instance) ?? receivedAt));
  }
  return samples.filter(
    ({ instance, status, mark, sentAt }) => instance !== null && status === 200 && mark !== target && sentAt > (firstNew.get(instance) ?? Infinity),
  ).length;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const seconds = (ms: number): number => Math.round(Math.max(0, ms) / 100) / 10;

/** Tráfico a la portada: una ráfaga cada 0,5 s mientras alguien esté esperando. */
export function traffic(ports: Pick<Ports, "get" | "now" | "sleep">) {
  const samples: Sample[] = [];
  const inFlight = new Set<Promise<void>>();
  let denied = false;
  const send = () => {
    const sentAt = ports.now();
    const request: Promise<void> = ports
      .get()
      // Sin detalle: el mensaje de un fallo de red puede llevar la dirección.
      .catch((): Page => ({ status: 0, instance: null, body: "" }))
      .then(({ status, instance, body }) => {
        denied ||= status === 401 || status === 403;
        samples.push({ status, instance, mark: markOf(body), brand: body.includes(demoSiteB.brand.name), sentAt, receivedAt: ports.now() });
        inFlight.delete(request);
      });
    inFlight.add(request);
  };
  return {
    samples,
    async tick(): Promise<void> {
      for (let i = 0; i < BURST_SIZE; i++) send();
      await ports.sleep(BURST_EVERY_MS);
    },
    drain: () => Promise.all(inFlight),
    /** El servicio rechazó la identidad: no dice nada sobre lo que tarda una instancia. */
    denied: () => denied,
  };
}

type Traffic = ReturnType<typeof traffic>;

/** Motivo para dejar de medir; el mensaje es apto para mostrarlo. */
class Stop extends Error {}

const DENIED = "El servicio respondió 401 o 403: revise o renueve NOVUSITIOS_TOKEN (¿venció?). La medición no vale";

function checkAbort(load: Traffic, signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Stop("Interrumpido");
  if (load.denied()) throw new Stop(DENIED);
}

const instancesOf = (samples: readonly Sample[]): Set<string> => new Set(samples.flatMap(({ instance }) => (instance === null ? [] : [instance])));

/** Antes de escribir: 3 instancias distintas, todas con 200 y con la marca ficticia del comercio de prueba. */
async function precheck(ports: Ports, load: Traffic, evidence: Evidence, signal?: AbortSignal): Promise<void> {
  const start = ports.now();
  do {
    checkAbort(load, signal);
    await load.tick();
    checkAbort(load, signal);
    evidence.instanciasAlEmpezar = instancesOf(load.samples).size;
    if (load.samples.some(({ status, brand }) => status !== 200 || !brand)) {
      throw new Stop("La portada no responde como el comercio de prueba: no se escribió nada");
    }
  } while (evidence.instanciasAlEmpezar < REQUIRED_INSTANCES && ports.now() - start < PRECHECK_LIMIT_MS);
  if (evidence.instanciasAlEmpezar < REQUIRED_INSTANCES) {
    throw new Stop(`Respondieron ${evidence.instanciasAlEmpezar} instancia(s) y hacen falta ${REQUIRED_INSTANCES}: no se escribió nada`);
  }
}

/** Mueve el puntero sin detener el tráfico. `writtenAt` es cuando respondió la escritura. */
async function moveUnderTraffic(ports: Ports, load: Traffic, move: () => Promise<void>): Promise<{ startedAt: number; writtenAt: number }> {
  const startedAt = ports.now();
  let done = false;
  let writtenAt = startedAt;
  let failure: { error: unknown } | null = null;
  const write = move().then(
    () => {
      writtenAt = ports.now();
      done = true;
    },
    (error: unknown) => {
      failure = { error };
      done = true;
    },
  );
  while (!done) await load.tick();
  await write;
  if (failure !== null) throw (failure as { error: unknown }).error;
  return { startedAt, writtenAt };
}

/** La versión de partida: publicada y visible en todas las instancias que respondan. */
async function setUp(ports: Ports, load: Traffic, revision: string, mark: string, signal?: AbortSignal): Promise<void> {
  const { startedAt, writtenAt } = await moveUnderTraffic(ports, load, () => ports.publisher.publish(revision, "Medición del criterio 6: punto de partida"));
  const pause = PAUSE_MIN_MS + ports.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS);
  for (;;) {
    checkAbort(load, signal);
    const window = load.samples.filter(({ sentAt, status }) => sentAt >= startedAt && status === 200);
    const showing = instancesOf(window.filter((sample) => sample.mark === mark));
    const elapsed = ports.now() - writtenAt;
    if (elapsed >= pause && showing.size >= REQUIRED_INSTANCES) return;
    if (elapsed >= SETUP_LIMIT_MS) throw new Stop("La versión de partida no llegó a las 3 instancias (¿el servicio lee de Firestore?)");
    await load.tick();
  }
}

async function repetition(
  ports: Ports,
  load: Traffic,
  { numero, accion, mark, move, labels }: { numero: number; accion: Repetition["accion"]; mark: string; move: () => Promise<void>; labels: Map<string, string> },
  signal?: AbortSignal,
): Promise<Repetition> {
  const { startedAt, writtenAt } = await moveUnderTraffic(ports, load, move);
  const pause = PAUSE_MIN_MS + ports.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS);

  /** Lo visto en esta repetición: quién respondió tras la escritura y cuándo mostró lo nuevo cada una. */
  const observe = () => {
    const window = load.samples.filter(({ sentAt }) => sentAt >= startedAt);
    const answered = instancesOf(window.filter(({ sentAt }) => sentAt >= writtenAt));
    const firstNew = new Map<string, number>();
    for (const { instance, status, mark: seen, receivedAt } of window) {
      if (instance === null || status !== 200 || seen !== mark) continue;
      firstNew.set(instance, Math.min(receivedAt, firstNew.get(instance) ?? receivedAt));
    }
    return { window, answered, firstNew };
  };

  for (;;) {
    checkAbort(load, signal);
    const { answered, firstNew } = observe();
    const elapsed = ports.now() - writtenAt;
    // Se espera a toda instancia que haya respondido, aunque la repetición vaya a ser inválida.
    const waiting = [...answered].some((instance) => !firstNew.has(instance));
    if (elapsed >= OBSERVE_LIMIT_MS || (elapsed >= pause && !waiting)) break;
    await load.tick();
  }

  const { window, answered, firstNew } = observe();
  const porInstancia = [...answered].map((instance) => {
    if (!labels.has(instance)) labels.set(instance, `i${labels.size + 1}`);
    const at = firstNew.get(instance);
    return { instancia: labels.get(instance)!, segundos: at === undefined ? null : seconds(at - writtenAt) };
  });
  const times = porInstancia.map((entry) => entry.segundos);
  return {
    numero,
    accion,
    valida: answered.size >= REQUIRED_INSTANCES,
    segundos: times.length === 0 || times.includes(null) ? null : Math.max(...(times as number[])),
    instanciasVistas: answered.size,
    // Las respuestas que aún están en camino cuando empieza el movimiento siguiente no se juzgan.
    regresiones: countRegressions(window, mark),
    porInstancia,
  };
}

/**
 * Deja publicada la revisión original. Con `previous`, publica antes esa: así la revisión anterior del puntero vuelve a ser
 * la de antes de medir. Insiste: el puntero exige 10 s entre movimientos y la red puede fallar.
 */
export async function restore(
  ports: Pick<Ports, "publisher" | "sleep" | "log">,
  original: string,
  previous: string | null = null,
): Promise<{ restored: boolean; detoured: boolean }> {
  let detoured = false;
  let detourAttempts = 0;
  for (let attempt = 1; attempt <= RESTORE_ATTEMPTS; attempt++) {
    try {
      const current = await ports.publisher.current();
      if (current === original) {
        await ports.sleep(CONFIRM_WAIT_MS);
        if ((await ports.publisher.current()) === original) return { restored: true, detoured };
        continue;
      }
      if (previous !== null && !detoured && current !== previous && detourAttempts < DETOUR_ATTEMPTS) {
        detourAttempts++;
        await ports.publisher.publish(previous, "Medición del criterio 6: revisión anterior, antes de restaurar");
        detoured = true;
      } else {
        await ports.publisher.publish(original, "Medición del criterio 6: se restaura el contenido original");
      }
    } catch {
      ports.log(`Restauración: intento ${attempt} sin completar; se reintenta`);
    }
    await ports.sleep(RESTORE_WAIT_MS);
  }
  return { restored: (await ports.publisher.current().catch(() => null)) === original, detoured };
}

export function summarize(repetitions: readonly Repetition[], samples: readonly { status: number; instance: string | null }[]): Summary {
  // Los tiempos cuentan en todas las repeticiones: una inválida no puede ocultar a una instancia que no llegó.
  const valid = repetitions.filter((entry) => entry.valida);
  const times = repetitions.flatMap((entry) => (entry.segundos === null ? [] : [entry.segundos]));
  const all = repetitions.flatMap((entry) => entry.porInstancia.flatMap(({ segundos }) => (segundos === null ? [] : [segundos])));
  return {
    repeticionesValidas: valid.length,
    repeticionesInvalidas: repetitions.length - valid.length,
    sinLlegar: repetitions.filter((entry) => entry.porInstancia.some(({ segundos }) => segundos === null)).length,
    maximoSegundos: all.length === 0 ? null : Math.max(...all),
    medianaSegundos: median(times),
    regresiones: repetitions.reduce((total, entry) => total + entry.regresiones, 0),
    peticiones: samples.length,
    respuestasNo200: samples.filter(({ status }) => status !== 200).length,
    respuestasSinInstancia: samples.filter(({ status, instance }) => status === 200 && instance === null).length,
  };
}

/** Todo cuenta sobre todas las repeticiones, también las inválidas. */
export function meetsCriterion(summary: Summary): boolean {
  return (
    summary.sinLlegar === 0 &&
    summary.maximoSegundos !== null &&
    summary.maximoSegundos * 1000 <= LIMIT_MS &&
    summary.regresiones === 0 &&
    summary.respuestasNo200 === 0 &&
    summary.respuestasSinInstancia === 0
  );
}

/** Ejecuta la medición y deja cada resultado en `evidence`, también si se interrumpe. */
export async function runCriterion6(
  ports: Ports,
  evidence: Evidence,
  { repetitions = REPETITIONS, signal }: { repetitions?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const load = traffic(ports);
  const [markA, markB] = evidence.marcas;
  try {
    await precheck(ports, load, evidence, signal);
    const revisions = await ports.publisher.prepare(evidence.marcas);
    evidence.revisiones = revisions;
    checkAbort(load, signal);
    evidence.restaurado = false;
    try {
      await setUp(ports, load, revisions.a, markA, signal);
      const labels = new Map<string, string>();
      let valid = 0;
      let publish = true;
      while (valid < repetitions) {
        checkAbort(load, signal);
        const numero = evidence.repeticiones.length + 1;
        if (numero - 1 - valid >= MAX_INVALID) throw new Stop(`Hubo ${MAX_INVALID} repeticiones inválidas`);
        const accion = publish ? "publicar" : "revertir";
        const move = publish
          ? () => ports.publisher.publish(revisions.b, "Medición del criterio 6: publicar")
          : () => ports.publisher.revert("Medición del criterio 6: revertir");
        const result = await repetition(ports, load, { numero, accion, mark: publish ? markB : markA, move, labels }, signal);
        publish = !publish;
        evidence.repeticiones.push(result);
        if (result.valida) valid++;
        ports.log(
          `${numero}. ${accion}: ${result.valida ? "válida" : "inválida"}, ` +
            `${result.segundos === null ? "sin llegar a todas" : `${result.segundos} s`}, ` +
            `${result.instanciasVistas} instancia(s), ${result.regresiones} regresión(es)`,
        );
      }
      checkAbort(load, signal);
    } finally {
      const { restored, detoured } = await restore(ports, revisions.original, revisions.previous);
      evidence.restaurado = restored;
      evidence.movimientoExtra = detoured;
      const previous = await ports.publisher.previous().catch(() => undefined);
      evidence.revisionAnteriorDeMedicion = previous === undefined ? null : previous === revisions.a || previous === revisions.b;
    }
  } catch (error) {
    evidence.motivoDeCorte = error instanceof Stop ? error.message : describeError(error).message;
  }
  await load.drain();
  if (load.denied()) evidence.motivoDeCorte ??= DENIED;
  evidence.resumen = summarize(evidence.repeticiones, load.samples);
  if (evidence.motivoDeCorte === null) evidence.veredicto = meetsCriterion(evidence.resumen) ? "SI" : "NO";
}

export const exitCodeOf = ({ veredicto, restaurado }: Evidence): number => (veredicto === "SI" && restaurado ? EXIT_OK : EXIT_REJECTED);

// --- Publicación real -----------------------------------------------------------

export function firestorePublisher(deps: Deps, by: string): Publisher {
  const pointer = async (): Promise<PointerDoc> => {
    const stored = await deps.publication.collection(POINTERS_COLLECTION).doc(TENANT).get();
    const parsed = PointerDoc.safeParse(stored.data());
    if (!parsed.success) throw new Stop(`El puntero de ${TENANT} falta o no cumple el modelo`);
    return parsed.data;
  };
  const move = async (change: Pick<Change, "action" | "revision" | "reason">) => {
    await applyChange(deps, await planChange(deps, { ...change, tenantId: TENANT, by }));
  };
  return {
    current: async () => (await pointer()).revision,
    previous: async () => (await pointer()).revisionAnterior,
    async prepare(marks) {
      const { base, revision, revisionAnterior } = await pointer();
      const db = deps.content(base);
      const site = (await readContent(db, "revisiones", TENANT, revision)) as Site;
      if (MARK.test(site.seo.defaultDescription)) {
        throw new Stop("La revisión publicada ya es de una medición: restaure antes la original con cli.mts publicar");
      }
      if (site.pages.find((page) => page.path === "/")?.seo.description !== undefined) {
        throw new Stop("La portada tiene descripción propia y no mostraría la marca");
      }
      const [a, b] = await Promise.all(
        marks.map(async (mark) => {
          const value = { ...site, seo: { ...site.seo, defaultDescription: `Medición de publicación ${mark}` } };
          return (await createContent(db, "revisiones", { tenantId: TENANT, value, createdBy: by, note: "medición del criterio 6" })).hash;
        }),
      );
      // Solo se vuelve a publicar una anterior que se pueda leer y que no sea de otra medición.
      let previous: string | null = null;
      if (revisionAnterior !== null) {
        const earlier = await readContent(db, "revisiones", TENANT, revisionAnterior).catch(() => null);
        const description = (earlier as Site | null)?.seo?.defaultDescription;
        if (description !== undefined && !MARK.test(description)) previous = revisionAnterior;
      }
      return { original: revision, previous, a: a!, b: b! };
    },
    publish: (revision, reason) => move({ action: "publicar", revision, reason }),
    revert: (reason) => move({ action: "revertir", reason }),
  };
}

// --- Guion -----------------------------------------------------------------------

/** Orden completa para publicar a mano la revisión original; se puede copiar y ejecutar tal cual. */
export function rescueCommand(revision: string, by: string): string {
  const alias = by.slice(by.indexOf(".") + 1);
  return `node scripts/operador/cli.mts revertir --comercio ${TENANT} --a ${revision} --motivo "Restaurar tras la medicion" --por ${alias} --aplicar`;
}

/** Misma regla que scripts/aislamiento/verificar.mts. El valor no se repite en ningún mensaje. */
export function serviceUrl(environment: Environment): URL {
  const value = environment.NOVUSITIOS_URL_B;
  if (!value) throw new UsageError("Falta la variable NOVUSITIOS_URL_B");
  const invalid = new UsageError("NOVUSITIOS_URL_B debe ser https://dominio, sin ruta ni credenciales (http solo en el propio equipo)");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "localhost" || url.hostname.endsWith(".localhost");
  const secure = url.protocol === "https:" || (url.protocol === "http:" && loopback);
  if (!secure || url.pathname !== "/" || url.search !== "" || url.username !== "" || url.password !== "") throw invalid;
  return url;
}

export function pageReader(url: URL, token: string | undefined, fetchImplementation: typeof fetch = fetch): Ports["get"] {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  return async () => {
    const response = await fetchImplementation(url, { headers, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return { status: response.status, instance: response.headers.get(INSTANCE_HEADER), body: await response.text() };
  };
}

/** Lo que se muestra al terminar. */
export function describeEvidence(evidence: Evidence, by: string): string[] {
  const { resumen } = evidence;
  const lines = [
    `Repeticiones válidas: ${resumen.repeticionesValidas}; inválidas: ${resumen.repeticionesInvalidas}; ` +
      `máximo: ${resumen.maximoSegundos ?? "-"} s; mediana: ${resumen.medianaSegundos ?? "-"} s; ` +
      `regresiones: ${resumen.regresiones}; respuestas distintas de 200: ${resumen.respuestasNo200} de ${resumen.peticiones}; ` +
      `200 sin instancia: ${resumen.respuestasSinInstancia}`,
  ];
  if (evidence.motivoDeCorte !== null) lines.push(`Corte: ${evidence.motivoDeCorte}`);
  if (evidence.movimientoExtra) lines.push("Movimiento extra: se publicó la revisión anterior antes de restaurar la original.");
  if (evidence.revisionAnteriorDeMedicion !== false && evidence.revisiones !== null) {
    lines.push(`AVISO: en ${TENANT}, «revertir» sin --a puede publicar una revisión de medición; use revertir --a <hash>.`);
  }
  if (evidence.restaurado) lines.push("Restaurado: contenido original publicado");
  else lines.push("SIN RESTAURAR: publique la revisión original con esta orden:", rescueCommand(evidence.revisiones!.original, by));
  lines.push(`Veredicto del criterio 6: ${evidence.veredicto}`);
  return lines;
}

export const STEPS: readonly string[] = [
  "Comprobar (sin escribir) que respondan 3 instancias distintas con la portada de prueba de demo-b.",
  "Crear dos revisiones de demo-b que solo difieren en la descripción por omisión, con marcas medicion-<n>.",
  "Tráfico continuo a la portada: ráfagas de 12 peticiones cada 0,5 s.",
  "20 repeticiones válidas alternando publicar y revertir, con pausa de 12 a 20 s; el reloj empieza al responder la escritura.",
  "Pasa si la última instancia muestra lo nuevo en 30 s o menos, sin regresiones, respuestas distintas de 200 ni sin instancia.",
  "Siempre: dejar publicada la revisión original.",
];

export type Arguments = { output: string | null; apply: boolean; by: string | null };

export function parseCriterionArguments(argv: readonly string[], environment: Environment = {}): Arguments {
  let values: { salida?: string; por?: string; aplicar?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { salida: { type: "string" }, por: { type: "string" }, aplicar: { type: "boolean" } },
      strict: true,
    }));
  } catch {
    throw new UsageError("Uso: node scripts/operador/criterio6.mts --salida <ruta.json> [--por <alias>] [--aplicar]");
  }
  const output = values.salida ?? null;
  const apply = values.aplicar === true;
  if (apply && !output) throw new UsageError("Indique dónde guardar la evidencia con --salida <ruta.json>");
  return { output, apply, by: apply ? operatorId(values.por ?? environment.NOVUSITIOS_OPERADOR) : null };
}

async function main(): Promise<number> {
  const { output, apply, by } = parseCriterionArguments(process.argv.slice(2), process.env);
  console.log(preflight(process.env));
  if (!apply) {
    console.log(`# Simulación con el comercio ${TENANT}: ninguna llamada (use --aplicar).`);
    STEPS.forEach((step) => console.log(step));
    return EXIT_OK;
  }
  const url = serviceUrl(process.env);
  const file = checkOutput(output!);
  const { project, deps } = connect();

  const interruption = new AbortController();
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(name, () => {
      interruption.abort();
      console.log("Interrumpido: se restaura el contenido original antes de salir.");
    });
  }
  // Si la salida se cierra, la restauración no debe cortarse.
  process.stdout.on("error", () => {});

  const ports: Ports = {
    now: () => performance.now(),
    sleep: (ms) => delay(ms),
    random: () => Math.random(),
    get: pageReader(url, process.env.NOVUSITIOS_TOKEN),
    publisher: firestorePublisher(deps, by!),
    log: (line) => console.log(line),
  };
  const evidence = newEvidence(new Date().toISOString(), marksFor(Date.now()));
  await runCriterion6(ports, evidence, { signal: interruption.signal });

  // Un error del SDK puede nombrar el proyecto.
  if (evidence.motivoDeCorte !== null) evidence.motivoDeCorte = evidence.motivoDeCorte.replaceAll(project, "<proyecto>");
  describeEvidence(evidence, by!).forEach((line) => console.log(line));
  try {
    writeEvidence(file, evidence);
  } catch {
    console.error("No se pudo escribir --salida; la evidencia va a continuación.");
    console.log(JSON.stringify(evidence, null, 2));
    return EXIT_REJECTED;
  }
  return exitCodeOf(evidence);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    const { code, message } = describeError(error);
    console.error(message);
    process.exitCode = code;
  }
}
