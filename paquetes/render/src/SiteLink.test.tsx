import { demoSiteA } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichText } from "./richtext/RichText.tsx";
import { SiteLink } from "./SiteLink.tsx";

describe("SiteLink", () => {
  it("un enlace interno solo lleva el href y la clase", () => {
    // Fuera de Next, `next/link` quita la barra final; con `trailingSlash` en la configuración la conserva.
    expect(renderToStaticMarkup(<SiteLink href="/nosotros/" className="x">Ir</SiteLink>)).toMatch(/^<a class="x" href="\/nosotros\/?">Ir<\/a>$/);
  });

  it("un enlace externo se abre aparte y sin referente", () => {
    const html = renderToStaticMarkup(
      <SiteLink href="https://wa.me/59170000001" external>
        WhatsApp
      </SiteLink>,
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("un destino interno que no empieza con una sola barra no se enlaza", () => {
    for (const href of ["//malo.example/", "javascript:alert(1)", "https://malo.example/", "x/"]) {
      const html = renderToStaticMarkup(<SiteLink href={href}>Texto</SiteLink>);
      expect(html).not.toContain("<a");
      expect(html).not.toContain("href");
      expect(html).toContain("Texto");
    }
  });

  it("como enlace del texto con formato, el único atributo de <a> es href", () => {
    const html = renderToStaticMarkup(<RichText text="Vea [nosotros](/nosotros/)." legal={demoSiteA.legal} linkComponent={SiteLink} />);
    expect(html).toMatch(/<a href="\/nosotros\/?">nosotros<\/a>/);
  });
});
