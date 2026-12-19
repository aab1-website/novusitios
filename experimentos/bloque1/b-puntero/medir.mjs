// Experimento (b): convergencia del puntero en 3 instancias con memoria corta.
// Variables: EXP_URL (URL del servicio), EXP_TOKEN_DUENO, EXP_ID_TOKEN (token de identidad),
// EXP_TTL_MS (por defecto 5000), EXP_REPETICIONES (por defecto 20).
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { commit, escrituraDoc } from "../comun/firestore-rest.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const URL_BASE = process.env.EXP_URL;
const tokenDueno = process.env.EXP_TOKEN_DUENO;
const idToken = process.env.EXP_ID_TOKEN;
if (!URL_BASE || !tokenDueno || !idToken) {
  console.error("Faltan EXP_URL, EXP_TOKEN_DUENO o EXP_ID_TOKEN.");
  process.exit(1);
}
const TTL = Number(process.env.EXP_TTL_MS ?? 5000);
const REPETICIONES = Number(process.env.EXP_REPETICIONES ?? 20);
const BASE = "exp-publicacion";
const TENANT = "demo-a";
const host = new URL(URL_BASE).host;
const url = `${URL_BASE.replace(/\/$/, "")}/v8/`;
const esperar = (ms) => new Promise((f) => setTimeout(f, ms));

async function fijar(tenant, revision) {
  const w = escrituraDoc(BASE, `tenants/${tenant}/punteros`, "publicado", { revision });
  const r = await commit(BASE, [w], tokenDueno);
  if (r.estado !== "OK") throw new Error(`no se pudo fijar el puntero: ${r.estado}`);
  return Date.now();
}

// Una respuesta 429 se reintenta (hasta 4 veces, con espera creciente); se informa cuántos reintentos hubo.
let reintentos429 = 0;
async function pedir() {
  for (let intento = 0; intento < 5; intento++) {
    const r = await pedirUna();
    if (r.http !== 429) return r;
    reintentos429++;
    await esperar(100 * 2 ** intento);
  }
  return { http: 429 };
}

