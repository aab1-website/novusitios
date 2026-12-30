// Publicar es mover el puntero de un comercio, con su auditoría en el mismo lote atómico.
import { FieldValue, type Firestore, type Timestamp } from "@google-cloud/firestore";
import { validateCatalog } from "@novusitios/comercio";
import {
  canonicalJson,
  checkThemeContrast,
  parseSite,
  parseTenantConfig,
  TENANT_ID_REGEX,
  type ContrastPairId,
  type TenantConfig,
} from "@novusitios/esquema";
import { contentDatabaseId, isContentDatabaseOf } from "./bases.ts";
import { ContentError, readContent } from "./contenido.ts";
import { AUDIT_COLLECTION, POINTERS_COLLECTION, readPointers } from "./lectura.ts";
import { describeIssues, IdentitySchema, INVALID_IDENTITY, PointerDoc, shapeProblem, type Action, type ContentKind, type SnapshotDoc } from "./modelo.ts";
import { versionOf } from "./version.ts";

export type Deps = {
  publication: Firestore;
  /** Cliente de una base de contenido. */
  content: (databaseId: string) => Firestore;
  now?: () => Date;
};

export type Change = {
  action: Action;
  tenantId: string;
  base?: string;
  config?: TenantConfig;
  revision?: string;
  catalogo?: string;
  medios?: string;
  by: string;
  reason: string;
};

export type Plan = {
  tenantId: string;
  action: Action;
  numero: number;
  from: SnapshotDoc | null;
  to: SnapshotDoc;
  previousRevision: string | null;
  version: string;
  by: string;
  reason: string;
  /** Precondición del puntero; `null` en un alta. */
  lastUpdateTime: Timestamp | null;
};

/** El cambio no cumple una regla de publicación; el mensaje es apto para mostrarlo. */
export class RejectedChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RejectedChangeError";
  }
}

export const MIN_MILLIS_BETWEEN_CHANGES = 10_000;

const CHANGE_FIELDS = ["base", "config", "revision", "catalogo", "medios"] as const;
type ChangeField = (typeof CHANGE_FIELDS)[number];

/** Lo que cada acción puede mover; el resto queda como está. */
const ALLOWED_FIELDS: Record<Action, readonly ChangeField[]> = {
  alta: CHANGE_FIELDS,
  publicar: ["revision", "catalogo", "medios"],
  revertir: ["revision"],
  configurar: ["config"],
  "cambiar-base": ["base"],
};

function reject(message: string): never {
  throw new RejectedChangeError(message);
}

function toSnapshot({ base, config, revision, catalogo, medios }: SnapshotDoc): SnapshotDoc {
  return { base, config, revision, catalogo, medios };
}

function parseConfig(input: unknown, tenantId: string): TenantConfig {
  const result = parseTenantConfig(input);
  if (!result.ok) reject(`La configuración no cumple el esquema: ${describeIssues(result.issues)}`);
  if (result.config.tenantId !== tenantId) reject("La configuración declara otro comercio");
  return result.config;
}

/** Dominios de otro puntero. Si no se pueden leer, se rechaza: no se puede garantizar que estén libres. */
function domainsOf(data: unknown): string[] {
  try {
    const domains: unknown = JSON.parse((data as { config: string }).config).domains;
    if (Array.isArray(domains) && domains.every((domain) => typeof domain === "string")) return domains;
  } catch {
    // Se rechaza abajo.
  }
  return reject("No se pueden leer los dominios de otro comercio; corrija su puntero antes de publicar");
}

