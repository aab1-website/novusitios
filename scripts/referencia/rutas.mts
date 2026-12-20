// Compara, por ruta, el estado HTTP, el título, la descripción y el comportamiento de la barra final entre el sitio de
// referencia y el sitio propio. Solo peticiones GET, sin formularios, con una pausa entre peticiones. La lista de rutas
// sale de `.referencia/rutas.json` y el resultado se escribe en `.referencia/rutas-resultado.json` (ambos fuera del
// repositorio).
//
// Variables de entorno: REFERENCIA_URL y NOVUSITIOS_URL (direcciones base; obligatorias) y REFERENCIA_TOKEN (opcional,
// solo se envía al sitio de referencia).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const ROUTES_FILE = path.join(root, ".referencia", "rutas.json");
const OUTPUT_FILE = path.join(root, ".referencia", "rutas-resultado.json");
const ROUTE = /^\/([a-z0-9-]+\/)*$/;
const PAUSE_MS = 600;

type Probe = { status: number; title: string | null; description: string | null; noSlashStatus: number | null; noSlashLocation: string | null };

function baseUrl(name: string): URL {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Defina ${name}`);
  return new URL(value);
}

function readRoutes(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(ROUTES_FILE, "utf8"));
  const lists = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const all = [...(Array.isArray(lists.contenido) ? lists.contenido : []), ...(Array.isArray(lists.sistema) ? lists.sistema : [])];
  if (!all.every((r): r is string => typeof r === "string" && ROUTE.test(r))) throw new Error("rutas.json: direcciones inválidas");
  return all;
}

/** Entidades HTML mínimas; `&amp;` va al final para no decodificar dos veces. */
function decode(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function firstMatch(html: string, pattern: RegExp): string | null {
  const found = pattern.exec(html);
  return found?.[1] === undefined ? null : decode(found[1]).trim();
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url: URL, token: string | undefined): Promise<Response> {
  const headers: Record<string, string> = token === undefined || token === "" ? {} : { Authorization: `Bearer ${token}` };
  return fetch(url, { method: "GET", redirect: "manual", headers });
}

async function probe(base: URL, route: string, token: string | undefined): Promise<Probe> {
  const res = await get(new URL(route, base), token);
  const html = res.status === 200 || res.status === 404 ? await res.text() : "";
  await pause(PAUSE_MS);
  let noSlashStatus: number | null = null;
  let noSlashLocation: string | null = null;
  if (route !== "/") {
    const other = await get(new URL(route.slice(0, -1), base), token);
    noSlashStatus = other.status;
    noSlashLocation = other.headers.get("location");
    await other.arrayBuffer();
    await pause(PAUSE_MS);
  }
  return {
    status: res.status,
    title: firstMatch(html, /<title[^>]*>([^<]*)<\/title>/i),
    description: firstMatch(html, /<meta\s+name="description"\s+content="([^"]*)"/i),
    noSlashStatus,
    noSlashLocation,
  };
}

async function main(): Promise<void> {
  const reference = baseUrl("REFERENCIA_URL");
  const own = baseUrl("NOVUSITIOS_URL");
  const token = process.env.REFERENCIA_TOKEN;
  const result: Record<string, { referencia: Probe; propio: Probe }> = {};
  for (const route of readRoutes()) {
    result[route] = { referencia: await probe(reference, route, token), propio: await probe(own, route, undefined) };
    const { referencia, propio } = result[route];
    console.log(`${route}  estado ${referencia.status}/${propio.status}  título ${referencia.title === propio.title ? "igual" : "distinto"}  descripción ${referencia.description === propio.description ? "igual" : "distinta"}`);
  }
  writeFileSync(OUTPUT_FILE, `${JSON.stringify(result, null, 1)}\n`);
  console.log("Resultado escrito en .referencia/rutas-resultado.json");
}

await main();
