import { readFile } from "node:fs/promises";
import { parseSite, type Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { demoCommerceA, demoCommerceB, demoCommerceC } from "@novusitios/comercio/fixtures";
import type { RenderEnv } from "@novusitios/render";
import { REFERENCE_TENANT_ID, type TenantRecord } from "./almacen-memoria";
import { secretName } from "./secretos";

// Único archivo de producción que importa datos de ejemplo. Todo es ficticio.

function record(tenantId: string, site: Site, catalog: unknown, apiKey: string): TenantRecord {
  const domain = `${tenantId}.example`;
  return {
    config: {
      tenantId,
      domains: [domain],
      canonicalOrigin: `https://${domain}`,
      commerce: { provider: "simulated", leads: true },
      acceptedContrastPairs: [],
    },
    site,
    commerce: { catalog, expectedApiKey: apiKey },
    secrets: { [secretName(tenantId, "commerce-api-key")]: apiKey },
  };
}

/** Lee un archivo JSON local. Sin detalle del sistema: el mensaje de `JSON.parse` puede citar un fragmento del contenido. */
async function readJson(path: string, variable: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new Error(`${variable} no se pudo leer como JSON`);
  }
}

async function readSiteFile(path: string): Promise<Site> {
  const result = parseSite(await readJson(path, "NOVUSITIOS_SITE_FILE"));
  if (!result.ok) {
    const issues = result.issues
      .slice(0, 20)
      .map((i) => `${i.path === "" ? "/" : i.path}: ${i.message}`)
      .join("; ");
    throw new Error(`NOVUSITIOS_SITE_FILE no cumple el esquema: ${issues}`);
  }
  return result.site;
}

/** Catálogo local opcional: sin variable o sin archivo, el catálogo queda vacío. */
async function readCatalogFile(path: string | undefined): Promise<unknown> {
  const empty = { categories: [], products: [] };
  if (path === undefined || path === "") return empty;
  try {
    await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty;
  }
  return readJson(path, "NOVUSITIOS_CATALOG_FILE");
}

/**
 * Comercios de prueba. El archivo de sitio solo se admite en local; en los demás ambientes se ignora. Falla cerrado si el
 * argumento o el ambiente del proceso son producción.
 */
export async function testRecords(env: RenderEnv): Promise<TenantRecord[]> {
  if (env === "production" || process.env.APP_ENV === "production") throw new Error("Los datos de prueba no se sirven en producción");
  const records = [
    record("demo-a", demoSiteA, demoCommerceA, "valor-ficticio-a"),
    record("demo-b", demoSiteB, demoCommerceB, "valor-ficticio-b"),
    // El mismo sitio que A con otro dominio, otro catálogo y otro secreto.
    record("demo-c", demoSiteA, demoCommerceC, "valor-ficticio-c"),
  ];
  const file = process.env.NOVUSITIOS_SITE_FILE;
  if (env === "local" && file !== undefined && file !== "") {
    const catalog = await readCatalogFile(process.env.NOVUSITIOS_CATALOG_FILE);
    records.push(record(REFERENCE_TENANT_ID, await readSiteFile(file), catalog, "valor-ficticio-referencia"));
  }
  return records;
}