function nextSnapshot(change: Change, current: PointerDoc | null): SnapshotDoc {
  const { action, tenantId } = change;
  for (const field of CHANGE_FIELDS) {
    if (change[field] !== undefined && !ALLOWED_FIELDS[action].includes(field)) reject(`La acción «${action}» no admite «${field}»`);
  }
  if (current === null) {
    const { config, revision, catalogo, medios } = change;
    if (config === undefined || revision === undefined || catalogo === undefined || medios === undefined) {
      reject("El alta exige configuración, revisión, catálogo y medios");
    }
    return {
      base: change.base ?? contentDatabaseId(tenantId),
      config: canonicalJson(parseConfig(config, tenantId)),
      revision,
      catalogo,
      medios,
    };
  }
  if (action === "configurar" && change.config === undefined) reject("Falta la configuración");
  if (action === "cambiar-base" && change.base === undefined) reject("Falta la base");
  let revision = change.revision ?? current.revision;
  if (action === "revertir" && change.revision === undefined) {
    revision = current.revisionAnterior ?? reject("No hay una revisión anterior a la que revertir");
  }
  return {
    base: change.base ?? current.base,
    config: change.config === undefined ? current.config : canonicalJson(parseConfig(change.config, tenantId)),
    revision,
    catalogo: change.catalogo ?? current.catalogo,
    medios: change.medios ?? current.medios,
  };
}

/** Comprueba que el estado resultante se pueda publicar: contenido presente, íntegro y válido. */
async function validateSnapshot(deps: Deps, tenantId: string, snapshot: SnapshotDoc, config: TenantConfig): Promise<void> {
  const db = deps.content(snapshot.base);
  const read = async (kind: ContentKind, hash: string) => {
    try {
      return await readContent(db, kind, tenantId, hash);
    } catch (error) {
      // Un fallo del SDK (red, permisos) no es un rechazo del cambio: se relanza tal cual.
      if (!(error instanceof ContentError)) throw error;
      return reject(error.message);
    }
  };
  const [rawSite, rawCatalog, rawMedia] = await Promise.all([
    read("revisiones", snapshot.revision),
    read("catalogos", snapshot.catalogo),
    read("medios", snapshot.medios),
  ]);
  // Se comprueba también aquí: el contenido pudo escribirse sin pasar por `createContent`.
  const problem = shapeProblem("revisiones", rawSite) ?? shapeProblem("catalogos", rawCatalog) ?? shapeProblem("medios", rawMedia);
  if (problem !== null) reject(problem);
  const site = parseSite(rawSite);
  if (!site.ok) reject(`El sitio no cumple el esquema: ${describeIssues(site.issues)}`);
  const { discarded } = validateCatalog(rawCatalog);
  if (discarded.length > 0) reject(`El catálogo tiene ${discarded.length} registro(s) inválido(s)`);
  const contrast = checkThemeContrast(site.site.theme, config.acceptedContrastPairs as ContrastPairId[]).filter((issue) => !issue.accepted);
  if (contrast.length > 0) reject(`Contraste insuficiente y no aceptado: ${contrast.map((issue) => issue.pair).join(", ")}`);
}

/** Planes que emitió `planChange`, con su contenido al emitirlos. */
const issuedPlans = new WeakMap<Plan, string>();

function isValidReason(reason: string): boolean {
  return reason.length >= 5 && reason.length <= 200 && reason === reason.trim();
}

/** Repite, justo antes de escribir, las comprobaciones de las que depende dónde y a nombre de quién se escribe. */
function assertWritable(plan: Plan): void {
  const issued = issuedPlans.get(plan);
  if (issued === undefined) reject("Solo se aplican los planes que emite planChange");
  const { tenantId, numero, from, to, by, reason, lastUpdateTime } = plan;
  if (!TENANT_ID_REGEX.test(tenantId)) reject("Identificador de comercio inválido");
  if (!isContentDatabaseOf(tenantId, to.base)) reject("La base indicada no es de este comercio");
  const first = from === null;
  if (!Number.isSafeInteger(numero) || numero < 1 || (numero === 1) !== first || (lastUpdateTime === null) !== first) {
    reject("El número del plan no es válido");
  }
  if (!IdentitySchema.safeParse(by).success) reject(INVALID_IDENTITY);
  if (!isValidReason(reason)) reject("El motivo debe tener de 5 a 200 caracteres");
  if (JSON.stringify(plan) !== issued) reject("El plan se modificó después de emitirse");
}

