import type { Block, BlockType, Site } from "@novusitios/esquema";
import { unstable_rethrow } from "next/navigation";
import type { ReactElement, ReactNode } from "react";
import type { PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { Band } from "./Band.tsx";
import { Categories } from "./Categories.tsx";
import { Cards } from "./Cards.tsx";
import { Carousel } from "./Carousel.tsx";
import { Contact } from "./Contact.tsx";
import { Faq } from "./Faq.tsx";
import { FeaturedProducts } from "./FeaturedProducts.tsx";
import { Gallery } from "./Gallery.tsx";
import { Hero } from "./Hero.tsx";
import { ImageBlock } from "./ImageBlock.tsx";
import { LegalDocument } from "./LegalDocument.tsx";
import { LinkBar } from "./LinkBar.tsx";
import { ListBlock } from "./ListBlock.tsx";
import { Locations } from "./Locations.tsx";
import { MediaText } from "./MediaText.tsx";
import { News } from "./News.tsx";
import { TextBlock } from "./TextBlock.tsx";
import { BlockBoundary } from "./BlockBoundary.tsx";
import type { BlockComponent } from "./types.ts";

/** Un componente por tipo de bloque: el tipo obliga a tener los 17. */
export const BLOCK_COMPONENTS: { readonly [K in BlockType]: BlockComponent<K> } = Object.freeze({
  hero: Hero,
  carousel: Carousel,
  mediaText: MediaText,
  band: Band,
  text: TextBlock,
  image: ImageBlock,
  cards: Cards,
  list: ListBlock,
  linkBar: LinkBar,
  categories: Categories,
  contact: Contact,
  news: News,
  legalDocument: LegalDocument,
  featuredProducts: FeaturedProducts,
  locations: Locations,
  gallery: Gallery,
  faq: Faq,
});

type Rest = { ctx: RenderContext; data: PageData; headingLevel: 1 | 2 };

/** Dibuja un bloque; un tipo desconocido (dato que se saltó el esquema) se omite en lugar de romper la página. */
function renderBlock(block: Block, rest: Rest): ReactElement | null {
  switch (block.type) {
    case "hero":
      return BLOCK_COMPONENTS.hero({ block, ...rest });
    case "carousel":
      return BLOCK_COMPONENTS.carousel({ block, ...rest });
    case "mediaText":
      return BLOCK_COMPONENTS.mediaText({ block, ...rest });
    case "band":
      return BLOCK_COMPONENTS.band({ block, ...rest });
    case "text":
      return BLOCK_COMPONENTS.text({ block, ...rest });
    case "image":
      return BLOCK_COMPONENTS.image({ block, ...rest });
    case "cards":
      return BLOCK_COMPONENTS.cards({ block, ...rest });
    case "list":
      return BLOCK_COMPONENTS.list({ block, ...rest });
    case "linkBar":
      return BLOCK_COMPONENTS.linkBar({ block, ...rest });
    case "categories":
      return BLOCK_COMPONENTS.categories({ block, ...rest });
    case "contact":
      return BLOCK_COMPONENTS.contact({ block, ...rest });
    case "news":
      return BLOCK_COMPONENTS.news({ block, ...rest });
    case "legalDocument":
      return BLOCK_COMPONENTS.legalDocument({ block, ...rest });
    case "featuredProducts":
      return BLOCK_COMPONENTS.featuredProducts({ block, ...rest });
    case "locations":
      return BLOCK_COMPONENTS.locations({ block, ...rest });
    case "gallery":
      return BLOCK_COMPONENTS.gallery({ block, ...rest });
    case "faq":
      return BLOCK_COMPONENTS.faq({ block, ...rest });
    default: {
      const unknownBlock: never = block;
      void unknownBlock;
      return null;
    }
  }
}

/**
 * Indica si el bloque, ya dibujado, lleva un título que usa el nivel de título que se le dio (el `h1` es del primero).
 * Debe coincidir con lo que cada componente dibuja: lo vigila la prueba de un solo `h1` por página.
 */
function usesHeadingLevel(block: Block, site: Site): boolean {
  switch (block.type) {
    case "hero":
    case "carousel":
    case "band":
    case "list":
      return true;
    case "mediaText":
    case "text":
    case "cards":
    case "contact":
    case "news":
    case "gallery":
    case "faq":
    case "locations":
    case "categories":
    case "featuredProducts":
      return block.title !== undefined;
    case "legalDocument":
      return site.legal.documents.some((d) => d.kind === block.document);
    case "image":
    case "linkBar":
      return false;
    default: {
      const unknownBlock: never = block;
      void unknownBlock;
      return false;
    }
  }
}

/** Bloques que ocupan la parte alta de la página bajo la cabecera transparente. */
const TOP_BLOCK_TYPES: readonly BlockType[] = Object.freeze(["hero", "carousel", "band"] as const);

type Page = Site["pages"][number];

/**
 * Dibuja los bloques de una página. El `h1` es siempre el primer título del documento: lo usa el primer bloque dibujado si
 * aporta un título; si no, se agrega antes de él un `h1` solo para lectores de pantalla y todos los bloques usan `h2` (y sus
 * elementos `h2` o `h3`, sin saltos de nivel). Si el primer bloque dibujado no es un héroe, un carrusel o una franja, se agrega el
 * espaciador bajo la cabecera fija. Los bloques sin nada que mostrar, o que lanzan al dibujarse, se omiten (`onBlockError` los avisa;
 * si no se pasa, se registra solo el tipo y la posición del bloque). Las señales de control de Next y de React no se tragan.
 */
export type BlockErrorInfo = { blockId: string; blockType: BlockType; error: unknown };

/** Mensaje de `SuspenseException`, que `use()` lanza en React 19 (el paquete de cliente de producción lo minifica como código 460; en el servidor conserva el texto).
 * El signo de número va escapado para que la regla F2 de colores no lo confunda con un color. */
const SUSPENSE_EXCEPTION = /^(Suspense Exception:|Minified React error \u0023460;)/;

/**
 * Vuelve a lanzar lo que no es un fallo del bloque: `notFound()`, `redirect()` y demás señales de Next
 * (`unstable_rethrow`, ver `next/dist/docs/app/api-reference/functions/unstable_rethrow.md`), las promesas lanzadas y la
 * excepción de suspensión de `use()`.
 */
function rethrowControlSignals(error: unknown): void {
  unstable_rethrow(error);
  if (typeof (error as { then?: unknown } | null | undefined)?.then === "function") throw error;
  if (error instanceof Error && SUSPENSE_EXCEPTION.test(error.message)) throw error;
}

export function BlockRenderer({ page, ctx, data, onBlockError }: { page: Page; ctx: RenderContext; data: PageData; onBlockError?: (info: BlockErrorInfo) => void }): ReactNode {
  let h1Taken = false;
  const rendered: { block: Block; element: ReactElement }[] = [];
  for (const [position, block] of page.blocks.entries()) {
    const isFirst = rendered.length === 0;
    let element: ReactElement | null;
    try {
      element = renderBlock(block, { ctx, data, headingLevel: isFirst ? 1 : 2 });
    } catch (error) {
      rethrowControlSignals(error);
      // Un bloque que falla se omite: la página y los demás bloques siguen. Quien llama decide cómo registrarlo.
      if (onBlockError) onBlockError({ blockId: block.id, blockType: block.type, error });
      // Una línea JSON, sin datos personales ni contenido: ni el mensaje del error ni la pila.
      else console.error(JSON.stringify({ severity: "ERROR", message: "Bloque con error", blockType: block.type, index: position }));
      element = null;
    }
    if (element === null) continue;
    // Solo el primer bloque dibujado puede llevar el `h1`: uno posterior lo dejaría después de otros títulos.
    if (isFirst) h1Taken = usesHeadingLevel(block, ctx.site);
    rendered.push({ block, element });
  }
  const first = rendered[0]?.block;
  const startsBelowHeader = first !== undefined && TOP_BLOCK_TYPES.includes(first.type);
  return (
    <>
      {!h1Taken && <h1 className="sr-only">{page.seo.title ?? ctx.site.seo.defaultTitle}</h1>}
      {!startsBelowHeader && <HeaderSpacer />}
      {rendered.map(({ block, element }, index) => (
        // `data-heroe` solo en el primer bloque: vuelve transparente la cabecera mientras se está arriba de la página.
        <section key={block.id} data-block={block.type} data-heroe={index === 0 && startsBelowHeader ? "" : undefined} id={"anchor" in block ? block.anchor : undefined}>
          <BlockBoundary>{element}</BlockBoundary>
        </section>
      ))}
    </>
  );
}
