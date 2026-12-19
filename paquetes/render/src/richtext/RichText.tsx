import { RICH_LINK_TARGET_REGEX, RICH_TEXT_LIMITS, richTextComplexityIssue, splitRichTextChunks } from "@novusitios/esquema";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes, Root } from "mdast";
import { Fragment, type ComponentType, type ReactNode } from "react";
import { nodeToPlainText } from "./plainText.ts";
import { MAX_TREE_DEPTH, applyReturnWindowToTree, isPendingReturnWindowParagraph, type ReturnWindowLegal } from "./returnWindow.ts";

export type RichTextLinkProps = { href: string; children: ReactNode };

/** Enlace interno por omisión; el PR de las piezas fijas lo sustituye por `SiteLink`. */
function PlainLink({ href, children }: RichTextLinkProps): ReactNode {
  return <a href={href}>{children}</a>;
}

export type RichTextProps = {
  text: string;
  legal: ReturnWindowLegal;
  linkComponent?: ComponentType<RichTextLinkProps>;
};

function renderChildren(parent: { children: Nodes[] }, Link: ComponentType<RichTextLinkProps>, depth: number): ReactNode[] {
  return parent.children.map((child, index) => renderNode(child, Link, index, depth + 1));
}

/** Lista blanca de nodos: un tipo desconocido nunca produce una etiqueta, solo su texto plano. */
function renderNode(node: Nodes, Link: ComponentType<RichTextLinkProps>, key: number, depth: number): ReactNode {
  // Tope de profundidad: pasado ese nivel el nodo se aplana a texto, sin recursión.
  if (depth > MAX_TREE_DEPTH && "children" in node) return nodeToPlainText(node);
  switch (node.type) {
    case "text":
      return node.value;
    case "paragraph":
      if (isPendingReturnWindowParagraph(node)) {
        return (
          <p key={key} data-return-window="pending">
            {renderChildren(node, Link, depth)}
          </p>
        );
      }
      return <p key={key}>{renderChildren(node, Link, depth)}</p>;
    case "strong":
      return <strong key={key}>{renderChildren(node, Link, depth)}</strong>;
    case "emphasis":
      return <em key={key}>{renderChildren(node, Link, depth)}</em>;
    case "list": {
      const items = renderChildren(node, Link, depth);
      return node.ordered === true ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case "listItem":
      return <li key={key}>{renderChildren(node, Link, depth)}</li>;
    case "break":
      return <br key={key} />;
    case "inlineCode":
      return <code key={key}>{node.value}</code>;
    case "heading":
      return node.depth <= 3 ? <h3 key={key}>{renderChildren(node, Link, depth)}</h3> : <h4 key={key}>{renderChildren(node, Link, depth)}</h4>;
    case "blockquote":
      return <blockquote key={key}>{renderChildren(node, Link, depth)}</blockquote>;
    case "thematicBreak":
      return <hr key={key} />;
    case "code":
      return (
        <pre key={key}>
          <code>{node.value}</code>
        </pre>
      );
    case "link":
      // Solo un destino interno validado produce enlace; si no, queda el texto.
      if (RICH_LINK_TARGET_REGEX.test(node.url)) {
        return (
          <Link key={key} href={node.url}>
            {renderChildren(node, Link, depth)}
          </Link>
        );
      }
      return <Fragment key={key}>{renderChildren(node, Link, depth)}</Fragment>;
    default:
      // html, image, imageReference, linkReference, definition y todo tipo desconocido: texto plano.
      return nodeToPlainText(node);
  }
}

/** Árbol de un solo párrafo con el texto tal cual: React lo escapa al dibujarlo. */
function plainTree(text: string): Root {
  return { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: text }] }] };
}

/** Tramo analizable: lo interpreta el parser; si supera un tope, queda como párrafo de texto plano. */
function chunkTree(chunk: string): Root {
  return richTextComplexityIssue(chunk) === null ? fromMarkdown(chunk) : plainTree(chunk);
}

/**
 * Dibuja un texto con formato (CommonMark puro, sin GFM ni HTML en crudo) como elementos de React.
 * No inyecta HTML en cadena: el HTML en crudo se muestra como texto escapado.
 * El texto se analiza por tramos de primer nivel (`splitRichTextChunks`): el tiempo queda acotado por la longitud total
 * por el tamaño máximo de tramo. Un texto demasiado largo, con totales abusivos o un tramo demasiado largo se dibuja
 * como texto plano (todo el texto o solo ese tramo).
 */
export function RichText({ text, legal, linkComponent }: RichTextProps): ReactNode {
  const Link = linkComponent ?? PlainLink;
  const issue = text.length > RICH_TEXT_LIMITS.maxRenderLength ? "render-length" : richTextComplexityIssue(text);
  if (issue !== null && issue !== "chunk-length") {
    return <div className="prosa">{renderChildren(applyReturnWindowToTree(plainTree(text), legal), Link, 0)}</div>;
  }
  return (
    <div className="prosa">
      {splitRichTextChunks(text).map((chunk, index) => (
        <Fragment key={index}>{renderChildren(applyReturnWindowToTree(chunkTree(chunk), legal), Link, 0)}</Fragment>
      ))}
    </div>
  );
}

/** Solo para pruebas: analiza el texto entero de una vez, sin partirlo en tramos (referencia de equivalencia). */
export function renderWholeForTest({ text, legal, linkComponent }: RichTextProps): ReactNode {
  const Link = linkComponent ?? PlainLink;
  return <div className="prosa">{renderChildren(applyReturnWindowToTree(fromMarkdown(text), legal), Link, 0)}</div>;
}
