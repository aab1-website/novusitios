import type { Block } from "@novusitios/esquema";
import type { ReactNode } from "react";

/**
 * PLAN: dibujo provisional del PR C: una sección vacía por bloque, con su tipo y su ancla.
 * El PR D lo reemplaza por los 17 componentes de bloque.
 */
export function BlockRenderer({ blocks }: { blocks: readonly Block[] }): ReactNode {
  return blocks.map((block) => <section key={block.id} data-block={block.type} id={"anchor" in block ? block.anchor : undefined} />);
}
