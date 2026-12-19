import { normalizeUnicode, parseSite, type ParseResult } from "./parse.ts";
import { CURRENT_SCHEMA_VERSION } from "./site.ts";

export type Migration = {
  from: number;
  to: number;
  description: string;
  migrate(doc: Record<string, unknown>): Record<string, unknown>;
};

/** Migraciones registradas; vacía mientras la versión vigente sea la 1. */
export const SITE_MIGRATIONS: readonly Migration[] = Object.freeze<Migration[]>([]);

export type SchemaVersionErrorCode = "MISSING_VERSION" | "UNSUPPORTED_VERSION" | "MISSING_MIGRATION" | "BAD_MIGRATION_OUTPUT";

export class SchemaVersionError extends Error {
  readonly code: SchemaVersionErrorCode;

  constructor(code: SchemaVersionErrorCode, message: string) {
    super(message);
    this.name = "SchemaVersionError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Lleva `doc` a `targetVersion` aplicando las migraciones en cadena sobre una copia; nunca muta la entrada. */
export function migrateDocument(doc: unknown, migrations: readonly Migration[], targetVersion: number): Record<string, unknown> {
  if (!isRecord(doc) || typeof doc.schemaVersion !== "number" || !Number.isInteger(doc.schemaVersion)) {
    throw new SchemaVersionError("MISSING_VERSION", "El documento no declara un «schemaVersion» entero.");
  }
  let version = doc.schemaVersion;
  if (version > targetVersion) {
    throw new SchemaVersionError("UNSUPPORTED_VERSION", `La versión ${version} es posterior a la ${targetVersion}.`);
  }
  let current = structuredClone(doc);
  while (version < targetVersion) {
    const step = migrations.find((m) => m.from === version);
    // PLAN: un paso que sobrepasa el destino se trata como migración faltante (lectura más restrictiva).
    if (step === undefined || step.to > targetVersion) {
      throw new SchemaVersionError("MISSING_MIGRATION", `No hay migración desde la versión ${version}.`);
    }
    const output: unknown = step.migrate(current);
    if (step.to <= step.from || !isRecord(output) || output.schemaVersion !== step.to) {
      throw new SchemaVersionError("BAD_MIGRATION_OUTPUT", `La migración ${step.from} → ${step.to} no produjo la versión ${step.to}.`);
    }
    current = output;
    version = step.to;
  }
  return current;
}

/** Acepta un sitio de cualquier versión soportada: normaliza, migra a la vigente y valida. */
export function parseAnyVersion(input: unknown): ParseResult {
  try {
    return parseSite(migrateDocument(normalizeUnicode(input), SITE_MIGRATIONS, CURRENT_SCHEMA_VERSION));
  } catch (e) {
    if (e instanceof SchemaVersionError) return { ok: false, issues: [{ path: "/schemaVersion", message: e.message }] };
    if (e instanceof DOMException && e.name === "DataCloneError") {
      return { ok: false, issues: [{ path: "", message: "El documento contiene valores que no se pueden copiar (por ejemplo, funciones)." }] };
    }
    throw e;
  }
}
