import { ORDER_REF_REGEX, ORDER_TOKEN_REGEX, simulatedPaymentsAllowed } from "@novusitios/comercio";
import { fail, failure, reply, toOrderDto } from "@/lib/http/pedido-dto";
import { limitarPedido } from "@/lib/http/pedido-guardas";
import { getCheckout } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

const MAX_REQUESTS = 60;
const WINDOW_MS = 60_000;

/** Estado de un pedido de prueba. El token llega en una cabecera: nunca en la dirección. */
export async function GET(request: Request, context: RouteContext<"/api/pedidos/[ref]">): Promise<Response> {
  if (!simulatedPaymentsAllowed(process.env.APP_ENV)) return fail("No encontrado", 404);
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return fail("No encontrado", 404);
  const limited = await limitarPedido("pedido-estado", tenant.tenantId, request, MAX_REQUESTS, WINDOW_MS);
  if (limited !== null) return limited;
  const { ref } = await context.params;
  const token = request.headers.get("x-pedido-token") ?? "";
  if (!ORDER_REF_REGEX.test(ref) || !ORDER_TOKEN_REGEX.test(token)) return fail("Pedido no encontrado", 404);
  try {
    return reply({ order: toOrderDto(await getCheckout(tenant).read(ref, token)) });
  } catch (error) {
    return failure(error, tenant.tenantId);
  }
}
