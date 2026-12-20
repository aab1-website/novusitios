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

/** Nivel base de los subtítulos del texto: `2` bajo un `h1` o sin título de bloque; `3` bajo un `h2`. */
export type RichTextHeadingBase = 2 | 3;

export type RichTextProps = {
  text: string;
  legal: ReturnWindowLegal;
  linkComponent?: ComponentType<RichTextLinkProps>;
  /**
   * Nivel del encabezado más alto del texto (el de menor número en el Markdown, y los de su mismo nivel o superior); los
   * más profundos usan el siguiente. Por omisión, 3.
   */
  headingBase?: RichTextHeadingBase;
  /** Texto breve y centrado: párrafos más juntos. */
  tight?: boolean;
};

const HEADING_TAGS = Object.freeze({ 2: "h2", 3: "h3", 4: "h4" } as const);

/** Contexto fijo de un dibujo: enlace y nivel base de los encabezados. */
type Env = {
  Link: ComponentType<RichTextLinkProps>;
  base: RichTextHeadingBase;
  /** Menor nivel de Markdown visto hasta ahora en este texto. Se comparte entre los tramos para que el resultado sea igual al del texto entero. */
  minDepth: number;
};

/** Crea el contexto de un dibujo completo (todos los tramos de un texto comparten el mismo). */
function newEnv(linkComponent: ComponentType<RichTextLinkProps> | undefined, base: RichTextHeadingBase): Env {
  return { Link: linkComponent ?? PlainLink, base, minDepth: Number.POSITIVE_INFINITY };
}

function renderChildren(parent: { children: Nodes[] }, env: Env, depth: number): ReactNode[] {
  return parent.children.map((child, index) => renderNode(child, env, index, depth + 1));
}

/** Lista blanca de nodos: un tipo desconocido nunca produce una etiqueta, solo su texto plano. */
function renderNode(node: Nodes, env: Env, key: number, depth: number): ReactNode {
  // Tope de profundidad: pasado ese nivel el nodo se aplana a texto, sin recursión.
  if (depth > MAX_TREE_DEPTH && "children" in node) return nodeToPlainText(node);
  switch (node.type) {
    case "text":
      return node.value;
    case "paragraph":
      if (isPendingReturnWindowParagraph(node)) {
        return (
          <p key={key} data-return-window="pending">
            {renderChildren(node, env, depth)}
          </p>
        );
      }
      return <p key={key}>{renderChildren(node, env, depth)}</p>;
    case "strong":
      return <strong key={key}>{renderChildren(node, env, depth)}</strong>;
    case "emphasis":
      return <em key={key}>{renderChildren(node, env, depth)}</em>;
    case "list": {
      const items = renderChildren(node, env, depth);
      return node.ordered === true ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    case "listItem":
      return <li key={key}>{renderChildren(node, env, depth)}</li>;
    case "break":
      return <br key={key} />;
    case "inlineCode":
      return <code key={key}>{node.value}</code>;
    case "heading": {
      // El menor nivel de Markdown visto hasta ahora (incluido este) sale en la base y los más profundos, un nivel por debajo:
      // el primero siempre queda en la base, nunca hay un salto y los hermanos conservan el mismo nivel. El estado va en `env`.
      env.minDepth = Math.min(env.minDepth, node.depth);
      const level = (node.depth <= env.minDepth ? env.base : env.base + 1) as 2 | 3 | 4;
      const Tag = HEADING_TAGS[level];
      return <Tag key={key}>{renderChildren(node, env, depth)}</Tag>;
    }
    case "blockquote":
      return <blockquote key={key}>{renderChildren(node, env, depth)}</blockquote>;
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
          <env.Link key={key} href={node.url}>
            {renderChildren(node, env, depth)}
          </env.Link>
        );
      }
      return <Fragment key={key}>{renderChildren(node, env, depth)}</Fragment>;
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
export function RichText({ text, legal, linkComponent, headingBase = 3, tight = false }: RichTextProps): ReactNode {
  const proseClass = tight ? "prosa prosa-tight" : "prosa";
  const env = newEnv(linkComponent, headingBase);
  const issue = text.length > RICH_TEXT_LIMITS.maxRenderLength ? "render-length" : richTextComplexityIssue(text);
  if (issue !== null && issue !== "chunk-length") {
    return <div className={proseClass}>{renderChildren(applyReturnWindowToTree(plainTree(text), legal), env, 0)}</div>;
  }
  return (
    <div className={proseClass}>
      {splitRichTextChunks(text).map((chunk, index) => (
        <Fragment key={index}>{renderChildren(applyReturnWindowToTree(chunkTree(chunk), legal), env, 0)}</Fragment>
      ))}
    </div>
  );
}

/** Solo para pruebas: analiza el texto entero de una vez, sin partirlo en tramos (referencia de equivalencia). */
export function renderWholeForTest({ text, legal, linkComponent, headingBase = 3 }: RichTextProps): ReactNode {
  const env = newEnv(linkComponent, headingBase);
  return <div className="prosa">{renderChildren(applyReturnWindowToTree(fromMarkdown(text), legal), env, 0)}</div>;
}
