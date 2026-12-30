import { createHash } from "node:crypto";
import { canonicalJson } from "./canonical.ts";
import type { MediaRef } from "./primitives.ts";
import type { Site } from "./site.ts";

/** SHA-256 en hexadecimal minúsculo del texto codificado en UTF-8. */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** SHA-256 del JSON canónico de un valor; `null` es un valor admitido. */
export function hashJson(value: unknown): string {
  return sha256Hex(canonicalJson(value, { allowNull: true }));
}

/** Las cuatro partes de lo publicado por un comercio; cada valor es un SHA-256 en hexadecimal. */
export type SnapshotParts = { config: string; site: string; catalog: string; media: string };

/** Versión publicada: cambia si cambia cualquiera de sus partes. */
export function snapshotVersion(parts: SnapshotParts): string {
  return hashJson({ v: 1, ...parts });
}

/** Identificador de contenido de un documento: SHA-256 de su JSON canónico. */
export function hashSite(site: Site): string {
  return sha256Hex(canonicalJson(site));
}

/** Referencia de medio: `med_` más el SHA-256 hexadecimal de los bytes. */
export function mediaRefFromBytes(bytes: Uint8Array): MediaRef {
  return `med_${createHash("sha256").update(bytes).digest("hex")}`;
}
