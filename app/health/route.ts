import { connection } from "next/server";
import { versionDesplegada } from "@/lib/estado";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Sonda de vida para Cloud Run y para la verificación posdespliegue del pipeline.
 * No consulta servicios externos: la caída de uno no debe reciclar instancias sanas.
 * Sí comprueba la configuración propia: con un `APP_ENV` inválido o un almacén que no carga, todo lo demás respondería 500,
 * así que la sonda responde 503 para que ese despliegue no parezca sano. La respuesta no da detalles.
 */
export async function GET() {
  await connection();
  try {
    // Sin dominio: lee `APP_ENV`, carga el almacén y, fuera de producción, comprueba el comercio de respaldo.
    await resolveTenantByHost(null);
  } catch {
    console.error(JSON.stringify({ severity: "ERROR", message: "Configuración no válida: la salud falla" }));
    return Response.json({ status: "error" }, { status: 503, headers: NO_STORE });
  }
  return Response.json(
    { status: "ok", revision: process.env.K_REVISION ?? "local", commit: versionDesplegada() },
    { headers: NO_STORE },
  );
}
