// Entrada del formulario de contacto: validación estricta en el borde. El asunto no se admite: sale del sitio.

import { z } from "zod";
import { hasControlChars, IdSchema } from "@novusitios/esquema";

/** Topes de largo de cada campo (los mismos que anuncia el formulario). */
export const CONTACT_LIMITS = Object.freeze({
  name: Object.freeze({ min: 3, max: 120 }),
  email: Object.freeze({ max: 160 }),
  phone: Object.freeze({ min: 6, max: 20 }),
  message: Object.freeze({ min: 10, max: 2000 }),
});

/** Controles C1 y controles de dirección del texto, que `hasControlChars` no cubre. */
const C1_CONTROLS = /[\u0080-\u009F]/;
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/;
/** Teléfono: dígitos, espacios, «+», «-» y paréntesis, con al menos 6 dígitos. */
const PHONE = new RegExp(`^(?=(?:[^0-9]*[0-9]){6})[0-9 +()-]{${CONTACT_LIMITS.phone.min},${CONTACT_LIMITS.phone.max}}$`);

const isSingleLine = (value: string): boolean => !hasControlChars(value, false) && !C1_CONTROLS.test(value) && !BIDI_CONTROLS.test(value);
/** En el mensaje solo se admiten el salto de línea y la tabulación. */
const isMessageText = (value: string): boolean => !hasControlChars(value.replaceAll("\t", ""), true) && !C1_CONTROLS.test(value);

export const ContactInputSchema = z.strictObject({
  blockId: IdSchema,
  name: z.string().trim().min(CONTACT_LIMITS.name.min).max(CONTACT_LIMITS.name.max).refine(isSingleLine),
  email: z.string().trim().max(CONTACT_LIMITS.email.max).pipe(z.email()),
  // Opcional: un formulario sin JavaScript lo envía vacío.
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || PHONE.test(value))
    .optional(),
  // Un navegador envía los saltos de línea como CRLF: se cuentan y se guardan como uno solo.
  message: z
    .string()
    .transform((value) => value.replaceAll("\r\n", "\n").trim())
    .pipe(z.string().min(CONTACT_LIMITS.message.min).max(CONTACT_LIMITS.message.max).refine(isMessageText)),
  /** Campo trampa: una persona lo deja vacío. */
  website: z.literal("").optional(),
});

export type ContactInput = z.infer<typeof ContactInputSchema>;
