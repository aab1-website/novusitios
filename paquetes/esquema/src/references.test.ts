import { describe, expect, it } from "vitest";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";
import { parseSite } from "./parse.ts";
import { RESERVED_ANCHORS } from "./primitives.ts";
import { validateSiteReferences } from "./references.ts";
import type { Site } from "./site.ts";
import { SiteSchema } from "./site.ts";

type Page = Site["pages"][number];

function mutate(base: Site, fn: (site: Site) => void): Site {
  const site = structuredClone(base);
  fn(site);
  return site;
}

function paths(site: Site): string[] {
  return validateSiteReferences(site).map((i) => i.path);
}

function issueAt(site: Site, path: string) {
  return validateSiteReferences(site).find((i) => i.path === path);
}

const page = (site: Site, path: string): Page => {
  const found = site.pages.find((p) => p.path === path);
  if (found === undefined) throw new Error(`Falta la página ${path}`);
  return found;
};

/** Cuerpo de un bloque `text` de B, el de /contacto/. */
function setContactText(site: Site, body: string): void {
  const block = site.pages[1]!.blocks[0]!;
  if (block.type !== "text") throw new Error("Se esperaba un bloque text");
  block.body = body;
}

function setHeroLink(site: Site, path: string, anchor?: string): void {
  const block = site.pages[0]!.blocks[0]!;
  if (block.type !== "hero" || block.action === undefined) throw new Error("Se esperaba un hero con acción");
  block.action.link = anchor === undefined ? { type: "internal", path } : { type: "internal", path, anchor };
}

describe("los datos de prueba son válidos", () => {
  it("A y B no tienen issues", () => {
    expect(validateSiteReferences(demoSiteA)).toEqual([]);
    expect(validateSiteReferences(demoSiteB)).toEqual([]);
    expect(SiteSchema.safeParse(demoSiteA).success).toBe(true);
    expect(SiteSchema.safeParse(demoSiteB).success).toBe(true);
  });
});

describe("R1 a R3", () => {
  it("R1: id de página repetido", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.id = "home"));
    expect(paths(site)).toContain("/pages/1/id");
  });
  it("R2: dirección de página repetida", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[2]!.path = "/nosotros/"));
    expect(paths(site)).toContain("/pages/2/path");
  });
  it("R3: sin página «/»", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[0]!.path = "/inicio/"));
    expect(paths(site)).toContain("/pages");
  });
  it("R3: dos páginas «/»", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/"));
    expect(paths(site)).toContain("/pages");
    expect(paths(site)).toContain("/pages/1/path");
  });
});

describe("R4: páginas y rutas de sistema", () => {
  it("rechaza una dirección reservada por la plataforma", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/api/x/"));
    expect(issueAt(site, "/pages/1/path")?.message).toBe("La dirección está reservada por la plataforma");
  });
  it("rechaza una página en la ruta interna reservada", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/sitio-interno/x/"));
    expect(issueAt(site, "/pages/1/path")?.message).toBe("La dirección está reservada por la plataforma");
  });
  it("rechaza una dirección igual a una ruta fija", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/tienda/"));
    expect(issueAt(site, "/pages/1/path")?.message).toBe("La dirección ya la usa la página de sistema «shop»");
  });
  it("rechaza una dirección dentro de un prefijo", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/product/lana/"));
    expect(issueAt(site, "/pages/1/path")?.message).toBe("La dirección queda dentro del prefijo «productPrefix»");
  });
  it("admite /pago/ayuda/ y la base de un prefijo", () => {
    // Los enlaces a /nosotros/ quedan huérfanos al cambiar la dirección; solo importa que no haya issue en la página.
    expect(paths(mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/pago/ayuda/")))).not.toContain("/pages/1/path");
    expect(paths(mutate(demoSiteA, (s) => void (s.pages[1]!.path = "/product/")))).not.toContain("/pages/1/path");
  });
});

