import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLATFORM_TEXTS } from "../texts.ts";
import { NotFoundFromContext } from "./NotFoundFromContext.tsx";
import { NotFoundTextsProvider } from "./NotFoundTextsProvider.tsx";

describe("NotFoundFromContext", () => {
  it("con proveedor usa los textos del comercio", () => {
    const html = renderToStaticMarkup(
      <NotFoundTextsProvider texts={{ eyebrow: "Error 404", title: "Nada por aquí", body: "Cuerpo de prueba", shopTitle: "Tienda", shopHref: "/tienda/" }}>
        <NotFoundFromContext />
      </NotFoundTextsProvider>,
    );
    expect(html).toContain("Nada por aquí");
    expect(html).toContain("Error 404");
    expect(html).toMatch(/href="\/tienda\/?"/);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    // Se dibuja dentro del armazón: el espacio previo evita que la cabecera fija lo tape.
    expect(html.indexOf("h-[76px]")).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("h-[76px]")).toBeLessThan(html.indexOf("<h1"));
  });

  it("sin proveedor usa el texto genérico de la plataforma", () => {
    const html = renderToStaticMarkup(<NotFoundFromContext />);
    expect(html).toContain(PLATFORM_TEXTS.notFoundGeneric);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });
});
