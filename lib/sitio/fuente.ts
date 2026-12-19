import "server-only";
import { readFile } from "node:fs/promises";
import { parseSite, type Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { demoCatalogA, demoCatalogB } from "@novusitios/render/fixtures";
import { emptyCatalog, nullMediaResolver, type CatalogReader, type MediaResolver, type RenderEnv } from "@novusitios/render";
import { connection } from "next/server";
import { cache } from "react";

export type CurrentSite = { site: Site; catalog: CatalogReader; media: MediaResolver; env: RenderEnv };

/** Ambiente declarado por el despliegue; un valor ausente o desconocido es un error, no un valor por omisión. */
function readEnv(): RenderEnv {
  const value = process.env.APP_ENV;
  if (value === "local" || value === "staging" || value === "production") return value;
  throw new Error("APP_ENV debe ser local, staging o production");
}

async function readSiteFile(path: string): Promise<Site> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch {
    // Sin detalle del sistema: el mensaje de JSON.parse puede citar un fragmento del contenido.
    throw new Error("NOVUSITIOS_SITE_FILE no se pudo leer como JSON");
  }
  const result = parseSite(raw);
  if (!result.ok) {
    const issues = result.issues
      .slice(0, 20)
      .map((i) => `${i.path === "" ? "/" : i.path}: ${i.message}`)
      .join("; ");
    throw new Error(`NOVUSITIOS_SITE_FILE no cumple el esquema: ${issues}`);
  }
  return result.site;
}

async function resolveCurrentSite(): Promise<CurrentSite> {
  // El ambiente se lee en cada solicitud, no al compilar (guía de Next: self-hosting).
  await connection();
  const env = readEnv();
  if (env === "production") throw new Error("Los datos de prueba no se sirven en producción");
  const file = process.env.NOVUSITIOS_SITE_FILE;
  // El archivo de sitio solo se admite en local; en staging se ignora.
  if (env === "local" && file !== undefined && file !== "") {
    return { site: await readSiteFile(file), catalog: emptyCatalog, media: nullMediaResolver, env };
  }
  const demo = process.env.NOVUSITIOS_DEMO_SITE || "demo-a";
  if (demo !== "demo-a" && demo !== "demo-b") throw new Error("NOVUSITIOS_DEMO_SITE debe ser demo-a o demo-b");
  const isA = demo === "demo-a";
  return { site: isA ? demoSiteA : demoSiteB, catalog: isA ? demoCatalogA : demoCatalogB, media: nullMediaResolver, env };
}

/**
 * Fuente de datos del bloque 3: dato de prueba por variable de entorno (o un archivo en local).
 * El bloque 4 reemplaza solo este archivo por el contexto del comercio y Firestore.
 */
export const obtenerSitioActual: () => Promise<CurrentSite> = cache(resolveCurrentSite);
