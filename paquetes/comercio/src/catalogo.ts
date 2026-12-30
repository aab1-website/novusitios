// Catálogo del comercio: esquemas estrictos y validación por registro (un registro inválido se descarta, no tumba el catálogo).

import { z } from "zod";
import { canonicalJson, plainText, ROUTE_SLUG_REGEX } from "@novusitios/esquema";

const SlugSchema = z.string().regex(ROUTE_SLUG_REGEX, "Identificador de ruta inválido");

/** Ruta del propio sitio: empieza con una sola «/», sin barra invertida, sin controles ni espacios. */
function isSameSiteSrc(src: string): boolean {
  if (!src.startsWith("/") || src.startsWith("//")) return false;
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (code === 0x5c || code <= 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return true;
}

export const CommerceImageSchema = z.strictObject({
  src: z.string().max(300).refine(isSameSiteSrc, { message: "La imagen debe ser una ruta interna sin espacios" }),
  // En NFC, como los demás textos: el catálogo validado se resume con el JSON canónico, que rechaza otra forma.
  alt: z.string().max(200).refine((s) => s === s.normalize("NFC"), { message: "El texto debe estar normalizado (NFC)" }),
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
});

export const CommerceCategorySchema = z.strictObject({
  slug: SlugSchema,
  name: plainText(120),
  parentSlug: SlugSchema.nullable(),
  description: plainText(500).nullable(),
  image: CommerceImageSchema.nullable(),
});

/** Tope del precio (Bs 100 millones): con 30 líneas de 10 unidades el total sigue siendo un entero seguro. */
export const MAX_PRICE_CENTS = 10_000_000_000;

export const CommerceProductSchema = z.strictObject({
  slug: SlugSchema,
  name: plainText(160),
  sku: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/, "SKU inválido"),
  /** Precio en centavos de boliviano: entero seguro no negativo. Única fuente del precio. */
  priceCents: z.number().int().safe().min(0).max(MAX_PRICE_CENTS),
  inStock: z.boolean(),
  categorySlugs: z.array(SlugSchema).max(20),
  /** Sin mínimo: un producto puede no tener foto y el render dibuja un marcador en su lugar. */
  images: z.array(CommerceImageSchema).max(12),
});

export type CommerceImage = z.infer<typeof CommerceImageSchema>;
export type CommerceCategory = z.infer<typeof CommerceCategorySchema>;
export type CommerceProduct = z.infer<typeof CommerceProductSchema>;

export type ValidCatalog = { categories: CommerceCategory[]; products: CommerceProduct[] };
export type DiscardedRecord = { kind: "category" | "product"; index: number; reason: string };

function reasonOf(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "Registro inválido";
  const path = first.path.length > 0 ? `${first.path.join(".")}: ` : "";
  return `${path}${first.message}`;
}

/**
 * Motivo por el que un registro ya validado no tiene JSON canónico (texto sin NFC o con un sustituto UTF-16 suelto), o
 * `null`. El catálogo validado se resume con ese formato: un solo registro así impediría cargar el comercio.
 */
function canonicalProblem(record: unknown): string | null {
  try {
    canonicalJson(record, { allowNull: true });
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Valida un catálogo crudo registro por registro. Descarta cada registro inválido, los slugs repetidos
 * (queda el primero) y los productos con categorías desconocidas; devuelve además el motivo de cada descarte.
 */
export function validateCatalog(raw: unknown): { catalog: ValidCatalog; discarded: DiscardedRecord[] } {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const discarded: DiscardedRecord[] = [];
  const categories: CommerceCategory[] = [];
  const categorySlugs = new Set<string>();

  asArray(source.categories).forEach((item, index) => {
    const parsed = CommerceCategorySchema.safeParse(item);
    const problem = parsed.success ? canonicalProblem(parsed.data) : reasonOf(parsed.error);
    if (!parsed.success || problem !== null) {
      discarded.push({ kind: "category", index, reason: problem! });
    } else if (categorySlugs.has(parsed.data.slug)) {
      discarded.push({ kind: "category", index, reason: "Identificador repetido" });
    } else {
      categorySlugs.add(parsed.data.slug);
      categories.push(parsed.data);
    }
  });

  const products: CommerceProduct[] = [];
  const productSlugs = new Set<string>();
  asArray(source.products).forEach((item, index) => {
    const parsed = CommerceProductSchema.safeParse(item);
    const problem = parsed.success ? canonicalProblem(parsed.data) : reasonOf(parsed.error);
    if (!parsed.success || problem !== null) {
      discarded.push({ kind: "product", index, reason: problem! });
    } else if (productSlugs.has(parsed.data.slug)) {
      discarded.push({ kind: "product", index, reason: "Identificador repetido" });
    } else if (parsed.data.categorySlugs.some((slug) => !categorySlugs.has(slug))) {
      discarded.push({ kind: "product", index, reason: "Categoría desconocida" });
    } else {
      productSlugs.add(parsed.data.slug);
      products.push(parsed.data);
    }
  });

  return { catalog: { categories, products }, discarded };
}
