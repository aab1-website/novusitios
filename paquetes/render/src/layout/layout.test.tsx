import { RESERVED_ANCHORS, type Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver, type MediaResolver } from "../media.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { Breadcrumbs } from "./Breadcrumbs.tsx";
import { Footer } from "./Footer.tsx";
import { Header } from "./Header.tsx";
import { HeaderSpacer } from "./HeaderSpacer.tsx";
import { SkipLink } from "./SkipLink.tsx";

const ctxFor = (site: Site, currentPath = "", media: MediaResolver = nullMediaResolver): RenderContext => ({ site, media, env: "staging", currentPath });
const category = (slug: string, name: string): CatalogCategory => ({ slug, name, parentSlug: null, description: null, image: null });
const fileMedia: MediaResolver = { resolve: (ref) => ({ src: `/archivos/${ref.slice(-4)}.png`, width: 200, height: 60, alt: "" }) };

describe("Header", () => {
  it("dibuja la navegación del sitio, los íconos con nombre y el botón del menú", () => {
    const html = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA)} categories={[]} />);
    for (const item of demoSiteA.navigation) expect(html).toContain(item.label);
    expect(html).toContain('aria-label="Buscar productos"');
    expect(html).toContain('aria-label="Carrito"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="menu-movil"');
    expect(html).toContain('aria-label="Abrir menú"');
    // Sin archivo de logotipo, la marca se escribe como texto.
    expect(html).toContain(demoSiteA.brand.name);
    expect(html).not.toContain("<img");
  });

  it("las direcciones de búsqueda y carrito salen de `routes` de cada comercio", () => {
    const b = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteB)} categories={[]} />);
    expect(b).toMatch(/href="\/busqueda\/?"/);
    expect(b).toMatch(/href="\/canasta\/?"/);
    const a = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA)} categories={[]} />);
    expect(a).toMatch(/href="\/buscar\/?"/);
    expect(a).toMatch(/href="\/carrito\/?"/);
  });

  it("autoChildren toma las categorías raíz y las enlaza con el prefijo del comercio", () => {
    const html = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteB)} categories={[category("tazas", "Tazas"), category("Mala Dirección", "Mala")]} />);
    expect(html).toContain("Tazas");
    expect(html).toMatch(/href="\/catalogo\/tazas\/?"/);
    // Un identificador inválido no se enlaza.
    expect(html).not.toContain("Mala");
  });

  it("marca el enlace activo según la dirección recibida; la portada solo coincide consigo misma", () => {
    const onAbout = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA, "/nosotros/")} categories={[]} />);
    expect(onAbout.split('aria-current="page"').length - 1).toBe(1);
    const onHome = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA, "/")} categories={[]} />);
    expect(onHome.split('aria-current="page"').length - 1).toBe(1);
    const none = renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA, "")} categories={[]} />);
    expect(none).not.toContain("aria-current");
  });

  it("un enlace inerte (sin destino) nunca se marca como página activa", () => {
    // Un tipo de enlace desconocido (dato que se saltó el esquema) se resuelve al destino inerte.
    const inertItem = { id: "nav-inert", label: "Sin enlace", link: { type: "bogus" }, children: [] } as unknown as Site["navigation"][number];
    const site: Site = { ...demoSiteA, navigation: [...demoSiteA.navigation, inertItem] };
    const html = renderToStaticMarkup(<Header ctx={ctxFor(site, "/nosotros/")} categories={[]} />);
    expect(html).toContain("Sin enlace");
    expect(html.split('aria-current="page"').length - 1).toBe(1);
    // El destino inerte se dibuja como `<span>`, que no lleva `aria-current` pero sí el subrayado de la página activa.
    const end = html.indexOf(">Sin enlace<");
    expect(end).toBeGreaterThan(-1);
    const inertSpan = html.slice(html.lastIndexOf("<span", end), end + 1);
    // El subrayado de la página activa no se aplica; el de `hover:` es solo del puntero y se ignora.
    expect(inertSpan.replaceAll(/hover:underline[\w-]*(?:-\[[^\]]*\])?/g, "")).not.toContain("underline");
  });

  it("con archivos de logotipo dibuja el claro y el oscuro", () => {
    const site: Site = { ...demoSiteA, brand: { ...demoSiteA.brand, logoOnDark: demoSiteA.brand.logoOnLight } };
    const html = renderToStaticMarkup(<Header ctx={ctxFor(site, "", fileMedia)} categories={[]} />);
    expect(html.split("<img").length - 1).toBe(2);
    expect(html).toContain(`alt="${demoSiteA.brand.name}"`);
  });
});

