// Documentos guardados en Firestore. Los esquemas son estrictos: un campo de más o de menos invalida el documento.
import { Timestamp } from "@google-cloud/firestore";
import { CustomerSchema, ORDER_REF_REGEX } from "@novusitios/comercio";
import { AltTextSchema, MediaRefSchema, parseSite, TENANT_ID_REGEX, type SchemaIssue } from "@novusitios/esquema";
import { z } from "zod";

export const ACTIONS = ["alta", "publicar", "revertir", "configurar", "cambiar-base"] as const;
export type Action = (typeof ACTIONS)[number];

export const HashSchema = z.string().regex(/^[0-9a-f]{64}$/, "Hash inválido");
const TenantIdSchema = z.string().regex(TENANT_ID_REGEX, "Identificador de comercio inválido");
const NumberSchema = z.number().int().min(1);

export const INVALID_IDENTITY = "Identificador de quien hace el cambio inválido: de 3 a 128 caracteres entre letras, cifras, «.», «_», «@» y «-»";

/** Quién crea o publica. Se guarda en la base: sin espacios ni texto libre. */
export const IdentitySchema = z.string().regex(/^[A-Za-z0-9._@-]{3,128}$/, INVALID_IDENTITY);

export const ContentDoc = z.strictObject({
  v: z.literal(1),
  tenantId: TenantIdSchema,
  /** JSON canónico como cadena: Firestore no admite arreglos dentro de arreglos. */
  json: z.string(),
  bytes: z.number().int().min(1),
  creadoPor: IdentitySchema,
  nota: z.string(),
});

export type ContentKind = "revisiones" | "catalogos" | "medios";

export function describeIssues(issues: SchemaIssue[]): string {
  return issues
    .slice(0, 20)
    .map((i) => `${i.path === "" ? "/" : i.path}: ${i.message}`)
    .join("; ");
}

/** Solo la forma del catálogo; cada registro lo valida `validateCatalog` al publicar. */
const CatalogShape = z.strictObject({ categories: z.array(z.unknown()), products: z.array(z.unknown()) });

const PixelsSchema = z.number().int().min(1);

/** Registro de medios de un comercio: de cada referencia, sus dimensiones y texto alternativo. */
export const MediaRegistry = z.record(MediaRefSchema, z.strictObject({ width: PixelsSchema, height: PixelsSchema, alt: AltTextSchema }));

/**
 * Tope de registros de un catálogo o de medios. Ningún registro válido ocupa menos de 70 bytes, así que un documento de
 * 900 000 bytes no puede traer más registros válidos que estos: se cuenta antes de validar uno por uno.
 */
export const MAX_CONTENT_RECORDS = 13_000;

/** Cuenta, sin validar, los registros de un catálogo o de un registro de medios. */
export function tooManyRecords(kind: ContentKind, value: unknown): boolean {
  if (kind === "revisiones" || value === null || typeof value !== "object") return false;
  if (kind === "medios") return Object.keys(value).length > MAX_CONTENT_RECORDS;
  const { categories, products } = value as { categories?: unknown; products?: unknown };
  const count = (list: unknown) => (Array.isArray(list) ? list.length : 0);
  return count(categories) + count(products) > MAX_CONTENT_RECORDS;
}

/** Motivo por el que un valor no es un registro de medios, o `null`. */
export function mediaProblem(value: unknown): string | null {
  const result = MediaRegistry.safeParse(value);
  if (result.success) return null;
  const issues = result.error.issues.slice(0, 20).map((issue) => `/${issue.path.join("/")}: ${issue.message}`);
  return `El registro de medios no cumple el esquema: ${issues.join("; ")}`;
}

/** Motivo por el que un valor no puede guardarse como contenido de ese tipo, o `null`. */
export function shapeProblem(kind: ContentKind, value: unknown): string | null {
  if (tooManyRecords(kind, value)) return `El contenido supera ${MAX_CONTENT_RECORDS} registros`;
  if (kind === "medios") return mediaProblem(value);
  if (kind === "catalogos") {
    return CatalogShape.safeParse(value).success ? null : "El catálogo debe ser un objeto con los arreglos «categories» y «products», sin otras claves";
  }
  const site = parseSite(value);
  return site.ok ? null : `El sitio no cumple el esquema: ${describeIssues(site.issues)}`;
}

/** Estado publicado de un comercio: base, configuración (JSON) y hashes del contenido. */
export const SnapshotDoc = z.strictObject({
  base: z.string(),
  config: z.string(),
  revision: HashSchema,
  catalogo: HashSchema,
  medios: HashSchema,
});

export const PointerDoc = SnapshotDoc.extend({
  v: z.literal(1),
  tenantId: TenantIdSchema,
  numero: NumberSchema,
  revisionAnterior: HashSchema.nullable(),
  anterior: SnapshotDoc.nullable(),
  actualizado: z.instanceof(Timestamp),
  por: IdentitySchema,
});

export const AuditDoc = z.strictObject({
  v: z.literal(1),
  tenantId: TenantIdSchema,
  numero: NumberSchema,
  accion: z.enum(ACTIONS),
  de: SnapshotDoc.nullable(),
  a: SnapshotDoc,
  por: IdentitySchema,
  motivo: z.string(),
  cuando: z.instanceof(Timestamp),
});

const CentsSchema = z.number().int().min(0);

/** Pedido de prueba guardado: el pedido y la fecha de su vencimiento. */
export const OrderDoc = z.strictObject({
  ref: z.string().regex(ORDER_REF_REGEX),
  tenantId: TenantIdSchema,
  status: z.enum(["pending_payment", "paid", "expired"]),
  createdAt: z.iso.datetime(),
  lines: z.array(z.strictObject({ slug: z.string(), name: z.string(), quantity: z.number().int().min(1), unitPriceCents: CentsSchema, subtotalCents: CentsSchema })),
  totalCents: CentsSchema,
  customer: CustomerSchema,
  accessTokenHash: HashSchema,
  payment: z.strictObject({
    transactionId: z.string(),
    amountCents: CentsSchema,
    expiresAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
    simulated: z.literal(true),
  }),
  expiraEn: z.instanceof(Timestamp),
});

export type ContentDoc = z.infer<typeof ContentDoc>;
export type SnapshotDoc = z.infer<typeof SnapshotDoc>;
export type PointerDoc = z.infer<typeof PointerDoc>;
export type AuditDoc = z.infer<typeof AuditDoc>;
