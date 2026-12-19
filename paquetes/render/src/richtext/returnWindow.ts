import { RETURN_WINDOW_MARKER, type Site } from "@novusitios/esquema";
import type { Nodes, Paragraph, Root } from "mdast";
import { nodeToPlainText } from "./plainText.ts";

export type ReturnWindowLegal = Pick<Site["legal"], "returnWindow" | "returnWindowPendingText">;

/** Párrafos que sustituyeron al original por el aviso de plazo pendiente (los dibuja con `data-return-window`). */
const PENDING_PARAGRAPHS = new WeakSet<object>();

/** Indica si un párrafo es el aviso de plazo pendiente. */
export function isPendingReturnWindowParagraph(node: object): boolean {
  return PENDING_PARAGRAPHS.has(node);
}

function containsMarker(node: Nodes): boolean {
  return nodeToPlainText(node).includes(RETURN_WINDOW_MARKER);
}

function replaceMarker(value: string, replacement: string): string {
  return value.split(RETURN_WINDOW_MARKER).join(replacement);
}

function walk(node: Nodes, legal: ReturnWindowLegal): void {
  if (!("children" in node)) {
    // Texto, código en línea y bloque de código: solo con un número se sustituye el marcador.
    if (legal.returnWindow !== "pending" && (node.type === "text" || node.type === "inlineCode" || node.type === "code")) {
      node.value = replaceMarker(node.value, String(legal.returnWindow));
    }
    return;
  }
  const children = node.children as Nodes[];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child === undefined) continue;
    if (child.type === "paragraph" && containsMarker(child)) {
      if (legal.returnWindow === "pending") {
        // Un párrafo con el marcador se reemplaza entero: nunca se inventa un número ni se deja una frase cortada.
        const replacement: Paragraph = {
          type: "paragraph",
          children: [{ type: "text", value: legal.returnWindowPendingText }],
        };
        PENDING_PARAGRAPHS.add(replacement);
        children[i] = replacement;
        continue;
      }
      walk(child, legal);
      // Si el marcador quedó partido entre nodos (por ejemplo, con énfasis en medio), se aplana a texto plano.
      if (containsMarker(child)) {
        child.children = [{ type: "text", value: replaceMarker(nodeToPlainText(child), String(legal.returnWindow)) }];
      }
      continue;
    }
    walk(child, legal);
  }
}

/**
 * Aplica el plazo de devolución a un árbol de Markdown, sin inventar nunca un número.
 * - Con un número: cada marcador `{{returnWindow}}` se sustituye por ese número.
 * - Con `"pending"`: todo párrafo que contenga el marcador se reemplaza entero por el aviso del comercio.
 * Modifica el árbol recibido y lo devuelve.
 */
export function applyReturnWindowToTree(tree: Root, legal: ReturnWindowLegal): Root {
  // PLAN: solo se tratan párrafos con el marcador; un encabezado o un bloque de código con el marcador, con
  // «pending», conserva el texto literal (el esquema de texto simple y el bloque 6 deben rechazarlo).
  walk(tree, legal);
  return tree;
}
