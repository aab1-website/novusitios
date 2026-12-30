import { IdempotencyKeySchema, PlaceOrderRequestSchema, simulatedPaymentsAllowed } from "@novusitios/comercio";
import { fail, failure, reply, toOrderDto } from "@/lib/http/pedido-dto";
import { limitarPedido } from "@/lib/http/pedido-guardas";
import { logInfo } from "@/lib/http/registro";
import { isJsonRequest, leerJson, leerTexto, MAX_API_BODY_BYTES, sameOriginStrict } from "@/lib/http/solicitud";
import { getCheckout } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

const MAX_REQUESTS = 6;
const WINDOW_MS = 10 * 60_000;

/** Crea un pedido de prueba en el comercio del `Host`. El navegador envía productos, cantidades y datos ficticios. */
export async function POST(request: Request): Promise<Response> {
  // El candado va antes que todo: en producción esta ruta no existe.
  if (!simulatedPaymentsAllowed(process.env.APP_ENV)) return fail("No encontrado", 404);
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return fail("No encontrado", 404);
  if (!sameOriginStrict(request)) return fail("Origen no permitido", 403);
  const limited = await limitarPedido("pedido-crear", tenant.tenantId, request, MAX_REQUESTS, WINDOW_MS);
  if (limited !== null) return limited;
  if (!isJsonRequest(request)) return fail("El contenido debe ser application/json", 415);
  const key = IdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
  if (!key.success) return fail("Falta la clave de idempotencia", 400);
  try {
    const body = PlaceOrderRequestSchema.safeParse(leerJson(await leerTexto(request, MAX_API_BODY_BYTES)));
    if (!body.success) return reply({ error: "Datos inválidos", issues: body.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) }, 422);
    const { placed, replayed } = await getCheckout(tenant).place(body.data, key.data);
    if (replayed) return reply({ order: toOrderDto(placed.order), token: placed.token }, 200, { "idempotent-replayed": "true" });
    logInfo("Pedido de prueba creado", { tenantId: tenant.tenantId, ref: placed.order.ref, totalCents: placed.order.totalCents });
    return reply({ order: toOrderDto(placed.order), token: placed.token }, 201);
  } catch (error) {
    return failure(error, tenant.tenantId);
  }
}
