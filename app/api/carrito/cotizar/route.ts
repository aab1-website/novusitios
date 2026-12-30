import { QuoteRequestSchema } from "@novusitios/comercio";
import { formatBobCents } from "@novusitios/render";
import { ipCliente } from "@/lib/http/limite";
import { permitirCompartido } from "@/lib/http/limite-compartido";
import { BodyError, isJsonRequest, leerJson, leerTexto, MAX_API_BODY_BYTES, sameOrigin } from "@/lib/http/solicitud";
import { getCommerce } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

const MAX_REQUESTS = 120;
const WINDOW_MS = 60_000;

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const fail = (error: string, status: number) => reply({ error }, status);

/** Cotiza el carrito con los precios del comercio del `Host`. El navegador solo envía identificadores y cantidades. */
export async function POST(request: Request): Promise<Response> {
  // Solo `Host`: nunca la cabecera reenviada ni un campo del navegador.
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return fail("No encontrado", 404);
  if (!sameOrigin(request)) return fail("Origen no permitido", 403);
  try {
    // Dentro del `try`: `ipCliente` lanza si la configuración de saltos es inválida.
    if (!(await permitirCompartido(`cotizar:${tenant.tenantId}`, ipCliente(request), MAX_REQUESTS, WINDOW_MS))) return fail("Demasiadas solicitudes", 429);
    if (!isJsonRequest(request)) return fail("El contenido debe ser application/json", 415);
    const body = QuoteRequestSchema.safeParse(leerJson(await leerTexto(request, MAX_API_BODY_BYTES)));
    if (!body.success) return fail("Datos inválidos", 422);
    const quote = await (await getCommerce(tenant)).quote(body.data.items);
    return reply({
      lines: quote.lines.map(({ slug, name, quantity, unitPriceCents, subtotalCents }) => ({
        slug,
        name,
        quantity,
        unitPriceLabel: formatBobCents(unitPriceCents),
        subtotalLabel: formatBobCents(subtotalCents),
      })),
      issues: quote.issues,
      totalLabel: formatBobCents(quote.totalCents),
    });
  } catch (error) {
    if (error instanceof BodyError) return fail(error.message, error.status);
    // Sin el error ni la entrada: solo qué falló y en qué comercio.
    console.error(JSON.stringify({ severity: "ERROR", message: "Fallo al cotizar", tenantId: tenant.tenantId }));
    return fail("Error interno", 500);
  }
}
