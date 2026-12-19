import { RICH_LINK_TARGET_REGEX } from "@novusitios/esquema";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes, Root } from "mdast";
import { Fragment, type ComponentType, type ReactNode } from "react";
import { nodeToPlainText } from "./plainText.ts";
import { applyReturnWindowToTree, isPendingReturnWindowParagraph, type ReturnWindowLegal } from "./returnWindow.ts";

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

function renderChildren(parent: { children: Nodes[] }, Link: ComponentType<RichTextLinkProps>): ReactNode[] {
  return parent.children.map((child, index) => renderNode(child, Link, index));
}

/** Lista blanca de nodos: un tipo desconocido nunca produce una etiqueta, solo su texto plano. */
function renderNode(node: Nodes, Link: ComponentType<RichTextLinkProps>, key: number): ReactNode {
  switch (node.type) {
    case "text":
      return node.value;
    case "paragraph":
      if (isPendingReturnWindowParagraph(node)) {
        return (
          <p key={key} data-return-window="pending">
            {renderChildren(node, Link)}
          </p>
        );
      }
      return <p key={key}>{renderChildren(node, Link)}</p>;
    case "strong":
      return <strong key={key}>{renderChildren(node, Link)}</strong>;
    case "emphasis":
      return <em key={key}>{renderChildren(node, Link)}</em>;
    case "list": {
      const items = renderChildren(node, Link);
      return node.ordered === true ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case "listItem":
      return <li key={key}>{renderChildren(node, Link)}</li>;
    case "break":
      return <br key={key} />;
    case "inlineCode":
      return <code key={key}>{node.value}</code>;
    case "heading":
      return node.depth <= 3 ? <h3 key={key}>{renderChildren(node, Link)}</h3> : <h4 key={key}>{renderChildren(node, Link)}</h4>;
    case "blockquote":
      return <blockquote key={key}>{renderChildren(node, Link)}</blockquote>;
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
            {renderChildren(node, Link)}
          </Link>
        );
      }
      return <Fragment key={key}>{renderChildren(node, Link)}</Fragment>;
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
  const tree: Root = applyReturnWindowToTree(fromMarkdown(text), legal);
  return <div className="prosa">{renderChildren(tree, Link)}</div>;
}
