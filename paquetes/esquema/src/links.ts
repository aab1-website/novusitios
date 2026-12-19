import { z } from "zod";
import { AltTextSchema, AnchorSchema, BoMobileSchema, BoPhoneSchema, EmailSchema, InternalPathSchema, MediaRefSchema, SocialUserSchema, plainText, TEXT_LIMITS } from "./primitives.ts";

/** Tipos de enlace; no pueden coincidir con ningún tipo de bloque. */
export const LINK_TYPES = ["internal", "whatsapp", "social", "phone", "email"] as const;

export const InternalLinkSchema = z.strictObject({
  type: z.literal("internal"),
  path: InternalPathSchema,
  anchor: AnchorSchema.optional(),
});

export const LinkSchema = z.discriminatedUnion("type", [
  InternalLinkSchema,
  z.strictObject({ type: z.literal("whatsapp"), number: BoMobileSchema }),
  z.strictObject({ type: z.literal("social"), network: z.enum(["facebook", "instagram", "tiktok"]), user: SocialUserSchema }),
  z.strictObject({ type: z.literal("phone"), number: BoPhoneSchema }),
  z.strictObject({ type: z.literal("email"), address: EmailSchema }),
]);

/** Imagen del registro de medios; `alt` reemplaza el texto alternativo base para este uso. */
export const ImageSchema = z.strictObject({
  media: MediaRefSchema,
  alt: AltTextSchema.optional(),
});

export const ActionSchema = z.strictObject({
  label: plainText(TEXT_LIMITS.label),
  link: LinkSchema,
});

export type Link = z.infer<typeof LinkSchema>;
export type InternalLink = z.infer<typeof InternalLinkSchema>;
export type Image = z.infer<typeof ImageSchema>;
export type Action = z.infer<typeof ActionSchema>;
