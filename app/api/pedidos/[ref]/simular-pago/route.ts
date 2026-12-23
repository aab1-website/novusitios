import { ORDER_REF_REGEX, ORDER_TOKEN_REGEX, simulatedPaymentsAllowed } from "@novusitios/comercio";
import { fail, failure, reply, toOrderDto } from "@/lib/http/pedido-dto";
import { limitarPedido } from "@/lib/http/pedido-guardas";
import { sameOriginStrict } from "@/lib/http/solicitud";
import { getCheckout } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

const MAX_REQUESTS = 10;
const WINDOW_MS = 10 * 60_000;

/** Marca como pagado un pedido de prueba: no se cobra nada. */
export async function POST(request: Request, context: RouteContext<"/api/pedidos/[ref]/simular-pago">): Promise<Response> {
  if (!simulatedPaymentsAllowed(process.env.APP_ENV)) return fail("No encontrado", 404);
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return fail("No encontrado", 404);
  if (!sameOriginStrict(request)) return fail("Origen no permitido", 403);
  const limited = limitarPedido("pedido-simular", tenant.tenantId, request, MAX_REQUESTS, WINDOW_MS);
  if (limited !== null) return limited;
  const { ref } = await context.params;
  const token = request.headers.get("x-pedido-token") ?? "";
  if (!ORDER_REF_REGEX.test(ref) || !ORDER_TOKEN_REGEX.test(token)) return fail("Pedido no encontrado", 404);
  try {
    return reply({ order: toOrderDto(await getCheckout(tenant).pay(ref, token)) });
  } catch (error) {
    return failure(error, tenant.tenantId);
  }
}
