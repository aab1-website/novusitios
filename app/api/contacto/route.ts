import { ContactInputSchema } from "@novusitios/comercio";
import { ipCliente, permitir } from "@/lib/http/limite";
import { BodyError, isJsonRequest, leerJson, leerTexto, MAX_API_BODY_BYTES, sameOriginStrict } from "@/lib/http/solicitud";
import { getCommerce, getRenderFeatures, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";
import type { TenantContext } from "@/lib/tenancy/contexto";

// Envío del formulario de contacto. El comercio sale solo de `Host`; el destino y el asunto, de sus datos. Ni los
// registros ni las respuestas llevan datos de la persona.

const MAX_REQUESTS = 5;
/** Tope de mensajes entregados por comercio: una red amplia de direcciones no evade con él el límite por dirección. */
const MAX_TENANT_MESSAGES = 60;
const WINDOW_MS = 10 * 60 * 1000;

const FORM_TYPE = "application/x-www-form-urlencoded";
const NO_STORE = { "cache-control": "no-store" };

function reply(status: number): Response {
  return Response.json({ ok: status < 300 }, { status, headers: NO_STORE });
}

/** Campos de un formulario, o `undefined` si alguno viene repetido: no se elige entre dos valores. */
function formFields(text: string): Record<string, string> | undefined {
  const entries = [...new URLSearchParams(text)];
  const fields = Object.fromEntries(entries);
  return Object.keys(fields).length === entries.length ? fields : undefined;
}

async function receive(request: Request, tenant: TenantContext): Promise<Response> {
  // `ipCliente` lanza si la configuración de saltos es inválida: quien llama responde 500.
  if (!permitir(`contacto:${tenant.tenantId}`, ipCliente(request), MAX_REQUESTS, WINDOW_MS)) return reply(429);

  const isJson = isJsonRequest(request);
  if (!isJson && request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== FORM_TYPE) return reply(415);
  const text = await leerTexto(request, MAX_API_BODY_BYTES);
  const body = isJson ? leerJson(text) : formFields(text);
  // Campo trampa lleno: se responde como un envío correcto y no se envía nada.
  if (typeof body === "object" && body !== null && "website" in body && body.website !== "") return reply(200);
  const input = ContactInputSchema.safeParse(body);
  if (!input.success) return reply(422);

  const { blockId, name, email, phone, message } = input.data;
  const site = await getSite(tenant);
  const page = site.pages.find((p) => p.blocks.some((b) => b.id === blockId));
  const block = page?.blocks.find((b) => b.id === blockId);
  if (page === undefined || block?.type !== "contact" || block.form === undefined) return reply(404);
  if (!(await getRenderFeatures(tenant)).contactForm) return reply(409);
  // Se cuenta solo lo que se va a entregar: una solicitud rechazada no gasta el cupo del comercio.
  if (!permitir("contacto-total", tenant.tenantId, MAX_TENANT_MESSAGES, WINDOW_MS)) return reply(429);

  try {
    await (await getCommerce(tenant)).createLead({ subject: block.form.subject, name, email, ...(phone ? { phone } : {}), message });
  } catch {
    // Sin el error: su mensaje puede citar lo enviado.
    console.error(JSON.stringify({ severity: "ERROR", message: "Contacto no entregado", tenantId: tenant.tenantId }));
    return reply(502);
  }
  console.log(JSON.stringify({ severity: "INFO", message: "Contacto recibido", tenantId: tenant.tenantId }));
  // Sin JavaScript se vuelve a la página del formulario: su dirección sale del sitio, nunca del `Referer`.
  return isJson ? reply(201) : new Response(null, { status: 303, headers: { ...NO_STORE, location: page.path } });
}

export async function POST(request: Request): Promise<Response> {
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return reply(404);
  // Admite `x-www-form-urlencoded`, que otro sitio puede enviar sin permiso previo: exige una señal positiva del navegador.
  if (!sameOriginStrict(request)) return reply(403);
  try {
    return await receive(request, tenant);
  } catch (error) {
    if (error instanceof BodyError) return reply(error.status);
    // Sin el error ni la entrada: solo qué falló y en qué comercio.
    console.error(JSON.stringify({ severity: "ERROR", message: "Fallo al recibir un contacto", tenantId: tenant.tenantId }));
    return reply(500);
  }
}
