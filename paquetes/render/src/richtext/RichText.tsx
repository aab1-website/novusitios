import { RICH_LINK_TARGET_REGEX, RICH_TEXT_LIMITS, richTextComplexityIssue } from "@novusitios/esquema";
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

/**
 * Dibuja un texto con formato (CommonMark puro, sin GFM ni HTML en crudo) como elementos de React.
 * No inyecta HTML en cadena: el HTML en crudo se muestra como texto escapado.
 */
export function RichText({ text, legal, linkComponent }: RichTextProps): ReactNode {
  const Link = linkComponent ?? PlainLink;
  // Texto demasiado largo o con anidación abusiva: no se analiza, se dibuja como texto plano (React lo escapa).
  const analyzable = text.length <= RICH_TEXT_LIMITS.maxRenderLength && richTextComplexityIssue(text) === null;
  const parsed: Root = analyzable
    ? fromMarkdown(text)
    : { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: text }] }] };
  const tree: Root = applyReturnWindowToTree(parsed, legal);
  return <div className="prosa">{renderChildren(tree, Link, 0)}</div>;
}
