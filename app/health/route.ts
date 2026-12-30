import { connection } from "next/server";
import { versionDesplegada } from "@/lib/estado";
import { trustedHops } from "@/lib/http/limite";
import { configurationFault, visibleStoreKind } from "@/lib/tenancy/resolucion";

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
 * La caída de un servicio externo no debe reciclar instancias sanas: con `NOVUSITIOS_STORE=firestore` y datos ya leídos, el
 * almacén sirve lo último conocido y la sonda sigue en 200; solo una instancia sin ningún dato responde 503.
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
  // Solo fuera de producción: el guion de aislamiento comprueba con esto de dónde lee cada comercio.
  const almacen = visibleStoreKind();
  return Response.json(
    { status: "ok", revision: process.env.K_REVISION ?? "local", commit: versionDesplegada(), ...(almacen === null ? {} : { almacen }) },
    { headers: NO_STORE },
  );
}
