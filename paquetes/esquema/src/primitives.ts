import { z } from "zod";

/** Límites de longitud de los textos del esquema, en caracteres. */
export const TEXT_LIMITS = {
  label: 40,
  short: 80,
  title: 120,
  subtitle: 160,
  summary: 300,
  item: 600,
  seoTitle: 70,
  seoDescription: 160,
} as const;

const MSG_TRIM = "Sin espacios al inicio ni al final";
const MSG_CONTROL = "Sin saltos de línea ni caracteres de control";
const MSG_NFC = "El texto debe estar normalizado (NFC)";

/** Destino permitido de un enlace dentro de un texto con formato: ruta interna con ancla opcional. */
export const RICH_LINK_TARGET_REGEX = /^\/([a-z0-9-]+\/)*(#[a-z][a-z0-9-]{0,39})?$/;

/** Marcador literal que el render del bloque 3 reemplaza por el plazo de devolución. */
export const RETURN_WINDOW_MARKER = "{{returnWindow}}";

function hasControlChars(s: string, allowNewline: boolean): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code === 0x0a && allowNewline) continue;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Forma única del enlace en línea `[texto](destino)`; el grupo 1 captura el destino. */
const INLINE_LINK_SOURCE = "\\[[^\\[\\]\\n]*\\]\\(([^)\\n]*)\\)";

/** Destinos `](destino)` de los enlaces con formato de un texto, en orden de aparición. */
export function markdownLinkTargets(text: string): string[] {
  const targets: string[] = [];
  const re = new RegExp(INLINE_LINK_SOURCE, "g");
  let m: RegExpExecArray | null = re.exec(text);
  while (m !== null) {
    targets.push(m[1] ?? "");
    m = re.exec(text);
  }
  return targets;
}

/** Texto simple de 1 a `max` caracteres: sin espacios en los bordes, sin controles y en NFC. */
export function plainText(max: number): z.ZodString {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s === s.trim(), { message: MSG_TRIM })
    .refine((s) => !hasControlChars(s, false), { message: MSG_CONTROL })
    .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC });
}

/** Texto con formato (admite saltos de línea); rechaza HTML, imágenes, URL externas y destinos fuera del sitio. */
export function richText(max: number): z.ZodString {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s === s.trim(), { message: MSG_TRIM })
    .refine((s) => !hasControlChars(s, true), { message: "Sin caracteres de control (solo se admite el salto de línea)" })
    .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC })
    .refine((s) => !/<\S/.test(s), { message: "No se admite HTML ni un «<» pegado a otro texto; escriba un espacio después de «<»" })
    .refine((s) => !s.includes("!["), { message: "No se admiten imágenes dentro del texto" })
    .refine((s) => !/https?:\/\/|www\./i.test(s), { message: "No se admiten direcciones externas" })
    .refine((s) => !/\b(mailto|tel|sms|xmpp|javascript|data|vbscript):(?!\s|$)/i.test(s), {
      message: "No se admiten enlaces a correos, teléfonos ni esquemas externos; use los datos de contacto",
    })
    .refine((s) => !/[[\]]/.test(s.replace(new RegExp(INLINE_LINK_SOURCE, "g"), "")), {
      message: "Solo se admiten enlaces con la forma [texto](/ruta/)",
    })
    .refine((s) => markdownLinkTargets(s).every((t) => RICH_LINK_TARGET_REGEX.test(t)), {
      message: "Los enlaces solo pueden apuntar a una dirección interna terminada en «/», con ancla opcional",
    });
}

export const IdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Identificador inválido: minúsculas, cifras, «_» o «-», de 1 a 40 caracteres");

/** Texto alternativo; la cadena vacía marca una imagen decorativa. */
export const AltTextSchema = z
  .string()
  .max(300)
  .refine((s) => s === s.trim(), { message: MSG_TRIM })
  .refine((s) => !hasControlChars(s, false), { message: MSG_CONTROL })
  .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC });

export const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, "Color inválido: use #rrggbb en minúsculas");

export const MediaRefSchema = z.string().regex(/^med_[0-9a-f]{64}$/, "Referencia de medio inválida");

export const InternalPathSchema = z
  .string()
  .max(200)
  .regex(/^\/([a-z0-9-]+\/)*$/, "Dirección inválida: minúsculas, cifras y guiones, entre barras");

export const AnchorSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "Ancla inválida");

export const IsoDateSchema = z.iso.date();

export const EmailSchema = z
  .email()
  .max(254)
  .refine((s) => s === s.toLowerCase(), { message: "El correo debe estar en minúsculas" });

/** Teléfono boliviano con prefijo de país, fijo o celular. */
export const BoPhoneSchema = z.string().regex(/^591[2-467]\d{7}$/, "Teléfono inválido: 591 más 8 dígitos");

/** Celular boliviano con prefijo de país. */
export const BoMobileSchema = z.string().regex(/^591[67]\d{7}$/, "Celular inválido: 591 más un celular de 8 dígitos");

export const NitSchema = z
  .string()
  .min(5)
  .max(20)
  .regex(/^\d+(-\d+)*$/, "NIT inválido: dígitos separados por guiones simples");

export const SkuSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, "SKU inválido");

export const SocialUserSchema = z.string().regex(/^[\w.]{1,30}$/, "Usuario de red social inválido");

export type MediaRef = z.infer<typeof MediaRefSchema>;
export type InternalPath = z.infer<typeof InternalPathSchema>;
