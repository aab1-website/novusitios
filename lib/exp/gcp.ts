/**
 * Acceso mínimo a Google Cloud por REST para el experimento del bloque 1.
 * Sin dependencias: token del servidor de metadatos y lectura de un documento de Firestore.
 */

const METADATOS = "http://metadata.google.internal/computeMetadata/v1";

let tokenCache: { valor: string; vence: number } | null = null;
let instanciaCache: string | null = null;

export const ID_PROCESO: string = ((globalThis as { __expProceso?: string }).__expProceso ??=
  crypto.randomUUID());

export async function obtenerToken(): Promise<string> {
  if (process.env.EXP_TOKEN) return process.env.EXP_TOKEN;
  if (tokenCache && Date.now() < tokenCache.vence) return tokenCache.valor;
  const res = await fetch(`${METADATOS}/instance/service-accounts/default/token`, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw new Error(`token: HTTP ${res.status}`);
  const cuerpo = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = {
    valor: cuerpo.access_token,
    vence: Date.now() + Math.max(0, cuerpo.expires_in - 60) * 1000,
  };
  return tokenCache.valor;
}

export async function leerPuntero(tenant: string): Promise<string | null> {
  // Solo para la prueba local; nunca se pasa a Cloud Run.
  if (process.env.EXP_PUNTERO_FIJO) return process.env.EXP_PUNTERO_FIJO;
  const proyecto = process.env.EXP_PROYECTO;
  const base = process.env.EXP_BASE_PUNTEROS;
  if (!proyecto || !base) throw new Error("faltan EXP_PROYECTO o EXP_BASE_PUNTEROS");
  const token = await obtenerToken();
  const url = `https://firestore.googleapis.com/v1/projects/${proyecto}/databases/${base}/documents/tenants/${tenant}/punteros/publicado`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, "x-goog-user-project": proyecto },
    signal: AbortSignal.timeout(2000),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`puntero: HTTP ${res.status}`);
  const doc = (await res.json()) as { fields?: { revision?: { stringValue?: string } } };
  return doc.fields?.revision?.stringValue ?? null;
}

export async function idInstancia(): Promise<string> {
  if (instanciaCache) return instanciaCache;
  try {
    const res = await fetch(`${METADATOS}/instance/id`, {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(300),
    });
    instanciaCache = res.ok ? (await res.text()).trim() : "local";
  } catch {
    instanciaCache = "local";
  }
  return instanciaCache;
}
