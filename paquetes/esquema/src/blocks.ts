import { z } from "zod";
import { ActionSchema, ImageSchema, InternalLinkSchema } from "./links.ts";
import { AnchorSchema, IdSchema, SkuSchema, TEXT_LIMITS, plainText, richText } from "./primitives.ts";

const L = TEXT_LIMITS;
const title = plainText(L.title);
const subtitle = plainText(L.subtitle);

const HeroSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("hero"),
  title: plainText(80),
  subtitle: subtitle.optional(),
  image: ImageSchema,
  action: ActionSchema.optional(),
  anchor: AnchorSchema.optional(),
});

const CarouselSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("carousel"),
  title,
  action: ActionSchema.optional(),
  slides: z
    .array(z.strictObject({ id: IdSchema, image: ImageSchema, caption: title.optional() }))
    .min(1)
    .max(8),
});

const MediaTextSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("mediaText"),
  title: title.optional(),
  body: richText(4000),
  image: ImageSchema,
  imageSide: z.enum(["left", "right"]),
  imageAspect: z.enum(["1:1", "4:3", "3:2", "16:9"]),
  textAlign: z.enum(["left", "center", "right"]),
  showBrandLogo: z.boolean(),
  action: ActionSchema.optional(),
  anchor: AnchorSchema.optional(),
});

const BandSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("band"),
  title,
  subtitle: subtitle.optional(),
  image: ImageSchema,
});

const TextSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("text"),
  title: title.optional(),
  body: richText(8000),
  align: z.enum(["left", "center"]),
  showBrandLogo: z.boolean(),
  anchor: AnchorSchema.optional(),
});

const ImageBlockSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("image"),
  image: ImageSchema,
  aspect: z.enum(["21:10", "16:9", "4:3", "1:1"]),
  width: z.enum(["container", "full"]),
});

const CardsSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("cards"),
  title: title.optional(),
  columns: z.enum(["2", "3", "4"]),
  items: z
    .array(
      z.strictObject({
        id: IdSchema,
        title: plainText(80),
        summary: plainText(L.summary).optional(),
        image: ImageSchema,
        link: InternalLinkSchema,
      }),
    )
    .min(1)
    .max(12),
});

const ListSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("list"),
  title,
  subtitle: subtitle.optional(),
  items: z
    .array(z.strictObject({ id: IdSchema, title: plainText(80), text: plainText(L.item) }))
    .min(1)
    .max(12),
  anchor: AnchorSchema.optional(),
});

const LinkBarSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("linkBar"),
  label: plainText(L.label),
  items: z
    .array(z.strictObject({ id: IdSchema, label: plainText(L.label), link: InternalLinkSchema }))
    .min(1)
    .max(12),
});

const CategoriesSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("categories"),
  title: title.optional(),
  layout: z.enum(["carousel", "grid"]),
});

const ContactBlockSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("contact"),
  title: title.optional(),
  body: richText(2000).optional(),
  showBrandLogo: z.boolean(),
  phoneIds: z.array(IdSchema).max(6),
  emailIds: z.array(IdSchema).max(4),
  locationIds: z.array(IdSchema).max(10),
  image: ImageSchema.optional(),
  form: z
    .strictObject({
      title: title.optional(),
      intro: plainText(L.summary).optional(),
      subject: title,
      submitLabel: plainText(L.label),
    })
    .optional(),
});

const NewsSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("news"),
  title: title.optional(),
  limit: z.number().int().min(1).max(24).optional(),
});

const LegalDocumentSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("legalDocument"),
  document: z.enum(["returns", "privacy", "terms"]),
});

const FeaturedProductsSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("featuredProducts"),
  title: title.optional(),
  skus: z.array(SkuSchema).min(1).max(12),
});

const LocationsSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("locations"),
  title: title.optional(),
});

const GallerySchema = z.strictObject({
  id: IdSchema,
  type: z.literal("gallery"),
  title: title.optional(),
  images: z.array(ImageSchema).min(1).max(24),
});

const FaqSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("faq"),
  title: title.optional(),
  items: z
    .array(z.strictObject({ id: IdSchema, question: plainText(L.summary), answer: richText(2000) }))
    .min(1)
    .max(20),
});

/** Lista cerrada de tipos de bloque. */
export const BLOCK_TYPES = [
  "hero",
  "carousel",
  "mediaText",
  "band",
  "text",
  "image",
  "cards",
  "list",
  "linkBar",
  "categories",
  "contact",
  "news",
  "legalDocument",
  "featuredProducts",
  "locations",
  "gallery",
  "faq",
] as const;

export const BlockSchema = z.discriminatedUnion("type", [
  HeroSchema,
  CarouselSchema,
  MediaTextSchema,
  BandSchema,
  TextSchema,
  ImageBlockSchema,
  CardsSchema,
  ListSchema,
  LinkBarSchema,
  CategoriesSchema,
  ContactBlockSchema,
  NewsSchema,
  LegalDocumentSchema,
  FeaturedProductsSchema,
  LocationsSchema,
  GallerySchema,
  FaqSchema,
]);

export type Block = z.infer<typeof BlockSchema>;
export type BlockType = Block["type"];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;
