// Genera `tests/criterio3/huellas.json` (criterio 3, DP4) a partir de un archivo local de términos del comercio de
// referencia. El archivo de términos NO se versiona: vive en `.referencia/` (ignorada por git). El JSON versionado
// contiene solo huellas SHA-256, nunca los términos.
//
// Uso (desde la raíz del repositorio):
//   node scripts/criterio3/huellas.mts            simulación: informa cuántas huellas son nuevas, sin escribir
//   node scripts/criterio3/huellas.mts --aplicar  escribe el JSON (une las huellas existentes con las nuevas)
//
// Formato del archivo de términos, una entrada por línea: `tipo<TAB>valor`. Las líneas vacías y las que empiezan por «#»
// se ignoran. Los tipos son los de `FINGERPRINT_KINDS`. En el tipo `file`, el valor es el nombre de un archivo dentro de
// `.referencia/archivos/` y se huella por sus bytes.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FINGERPRINT_KINDS, fingerprintOf, type Fingerprint, type FingerprintFile, type FingerprintKind } from "../../tests/criterio3/huellas.ts";

const root = path.resolve(import.meta.dirname, "../..");
// Rutas fijas: ninguna se arma con entrada del usuario, salvo el nombre de un archivo, que se valida abajo.
const TERMS_FILE = path.join(root, ".referencia", "terminos.txt");
const FILES_DIR = path.join(root, ".referencia", "archivos");
const OUTPUT_FILE = path.join(root, "tests", "criterio3", "huellas.json");
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function isKind(value: string): value is FingerprintKind {
  return (FINGERPRINT_KINDS as readonly string[]).includes(value);
}

function parseTerms(text: string): Fingerprint[] {
  const out: Fingerprint[] = [];
  text.split("\n").forEach((line, index) => {
    if (line.trim() === "" || line.startsWith("#")) return;
    const tab = line.indexOf("\t");
    const kind = tab === -1 ? "" : line.slice(0, tab);
    const value = tab === -1 ? "" : line.slice(tab + 1).trim();
    if (!isKind(kind) || value === "") throw new Error(`Línea ${index + 1} del archivo de términos: se espera «tipo<TAB>valor» con un tipo válido`);
    if (kind === "file") {
      if (!FILE_NAME.test(value)) throw new Error(`Línea ${index + 1}: nombre de archivo inválido`);
      out.push(fingerprintOf("file", new Uint8Array(readFileSync(path.join(FILES_DIR, value)))));
    } else {
      out.push(fingerprintOf(kind, value));
    }
  });
  return out;
}

function main(): void {
  const apply = process.argv.includes("--aplicar");
  const current = JSON.parse(readFileSync(OUTPUT_FILE, "utf8")) as FingerprintFile;
  const known = new Set(current.entries.map((e) => `${e.kind}:${e.hash}`));
  let termsText: string;
  try {
    termsText = readFileSync(TERMS_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("Falta `.referencia/terminos.txt` (términos del comercio de referencia, fuera del repositorio): créelo con líneas «tipo<TAB>valor»");
    }
    throw error;
  }
  const fromTerms = parseTerms(termsText);
  const fresh = fromTerms.filter((e) => !known.has(`${e.kind}:${e.hash}`));
  const unique = [...new Map(fresh.map((e) => [`${e.kind}:${e.hash}`, e])).values()];
  console.log(`Huellas actuales: ${current.entries.length}; términos leídos: ${fromTerms.length}; nuevas: ${unique.length}`);
  for (const kind of FINGERPRINT_KINDS) {
    const count = unique.filter((e) => e.kind === kind).length;
    if (count > 0) console.log(`  nuevas de tipo ${kind}: ${count}`);
  }
  if (unique.length === 0) {
    console.log("Nada que agregar: el archivo no se modifica.");
    return;
  }
  if (!apply) {
    console.log("Simulación: use --aplicar para escribir tests/criterio3/huellas.json.");
    return;
  }
  const entries = [...current.entries, ...unique].sort((a, b) => (a.kind === b.kind ? (a.hash < b.hash ? -1 : 1) : a.kind < b.kind ? -1 : 1));
  const next: FingerprintFile = { version: 1, algorithm: "sha256", entries };
  writeFileSync(OUTPUT_FILE, `${JSON.stringify(next, null, 1)}\n`);
  console.log(`Escrito: ${entries.length} huellas.`);
}

main();
