import { ContactInputSchema } from "@novusitios/comercio";
import { ipCliente, permitir } from "@/lib/http/limite";
import { permitirCompartido } from "@/lib/http/limite-compartido";
import { BodyError, isJsonRequest, leerJson, leerTexto, MAX_API_BODY_BYTES, sameOriginStrict } from "@/lib/http/solicitud";
import { getCommerce, getRenderFeatures, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost, storeKind } from "@/lib/tenancy/resolucion";
import type { TenantContext } from "@/lib/tenancy/contexto";

// Envío del formulario de contacto. El comercio sale solo de `Host`; el destino y el asunto, de sus datos. Ni los
// registros, las respuestas ni las direcciones llevan datos de la persona.
//
// Un formulario sin JavaScript vuelve por 303 a su página, con `#enviado-<bloque>` o `#error-<bloque>` (el `id` sale del sitio): el fragmento no llega al servidor ni a
// las cachés, y el aviso lo muestra CSS (`:target`).

const MAX_REQUESTS = 5;
/** Tope de mensajes entregados por comercio: una red amplia de direcciones no evade con él el límite por dirección. */
const MAX_TENANT_MESSAGES = 60;
const WINDOW_MS = 10 * 60 * 1000;
/** Con el límite compartido, cuenta en la que se avisa de que el tope del comercio está cerca. */
const TENANT_WARNING_COUNT = Math.ceil(MAX_TENANT_MESSAGES * 0.8);

const FORM_TYPE = "application/x-www-form-urlencoded";
const NO_STORE = { "cache-control": "no-store" };

function reply(status: number): Response {
  return Response.json({ ok: status < 300 }, { status, headers: NO_STORE });
}

/** Redirección a una página del propio comercio. */
function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { ...NO_STORE, location } });
}

/** El navegador envió el formulario como navegación (sin JavaScript): espera una página, no JSON. */
function expectsPage(request: Request): boolean {
  return isFormRequest(request) && request.headers.get("accept")?.includes("text/html") === true;
}

function isFormRequest(request: Request): boolean {
  return request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === FORM_TYPE;
}

/**
 * Página e `id` del bloque o, si no se conoce, del primero con formulario. Salen del sitio, nunca del `Referer` ni del texto
 * que envía el navegador.
 */
async function formBlock(tenant: TenantContext, blockId: string | undefined): Promise<{ id: string; path: string } | undefined> {
  const { pages } = await getSite(tenant);
  const withForm = pages.flatMap((p) => p.blocks.flatMap((b) => (b.type === "contact" && b.form !== undefined ? [{ id: b.id, path: p.path }] : [])));
  return withForm.find((b) => b.id === blockId) ?? withForm[0];
}

/** Campos de un formulario, o `undefined` si alguno viene repetido: no se elige entre dos valores. */
function formFields(text: string): Record<string, string> | undefined {
  const entries = [...new URLSearchParams(text)];
  const fields = Object.fromEntries(entries);
  return Object.keys(fields).length === entries.length ? fields : undefined;
}

/**
 * Cupo de mensajes del comercio. Los avisos no llevan datos de quien envía. Al alcanzarlo, todos los visitantes quedan sin
 * formulario: con el límite compartido se avisa al 80 % (WARNING) y al llegar al tope (ERROR); en memoria, solo al rechazar.
 */
async function withinTenantQuota(tenantId: string): Promise<boolean> {
  const admitted = await permitirCompartido(`contacto-total:${tenantId}`, "total", MAX_TENANT_MESSAGES, WINDOW_MS, (count, expiresAt) => {
    if (count < TENANT_WARNING_COUNT) return;
    const full = count >= MAX_TENANT_MESSAGES;
    // Un aviso de cada nivel por ventana (la identifica su vencimiento) e instancia.
    if (!permitir(full ? "contacto-total-lleno" : "contacto-total-cerca", `${tenantId}|${expiresAt}`, 1, WINDOW_MS)) return;
    if (full) console.error(JSON.stringify({ severity: "ERROR", message: "Tope de mensajes de contacto alcanzado", tenantId }));
    else console.warn(JSON.stringify({ severity: "WARNING", message: "Tope de mensajes de contacto al 80 %", tenantId }));
  });
  if (!admitted && storeKind() === "memoria" && permitir("contacto-total-aviso", tenantId, 1, WINDOW_MS)) {
    console.warn(JSON.stringify({ severity: "WARNING", message: "Tope de mensajes de contacto alcanzado", tenantId }));
  }
  return admitted;
}

