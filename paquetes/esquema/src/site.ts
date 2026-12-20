import { z } from "zod";
import { BlockSchema } from "./blocks.ts";
import { ImageSchema, InternalLinkSchema, LinkSchema } from "./links.ts";
import { fromJsonPointer } from "./pointer.ts";
import { BoMobileSchema, BoPhoneSchema, EmailSchema, HexColorSchema, IdSchema, IsoDateSchema, MediaRefSchema, NitSchema, SocialUserSchema, TEXT_LIMITS, InternalPathSchema, plainText, richText } from "./primitives.ts";
import { validateSiteReferences } from "./references.ts";
import { RoutesSchema } from "./routes.ts";

/** Versión actual del esquema del sitio. */
export const CURRENT_SCHEMA_VERSION = 1 as const;

/** Versiones del esquema que el paquete sabe leer. */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];

/** Único idioma admitido; el `<html lang>` del armazón sale de aquí. */
export const SITE_LOCALE = "es-BO" as const;

const L = TEXT_LIMITS;

export const BrandSchema = z.strictObject({
  name: plainText(80),
  tagline: plainText(L.title).optional(),
  logoOnLight: MediaRefSchema,
  logoOnDark: MediaRefSchema.optional(),
  favicon: MediaRefSchema.optional(),
});

export const LegalSchema = z.strictObject({
  legalName: plainText(L.subtitle).optional(),
  taxId: NitSchema.optional(),
  // «pending» se escribe así porque el esquema no admite null.
  returnWindow: z.union([z.literal("pending"), z.number().int().min(1).max(365)]),
  returnWindowPendingText: plainText(L.summary),
  documents: z
    .array(
      z.strictObject({
        id: IdSchema,
        kind: z.enum(["returns", "privacy", "terms"]),
        title: plainText(L.subtitle),
        body: richText(30000),
      }),
    )
    .max(3),
});

const SocialNetworkSchema = z.enum(["facebook", "instagram", "tiktok"]);

export const ContactSchema = z.strictObject({
  phones: z.array(z.strictObject({ id: IdSchema, number: BoPhoneSchema, display: plainText(30) })).max(6),
  emails: z.array(z.strictObject({ id: IdSchema, address: EmailSchema, label: plainText(60).optional() })).max(4),
  whatsapp: BoMobileSchema.optional(),
  social: z.array(z.strictObject({ network: SocialNetworkSchema, user: SocialUserSchema })).max(6),
});

export const LocationSchema = z.strictObject({
  id: IdSchema,
  name: plainText(80),
  address: plainText(L.subtitle).optional(),
  city: plainText(80).optional(),
  hours: z.array(plainText(80)).max(7),
  note: plainText(200).optional(),
  phoneIds: z.array(IdSchema).max(6),
});

export const ThemeSchema = z.strictObject({
  colors: z.strictObject({
    background: HexColorSchema,
    text: HexColorSchema,
    ink: HexColorSchema,
    primary: HexColorSchema,
    primaryDark: HexColorSchema,
    primarySoft: HexColorSchema,
    surface: HexColorSchema,
    accent: HexColorSchema,
    line: HexColorSchema,
    success: HexColorSchema,
  }),
  font: z.enum(["nunito-sans", "lora", "montserrat", "source-serif"]),
  bodyWeight: z.enum(["light", "regular"]),
  radius: z.enum(["none", "soft", "rounded"]),
  density: z.enum(["compact", "normal", "spacious"]),
});

export const SeoSchema = z.strictObject({
  titleTemplate: plainText(L.seoTitle).refine((s) => s.split("%s").length === 2, { message: "Debe contener «%s» exactamente una vez" }),
  defaultTitle: plainText(L.seoTitle),
  defaultDescription: plainText(L.seoDescription),
  shareImage: MediaRefSchema.optional(),
  locale: z.literal(SITE_LOCALE),
});

const NavChildSchema = z.strictObject({ id: IdSchema, label: plainText(L.label), link: InternalLinkSchema });

export const NavItemSchema = z.strictObject({
  id: IdSchema,
  label: plainText(L.label),
  link: InternalLinkSchema,
  children: z.array(NavChildSchema).max(12),
  autoChildren: z.literal("productCategories").optional(),
});

export const FooterSchema = z.strictObject({
  links: z.array(z.strictObject({ id: IdSchema, label: plainText(L.label), link: LinkSchema })).max(8),
  showLocations: z.boolean(),
  copyright: plainText(L.subtitle),
});

export const PageSchema = z.strictObject({
  id: IdSchema,
  path: InternalPathSchema,
  seo: z.strictObject({
    title: plainText(L.seoTitle).optional(),
    description: plainText(L.seoDescription).optional(),
    index: z.boolean(),
  }),
  blocks: z.array(BlockSchema).max(30),
});

export const NewsItemSchema = z.strictObject({
  id: IdSchema,
  title: plainText(L.subtitle),
  date: IsoDateSchema,
  // PLAN: el plan escribe solo «image»; se usa Image ({media, alt?}) como en el resto de las imágenes de contenido.
  image: ImageSchema,
  summary: plainText(L.summary),
  link: InternalLinkSchema,
});

const TitleOnlySchema = z.strictObject({ title: plainText(L.seoTitle) });

export const SystemPagesSchema = z.strictObject({
  shop: z.strictObject({
    title: plainText(L.seoTitle),
    // PLAN: el plan escribe solo «heroImage»; se usa Image ({media, alt?}).
    heroImage: ImageSchema,
    categoriesTitle: plainText(80),
    productsTitle: plainText(80),
    seo: z.strictObject({ title: plainText(L.seoTitle).optional(), description: plainText(L.seoDescription).optional() }),
  }),
  productCategory: z.strictObject({
    descriptionTemplate: plainText(L.subtitle).refine((s) => s.split("{category}").length === 2, { message: "Debe contener «{category}» exactamente una vez" }),
  }),
  product: z.strictObject({ relatedTitle: plainText(80) }),
  cart: TitleOnlySchema,
  checkout: TitleOnlySchema,
  order: TitleOnlySchema,
  search: z.strictObject({ title: plainText(L.seoTitle), placeholder: plainText(80) }),
  notFound: z.strictObject({ eyebrow: plainText(L.label).optional(), title: plainText(L.title), body: plainText(L.summary) }),
  error: z.strictObject({ title: plainText(L.title), body: plainText(L.summary) }),
});

/** Objeto del sitio sin validaciones cruzadas: sirve para extender y enumerar rutas. */
export const SiteObjectSchema = z.strictObject({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  brand: BrandSchema,
  legal: LegalSchema,
  contact: ContactSchema,
  locations: z.array(LocationSchema).max(50),
  theme: ThemeSchema,
  seo: SeoSchema,
  navigation: z.array(NavItemSchema).max(8),
  footer: FooterSchema,
  pages: z.array(PageSchema).min(1).max(50),
  news: z.array(NewsItemSchema).max(100),
  systemPages: SystemPagesSchema,
  routes: RoutesSchema,
});

export const SiteSchema = SiteObjectSchema.superRefine((site, ctx) => {
  for (const issue of validateSiteReferences(site)) {
    ctx.addIssue({ code: "custom", message: issue.message, path: fromJsonPointer(issue.path) });
  }
});

export type Site = z.infer<typeof SiteSchema>;