describe("R5 y R6", () => {
  it("R5: id de bloque repetido entre páginas", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.blocks[0]!.id = "home-hero"));
    expect(paths(site)).toEqual(["/pages/1/blocks/0/id"]);
  });
  it("R5: id de bloque repetido en la misma página (una sola vez)", () => {
    const site = mutate(demoSiteA, (s) => void (s.pages[1]!.blocks[1]!.id = "about-hero"));
    expect(paths(site)).toEqual(["/pages/1/blocks/1/id"]);
  });
  it("R6: id repetido en un arreglo de objetos", () => {
    const site = mutate(demoSiteA, (s) => void (s.contact.phones[1]!.id = "phone-1"));
    expect(paths(site)).toContain("/contact/phones/1/id");
  });
  it("R6: id repetido dentro de los elementos de un bloque", () => {
    const site = mutate(demoSiteA, (s) => {
      const list = page(s, "/materiales/lana/").blocks[2];
      if (list?.type !== "list") throw new Error("Se esperaba list");
      list.items[1]!.id = "wool-care-1";
    });
    expect(paths(site)).toEqual(["/pages/3/blocks/2/items/1/id"]);
  });
  it("R6: en navegación la unicidad cubre padres e hijos", () => {
    const site = mutate(demoSiteA, (s) => void (s.navigation[2]!.children[0]!.id = "nav-home"));
    expect(paths(site)).toEqual(["/navigation/2/children/0/id"]);
  });
  it("R6: id de padre repetido en navegación", () => {
    const site = mutate(demoSiteA, (s) => void (s.navigation[1]!.id = "nav-home"));
    expect(paths(site)).toEqual(["/navigation/1/id"]);
  });
});

describe("R7: enlaces internos", () => {
  it("en A, /carrito/ y /product/x/ son válidos", () => {
    expect(paths(mutate(demoSiteA, (s) => setHeroLink(s, "/carrito/")))).toEqual([]);
    expect(paths(mutate(demoSiteA, (s) => setHeroLink(s, "/product/x/")))).toEqual([]);
  });
  it("en A, /canasta/ no existe", () => {
    const site = mutate(demoSiteA, (s) => setHeroLink(s, "/canasta/"));
    expect(issueAt(site, "/pages/0/blocks/0/action/link/path")?.message).toBe("La dirección no existe en este sitio");
  });
  it("en B, /canasta/ es válido y /product/x/ no", () => {
    expect(paths(mutate(demoSiteB, (s) => setHeroLink(s, "/canasta/")))).toEqual([]);
    expect(paths(mutate(demoSiteB, (s) => setHeroLink(s, "/product/x/")))).toEqual(["/pages/0/blocks/0/action/link/path"]);
  });
  it("no se puede enlazar a un pedido", () => {
    const site = mutate(demoSiteA, (s) => setHeroLink(s, "/pago/pedido/x/"));
    expect(issueAt(site, "/pages/0/blocks/0/action/link/path")?.message).toContain("pedido");
  });
  it("una ruta de sistema con ancla se rechaza", () => {
    const site = mutate(demoSiteA, (s) => setHeroLink(s, "/tienda/", "cuidados"));
    expect(paths(site)).toEqual(["/pages/0/blocks/0/action/link/path"]);
  });
  it("un ancla inexistente en una página de contenido se rechaza; uno existente, no", () => {
    expect(paths(mutate(demoSiteA, (s) => setHeroLink(s, "/materiales/", "nada")))).toEqual(["/pages/0/blocks/0/action/link/path"]);
    expect(paths(mutate(demoSiteA, (s) => setHeroLink(s, "/materiales/", "cuidados")))).toEqual([]);
  });
  it("revisa también los enlaces de navegación y pie", () => {
    const site = mutate(demoSiteA, (s) => void (s.navigation[1]!.link.path = "/nada/"));
    expect(paths(site)).toEqual(["/navigation/1/link/path"]);
  });
});

