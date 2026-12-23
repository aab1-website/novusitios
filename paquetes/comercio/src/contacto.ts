// Entrada del formulario de contacto: validación estricta en el borde. El asunto no se admite: sale del sitio.

import { z } from "zod";
import { IdSchema } from "@novusitios/esquema";

/** Topes de largo de cada campo (los mismos que anuncia el formulario). */
export const CONTACT_LIMITS = Object.freeze({
  name: Object.freeze({ min: 3, max: 120 }),
  email: Object.freeze({ max: 160 }),
  phone: Object.freeze({ max: 30 }),
  message: Object.freeze({ min: 10, max: 2000 }),
});

export const ContactInputSchema = z.strictObject({
  blockId: IdSchema,
  name: z.string().trim().min(CONTACT_LIMITS.name.min).max(CONTACT_LIMITS.name.max),
  email: z.string().trim().max(CONTACT_LIMITS.email.max).pipe(z.email()),
  // Opcional: un formulario sin JavaScript lo envía vacío.
  phone: z.string().trim().max(CONTACT_LIMITS.phone.max).optional(),
  // Un navegador envía los saltos de línea como CRLF: se cuentan y se guardan como uno solo.
  message: z
    .string()
    .transform((value) => value.replaceAll("\r\n", "\n").trim())
    .pipe(z.string().min(CONTACT_LIMITS.message.min).max(CONTACT_LIMITS.message.max)),
  /** Campo trampa: una persona lo deja vacío. */
  website: z.literal("").optional(),
});

export type ContactInput = z.infer<typeof ContactInputSchema>;
