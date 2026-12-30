// Documentos guardados en Firestore. Los esquemas son estrictos: un campo de más o de menos invalida el documento.
import { Timestamp } from "@google-cloud/firestore";
import { TENANT_ID_REGEX } from "@novusitios/esquema";
import { z } from "zod";

export const ACTIONS = ["alta", "publicar", "revertir", "configurar", "cambiar-base"] as const;
export type Action = (typeof ACTIONS)[number];

export const HashSchema = z.string().regex(/^[0-9a-f]{64}$/, "Hash inválido");
const TenantIdSchema = z.string().regex(TENANT_ID_REGEX, "Identificador de comercio inválido");
const NumberSchema = z.number().int().min(1);

export const ContentDoc = z.strictObject({
  v: z.literal(1),
  tenantId: TenantIdSchema,
  /** JSON canónico como cadena: Firestore no admite arreglos dentro de arreglos. */
  json: z.string(),
  bytes: z.number().int().min(1),
  creadoPor: z.string(),
  nota: z.string(),
});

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
  por: z.string().min(1),
});

export const AuditDoc = z.strictObject({
  v: z.literal(1),
  tenantId: TenantIdSchema,
  numero: NumberSchema,
  accion: z.enum(ACTIONS),
  de: SnapshotDoc.nullable(),
  a: SnapshotDoc,
  por: z.string().min(1),
  motivo: z.string(),
  cuando: z.instanceof(Timestamp),
});

export type ContentDoc = z.infer<typeof ContentDoc>;
export type SnapshotDoc = z.infer<typeof SnapshotDoc>;
export type PointerDoc = z.infer<typeof PointerDoc>;
export type AuditDoc = z.infer<typeof AuditDoc>;
