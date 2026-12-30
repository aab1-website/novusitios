// Contenido de solo creación: el identificador de cada documento es el SHA-256 de su JSON serializado.
import type { Firestore } from "@google-cloud/firestore";
import { sha256Hex } from "@novusitios/esquema/hash";
import { ContentDoc, HashSchema } from "./modelo.ts";
import { serializeContent } from "./serializado.ts";

export type ContentKind = "revisiones" | "catalogos" | "medios";

/** Por debajo del límite de 1 MiB por documento de Firestore. */
export const MAX_CONTENT_BYTES = 900_000;

/** Código gRPC ALREADY_EXISTS. */
const ALREADY_EXISTS = 6;

export async function createContent(
  db: Firestore,
  kind: ContentKind,
  { tenantId, value, createdBy, note }: { tenantId: string; value: unknown; createdBy: string; note: string },
): Promise<{ hash: string; created: boolean }> {
  const json = serializeContent(value);
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > MAX_CONTENT_BYTES) throw new Error(`El contenido supera ${MAX_CONTENT_BYTES} bytes`);
  const hash = sha256Hex(json);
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

/** Lee un documento y comprueba que sea del comercio y que su contenido corresponda al hash pedido. */
export async function readContent(db: Firestore, kind: ContentKind, tenantId: string, hash: string): Promise<unknown> {
  if (!HashSchema.safeParse(hash).success) throw new Error("Hash inválido");
  const snapshot = await db.collection(kind).doc(hash).get();
  if (!snapshot.exists) throw new Error(`No existe ${kind}/${hash}`);
  const document = ContentDoc.safeParse(snapshot.data());
  if (!document.success) throw new Error(`El documento ${kind}/${hash} no cumple el modelo`);
  if (document.data.tenantId !== tenantId) throw new Error(`El documento ${kind}/${hash} es de otro comercio`);
  if (sha256Hex(document.data.json) !== hash) throw new Error(`El contenido de ${kind}/${hash} no corresponde a su hash`);
  return JSON.parse(document.data.json);
}
