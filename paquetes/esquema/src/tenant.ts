// Configuración de un comercio (dominios, origen canónico, comercio y pares de contraste aceptados).
// Es un esquema aparte de `Site` (decisión 2 del bloque 4): la IA edita contenido y tema, nunca esto.

import { z } from "zod";
import { THEME_CONTRAST_PAIRS } from "./contrast.ts";
import type { SchemaIssue } from "./parse.ts";
import { toJsonPointer } from "./pointer.ts";

/** De 3 a 40 caracteres, minúsculas, cifras y guiones; sin `--`, para no confundirse con el `---` de las etiquetas. */
export const TENANT_ID_REGEX = /^(?!.*--)[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/**
 * Nombre de dominio en minúsculas, ASCII, sin punto final, sin puerto y con al menos dos etiquetas.
 * La última etiqueta es solo de letras: así se rechazan las direcciones IP literales y los dominios
 * internacionalizados escritos como TLD `xn--`. Una etiqueta intermedia `xn--…` (punycode) sí se admite.
 */
export const HOSTNAME_REGEX = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const HostnameSchema = z.string().max(253, "Máximo 253 caracteres").regex(HOSTNAME_REGEX, "Dominio inválido: use minúsculas, sin puerto ni punto final");

const CONTRAST_PAIR_IDS = THEME_CONTRAST_PAIRS.map((p) => p.id) as [string, ...string[]];
const ORIGIN_PREFIX = "https://";

export const TenantConfigSchema = z
  .strictObject({
    tenantId: z.string().regex(TENANT_ID_REGEX, "Identificador inválido: de 3 a 40 caracteres en minúsculas, cifras y guiones, sin «--»"),
    domains: z.array(HostnameSchema).min(1, "Al menos un dominio").max(10, "Máximo 10 dominios"),
    canonicalOrigin: z.string().max(260).startsWith(ORIGIN_PREFIX, "El origen debe empezar con «https://»"),
    commerce: z.discriminatedUnion("provider", [z.strictObject({ provider: z.literal("simulated"), leads: z.boolean() })]),
    acceptedContrastPairs: z.array(z.enum(CONTRAST_PAIR_IDS, "Par de contraste desconocido")).max(8, "Máximo 8 pares"),
  })
  .superRefine((cfg, ctx) => {
    cfg.domains.forEach((d, i) => {
      if (cfg.domains.indexOf(d) !== i) ctx.addIssue({ code: "custom", path: ["domains", i], message: "El dominio está repetido" });
    });
    cfg.acceptedContrastPairs.forEach((p, i) => {
      if (cfg.acceptedContrastPairs.indexOf(p) !== i) ctx.addIssue({ code: "custom", path: ["acceptedContrastPairs", i], message: "El par está repetido" });
    });
    if (cfg.canonicalOrigin.startsWith(ORIGIN_PREFIX)) {
      const host = cfg.canonicalOrigin.slice(ORIGIN_PREFIX.length);
      if (!HostnameSchema.safeParse(host).success) {
        ctx.addIssue({ code: "custom", path: ["canonicalOrigin"], message: "El origen debe ser «https://» y un dominio, sin puerto, ruta ni barra final" });
      } else if (!cfg.domains.includes(host)) {
        ctx.addIssue({ code: "custom", path: ["canonicalOrigin"], message: "El dominio del origen debe estar en la lista de dominios" });
      }
    }
  });

export type TenantConfig = z.infer<typeof TenantConfigSchema>;
export type TenantConfigParseResult = { ok: true; config: TenantConfig } | { ok: false; issues: SchemaIssue[] };

/** Valida la configuración de un comercio; misma forma de resultado y de `issues` que `parseSite`. */
export function parseTenantConfig(input: unknown): TenantConfigParseResult {
  const result = TenantConfigSchema.safeParse(input, { error: z.locales.es().localeError });
  if (!result.success) {
    return { ok: false, issues: result.error.issues.map((i) => ({ path: toJsonPointer(i.path), message: i.message })) };
  }
  return { ok: true, config: result.data };
}