describe("R7b: enlaces dentro de textos con formato", () => {
  it("en B, un destino de producto de A se rechaza en el puntero del body", () => {
    const site = mutate(demoSiteB, (s) => setContactText(s, "[a](/product/x/)"));
    const issue = issueAt(site, "/pages/1/blocks/0/body");
    expect(issue?.message).toBe("La dirección no existe en este sitio: /product/x/");
  });
  it("en B, un enlace por referencia queda rechazado por parseSite", () => {
    const site = mutate(demoSiteB, (s) => setContactText(s, "[a][r]\n\n[r]:/product/x/"));
    expect(parseSite(site).ok).toBe(false);
  });
  it("en A, el ancla «cuidados» de /materiales/ es válida y «nada» no", () => {
    const base = (body: string) =>
      mutate(demoSiteA, (s) => {
        const block = page(s, "/nosotros/").blocks[1];
        if (block?.type !== "text") throw new Error("Se esperaba text");
        block.body = body;
      });
    expect(paths(base("[c](/materiales/#cuidados)"))).toEqual([]);
    expect(paths(base("[c](/materiales/#nada)"))).toEqual(["/pages/1/blocks/1/body"]);
  });
  it("revisa las respuestas de faq, el cuerpo de contact y los documentos legales", () => {
    const faq = mutate(demoSiteA, (s) => {
      const block = page(s, "/preguntas/").blocks[1];
      if (block?.type !== "faq") throw new Error("Se esperaba faq");
      block.items[0]!.answer = "[x](/nada/)";
    });
    expect(paths(faq)).toEqual(["/pages/7/blocks/1/items/0/answer"]);
    const contact = mutate(demoSiteA, (s) => {
      const block = page(s, "/").blocks[6];
      if (block?.type !== "contact") throw new Error("Se esperaba contact");
      block.body = "[x](/nada/)";
    });
    expect(paths(contact)).toEqual(["/pages/0/blocks/6/body"]);
    const legal = mutate(demoSiteA, (s) => void (s.legal.documents[0]!.body = "[x](/nada/)"));
    expect(paths(legal)).toEqual(["/legal/documents/0/body"]);
  });
});

describe("R8: enlaces externos", () => {
  const setHero = (s: Site, link: NonNullable<Extract<Page["blocks"][number], { type: "hero" }>["action"]>["link"]): void => {
    const block = s.pages[0]!.blocks[0]!;
    if (block.type !== "hero" || block.action === undefined) throw new Error("Se esperaba hero con acción");
    block.action.link = link;
  };
  it("WhatsApp distinto del de contact", () => {
    const site = mutate(demoSiteA, (s) => setHero(s, { type: "whatsapp", number: "59170000002" }));
    expect(paths(site)).toEqual(["/pages/0/blocks/0/action/link/number"]);
  });
  it("teléfono, correo y red social ajenos a contact", () => {
    expect(paths(mutate(demoSiteA, (s) => setHero(s, { type: "phone", number: "59122000009" })))).toEqual(["/pages/0/blocks/0/action/link/number"]);
    expect(paths(mutate(demoSiteA, (s) => setHero(s, { type: "email", address: "otro@demo-a.example" })))).toEqual(["/pages/0/blocks/0/action/link/address"]);
    expect(paths(mutate(demoSiteA, (s) => setHero(s, { type: "social", network: "tiktok", user: "demo" })))).toEqual(["/pages/0/blocks/0/action/link/user"]);
  });
  it("los enlaces coherentes con contact son válidos", () => {
    expect(paths(mutate(demoSiteA, (s) => setHero(s, { type: "social", network: "instagram", user: "demo_telares_a" })))).toEqual([]);
  });
  it("WhatsApp sin número en contact", () => {
    const site = mutate(demoSiteA, (s) => {
      delete s.contact.whatsapp;
    });
    expect(paths(site)).toContain("/pages/5/blocks/0/action/link/number");
  });
});

