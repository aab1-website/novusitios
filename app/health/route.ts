import { connection } from "next/server";
import { versionDesplegada } from "@/lib/estado";
import { trustedHops } from "@/lib/http/limite";
import { configurationFault } from "@/lib/tenancy/resolucion";

const NO_STORE = { "cache-control": "no-store" };

function hopsFault(): "saltos" | null {
  try {
    trustedHops();
    return null;
  } catch {
    return "saltos";
  }
}

/**
 * Sonda de vida para Cloud Run y para la verificación posdespliegue del pipeline.
 * No consulta servicios externos: la caída de uno no debe reciclar instancias sanas.
 * Sí comprueba la configuración propia: con un `APP_ENV` inválido, un almacén que no carga o unos saltos de confianza
 * inválidos, habría rutas que responderían 500, así que la sonda responde 503 para que ese despliegue no parezca sano. La
 * respuesta no da detalles; el registro lleva solo el código de la causa.
 */
export async function GET() {
  await connection();
  const causa = (await configurationFault()) ?? hopsFault();
  if (causa !== null) {
    console.error(JSON.stringify({ severity: "ERROR", message: "Configuración no válida: la salud falla", causa }));
    return Response.json({ status: "error" }, { status: 503, headers: NO_STORE });
  }
  return Response.json(
    { status: "ok", revision: process.env.K_REVISION ?? "local", commit: versionDesplegada() },
    { headers: NO_STORE },
  );
}
