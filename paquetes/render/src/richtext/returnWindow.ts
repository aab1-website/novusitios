import { RETURN_WINDOW_MARKER, type Site } from "@novusitios/esquema";
import type { Nodes, Paragraph, Root } from "mdast";
import { nodeToPlainText } from "./plainText.ts";

export type ReturnWindowLegal = Pick<Site["legal"], "returnWindow" | "returnWindowPendingText">;

/** Profundidad máxima del árbol que se recorre y se dibuja; más abajo el nodo se aplana a texto. */
export const MAX_TREE_DEPTH = 16;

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

function pendingParagraph(legal: ReturnWindowLegal): Paragraph {
  const replacement: Paragraph = {
    type: "paragraph",
    children: [{ type: "text", value: legal.returnWindowPendingText }],
  };
  PENDING_PARAGRAPHS.add(replacement);
  return replacement;
}

/**
 * Paso estructural. Un `paragraph`, un `heading` o un `code` cuyo texto plano contiene el marcador:
 * - con «pending» se reemplaza entero por el párrafo del aviso del comercio;
 * - con un número, un `paragraph` o `heading` con el marcador partido por el formato se aplana a texto plano.
 * El aplanado pierde el formato y los enlaces de ese nodo (negrita, cursiva, enlaces): es el costo de no dejar nunca
 * el marcador visible.
 */
function transformStructure(node: Nodes, legal: ReturnWindowLegal, depth = 0): void {
  if (!("children" in node)) return;
  const children = node.children as Nodes[];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child === undefined) continue;
    if (depth + 1 > MAX_TREE_DEPTH && "children" in child) {
      // Tope de profundidad: el nodo se aplana a texto (el marcador lo retira después `sweepValues`).
      children[i] = { type: "text", value: nodeToPlainText(child) };
      continue;
    }
    const replaceable = child.type === "paragraph" || child.type === "heading" || child.type === "code";
    if (replaceable && containsMarker(child)) {
      if (legal.returnWindow === "pending") {
        // Nunca se inventa un número ni se deja una frase cortada.
        children[i] = pendingParagraph(legal);
        continue;
      }
      if (child.type !== "code") {
        transformStructure(child, legal, depth + 1);
        if (containsMarker(child)) {
          child.children = [{ type: "text", value: replaceMarker(nodeToPlainText(child), String(legal.returnWindow)) }];
        }
        continue;
      }
    }
    transformStructure(child, legal, depth + 1);
  }
}

/** Quita o sustituye el marcador hasta que no quede ninguno: quitar una ocurrencia puede formar otra. */
function replaceMarkerFully(value: string, replacement: string): string {
  let result = value;
  // Cada vuelta que cambia el valor lo acorta o lo mantiene sin ese marcador; la cota evita cualquier ciclo.
  for (let i = 0; i <= value.length && result.includes(RETURN_WINDOW_MARKER); i += 1) {
    result = replaceMarker(result, replacement);
  }
  return result;
}

/**
 * Red de seguridad: recorre todos los nodos con `value` (texto, código en línea, bloque de código, HTML en crudo
 * o cualquier otro) y elimina el marcador (con «pending») o lo sustituye por el número, repitiendo hasta que no
 * quede ninguno. Con «pending», un nodo `html` con el marcador se trata como un párrafo: se reemplaza entero por
 * el aviso, para que quitar el marcador no una los trozos de alrededor (`1{{returnWindow}}5` no debe dar «15»).
 */
export function sweepValues(root: Nodes, legal: ReturnWindowLegal): void {
  const pending = legal.returnWindow === "pending";
  // Pila explícita: un árbol muy profundo no debe desbordar la pila de llamadas.
  const stack: Nodes[] = [root];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if ("value" in node && typeof node.value === "string") {
      if (pending && node.type === "html" && node.value.includes(RETURN_WINDOW_MARKER)) {
        const target = node as unknown as Record<string, unknown>;
        delete target.value;
        target.type = "paragraph";
        target.children = [{ type: "text", value: legal.returnWindowPendingText }];
        PENDING_PARAGRAPHS.add(node);
        continue;
      }
      (node as { value: string }).value = replaceMarkerFully(node.value, pending ? "" : String(legal.returnWindow));
    }
    if ("children" in node) {
      for (const child of node.children as Nodes[]) stack.push(child);
    }
  }
}

/**
 * Aplica el plazo de devolución a un árbol de Markdown, sin inventar nunca un número ni dejar visible el marcador.
 * - Con un número: cada marcador `{{returnWindow}}` se sustituye por ese número.
 * - Con `"pending"`: todo párrafo, encabezado o bloque de código que contenga el marcador se reemplaza entero por
 *   el aviso del comercio.
 * Modifica el árbol recibido y lo devuelve.
 */
export function applyReturnWindowToTree(tree: Root, legal: ReturnWindowLegal): Root {
  if (legal.returnWindow === "pending") {
    transformStructure(tree, legal);
    sweepValues(tree, legal);
  } else {
    // Primero se sustituyen los marcadores completos (conservan el formato); los partidos se aplanan después.
    sweepValues(tree, legal);
    transformStructure(tree, legal);
  }
  return tree;
}
