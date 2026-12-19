import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import huellas from "./criterio3/huellas.json";
import { FINGERPRINT_KINDS, candidateHashes, fingerprintOf, sha256Hex, type FingerprintFile, type FingerprintKind } from "./criterio3/huellas.ts";

// Criterio 3 del bloque 3: ningún dato del comercio de referencia queda en el repositorio (que es público).
// Solo se guardan huellas SHA-256 (DP4); aquí no se escribe ningún dato del comercio.

const root = path.resolve(import.meta.dirname, "..");
const file = huellas as FingerprintFile;

/** Archivos que no se exploran: el bloqueo de dependencias (hashes de integridad) y las propias huellas. */
const SKIPPED = new Set(["pnpm-lock.yaml", "tests/criterio3/huellas.json"]);

/**
 * PLAN: excepciones por archivo y tipo, no por archivo completo. Estos dos archivos nombran al proyecto de origen de las
 * piezas (requisito de CLAUDE.md) o comprueban que el estado no lo nombra; solo se tolera el tipo «name».
 * - `docs/ORIGEN-DE-PIEZAS.md`: el documento de origen de piezas nombra el proyecto de origen por regla del repositorio.
 * - `tests/estado.test.ts`: es una prueba anterior que afirma la ausencia del nombre, por lo que lo contiene.
 */
const ALLOWED: Readonly<Record<string, readonly FingerprintKind[]>> = Object.freeze({
  "docs/ORIGEN-DE-PIEZAS.md": Object.freeze(["name"] as FingerprintKind[]),
  "tests/estado.test.ts": Object.freeze(["name"] as FingerprintKind[]),
});

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".svg", ".bmp", ".tif", ".tiff"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function trackedFiles(): string[] {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n");
  return listed.filter((f) => f !== "" && !SKIPPED.has(f) && existsSync(path.join(root, f)));
}

function isBinary(bytes: Buffer): boolean {
  return bytes.subarray(0, 8000).includes(0);
}

/** Tipos de huella que `bytes` (con su nombre) tiene, sin repetir. */
function kindsFound(index: Map<string, Set<FingerprintKind>>, name: string, bytes: Buffer): Set<FingerprintKind> {
  const found = new Set<FingerprintKind>();
  const add = (hash: string): void => {
    for (const kind of index.get(hash) ?? []) found.add(kind);
  };
  add(sha256Hex(bytes));
  if (!isBinary(bytes)) {
    for (const hash of candidateHashes(bytes.toString("utf8"))) add(hash);
  }
  // El nombre del archivo también cuenta (por ejemplo, un archivo con el nombre del comercio).
  for (const hash of candidateHashes(path.basename(name))) add(hash);
  return found;
}

function indexOf(entries: FingerprintFile["entries"]): Map<string, Set<FingerprintKind>> {
  const index = new Map<string, Set<FingerprintKind>>();
  for (const { kind, hash } of entries) {
    const kinds = index.get(hash) ?? new Set<FingerprintKind>();
    kinds.add(kind);
    index.set(hash, kinds);
  }
  return index;
}

describe("criterio 3: ningún dato del comercio de referencia en el repositorio", () => {
  it("las huellas son válidas y suficientes", () => {
    expect(file.version).toBe(1);
    expect(file.algorithm).toBe("sha256");
    expect(file.entries.length).toBeGreaterThanOrEqual(8);
    for (const e of file.entries) {
      expect(FINGERPRINT_KINDS).toContain(e.kind);
      expect(e.hash).toMatch(/^[0-9a-f]{64}$/);
    }
    // Hay huellas de cada tipo de dato de texto: si falta una, la prueba perdió cobertura.
    for (const kind of ["name", "domain", "phone", "email", "address", "color"] as const) {
      expect(file.entries.some((e) => e.kind === kind)).toBe(true);
    }
  });

  it("autoprueba: detecta un término falso como palabra, grupo de palabras, teléfono, color y archivo", () => {
    const fake = indexOf([
      fingerprintOf("name", "Zorgblat"),
      fingerprintOf("address", "Av. Inventada 123 Zona Demo"),
      fingerprintOf("phone", "+591 7 000 0001"),
      fingerprintOf("color", "#abcdef"),
      fingerprintOf("file", "contenido-falso"),
    ]);
    const detect = (text: string): string[] => [...kindsFound(fake, "x.txt", Buffer.from(text))].sort();
    expect(detect("Hola, ZORGBLAT.")).toEqual(["name"]);
    expect(detect("vive en av. inventada 123, zona demo, cerca")).toEqual(["address"]);
    expect(detect("llame al 70 00 00 01 hoy")).toEqual([]);
    expect(detect("tel +591 70-00-0001")).toEqual(["phone"]);
    expect(detect("tel 5917000 0001")).toEqual(["phone"]);
    expect(detect("color: #ABCDEF;")).toEqual(["color"]);
    expect(detect("sin nada del comercio")).toEqual([]);
    expect(detect("contenido-falso")).toEqual(["file"]);
    expect(kindsFound(fake, "zorgblat.png", Buffer.from([0, 1, 2]))).toContain("name");
  });

  it("ningún archivo del repositorio contiene una huella", () => {
    const index = indexOf(file.entries);
    const hits: string[] = [];
    for (const name of trackedFiles()) {
      const full = path.join(root, name);
      // Se lee una sola vez y se mide el buffer (evita consultar el tamaño y leer después).
      const bytes = readFileSync(full);
      if (bytes.length > MAX_FILE_BYTES) continue;
      const allowed = ALLOWED[name] ?? [];
      const kinds = [...kindsFound(index, name, bytes)].filter((k) => !allowed.includes(k));
      if (kinds.length > 0) hits.push(`${name}: ${kinds.join(", ")}`);
    }
    expect(hits).toEqual([]);
    // Recorre todos los archivos y huella cada grupo de palabras: con la cobertura activa tarda más.
  }, 60_000);

  it("public/ solo contiene .gitkeep y ningún archivo de imagen coincide con una huella de archivo", () => {
    const files = trackedFiles();
    expect(files.filter((f) => f.startsWith("public/"))).toEqual(["public/.gitkeep"]);
    const fileHashes = new Set(file.entries.filter((e) => e.kind === "file").map((e) => e.hash));
    for (const name of files) {
      if (!IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())) continue;
      expect(fileHashes.has(sha256Hex(readFileSync(path.join(root, name)))), name).toBe(false);
    }
  });
});
