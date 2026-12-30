// Versión publicada: SHA-256 de los hashes de configuración, sitio, catálogo y medios.
// Repite la fórmula de `snapshotVersion` del plan (PR A, `@novusitios/esquema/hash`); al integrar ambos, se importa de allí.
import { canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";
import type { SnapshotDoc } from "./modelo.ts";

/** `config` se guarda ya como JSON canónico, así que su hash es el de la cadena. */
export function versionOf({ config, revision, catalogo, medios }: Omit<SnapshotDoc, "base">): string {
  return sha256Hex(canonicalJson({ v: 1, config: sha256Hex(config), site: revision, catalog: catalogo, media: medios }));
}