describe("Footer", () => {
  it("dibuja los enlaces del pie, las ubicaciones y los derechos", () => {
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />);
    // Un enlace general de teléfono se omite si una ubicación ya muestra ese número (véase la prueba de teléfonos).
    for (const link of demoSiteA.footer.links) if (link.link.type !== "phone") expect(html).toContain(link.label);
    expect(html).toContain(`© ${demoSiteA.footer.copyright}`);
    for (const location of demoSiteA.locations) expect(html).toContain(location.name);
    expect(html).toContain('href="mailto:hola@demo-a.example"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("el pie muestra los teléfonos de cada ubicación", () => {
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />);
    expect(html).toContain('href="tel:+59122000001"');
  });

  it("cada número se lee una sola vez: visible y enlazado en su ubicación, sin repetirlo en el enlace general", () => {
    const count = (html: string, text: string): number => html.split(text).length - 1;
    // El número ya está en una ubicación: el enlace general del pie se omite.
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />);
    expect(count(html, "+591 2 2000001")).toBe(1);
    expect(count(html, 'href="tel:+59122000001"')).toBe(1);
    expect(html).not.toContain(">Teléfono<");
    // Sin enlace general el resultado es el mismo.
    const site: Site = { ...demoSiteA, footer: { ...demoSiteA.footer, links: demoSiteA.footer.links.filter((l) => l.link.type !== "phone") } };
    const without = renderToStaticMarkup(<Footer ctx={ctxFor(site)} />);
    expect(count(without, "+591 2 2000001")).toBe(1);
    expect(count(without, 'href="tel:+59122000001"')).toBe(1);
  });

  it("un teléfono del enlace general que ninguna ubicación muestra aparece con su número visible", () => {
    const site: Site = { ...demoSiteA, footer: { ...demoSiteA.footer, links: [{ id: "foot-phone", label: "Teléfono", link: { type: "phone", number: "59170000001" } }] } };
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(site)} />);
    expect(html.split("+591 70000001").length - 1).toBe(1);
    expect(html.split('href="tel:+59170000001"').length - 1).toBe(1);
    expect(html).not.toContain(">Teléfono<");
    // Un número que no está en los contactos se muestra tal cual.
    const unknown: Site = { ...demoSiteA, footer: { ...demoSiteA.footer, links: [{ id: "foot-phone", label: "Teléfono", link: { type: "phone", number: "59170000009" } }] } };
    expect(renderToStaticMarkup(<Footer ctx={ctxFor(unknown)} />)).toContain(">59170000009<");
  });

  it("toda ubicación se dibuja, también la que solo tiene nombre y teléfonos o solo horarios", () => {
    const onlyPhones = { id: "loc-solo-tel", name: "Solo teléfono", hours: [], phoneIds: ["phone-1"] };
    const onlyHours = { id: "loc-solo-hor", name: "Solo horario", hours: ["Lun a Vie 9:00 a 12:00"], phoneIds: [] };
    const site: Site = { ...demoSiteA, locations: [onlyPhones, onlyHours], footer: { ...demoSiteA.footer, links: [], showLocations: true } };
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(site)} />);
    expect(html).toContain("Solo teléfono");
    expect(html).toContain('href="tel:+59170000001"');
    expect(html.split("+591 70000001").length - 1).toBe(1);
    expect(html).toContain("Solo horario");
    expect(html).toContain("Lun a Vie 9:00 a 12:00");
  });

  it("separa las direcciones de los horarios y rotula los horarios", () => {
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />);
    expect(html).toContain(PLATFORM_TEXTS.hoursLabel);
    expect(html.split(PLATFORM_TEXTS.hoursLabel).length - 1).toBe(1);
    expect(html).toContain("Calle Ficticia 123");
  });

  it("sin `showLocations` no dibuja ubicaciones", () => {
    const site: Site = { ...demoSiteA, footer: { ...demoSiteA.footer, showLocations: false } };
    const html = renderToStaticMarkup(<Footer ctx={ctxFor(site)} />);
    for (const location of demoSiteA.locations) expect(html).not.toContain(location.name);
  });

  it("la marca no reserva un recuadro fijo: texto a su ancho e imagen con alto fijo y ancho automático", () => {
    const brandTag = (html: string): string => /<[a-z]+ data-brand=""[^>]*>/.exec(html)?.[0] ?? "";
    for (const html of [renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />), renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA)} categories={[]} />)]) {
      expect(brandTag(html)).not.toMatch(/\bw-\[|\bh-\[|aspect-/);
    }
    for (const html of [renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA, "", fileMedia)} />), renderToStaticMarkup(<Header ctx={ctxFor(demoSiteA, "", fileMedia)} categories={[]} />)]) {
      expect(html).toMatch(/<img[^>]*class="[^"]*\bw-auto\b/);
      expect(html).not.toMatch(/<img[^>]*class="[^"]*\bw-\[/);
    }
  });

  it("con archivo de logotipo lo usa; sin él, escribe la marca", () => {
    expect(renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA, "", fileMedia)} />)).toContain("<img");
    expect(renderToStaticMarkup(<Footer ctx={ctxFor(demoSiteA)} />)).not.toContain("<img");
  });
});

