import type { Nodes } from "mdast";

/**
 * Texto plano de un nodo y de sus descendientes. De una imagen toma su texto alternativo.
 * Es una función propia para no sumar una dependencia: el árbol viene de `mdast-util-from-markdown`.
 */
export function nodeToPlainText(root: Nodes): string {
  // Pila explícita: un árbol muy profundo no debe desbordar la pila de llamadas.
  let out = "";
  const stack: Nodes[] = [root];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node.type === "image" || node.type === "imageReference") {
      out += node.alt ?? "";
    } else if ("value" in node && typeof node.value === "string") {
      out += node.value;
    } else if ("children" in node) {
      const children = node.children as Nodes[];
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child !== undefined) stack.push(child);
      }
    }
  }
  return out;
}
