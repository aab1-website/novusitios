// Experimento (c): reescritura por host, caché y dos etiquetas como dos dominios.
// Variables: EXP_URL_A, EXP_URL_B, EXP_URL_BASE (URL de cada etiqueta y la base),
// EXP_ID_TOKEN (opcional; en local se omite) y EXP_HASH_A / EXP_HASH_B (puntero vigente por tenant).
// En local: EXP_URL_A=http://127.0.0.1:3000 y EXP_HOST_A='cliente-a---local' (cabecera Host falsa).
import http from "node:http";
import https from "node:https";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const destinos = {
  a: { url: process.env.EXP_URL_A, host: process.env.EXP_HOST_A, tenant: "demo-a", hash: process.env.EXP_HASH_A },
  b: { url: process.env.EXP_URL_B, host: process.env.EXP_HOST_B, tenant: "demo-b", hash: process.env.EXP_HASH_B },
  base: { url: process.env.EXP_URL_BASE, host: process.env.EXP_HOST_BASE, tenant: null, hash: null },
};
const idToken = process.env.EXP_ID_TOKEN;
const variantes = ["v8", "v1", "v2", "v3", "v4", "v5"];
const esperar = (ms) => new Promise((f) => setTimeout(f, ms));

// Se usa node:http(s) porque fetch (undici) ignora la cabecera Host fijada a mano.
function solicitar(destino, ruta, cabeceras) {
  const base = new URL(destino.url);
  const cliente = base.protocol === "https:" ? https : http;
  return new Promise((resolver, rechazar) => {
    const req = cliente.request(
      { protocol: base.protocol, hostname: base.hostname, port: base.port || undefined, path: ruta, method: "GET", headers: cabeceras, timeout: 15000 },
      (res) => {
        const partes = [];
        res.on("data", (c) => partes.push(c));
        res.on("end", () => resolver({ status: res.statusCode, headers: res.headers, cuerpo: Buffer.concat(partes).toString("utf8") }));
      },
    );
    req.on("timeout", () => req.destroy(new Error("tiempo agotado")));
    req.on("error", rechazar);
    req.end();
  });
}

async function pedir(destino, ruta, extra = {}) {
  const cabeceras = { ...extra };
  if (idToken) cabeceras.authorization = `Bearer ${idToken}`;
  if (destino.host) cabeceras.host = destino.host;
  try {
    const res = await solicitar(destino, ruta, cabeceras);
    const h = {};
    for (const [k, v] of Object.entries(res.headers)) if (k === "cache-control" || k === "vary" || k.startsWith("x-nextjs-") || k.startsWith("x-exp-")) h[k] = String(v);
    const dato = (n) => new RegExp(`data-exp-${n}="([^"]*)"`).exec(res.cuerpo)?.[1] ?? null;
    return { http: res.status, cabeceras: h, tenant: dato("tenant"), hash: dato("hash"), render: dato("render") };
  } catch (e) {
    return { http: 0, error: String(e.message ?? e) };
  }
}

const salida = { fecha: new Date().toISOString(), c1: {}, c3: {}, c4: {}, c5: null };
const swr = (cc) => /stale-while-revalidate/.test(cc ?? "");

for (const [nombre, d] of Object.entries(destinos)) {
  if (!d.url) continue;
  salida.c1[nombre] = {};
  for (const v of variantes) {
    const muestras = [];
    for (let i = 0; i < 12; i++) {
      muestras.push(await pedir(d, `/${v}/`));
      await esperar(100);
    }
    // C2: cuántos renderizadoEn distintos por instancia
    const porInstancia = {};
    for (const m of muestras) {
      const inst = m.cabeceras?.["x-exp-instancia"] ?? "?";
      (porInstancia[inst] ??= new Set()).add(m.render);
    }
    const distintos = Object.fromEntries(Object.entries(porInstancia).map(([k, s]) => [k, s.size]));
    salida.c1[nombre][v] = {
      muestras: muestras.slice(0, 2),
      cacheControl: [...new Set(muestras.map((m) => m.cabeceras?.["cache-control"] ?? null))],
      renderizadosDistintosPorInstancia: distintos,
      estados: [...new Set(muestras.map((m) => m.http))],
    };
    // C3: cada etiqueta devuelve su tenant y su hash
    if (d.tenant) {
      salida.c3[`${nombre}/${v}`] = muestras.every(
        (m) => m.http === 200 && m.tenant === d.tenant && (!d.hash || m.hash === d.hash) && (m.cabeceras["x-exp-host"] ?? "").startsWith(d.host ? d.host.split("---")[0] : ""),
      );
    }
  }
  // C4: rutas internas deben dar 404 (la de base también para /v1/)
  const hashPrueba = d.hash ?? "semilla";
  const rutas = [
    `/_t/demo-a/${hashPrueba}/v1/`,
    `/%5Ft/demo-a/${hashPrueba}/v1/`,
    `/%5ft/demo-a/${hashPrueba}/v1/`,
    `/_t/demo-a/${hashPrueba}/v1`,
    `/sitio-interno/demo-a/${hashPrueba}/`,
    `/%73itio-interno/demo-a/${hashPrueba}/`,
    `/Sitio-Interno/demo-a/${hashPrueba}/`,
    `/%2573itio-interno/demo-a/${hashPrueba}/`,
    "/exp-estatica/",
  ];
  if (nombre === "base") rutas.push("/v1/");
  salida.c4[nombre] = {};
  for (const r of rutas) {
    salida.c4[nombre][r] = (await pedir(d, r)).http;
    salida.c4[nombre][`${r} [x-exp-marca inventada]`] = (await pedir(d, r, { "x-exp-marca": "inventada" })).http;
  }
  // C5: solicitud RSC sobre v1
  if (nombre === "a") {
    const rsc = await pedir(d, "/v1/", { RSC: "1" });
    salida.c5 = { http: rsc.http, cabeceras: rsc.cabeceras };
  }
}

// Resúmenes
const todos = Object.values(salida.c1).flatMap((x) => Object.entries(x));
salida.respuestas = {
  c1_cache: todos.every(([, r]) => Object.values(r.renderizadosDistintosPorInstancia).every((n) => n === 1)),
  c2_smaxage30: Object.fromEntries(
    todos.map(([v, r]) => [v, r.cacheControl.some((cc) => /s-maxage=30/.test(cc ?? "") && !/private|no-store/.test(cc ?? ""))]),
  ),
  c3_sin_swr: Object.fromEntries(todos.map(([v, r]) => [v, r.cacheControl.every((cc) => !swr(cc))])),
  c4_dominios: Object.values(salida.c3).length > 0 && Object.values(salida.c3).every(Boolean),
  c4_404: Object.entries(salida.c4).every(([, rutas]) =>
    Object.entries(rutas).every(([r, http]) => (/^\/_t\/[^[]*\/v1(?: \[|$)/.test(r) && !r.includes("/v1/") ? [308, 404].includes(http) : http === 404)),
  ),
};
mkdirSync(join(aqui, "..", "resultados"), { recursive: true });
writeFileSync(join(aqui, "..", "resultados", process.env.EXP_SALIDA ?? "c.json"), JSON.stringify(salida, null, 2));
console.log(JSON.stringify(salida.respuestas, null, 2));
