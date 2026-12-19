import type { Nodes } from "mdast";

/**
 * Texto plano de un nodo y de sus descendientes. De una imagen toma su texto alternativo.
 * Es una función propia para no sumar una dependencia: el árbol viene de `mdast-util-from-markdown`.
 */
export function nodeToPlainText(node: Nodes): string {
  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node) {
    let out = "";
    for (const child of node.children) out += nodeToPlainText(child);
    return out;
  }
  return "";
}
