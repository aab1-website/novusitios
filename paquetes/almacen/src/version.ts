// Versión publicada: SHA-256 de los hashes de configuración, sitio, catálogo y medios.
import { sha256Hex, snapshotVersion } from "@novusitios/esquema/hash";
import type { SnapshotDoc } from "./modelo.ts";

/** `config` se guarda ya como JSON canónico, así que su hash es el de la cadena. */
export function versionOf({ config, revision, catalogo, medios }: Omit<SnapshotDoc, "base">): string {
  return snapshotVersion({ config: sha256Hex(config), site: revision, catalog: catalogo, media: medios });
}