describe("Breadcrumbs, SkipLink y HeaderSpacer", () => {
  it("una miga con destino de barra invertida no se enlaza", () => {
    const html = renderToStaticMarkup(<Breadcrumbs items={[{ label: "Mala", href: "/\\evil.example/" }, { label: "Chales" }]} />);
    expect(html).not.toContain("<a ");
    expect(html).toContain("Mala");
  });

  it("las migas enlazan todo salvo el último elemento, que es la página actual", () => {
    const html = renderToStaticMarkup(<Breadcrumbs items={[{ label: "Tienda", href: "/tienda/" }, { label: "Chales" }]} />);
    expect(html).toContain('aria-label="Ruta de navegación"');
    expect(html).toMatch(/<a [^>]*href="\/tienda\/?"/);
    expect(html).toContain('<span aria-current="page"');
    expect(html.split("<a ").length - 1).toBe(1);
  });

  it("el enlace de salto apunta al contenido principal", () => {
    expect(renderToStaticMarkup(<SkipLink />)).toContain('href="#contenido"');
  });

  it("el espaciador es decorativo", () => {
    expect(renderToStaticMarkup(<HeaderSpacer />)).toContain('aria-hidden="true"');
  });
});

describe("armazón: anclas reservadas", () => {
  /** Los `id` fijos que escribe el armazón en su código (literales `id="..."`). */
  const fixedIds = (file: string): string[] => [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/\bid="([^"]+)"/g)].map((m) => m[1] ?? "");

  it("todo `id` fijo de `DocumentShell.tsx` y de `HeaderClient.tsx` está en RESERVED_ANCHORS, y cada reservada se usa", () => {
    const ids = [...fixedIds("./DocumentShell.tsx"), ...fixedIds("./HeaderClient.tsx")];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(RESERVED_ANCHORS, id).toContain(id);
    for (const reserved of RESERVED_ANCHORS) expect(ids, reserved).toContain(reserved);
  });
});
