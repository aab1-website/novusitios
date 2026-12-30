import { AltTextSchema, MediaRefSchema, parseSite, parseTenantConfig, type MediaRef, type SchemaIssue, type TenantConfig } from "@novusitios/esquema";
import { hashJson, hashSite, snapshotVersion } from "@novusitios/esquema/hash";
import { validateCatalog } from "@novusitios/comercio";
import type { RenderEnv } from "@novusitios/render";
import type { CommerceData, MediaEntry, StoredSite, TenantStore } from "./almacen";
import { belongsTo } from "./filtro";
import { SECRET_NAMES, secretName } from "./secretos";

/**
 * Comercio propio de la plataforma para comparar en local. Su identificador está reservado en el esquema (ningún comercio
 * puede llamarse así), por lo que el almacén valida el resto de su configuración con un identificador provisional. La
 * excepción vale solo para este identificador exacto y nunca en producción; los demás reservados siguen prohibidos.
 */
export const REFERENCE_TENANT_ID = "referencia";
const PLACEHOLDER_ID = "comercio-plataforma";

export type TenantRecord = {
  config: TenantConfig;
  site: unknown;
  /** Catálogo crudo y la clave que el comercio espera recibir. */
  commerce: { catalog: unknown; expectedApiKey: string };
  media?: ReadonlyMap<MediaRef, MediaEntry>;
  /** Secretos por nombre completo. */
  secrets: Readonly<Record<string, string>>;
};

type Entry = { config: TenantConfig; site: StoredSite; commerce: CommerceData; media: ReadonlyMap<MediaRef, MediaEntry>; version: string };

function describeIssues(issues: SchemaIssue[]): string {
  return issues
    .slice(0, 20)
    .map((i) => `${i.path === "" ? "/" : i.path}: ${i.message}`)
    .join("; ");
}

/** Entero positivo y seguro: las únicas medidas que admite el JSON canónico y que tienen sentido. */
const isSize = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/**
 * Valida cada medio por separado: uno inválido se descarta, sin tumbar el almacén. Entra solo lo que declara `MediaEntry`.
 */
function validateMedia(raw: ReadonlyMap<MediaRef, MediaEntry> = new Map()): { media: Map<MediaRef, MediaEntry>; discarded: number } {
  const media = new Map<MediaRef, MediaEntry>();
  for (const [ref, entry] of raw) {
    const alt = AltTextSchema.safeParse(entry?.alt);
    if (MediaRefSchema.safeParse(ref).success && alt.success && alt.data.isWellFormed() && isSize(entry.width) && isSize(entry.height)) {
      media.set(ref, { width: entry.width, height: entry.height, alt: alt.data });
    }
  }
  return { media, discarded: raw.size - media.size };
}

function toEntry(record: TenantRecord, env: RenderEnv): Entry {
  const reference = env !== "production" && record.config.tenantId === REFERENCE_TENANT_ID;
  const config = parseTenantConfig(reference ? { ...record.config, tenantId: PLACEHOLDER_ID } : record.config);
  if (!config.ok) throw new Error(`La configuración de un comercio no cumple el esquema: ${describeIssues(config.issues)}`);
  const tenantId = reference ? REFERENCE_TENANT_ID : config.config.tenantId;
  const site = parseSite(record.site);
  if (!site.ok) throw new Error(`El sitio del comercio ${tenantId} no cumple el esquema: ${describeIssues(site.issues)}`);
  const { catalog, discarded } = validateCatalog(record.commerce.catalog);
  if (discarded.length > 0) {
    // Solo la cantidad: los registros pueden traer datos del comercio.
    console.warn(JSON.stringify({ severity: "WARNING", message: "Registros de catálogo descartados", tenantId, count: discarded.length }));
  }
  const ownConfig = { ...config.config, tenantId };
  const siteHash = hashSite(site.site);
  const { media, discarded: discardedMedia } = validateMedia(record.media);
  if (discardedMedia > 0) console.warn(JSON.stringify({ severity: "WARNING", message: "Medios descartados", tenantId, count: discardedMedia }));
  return {
    config: ownConfig,
    site: { site: site.site, hash: siteHash },
    commerce: { catalog, expectedApiKey: record.commerce.expectedApiKey },
    media,
    // El catálogo entra ya validado: un registro descartado no cuenta ni impide calcularla. Los secretos nunca entran: la
    // versión viaja en la ruta interna.
    version: snapshotVersion({ config: hashJson(ownConfig), site: siteHash, catalog: hashJson(catalog), media: hashJson(Object.fromEntries(media)) }),
  };
}

/** Un comercio ya validado, para armar almacenes sin volver a validarlo. */
export type ValidatedRecord = { entry: Entry; secrets: Readonly<Record<string, string>> };

/** Valida un registro por sí solo: lanza si no cumple el esquema o si declara un secreto que no es suyo. */
export function validateRecord(record: TenantRecord, env: RenderEnv = "production"): ValidatedRecord {
  const entry = toEntry(record, env);
  const { tenantId } = entry.config;
  const admitted = new Set(SECRET_NAMES.map((name) => secretName(tenantId, name)));
  if (Object.keys(record.secrets).some((fullName) => !admitted.has(fullName))) {
    throw new Error(`El comercio ${tenantId} declara un secreto que no le corresponde`);
  }
  return { entry, secrets: record.secrets };
}

/** Almacén de comercios ya validados. Falla si dos comparten identificador, dominio o nombre de secreto. */
export function composeStore(validated: readonly ValidatedRecord[]): TenantStore {
  const entries = validated.map((record) => record.entry);
  const ids = new Set<string>();
  const domains = new Set<string>();
  for (const { config } of entries) {
    if (ids.has(config.tenantId)) throw new Error(`Identificador de comercio repetido: ${config.tenantId}`);
    ids.add(config.tenantId);
    for (const domain of config.domains) {
      if (domains.has(domain)) throw new Error(`El dominio ${domain} está en dos comercios`);
      domains.add(domain);
    }
  }
  const secrets = new Map<string, string>();
  for (const record of validated) {
    for (const [fullName, value] of Object.entries(record.secrets)) {
      if (secrets.has(fullName)) throw new Error("Nombre de secreto repetido entre comercios");
      secrets.set(fullName, value);
    }
  }
  const find = (id: string) => entries.find((entry) => belongsTo(entry, id)) ?? null;
  const store: TenantStore = Object.freeze({
    byId: (id: string) => find(id)?.config ?? null,
    byDomain: (host: string) => entries.find((entry) => entry.config.domains.includes(host))?.config ?? null,
    site: (id: string) => find(id)?.site ?? null,
    commerceData: (id: string) => find(id)?.commerce ?? null,
    media: (id: string) => find(id)?.media ?? new Map<MediaRef, MediaEntry>(),
    secret: (fullName: string) => secrets.get(fullName) ?? null,
    version: (id: string) => find(id)?.version ?? null,
    at: (id: string, version: string) => (find(id)?.version === version ? store : null),
  });
  return store;
}

/**
 * Almacén en memoria. Falla al crearse si dos comercios comparten identificador o dominio, o si un registro declara un
 * secreto que no es suyo. Sin ambiente explícito se asume producción, el caso más estricto.
 */
export function createMemoryStore(records: TenantRecord[], env: RenderEnv = "production"): TenantStore {
  return composeStore(records.map((record) => validateRecord(record, env)));
}
