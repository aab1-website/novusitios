import { createHash } from "node:crypto";
import { canonicalJson } from "./canonical.ts";

// Se declara aquí como expresión local; pasará a primitives.ts con el esquema del sitio.
export const MEDIA_REF_PATTERN = /^med_[0-9a-f]{64}$/;

export type MediaRef = string;

/** SHA-256 en hexadecimal minúsculo del texto codificado en UTF-8. */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Identificador de contenido de un documento: SHA-256 de su JSON canónico. */
export function hashSite(site: unknown): string {
  return sha256Hex(canonicalJson(site));
}

/** Referencia de medio: `med_` más el SHA-256 hexadecimal de los bytes. */
export function mediaRefFromBytes(bytes: Uint8Array): MediaRef {
  return `med_${createHash("sha256").update(bytes).digest("hex")}`;
}
