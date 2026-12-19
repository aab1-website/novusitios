// Cliente REST mínimo de Firestore para el experimento del bloque 1.
// Cada llamada devuelve { http, estado }. Nunca registra el token.

const PROYECTO = process.env.EXP_PROYECTO ?? "novusitios-staging";
const RAIZ = "https://firestore.googleapis.com/v1";

export const CODIGOS = { 0: "OK", 5: "NO_ENCONTRADO", 6: "YA_EXISTE", 7: "DENEGADO", 9: "PRECONDICION" };

function cabeceras(token) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "x-goog-user-project": PROYECTO,
  };
}

export function rutaBase(base) {
  return `projects/${PROYECTO}/databases/${base}`;
}

export function nombreDoc(base, col, id) {
  return `${rutaBase(base)}/documents/${col}/${id}`;
}

function aCampos(obj) {
  const campos = {};
  for (const [k, v] of Object.entries(obj)) {
    campos[k] = typeof v === "number" ? { integerValue: String(v) } : { stringValue: String(v) };
  }
  return campos;
}

function estadoDeHttp(http) {
  if (http >= 200 && http < 300) return "OK";
  if (http === 403) return "DENEGADO";
  if (http === 404) return "NO_ENCONTRADO";
  if (http === 409) return "YA_EXISTE";
  return `HTTP_${http}`;
}

async function enviar(metodo, url, token, cuerpo) {
  const res = await fetch(url, {
    method: metodo,
    headers: cabeceras(token),
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(15000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { http: res.status, json };
}

export async function commit(base, writes, token) {
  const { http, json } = await enviar("POST", `${RAIZ}/${rutaBase(base)}/documents:commit`, token, { writes });
  const detalle = json?.error?.status ?? null;
  const estado = detalle === "ALREADY_EXISTS" ? "YA_EXISTE" : detalle === "PERMISSION_DENIED" ? "DENEGADO" : estadoDeHttp(http);
  return { http, estado };
}

export async function batchWrite(base, writes, token) {
  const { http, json } = await enviar("POST", `${RAIZ}/${rutaBase(base)}/documents:batchWrite`, token, { writes });
  if (http !== 200) return { http, estado: estadoDeHttp(http) };
  const codigo = json?.status?.[0]?.code ?? 0;
  return { http, estado: CODIGOS[codigo] ?? `CODIGO_${codigo}`, codigo };
}

// Escritura de documento completo; precondicion: "no-existe" | "existe" | undefined
export function escrituraDoc(base, col, id, campos, precondicion) {
  const w = { update: { name: nombreDoc(base, col, id), fields: aCampos(campos) } };
  if (precondicion === "no-existe") w.currentDocument = { exists: false };
  if (precondicion === "existe") w.currentDocument = { exists: true };
  return w;
}

export function escrituraMascara(base, col, id, campos) {
  return {
    update: { name: nombreDoc(base, col, id), fields: aCampos(campos) },
    updateMask: { fieldPaths: Object.keys(campos) },
  };
}

export function escrituraBorrado(base, col, id) {
  return { delete: nombreDoc(base, col, id) };
}

export function escrituraIncremento(base, col, id, campo) {
  return {
    transform: {
      document: nombreDoc(base, col, id),
      fieldTransforms: [{ fieldPath: campo, increment: { integerValue: "1" } }],
    },
  };
}

export async function crearDocumento(base, col, id, campos, token) {
  const url = `${RAIZ}/${rutaBase(base)}/documents/${col}?documentId=${encodeURIComponent(id)}`;
  const { http } = await enviar("POST", url, token, { fields: aCampos(campos) });
  return { http, estado: estadoDeHttp(http) };
}

export async function obtener(base, col, id, token) {
  const { http, json } = await enviar("GET", `${RAIZ}/${nombreDoc(base, col, id)}`, token);
  const campos = {};
  for (const [k, v] of Object.entries(json?.fields ?? {})) campos[k] = v.stringValue ?? v.integerValue ?? null;
  return { http, estado: estadoDeHttp(http), campos };
}

export async function parchear(base, col, id, campos, token) {
  const mascara = Object.keys(campos).map((c) => `updateMask.fieldPaths=${encodeURIComponent(c)}`).join("&");
  const url = `${RAIZ}/${nombreDoc(base, col, id)}?${mascara}`;
  const { http } = await enviar("PATCH", url, token, { fields: aCampos(campos) });
  return { http, estado: estadoDeHttp(http) };
}

export async function borrar(base, col, id, token) {
  const { http } = await enviar("DELETE", `${RAIZ}/${nombreDoc(base, col, id)}`, token);
  return { http, estado: estadoDeHttp(http) };
}
