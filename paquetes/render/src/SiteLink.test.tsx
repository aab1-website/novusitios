import { demoSiteA } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Link } from "@novusitios/esquema";
import { linkHref } from "./links.ts";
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

  it("un destino con barra invertida o caracteres de control no se enlaza hacia fuera", () => {
    for (const href of ["/\\evil.example/", "/a\\b/", "//evil.example/", "/a\n/", "/a\t/", "/a\u0000/"]) {
      const html = renderToStaticMarkup(<SiteLink href={href}>Texto</SiteLink>);
      expect(html).not.toContain("<a");
      expect(html).not.toContain("href");
      expect(html).toContain("Texto");
    }
  });

  it("las rutas internas válidas sí se enlazan", () => {
    for (const href of ["/nosotros/", "/nosotros/#equipo", "/"]) {
      expect(renderToStaticMarkup(<SiteLink href={href}>Ir</SiteLink>)).toContain("<a ");
    }
  });

  it("como enlace del texto con formato, el único atributo de <a> es href", () => {
    const html = renderToStaticMarkup(<RichText text="Vea [nosotros](/nosotros/)." legal={demoSiteA.legal} linkComponent={SiteLink} />);
    expect(html).toMatch(/<a href="\/nosotros\/?">nosotros<\/a>/);
  });

  it("con el destino inerte de `linkHref` dibuja un span, no un enlace", () => {
    const { href, external } = linkHref({ type: "telegrama", user: "x" } as unknown as Link);
    expect(renderToStaticMarkup(<SiteLink href={href} external={external}>Texto</SiteLink>)).toBe("<span>Texto</span>");
  });
});
