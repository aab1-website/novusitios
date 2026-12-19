import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, BlockSchema, type BlockOf, type BlockType } from "./blocks.ts";
import { LINK_TYPES } from "./links.ts";
import { fakeImage } from "./fixtures/media.ts";

const img = fakeImage(1, "Imagen");
const link = { type: "internal", path: "/x/" } as const;

const validBlocks: { [T in BlockType]: BlockOf<T> } = {
  hero: { id: "b", type: "hero", title: "Título", subtitle: "Sub", image: img, action: { label: "Ir", link }, anchor: "inicio" },
  carousel: { id: "b", type: "carousel", title: "Título", slides: [{ id: "s1", image: img, caption: "Pie" }] },
  mediaText: {
    id: "b",
    type: "mediaText",
    body: "Texto",
    image: img,
    imageSide: "left",
    imageAspect: "4:3",
    textAlign: "left",
    showBrandLogo: false,
  },
  band: { id: "b", type: "band", title: "Título", image: img },
  text: { id: "b", type: "text", body: "Texto", align: "left", showBrandLogo: false },
  image: { id: "b", type: "image", image: img, aspect: "16:9", width: "full" },
  cards: { id: "b", type: "cards", columns: "3", items: [{ id: "c1", title: "Uno", image: img, link }] },
  list: { id: "b", type: "list", title: "Título", items: [{ id: "i1", title: "Uno", text: "Texto" }] },
  linkBar: { id: "b", type: "linkBar", label: "Barra", items: [{ id: "i1", label: "Uno", link }] },
  categories: { id: "b", type: "categories", layout: "grid" },
  contact: { id: "b", type: "contact", showBrandLogo: true, phoneIds: [], emailIds: [], locationIds: [] },
  news: { id: "b", type: "news", limit: 5 },
  legalDocument: { id: "b", type: "legalDocument", document: "privacy" },
  featuredProducts: { id: "b", type: "featuredProducts", skus: ["A-1"] },
  locations: { id: "b", type: "locations" },
  gallery: { id: "b", type: "gallery", images: [img] },
  faq: { id: "b", type: "faq", items: [{ id: "q1", question: "¿Sí?", answer: "Sí." }] },
};

/** Una clave obligatoria (distinta de `type`) que se elimina para provocar el error. */
const requiredKey: Record<BlockType, string> = {
  hero: "image",
  carousel: "slides",
  mediaText: "body",
  band: "image",
  text: "body",
  image: "image",
  cards: "items",
  list: "items",
  linkBar: "items",
  categories: "layout",
  contact: "phoneIds",
  news: "id",
  legalDocument: "document",
  featuredProducts: "skus",
  locations: "id",
  gallery: "images",
  faq: "items",
};

/** Un valor fuera de límite para cada tipo. */
const overLimit: Record<BlockType, (b: Record<string, unknown>) => Record<string, unknown>> = {
  hero: (b) => ({ ...b, title: "a".repeat(81) }),
  carousel: (b) => ({ ...b, slides: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, image: img })) }),
  mediaText: (b) => ({ ...b, body: "a".repeat(4001) }),
  band: (b) => ({ ...b, title: "a".repeat(121) }),
  text: (b) => ({ ...b, body: "a".repeat(8001) }),
  image: (b) => ({ ...b, aspect: "9:16" }),
  cards: (b) => ({ ...b, items: Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, title: "Uno", image: img, link })) }),
  list: (b) => ({ ...b, items: Array.from({ length: 13 }, (_, i) => ({ id: `i${i}`, title: "Uno", text: "Texto" })) }),
  linkBar: (b) => ({ ...b, items: Array.from({ length: 13 }, (_, i) => ({ id: `i${i}`, label: "Uno", link })) }),
  categories: (b) => ({ ...b, layout: "lista" }),
  contact: (b) => ({ ...b, phoneIds: Array.from({ length: 7 }, (_, i) => `p${i}`) }),
  news: (b) => ({ ...b, limit: 25 }),
  legalDocument: (b) => ({ ...b, document: "otro" }),
  featuredProducts: (b) => ({ ...b, skus: Array.from({ length: 13 }, (_, i) => `S${i}`) }),
  locations: (b) => ({ ...b, title: "a".repeat(121) }),
  gallery: (b) => ({ ...b, images: Array.from({ length: 25 }, () => img) }),
  faq: (b) => ({ ...b, items: Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, question: "¿Sí?", answer: "Sí." })) }),
};

describe("bloques", () => {
  it("la tabla de casos válidos cubre exactamente BLOCK_TYPES", () => {
    expect(Object.keys(validBlocks).sort()).toEqual([...BLOCK_TYPES].sort());
    expect(Object.keys(requiredKey).sort()).toEqual([...BLOCK_TYPES].sort());
    expect(Object.keys(overLimit).sort()).toEqual([...BLOCK_TYPES].sort());
    expect(BLOCK_TYPES).toHaveLength(17);
  });

  for (const type of BLOCK_TYPES) {
    describe(type, () => {
      const valid = validBlocks[type] as Record<string, unknown>;
      it("el caso válido pasa", () => {
        expect(BlockSchema.safeParse(valid).success).toBe(true);
      });
      it("rechaza una clave desconocida", () => {
        expect(BlockSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
      });
      it("rechaza un campo obligatorio faltante", () => {
        const rest = Object.fromEntries(Object.entries(valid).filter(([k]) => k !== requiredKey[type]));
        expect(BlockSchema.safeParse(rest).success).toBe(false);
      });
      it("rechaza un valor fuera de límite", () => {
        expect(BlockSchema.safeParse(overLimit[type](valid)).success).toBe(false);
      });
    });
  }

  it("carousel con 0 diapositivas falla", () => {
    expect(BlockSchema.safeParse({ ...validBlocks.carousel, slides: [] }).success).toBe(false);
  });
  it("un type desconocido falla", () => {
    expect(BlockSchema.safeParse({ id: "b", type: "marquee" }).success).toBe(false);
  });
  it("LINK_TYPES y BLOCK_TYPES no comparten nombres", () => {
    const blockTypes: readonly string[] = BLOCK_TYPES;
    expect(LINK_TYPES.filter((t) => blockTypes.includes(t))).toEqual([]);
  });
});
