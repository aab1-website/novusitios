// Contenido de solo creación: el identificador de cada documento es el SHA-256 de su JSON canónico (con `null` admitido).
import type { Firestore } from "@google-cloud/firestore";
import { canonicalJson } from "@novusitios/esquema";
import { hashJson, sha256Hex } from "@novusitios/esquema/hash";
import { isContentDatabaseOf } from "./bases.ts";
import { ContentDoc, HashSchema, IdentitySchema, INVALID_IDENTITY, shapeProblem, type ContentKind } from "./modelo.ts";

/** Por debajo del límite de 1 MiB por documento de Firestore. */
export const MAX_CONTENT_BYTES = 900_000;

/** Código gRPC ALREADY_EXISTS. */
const ALREADY_EXISTS = 6;

/** El contenido de un comercio solo vive en su base; el formato del identificador impide, además, rutas con «/». */
function assertOwnDatabase(db: Firestore, tenantId: string): void {
  if (!isContentDatabaseOf(tenantId, db.databaseId)) throw new Error("La base no es de este comercio");
}

export async function createContent(
  db: Firestore,
  kind: ContentKind,
  { tenantId, value, createdBy, note }: { tenantId: string; value: unknown; createdBy: string; note: string },
): Promise<{ hash: string; created: boolean }> {
  assertOwnDatabase(db, tenantId);
  if (!IdentitySchema.safeParse(createdBy).success) throw new Error(INVALID_IDENTITY);
  // El catálogo lleva `null` como valor (`parentSlug`, `description`, `image`).
  const json = canonicalJson(value, { allowNull: true });
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > MAX_CONTENT_BYTES) throw new Error(`El contenido supera ${MAX_CONTENT_BYTES} bytes`);
  const problem = shapeProblem(kind, value);
  if (problem !== null) throw new Error(problem);
  const hash = hashJson(value);
  const document = ContentDoc.parse({ v: 1, tenantId, json, bytes, creadoPor: createdBy, nota: note });
  const ref = db.collection(kind).doc(hash);
  try {
    await ref.create(document);
    return { hash, created: true };
  } catch (error) {
    if ((error as { code?: unknown }).code !== ALREADY_EXISTS) throw error;
  }
  const existing = ContentDoc.safeParse((await ref.get()).data());
  if (!existing.success || existing.data.tenantId !== tenantId || existing.data.json !== json || existing.data.bytes !== bytes) {
    throw new Error(`Ya existe un documento distinto en ${kind}/${hash}`);
  }
  return { hash, created: false };
}

/** El documento pedido falta o no es lo que debe; el mensaje es apto para mostrarlo. */
export class ContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentError";
  }
}

/** Lee un documento y comprueba que sea del comercio y que su contenido corresponda al hash pedido. */
export async function readContent(db: Firestore, kind: ContentKind, tenantId: string, hash: string): Promise<unknown> {
  assertOwnDatabase(db, tenantId);
  if (!HashSchema.safeParse(hash).success) throw new ContentError("Hash inválido");
  const snapshot = await db.collection(kind).doc(hash).get();
  if (!snapshot.exists) throw new ContentError(`No existe ${kind}/${hash}`);
  const document = ContentDoc.safeParse(snapshot.data());
  if (!document.success) throw new ContentError(`El documento ${kind}/${hash} no cumple el modelo`);
  if (document.data.tenantId !== tenantId) throw new ContentError(`El documento ${kind}/${hash} es de otro comercio`);
  // Antes de calcular el hash o interpretar: lo escrito sin pasar por `createContent` puede ser enorme.
  if (Buffer.byteLength(document.data.json, "utf8") > MAX_CONTENT_BYTES) throw new ContentError(`El documento ${kind}/${hash} supera ${MAX_CONTENT_BYTES} bytes`);
  if (sha256Hex(document.data.json) !== hash) throw new ContentError(`El contenido de ${kind}/${hash} no corresponde a su hash`);
  return JSON.parse(document.data.json);
}
