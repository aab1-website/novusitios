import { ContactInputSchema } from "@novusitios/comercio";
import { getCommerce, getRenderFeatures, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";
import { ipCliente, leerJson, leerTexto, permitir, sameOrigin } from "./http-provisional";

// Envío del formulario de contacto. El comercio sale solo de `Host`; el destino y el asunto, de sus datos. Ni los
// registros ni las respuestas llevan datos de la persona.

const MAX_BODY_BYTES = 8 * 1024;
const MAX_REQUESTS = 5;
const WINDOW_MS = 10 * 60 * 1000;

const NO_STORE = { "cache-control": "no-store" };

function reply(status: number): Response {
  return Response.json({ ok: status < 300 }, { status, headers: NO_STORE });
}

/** Campos del cuerpo como objeto, o `undefined` si no se puede leer. */
function parseBody(text: string, isForm: boolean): unknown {
  return isForm ? Object.fromEntries(new URLSearchParams(text)) : leerJson(text);
}

export async function POST(request: Request): Promise<Response> {
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return reply(404);
  if (!sameOrigin(request)) return reply(403);
  if (!permitir(`${tenant.tenantId}:contacto:${ipCliente(request)}`, MAX_REQUESTS, WINDOW_MS)) return reply(429);

  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json" && type !== "application/x-www-form-urlencoded") return reply(415);
  const text = await leerTexto(request, MAX_BODY_BYTES);
  if (text === null) return reply(413);
  const body = parseBody(text, type !== "application/json");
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

  try {
    await (await getCommerce(tenant)).createLead({ subject: block.form.subject, name, email, ...(phone ? { phone } : {}), message });
  } catch {
    // Sin el error: su mensaje puede citar lo enviado.
    console.error(JSON.stringify({ severity: "ERROR", message: "Contacto no entregado", tenantId: tenant.tenantId }));
    return reply(502);
  }
  console.log(JSON.stringify({ severity: "INFO", message: "Contacto recibido", tenantId: tenant.tenantId }));
  // Sin JavaScript se vuelve a la página del formulario: su dirección sale del sitio, nunca del `Referer`.
  return type === "application/json" ? reply(201) : new Response(null, { status: 303, headers: { ...NO_STORE, location: page.path } });
}
