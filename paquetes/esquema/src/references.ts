import type { z } from "zod";
import { LINK_TYPES } from "./links.ts";
import { toJsonPointer } from "./pointer.ts";
import type { SchemaIssue } from "./parse.ts";
import { RESERVED_ANCHORS, markdownLinkTargets } from "./primitives.ts";
import {
  LINKABLE_SYSTEM_ROUTES,
  SYSTEM_ROUTE_KEYS,
  SYSTEM_ROUTE_KIND,
  isPlatformReserved,
  isUnderPrefix,
  matchSystemRoute,
  type SystemRouteKey,
} from "./routes.ts";
import type { SiteObjectSchema } from "./site.ts";

// Mismo tipo que `Site`; se evita importarlo porque `SiteSchema` depende de este archivo.
type SiteData = z.infer<typeof SiteObjectSchema>;

type Path = readonly (string | number)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Recorre todo el documento y llama a `visit` con cada objeto y su ruta. */
function walkObjects(value: unknown, path: Path, visit: (obj: Record<string, unknown>, path: Path) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => walkObjects(item, [...path, i], visit));
  } else if (isRecord(value)) {
    visit(value, path);
    for (const [k, v] of Object.entries(value)) walkObjects(v, [...path, k], visit);
  }
}

/** Mensaje de R7 para un destino interno que no es válido; `null` si es válido. */
function internalTargetProblem(site: SiteData, path: string, anchor: string | undefined): string | null {
  const page = site.pages.find((p) => p.path === path);
  if (page === undefined) {
    const m = matchSystemRoute(site.routes, path);
    if (m === null) return "La dirección no existe en este sitio";
    if (!LINKABLE_SYSTEM_ROUTES.includes(m.key)) return "No se puede enlazar a la página de un pedido";
    // Una ruta de sistema no tiene bloques con ancla.
    return anchor === undefined ? null : `La página no tiene un bloque con el ancla «${anchor}»`;
  }
  if (anchor !== undefined && !page.blocks.some((b) => "anchor" in b && b.anchor === anchor)) {
    return `La página no tiene un bloque con el ancla «${anchor}»`;
  }
  return null;
}

/** Revisa unicidad de `id` en un arreglo de objetos; devuelve los índices repetidos. */
function duplicateIndexes(values: readonly unknown[]): number[] {
  const seen = new Set<unknown>();
  const dups: number[] = [];
  values.forEach((v, i) => {
    if (seen.has(v)) dups.push(i);
    else seen.add(v);
  });
  return dups;
}

