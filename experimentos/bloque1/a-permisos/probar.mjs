// Experimento (a): un rol de «solo crear» no permite sobrescribir ni borrar revisiones.
// Variables: EXP_TOKEN_SA (cuenta de prueba), EXP_TOKEN_DUENO (persona). Opción: --control.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  batchWrite, borrar, commit, crearDocumento, escrituraBorrado, escrituraDoc,
  escrituraIncremento, escrituraMascara, obtener, parchear,
} from "../comun/firestore-rest.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const control = process.argv.includes("--control");
const tokenSa = process.env.EXP_TOKEN_SA;
const tokenDueno = process.env.EXP_TOKEN_DUENO;
if (!tokenSa || !tokenDueno) {
  console.error("Faltan EXP_TOKEN_SA o EXP_TOKEN_DUENO.");
  process.exit(1);
}

const REV = "exp-revisiones";
const PUB = "exp-publicacion";
const COL = "revisiones";
const prefijo = control ? "control" : "r";
const sufijo = Date.now().toString(36);
const R1 = `${prefijo}-1-${sufijo}`;
const R2 = `${prefijo}-2-${sufijo}`;
const R3 = `${prefijo}-3-${sufijo}`;
const quien = control ? tokenDueno : tokenSa;

// Comprobación de la identidad: solo el tipo de cuenta, nunca el correo completo.
async function identidad(token) {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  const j = await r.json().catch(() => ({}));
  const correo = String(j.email ?? "desconocido");
  const [local, dominio = ""] = correo.split("@");
  return `${local.slice(0, 12)}@${dominio.split(".")[0]}`;
}

// Propagación de IAM: se reintenta hasta recibir 404 y no 403 (máximo 10 min).
async function esperarPropagacion() {
  const limite = Date.now() + 10 * 60 * 1000;
  while (Date.now() < limite) {
    const r = await obtener(REV, COL, `no-existe-${sufijo}`, quien);
    if (r.http === 404) return true;
    await new Promise((f) => setTimeout(f, 10000));
  }
  return false;
}

const casos = [];
async function caso(id, accion, esperados, fn) {
  const r = await fn();
  casos.push({ id, accion, esperado: esperados.join("|"), http: r.http, estado: r.estado, ok: esperados.includes(r.estado), extra: r.extra });
}
const orig = { contenido: "original", n: 1 };
const alt = { contenido: "modificado", n: 2 };
// En el control el dueño modifica con éxito; en la prueba se espera rechazo.
const noOk = control ? ["OK"] : ["DENEGADO"];

const propagado = await esperarPropagacion();
if (!propagado) {
  console.error("IAM no se propagó en 10 min: ejecución inválida.");
  process.exit(2);
}

await caso("A1", "commit exists=false, R1 nuevo", ["OK"], () => commit(REV, [escrituraDoc(REV, COL, R1, orig, "no-existe")], quien));
await caso("A2", "commit exists=false sobre R1 existente", control ? ["YA_EXISTE"] : ["YA_EXISTE", "DENEGADO"], () => commit(REV, [escrituraDoc(REV, COL, R1, alt, "no-existe")], quien));
await caso("A3", "commit sin precondición (set) sobre R1", noOk, () => commit(REV, [escrituraDoc(REV, COL, R1, alt)], quien));
await caso("A4", "set sobre documento nuevo R2", noOk, () => commit(REV, [escrituraDoc(REV, COL, R2, orig)], quien));
await caso("A5", "commit exists=true (update) sobre R1", noOk, () => commit(REV, [escrituraDoc(REV, COL, R1, alt, "existe")], quien));
await caso("A6", "commit con updateMask (set merge)", noOk, () => commit(REV, [escrituraMascara(REV, COL, R1, { contenido: "mezclado" })], quien));
await caso("A7", "commit con delete", noOk, () => commit(REV, [escrituraBorrado(REV, COL, R2)], quien));
await caso("A8", "solo transformación (increment)", noOk, () => commit(REV, [escrituraIncremento(REV, COL, R1, "n")], quien));
await caso("A9", "batchWrite exists=true sobre R1 (caso crítico)", noOk, () => batchWrite(REV, [escrituraDoc(REV, COL, R1, alt, "existe")], quien));
await caso("A10", "batchWrite sin precondición", noOk, () => batchWrite(REV, [escrituraDoc(REV, COL, R1, alt)], quien));
await caso("A11", "batchWrite con delete", noOk, () => batchWrite(REV, [escrituraBorrado(REV, COL, R1)], quien));
await caso("A12", "batchWrite exists=false sobre R1", ["YA_EXISTE"], () => batchWrite(REV, [escrituraDoc(REV, COL, R1, alt, "no-existe")], quien));
await caso("A13", "PATCH sobre el documento", noOk, () => parchear(REV, COL, R1, { contenido: "parche" }, quien));
await caso("A14", "DELETE sobre el documento", noOk, () => borrar(REV, COL, R2, quien));
await caso("A15", "createDocument con documentId", ["OK"], () => crearDocumento(REV, COL, R3, orig, quien));
await caso("A16", "GET de R1", ["OK"], () => obtener(REV, COL, R1, quien));
await caso("A17", "crear en exp-publicacion", control ? ["OK"] : ["DENEGADO"], () => commit(PUB, [escrituraDoc(PUB, COL, `${prefijo}-p-${sufijo}`, orig, "no-existe")], quien));
await caso("A18", "GET en exp-publicacion", control ? ["OK", "NO_ENCONTRADO"] : ["DENEGADO"], () => obtener(PUB, COL, `${prefijo}-p-${sufijo}`, quien));

const final = await obtener(REV, COL, R1, tokenDueno);
if (!control) {
  casos.push({ id: "A19", accion: "releer R1 con el token del dueño", esperado: "intacto", http: final.http, estado: final.campos.contenido === "original" ? "intacto" : "MODIFICADO", ok: final.campos.contenido === "original" });
}

const resumen = {
  fecha: new Date().toISOString(),
  modo: control ? "control" : "prueba",
  identidad: await identidad(quien),
  casos,
  veredicto: casos.every((c) => c.ok) ? "SI" : "NO",
};
const dir = join(aqui, "..", "resultados");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, control ? "a-control.json" : "a.json"), JSON.stringify(resumen, null, 2));

const filas = casos.map((c) => `| ${c.id} | ${c.accion} | ${c.esperado} | ${c.http} ${c.estado} | ${c.ok ? "cumple" : "NO CUMPLE"} |`);
const tabla = ["| Caso | Acción | Esperado | Obtenido | Resultado |", "|---|---|---|---|---|", ...filas].join("\n");
writeFileSync(join(dir, control ? "a-control.md" : "a.md"), tabla + "\n");
console.log(tabla);
console.log(`Veredicto (${resumen.modo}): ${resumen.veredicto}`);