describe("R9 a R13", () => {
  it("R9: ids de contacto y ubicaciones inexistentes", () => {
    const site = mutate(demoSiteA, (s) => {
      const block = page(s, "/contacto/").blocks[1];
      if (block?.type !== "contact") throw new Error("Se esperaba contact");
      block.phoneIds = ["nope"];
      block.emailIds = ["nope"];
      block.locationIds = ["nope"];
      s.locations[0]!.phoneIds = ["nope"];
    });
    expect(paths(site).sort()).toEqual(
      [
        "/locations/0/phoneIds/0",
        "/pages/5/blocks/1/emailIds/0",
        "/pages/5/blocks/1/locationIds/0",
        "/pages/5/blocks/1/phoneIds/0",
      ].sort(),
    );
  });
  it("R10: documento legal inexistente", () => {
    const site = mutate(demoSiteA, (s) => void (s.legal.documents = s.legal.documents.filter((d) => d.kind !== "returns")));
    expect(paths(site)).toEqual(["/pages/6/blocks/1/document"]);
  });
  it("R11: autoChildren con hijos", () => {
    const site = mutate(demoSiteA, (s) => void (s.navigation[3]!.children = [{ id: "x", label: "X", link: { type: "internal", path: "/" } }]));
    expect(paths(site)).toEqual(["/navigation/3/children"]);
  });
  it("R12: ancla repetida en la página", () => {
    const site = mutate(demoSiteA, (s) => {
      const hero = page(s, "/materiales/").blocks[0];
      if (hero?.type !== "hero") throw new Error("Se esperaba hero");
      hero.anchor = "cuidados";
    });
    expect(paths(site)).toEqual(["/pages/2/blocks/3/anchor"]);
  });
  it("R12: un ancla reservada por el armazón se rechaza en cualquier bloque", () => {
    for (const reserved of RESERVED_ANCHORS) {
      const site = mutate(demoSiteA, (s) => {
        const hero = page(s, "/materiales/").blocks[0];
        if (hero?.type !== "hero") throw new Error("Se esperaba hero");
        hero.anchor = reserved;
      });
      expect(paths(site), reserved).toEqual(["/pages/2/blocks/0/anchor"]);
      expect(issueAt(site, "/pages/2/blocks/0/anchor")?.message).toContain("reservada");
    }
  });
  it("RESERVED_ANCHORS está congelada y es la del armazón", () => {
    expect(Object.isFrozen(RESERVED_ANCHORS)).toBe(true);
    expect([...RESERVED_ANCHORS]).toEqual(["contenido", "menu-movil"]);
  });
  it("R13: teléfono, correo, SKU, red y documento duplicados", () => {
    expect(paths(mutate(demoSiteA, (s) => void (s.contact.phones[1]!.number = "59170000001")))).toContain("/contact/phones/1/number");
    expect(
      paths(mutate(demoSiteA, (s) => void s.contact.emails.push({ id: "email-2", address: "hola@demo-a.example" }))),
    ).toEqual(["/contact/emails/1/address"]);
    const skus = mutate(demoSiteA, (s) => {
      const block = page(s, "/galeria/").blocks[1];
      if (block?.type !== "featuredProducts") throw new Error("Se esperaba featuredProducts");
      block.skus = ["DEMO-001", "DEMO-001"];
    });
    expect(paths(skus)).toEqual(["/pages/8/blocks/1/skus/1"]);
    expect(paths(mutate(demoSiteA, (s) => void (s.contact.social[1]!.network = "instagram")))).toEqual(["/contact/social/1/network"]);
    expect(paths(mutate(demoSiteA, (s) => void (s.legal.documents[1]!.kind = "returns")))).toEqual(["/legal/documents/1/kind"]);
  });
});

describe("R14: rutas de sistema entre sí", () => {
  const withRoute = (key: keyof Site["routes"], value: string): Site => mutate(demoSiteA, (s) => void (s.routes[key] = value));
  it("reservada por la plataforma", () => {
    expect(issueAt(withRoute("cart", "/api/carrito/"), "/routes/cart")?.message).toBe("La dirección está reservada por la plataforma");
  });
  it("dos rutas fijas iguales", () => {
    expect(issueAt(withRoute("search", "/tienda/"), "/routes/search")?.message).toBe("Dirección repetida con «shop»");
  });
  it("dos prefijos iguales o uno dentro del otro", () => {
    expect(issueAt(withRoute("productCategoryPrefix", "/product/"), "/routes/productCategoryPrefix")?.message).toBe("El prefijo choca con «productPrefix»");
    expect(issueAt(withRoute("productCategoryPrefix", "/product/cat/"), "/routes/productCategoryPrefix")?.message).toBe("El prefijo choca con «productPrefix»");
    expect(issueAt(withRoute("productPrefix", "/pago/pedido/uno/"), "/routes/orderPrefix")?.message).toBe("El prefijo choca con «productPrefix»");
  });
  it("una ruta fija dentro de un prefijo", () => {
    expect(issueAt(withRoute("search", "/product/buscar/"), "/routes/search")?.message).toBe("La dirección queda dentro del prefijo «productPrefix»");
    expect(issueAt(withRoute("checkout", "/pago/pedido/x/"), "/routes/checkout")?.message).toBe("La dirección queda dentro del prefijo «orderPrefix»");
  });
  it("se admiten una ruta fija igual a la base de un prefijo y un prefijo dentro de una ruta fija", () => {
    expect(validateSiteReferences(demoSiteB)).toEqual([]);
    expect(paths(demoSiteA)).toEqual([]);
  });
});