/** Validaciones cruzadas del sitio (R1 a R14). Cada issue lleva su puntero JSON. */
export function validateSiteReferences(site: SiteData): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const add = (path: Path, message: string): void => {
    issues.push({ path: toJsonPointer(path), message });
  };

  // R1, R2, R3
  duplicateIndexes(site.pages.map((p) => p.id)).forEach((i) => add(["pages", i, "id"], "El identificador de la página está repetido"));
  duplicateIndexes(site.pages.map((p) => p.path)).forEach((i) => add(["pages", i, "path"], "La dirección de la página está repetida"));
  if (site.pages.filter((p) => p.path === "/").length !== 1) {
    add(["pages"], "Debe haber exactamente una página con la dirección «/»");
  }

  // R4
  const routes = site.routes;
  site.pages.forEach((page, i) => {
    const p = page.path;
    if (isPlatformReserved(p)) {
      add(["pages", i, "path"], "La dirección está reservada por la plataforma");
      return;
    }
    for (const key of SYSTEM_ROUTE_KEYS) {
      if (SYSTEM_ROUTE_KIND[key] === "exact" && p === routes[key]) {
        add(["pages", i, "path"], `La dirección ya la usa la página de sistema «${key}»`);
        return;
      }
    }
    for (const key of SYSTEM_ROUTE_KEYS) {
      if (SYSTEM_ROUTE_KIND[key] === "prefix" && isUnderPrefix(p, routes[key])) {
        add(["pages", i, "path"], `La dirección queda dentro del prefijo «${key}»`);
        return;
      }
    }
  });

  // R5: identificadores de bloque únicos en todo el sitio
  const blockIds: { id: string; path: Path }[] = [];
  site.pages.forEach((page, i) => page.blocks.forEach((b, j) => blockIds.push({ id: b.id, path: ["pages", i, "blocks", j, "id"] })));
  duplicateIndexes(blockIds.map((b) => b.id)).forEach((k) => add(blockIds[k]!.path, "El identificador del bloque está repetido en el sitio"));

  // R6: unicidad de `id` en todo arreglo de objetos (páginas y bloques ya los cubren R1 y R5)
  const skipR6 = (path: Path): boolean => (path.length === 1 && path[0] === "pages") || (path.length === 3 && path[0] === "pages" && path[2] === "blocks");
  const navIds: { id: string; path: Path }[] = [];
  site.navigation.forEach((item, i) => {
    navIds.push({ id: item.id, path: ["navigation", i, "id"] });
    item.children.forEach((c, j) => navIds.push({ id: c.id, path: ["navigation", i, "children", j, "id"] }));
  });
  duplicateIndexes(navIds.map((n) => n.id)).forEach((k) => add(navIds[k]!.path, "El identificador está repetido en la navegación"));
  const walkArrays = (value: unknown, path: Path): void => {
    if (Array.isArray(value)) {
      const underNavigation = path[0] === "navigation";
      if (!underNavigation && !skipR6(path) && value.length > 0 && value.every((v) => isRecord(v) && typeof v.id === "string")) {
        duplicateIndexes(value.map((v) => (v as { id: string }).id)).forEach((i) => add([...path, i, "id"], "El identificador está repetido en su lista"));
      }
      value.forEach((v, i) => walkArrays(v, [...path, i]));
    } else if (isRecord(value)) {
      for (const [k, v] of Object.entries(value)) walkArrays(v, [...path, k]);
    }
  };
  walkArrays(site, []);

  // R7: enlaces internos (cualquier objeto con type «internal»)
  walkObjects(site, [], (obj, path) => {
    if (obj.type === "internal" && typeof obj.path === "string") {
      const anchor = typeof obj.anchor === "string" ? obj.anchor : undefined;
      const problem = internalTargetProblem(site, obj.path, anchor);
      // PLAN: el plan fija el puntero de R7 en «<enlace>/path»; se usa también para el ancla ausente.
      if (problem !== null) add([...path, "path"], problem);
    }
  });

  // R7b: destinos de los enlaces dentro de textos con formato
  const checkRich = (text: string, path: Path): void => {
    for (const target of markdownLinkTargets(text)) {
      const hash = target.indexOf("#");
      const targetPath = hash === -1 ? target : target.slice(0, hash);
      const anchor = hash === -1 ? undefined : target.slice(hash + 1);
      const problem = internalTargetProblem(site, targetPath, anchor);
      if (problem !== null) add(path, `${problem}: ${target}`);
    }
  };
  site.pages.forEach((page, i) =>
    page.blocks.forEach((b, j) => {
      const base = ["pages", i, "blocks", j] as const;
      if ((b.type === "mediaText" || b.type === "text" || b.type === "contact") && b.body !== undefined) checkRich(b.body, [...base, "body"]);
      if (b.type === "faq") b.items.forEach((item, k) => checkRich(item.answer, [...base, "items", k, "answer"]));
    }),
  );
  site.legal.documents.forEach((d, i) => checkRich(d.body, ["legal", "documents", i, "body"]));

  // R8: enlaces externos solo hacia datos protegidos de `contact`
  walkObjects(site, [], (obj, path) => {
    if (typeof obj.type !== "string" || !(LINK_TYPES as readonly string[]).includes(obj.type)) return;
    if (obj.type === "phone" && !site.contact.phones.some((p) => p.number === obj.number)) {
      add([...path, "number"], "El teléfono no figura en los datos de contacto");
    } else if (obj.type === "email" && !site.contact.emails.some((e) => e.address === obj.address)) {
      add([...path, "address"], "El correo no figura en los datos de contacto");
    } else if (obj.type === "whatsapp" && obj.number !== site.contact.whatsapp) {
      add([...path, "number"], "El WhatsApp no coincide con el de los datos de contacto");
    } else if (obj.type === "social" && !site.contact.social.some((s) => s.network === obj.network && s.user === obj.user)) {
      add([...path, "user"], "La red social no coincide con la de los datos de contacto");
    }
  });

  // R9, R10
  const phoneIds = new Set(site.contact.phones.map((p) => p.id));
  const emailIds = new Set(site.contact.emails.map((e) => e.id));
  const locationIds = new Set(site.locations.map((l) => l.id));
  const documentKinds = new Set(site.legal.documents.map((d) => d.kind));
  site.pages.forEach((page, i) =>
    page.blocks.forEach((b, j) => {
      const base = ["pages", i, "blocks", j] as const;
      if (b.type === "contact") {
        b.phoneIds.forEach((id, k) => phoneIds.has(id) || add([...base, "phoneIds", k], "El teléfono no existe en los datos de contacto"));
        b.emailIds.forEach((id, k) => emailIds.has(id) || add([...base, "emailIds", k], "El correo no existe en los datos de contacto"));
        b.locationIds.forEach((id, k) => locationIds.has(id) || add([...base, "locationIds", k], "La ubicación no existe"));
      }
      if (b.type === "legalDocument" && !documentKinds.has(b.document)) {
        add([...base, "document"], "El documento legal no existe en los datos legales");
      }
    }),
  );
  site.locations.forEach((l, i) => l.phoneIds.forEach((id, k) => phoneIds.has(id) || add(["locations", i, "phoneIds", k], "El teléfono no existe en los datos de contacto")));

  // R11
  site.navigation.forEach((item, i) => {
    if (item.autoChildren !== undefined && item.children.length > 0) {
      add(["navigation", i, "children"], "Con «autoChildren» los hijos deben estar vacíos");
    }
  });

  // R12, R13
  site.pages.forEach((page, i) => {
    const anchors = page.blocks.map((b) => ("anchor" in b ? b.anchor : undefined));
    const seen = new Set<string>();
    anchors.forEach((a, j) => {
      if (a === undefined) return;
      if (RESERVED_ANCHORS.includes(a)) add(["pages", i, "blocks", j, "anchor"], "El ancla está reservada por la página y no se puede usar en un bloque");
      if (seen.has(a)) add(["pages", i, "blocks", j, "anchor"], "El ancla está repetida en la página");
      seen.add(a);
    });
    page.blocks.forEach((b, j) => {
      if (b.type === "featuredProducts") {
        duplicateIndexes(b.skus).forEach((k) => add(["pages", i, "blocks", j, "skus", k], "El SKU está repetido"));
      }
    });
  });
  duplicateIndexes(site.contact.phones.map((p) => p.number)).forEach((i) => add(["contact", "phones", i, "number"], "El teléfono está repetido"));
  duplicateIndexes(site.contact.emails.map((e) => e.address)).forEach((i) => add(["contact", "emails", i, "address"], "El correo está repetido"));
  // PLAN: el plan pide «red única» y «kind único» sin numerarlas; se validan aquí junto con R13.
  duplicateIndexes(site.contact.social.map((s) => s.network)).forEach((i) => add(["contact", "social", i, "network"], "La red social está repetida"));
  duplicateIndexes(site.legal.documents.map((d) => d.kind)).forEach((i) => add(["legal", "documents", i, "kind"], "El tipo de documento legal está repetido"));

  // R14: rutas de sistema entre sí
  function pairIssues(a: SystemRouteKey, b: SystemRouteKey): [SystemRouteKey, string][] {
    const pa = routes[a];
    const pb = routes[b];
    const ka = SYSTEM_ROUTE_KIND[a];
    const kb = SYSTEM_ROUTE_KIND[b];
    if (ka === "exact" && kb === "exact") return pa === pb ? [[b, `Dirección repetida con «${a}»`]] : [];
    if (ka === "prefix" && kb === "prefix") return pa.startsWith(pb) || pb.startsWith(pa) ? [[b, `El prefijo choca con «${a}»`]] : [];
    // PLAN: R14(d) no dice en qué clave va el issue; se coloca en la ruta fija (la que queda dentro del prefijo).
    const [exact, prefix] = ka === "exact" ? [a, b] : [b, a];
    return isUnderPrefix(routes[exact], routes[prefix]) ? [[exact, `La dirección queda dentro del prefijo «${prefix}»`]] : [];
  }

  SYSTEM_ROUTE_KEYS.forEach((key, bIdx) => {
    const b = routes[key];
    if (isPlatformReserved(b)) add(["routes", key], "La dirección está reservada por la plataforma");
    for (const a of SYSTEM_ROUTE_KEYS.slice(0, bIdx)) {
      pairIssues(a, key).forEach(([at, message]) => add(["routes", at], message));
    }
  });
  return issues;
}