async function pedirUna() {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` }, signal: AbortSignal.timeout(10000) });
    const cuerpo = res.ok ? await res.text() : "";
    const m = /data-exp-hash="([^"]*)"/.exec(cuerpo);
    return {
      http: res.status,
      instancia: res.headers.get("x-exp-instancia"),
      proceso: res.headers.get("x-exp-proceso"),
      puntero: res.headers.get("x-exp-puntero"),
      lecturas: Number(res.headers.get("x-exp-lecturas") ?? NaN),
      error: res.headers.get("x-exp-error"),
      hashCuerpo: m ? m[1] : null,
    };
  } catch {
    return { http: 0 };
  }
}

const rafaga = () => Promise.all(Array.from({ length: 6 }, pedir));
const nuevoHash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

mkdirSync(join(aqui, "..", "resultados"), { recursive: true });
const jsonl = join(aqui, "..", "resultados", "b.jsonl");
writeFileSync(jsonl, "");

await fijar("demo-a", nuevoHash());
await fijar("demo-b", nuevoHash());

// Calentamiento: hasta ver 3 instancias en 60 s.
const vistas = new Set();
const limite = Date.now() + 60000;
while (vistas.size < 3 && Date.now() < limite) {
  for (const r of await rafaga()) if (r.instancia) vistas.add(r.instancia);
  await esperar(250);
}
if (vistas.size < 3) {
  console.error("No aparecieron 3 instancias en 60 s: medición inválida.");
  process.exit(2);
}

const resumenReps = [];
let total429 = 0;
let totalSolicitudes = 0;
for (let rep = 1; rep <= REPETICIONES; rep++) {
  const nuevo = nuevoHash();
  const t0 = await fijar(TENANT, nuevo);
  const convergio = new Map(); // instancia -> tRel
  const vistoNuevo = new Map(); // proceso -> true cuando ya vio lo nuevo
  const ultimoLecturas = new Map();
  let viejasTarde = 0;
  let regresiones = 0;
  let discrepancias = 0;
  let reinicios = 0;
  let n429 = 0;
  let nReq = 0;

  while (true) {
    const tRel = Date.now() - t0;
    const lote = await rafaga();
    for (const r of lote) {
      nReq++;
      if (r.http === 429) { n429++; continue; }
      if (r.http !== 200) continue;
      const registro = { rep, tRel, ...r };
      appendFileSync(jsonl, JSON.stringify(registro) + "\n");
      if (r.puntero !== r.hashCuerpo) discrepancias++;
      if (r.lecturas < (ultimoLecturas.get(r.proceso) ?? 0)) reinicios++;
      ultimoLecturas.set(r.proceso, r.lecturas);
      if (r.puntero === nuevo) {
        if (!convergio.has(r.instancia)) convergio.set(r.instancia, tRel);
        vistoNuevo.set(r.proceso, true);
      } else {
        if (vistoNuevo.get(r.proceso)) regresiones++;
        if (tRel > TTL + 2000) viejasTarde++;
      }
    }
    if (convergio.size >= 3 && tRel >= TTL + 5000) break;
    if (tRel > TTL + 30000) break;
    await esperar(250);
  }
  total429 += n429;
  totalSolicitudes += nReq;
  const tiempos = [...convergio.values()];
  resumenReps.push({
    rep,
    instancias: convergio.size,
    maximo: tiempos.length ? Math.max(...tiempos) : null,
    viejasTarde,
    regresiones,
    discrepancias,
    reinicios,
    proporcion429: nReq ? n429 / nReq : 0,
  });
  console.log(JSON.stringify(resumenReps[resumenReps.length - 1]));
  // Tráfico continuo entre repeticiones: sin él la memoria ya está vencida al
  // escribir y el valor nuevo aparece al instante (medición sin valor).
  const hasta = Date.now() + TTL + 2000 + Math.floor(Math.random() * TTL);
  while (Date.now() < hasta) {
    await rafaga();
    await esperar(250);
  }
}

const maximos = resumenReps.map((r) => r.maximo).filter((v) => v !== null).sort((a, b) => a - b);
const pct = (p) => (maximos.length ? maximos[Math.min(maximos.length - 1, Math.ceil(p * maximos.length) - 1)] : null);
const resumen = {
  fecha: new Date().toISOString(),
  ttlMs: TTL,
  repeticiones: REPETICIONES,
  p50: pct(0.5),
  p95: pct(0.95),
  maximo: maximos.length ? maximos[maximos.length - 1] : null,
  viejasTarde: resumenReps.reduce((a, r) => a + r.viejasTarde, 0),
  regresiones: resumenReps.reduce((a, r) => a + r.regresiones, 0),
  discrepancias: resumenReps.reduce((a, r) => a + r.discrepancias, 0),
  reinicios: resumenReps.reduce((a, r) => a + r.reinicios, 0),
  reintentos429,
  proporcion429: totalSolicitudes ? total429 / totalSolicitudes : 0,
  repeticionesMarcadas429: resumenReps.filter((r) => r.proporcion429 > 0.05).map((r) => r.rep),
  repeticiones: resumenReps,
  veredicto:
    resumenReps.every((r) => r.instancias === 3) &&
    (maximos[maximos.length - 1] ?? Infinity) <= TTL + 2000 &&
    resumenReps.every((r) => r.viejasTarde === 0 && r.regresiones === 0 && r.discrepancias === 0)
      ? "SI"
      : "NO",
  host,
};
writeFileSync(join(aqui, "..", "resultados", "b-resumen.json"), JSON.stringify(resumen, null, 2));
console.log(`Veredicto (b): ${resumen.veredicto}; p50=${resumen.p50} p95=${resumen.p95} max=${resumen.maximo}`);
