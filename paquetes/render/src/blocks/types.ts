import type { BlockOf, BlockType } from "@novusitios/esquema";
import type { ReactElement } from "react";
import type { PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";

/** Lo que recibe el componente de un bloque. `headingLevel` es 1 solo para el primer bloque con título de la página. */
export type BlockProps<K extends BlockType> = { block: BlockOf<K>; ctx: RenderContext; data: PageData; headingLevel: 1 | 2 };

/** Un componente de bloque es síncrono y devuelve `null` si no hay nada que dibujar (la sección se omite). */
export type BlockComponent<K extends BlockType> = (props: BlockProps<K>) => ReactElement | null;