/** Lo que se alcanzó a saber de la solicitud, para volver a la página correcta. */
type Progress = { blockId?: string };

async function receive(request: Request, tenant: TenantContext, progress: Progress): Promise<Response> {
  // `ipCliente` lanza si la configuración de saltos es inválida: quien llama responde 500.
  if (!(await permitirCompartido(`contacto:${tenant.tenantId}`, ipCliente(request), MAX_REQUESTS, WINDOW_MS))) return reply(429);

  const isJson = isJsonRequest(request);
  if (!isJson && !isFormRequest(request)) return reply(415);
  const text = await leerTexto(request, MAX_API_BODY_BYTES);
  const body = isJson ? leerJson(text) : formFields(text);
  if (typeof body === "object" && body !== null && "blockId" in body && typeof body.blockId === "string") progress.blockId = body.blockId;
  // Campo trampa lleno: se responde como un envío correcto y no se envía nada.
  if (typeof body === "object" && body !== null && "website" in body && body.website !== "") {
    const target = expectsPage(request) ? await formBlock(tenant, progress.blockId) : undefined;
    return target === undefined ? reply(200) : redirect(`${target.path}#enviado-${target.id}`);
  }
  const input = ContactInputSchema.safeParse(body);
  if (!input.success) return reply(422);

  const { blockId, name, email, phone, message } = input.data;
  const site = await getSite(tenant);
  const page = site.pages.find((p) => p.blocks.some((b) => b.id === blockId));
  const block = page?.blocks.find((b) => b.id === blockId);
  if (page === undefined || block?.type !== "contact" || block.form === undefined) return reply(404);
  if (!(await getRenderFeatures(tenant)).contactForm) return reply(409);
  // Se cuenta solo lo que se va a entregar: una solicitud rechazada no gasta el cupo del comercio.
  if (!(await withinTenantQuota(tenant.tenantId))) return reply(429);

  try {
    await (await getCommerce(tenant)).createLead({ subject: block.form.subject, name, email, ...(phone ? { phone } : {}), message });
  } catch {
    // Sin el error: su mensaje puede citar lo enviado.
    console.error(JSON.stringify({ severity: "ERROR", message: "Contacto no entregado", tenantId: tenant.tenantId }));
    return reply(502);
  }
  console.log(JSON.stringify({ severity: "INFO", message: "Contacto recibido", tenantId: tenant.tenantId }));
  return isJson ? reply(201) : redirect(`${page.path}#enviado-${block.id}`);
}

/** Respuesta ante un fallo inesperado o un cuerpo que no se puede leer. */
function failure(error: unknown, tenant: TenantContext): Response {
  if (error instanceof BodyError) return reply(error.status);
  // Sin el error ni la entrada: solo qué falló y en qué comercio.
  console.error(JSON.stringify({ severity: "ERROR", message: "Fallo al recibir un contacto", tenantId: tenant.tenantId }));
  return reply(500);
}

export async function POST(request: Request): Promise<Response> {
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return reply(404);
  // Admite `x-www-form-urlencoded`, que otro sitio puede enviar sin permiso previo: exige una señal positiva del navegador.
  if (!sameOriginStrict(request)) return reply(403);
  const progress: Progress = {};
  const response = await receive(request, tenant, progress).catch((error: unknown) => failure(error, tenant));
  if (response.status < 400 || !expectsPage(request)) return response;
  // Sin JavaScript no se muestra JSON: se vuelve a la página del formulario con el aviso. Si ni eso se puede, queda el estado.
  const target = await formBlock(tenant, progress.blockId).catch(() => undefined);
  return target === undefined ? response : redirect(`${target.path}#error-${target.id}`);
}
