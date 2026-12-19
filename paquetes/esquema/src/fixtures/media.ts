import type { Image } from "../links.ts";
import type { MediaRef } from "../primitives.ts";

/** Referencia de medio ficticia: `med_` más `n` en hexadecimal, rellenado a 64 dígitos. */
export function fakeMediaRef(n: number): MediaRef {
  return `med_${n.toString(16).padStart(64, "0")}`;
}

/** Imagen ficticia con un texto alternativo opcional. */
export function fakeImage(n: number, alt?: string): Image {
  return alt === undefined ? { media: fakeMediaRef(n) } : { media: fakeMediaRef(n), alt };
}
