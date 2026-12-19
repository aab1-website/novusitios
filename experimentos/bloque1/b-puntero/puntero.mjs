// Uso: node puntero.mjs fijar <tenant> <revision>   (requiere EXP_TOKEN_DUENO)
import { commit, escrituraDoc } from "../comun/firestore-rest.mjs";

const [, , orden, tenant, revision] = process.argv;
const token = process.env.EXP_TOKEN_DUENO;
if (orden !== "fijar" || !tenant || !revision || !token) {
  console.error("Uso: EXP_TOKEN_DUENO=... node puntero.mjs fijar <tenant> <revision>");
  process.exit(1);
}
const BASE = process.env.EXP_BASE_PUNTEROS ?? "exp-publicacion";
const escritura = escrituraDoc(BASE, `tenants/${tenant}/punteros`, "publicado", { revision });
const r = await commit(BASE, [escritura], token);
console.log(JSON.stringify({ tenant, revision, http: r.http, estado: r.estado, t: Date.now() }));
if (r.estado !== "OK") process.exit(1);