/** Calcula el cambio y comprueba sus reglas. Solo lee. */
export async function planChange(deps: Deps, change: Change): Promise<Plan> {
  const { action, tenantId } = change;
  if (!TENANT_ID_REGEX.test(tenantId)) reject("Identificador de comercio inválido");
  const reason = change.reason.trim();
  if (!isValidReason(reason)) reject("El motivo debe tener de 5 a 200 caracteres");
  if (!IdentitySchema.safeParse(change.by).success) reject(INVALID_IDENTITY);

  const stored = await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get();
  if (action === "alta" && stored.exists) reject("El comercio ya existe");
  if (action !== "alta" && !stored.exists) reject("El comercio no existe");
  let current: PointerDoc | null = null;
  if (stored.exists) {
    const parsed = PointerDoc.safeParse(stored.data());
    if (!parsed.success || parsed.data.tenantId !== tenantId) reject("El puntero vigente no cumple el modelo");
    current = parsed.data;
    const now = (deps.now ?? (() => new Date()))();
    if (now.getTime() - current.actualizado.toMillis() < MIN_MILLIS_BETWEEN_CHANGES) {
      reject("Espere 10 segundos desde el último movimiento de este comercio");
    }
  }

  const to = nextSnapshot(change, current);
  if (!isContentDatabaseOf(tenantId, to.base)) reject("La base indicada no es de este comercio");
  const version = versionOf(to);
  // Cambiar de base no altera el contenido ni, por lo tanto, la versión: lo que debe cambiar es la base.
  if (action === "cambiar-base") {
    if (to.base === current?.base) reject("La base indicada ya es la vigente");
  } else if (current !== null && version === versionOf(current)) {
    reject("No hay cambios respecto de la versión vigente");
  }

  const config = parseConfig(JSON.parse(to.config), tenantId);
  const others = (await readPointers(deps.publication)).filter((pointer) => pointer.id !== tenantId);
  const taken = new Set(others.flatMap((pointer) => domainsOf(pointer.data)));
  const repeated = config.domains.find((domain) => taken.has(domain));
  if (repeated !== undefined) reject(`El dominio ${repeated} pertenece a otro comercio`);

  await validateSnapshot(deps, tenantId, to, config);

  const plan: Plan = {
    tenantId,
    action,
    numero: (current?.numero ?? 0) + 1,
    from: current === null ? null : toSnapshot(current),
    to,
    previousRevision:
      current === null ? null : current.revision === to.revision ? current.revisionAnterior : current.revision,
    version,
    by: change.by,
    reason,
    lastUpdateTime: stored.updateTime ?? null,
  };
  issuedPlans.set(plan, JSON.stringify(plan));
  return plan;
}

/** Escribe auditoría y puntero en un lote atómico: si algo cambió desde el plan, no se escribe ninguno. */
export async function applyChange(deps: Pick<Deps, "publication">, plan: Plan): Promise<{ numero: number; version: string }> {
  assertWritable(plan);
  const { publication } = deps;
  const { tenantId, numero, from, to, by } = plan;
  const batch = publication.batch();
  batch.create(publication.collection(AUDIT_COLLECTION).doc(`${tenantId}--${numero}`), {
    v: 1,
    tenantId,
    numero,
    accion: plan.action,
    de: from,
    a: to,
    por: by,
    motivo: plan.reason,
    cuando: FieldValue.serverTimestamp(),
  });
  const pointer = publication.collection(POINTERS_COLLECTION).doc(tenantId);
  const data = {
    v: 1,
    tenantId,
    numero,
    ...to,
    revisionAnterior: plan.previousRevision,
    anterior: from,
    actualizado: FieldValue.serverTimestamp(),
    por: by,
  };
  if (plan.lastUpdateTime === null) batch.create(pointer, data);
  else batch.update(pointer, data, { lastUpdateTime: plan.lastUpdateTime });
  await batch.commit();
  return { numero, version: plan.version };
}
