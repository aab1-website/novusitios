import { connection } from "next/server";
import { versionDesplegada } from "@/lib/estado";

/**
 * Sonda de vida para Cloud Run y para la verificación posdespliegue del pipeline.
 * No consulta servicios externos: la caída de uno no debe reciclar instancias sanas.
 */
export async function GET() {
  await connection();
  return Response.json(
    { status: "ok", revision: process.env.K_REVISION ?? "local", commit: versionDesplegada() },
    { headers: { "cache-control": "no-store" } },
  );
}
