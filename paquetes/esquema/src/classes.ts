import { z } from "zod";
import { enumerateJsonSchemaPaths } from "./schema-paths.ts";
import { SiteObjectSchema } from "./site.ts";

/** Clase de un parámetro: quién puede cambiarlo y con qué aprobación (las reglas de aprobación son del bloque 5). */
export type ParamClass = "free" | "protected" | "locked";

export const PARAM_CLASS_RANK: Readonly<Record<ParamClass, number>> = Object.freeze({ free: 0, protected: 1, locked: 2 });

export type PathClassRule = { pattern: string; class: ParamClass; reason: string };

/** Reglas por patrón; `*` coincide con un segmento y un `**` final con el nodo y todos sus descendientes. Gana la más restrictiva. */
/** Congeladas en ejecución (arreglo y cada regla): un llamador no puede bajar la clase de una ruta. */
const RULES: readonly PathClassRule[] = [
  { pattern: "/schemaVersion", class: "locked", reason: "Solo cambia por migración (§10.2)" },
  { pattern: "/brand/**", class: "protected", reason: "§4.3: identidad de marca" },
  { pattern: "/legal/**", class: "protected", reason: "§4.3: datos legales" },
  { pattern: "/contact/**", class: "protected", reason: "DP1: contacto, aprobado por el comercio y el operador" },
  { pattern: "/footer/**", class: "protected", reason: "DP1: pie de página (análogo a la navegación)" },
  { pattern: "/seo/**", class: "protected", reason: "§4.3 y D4" },
  { pattern: "/navigation/**", class: "protected", reason: "§4.3: navegación principal" },
  { pattern: "/locations/**", class: "free", reason: "§4.3: sucursales" },
  { pattern: "/theme/**", class: "free", reason: "§4.3: tema; el contraste se valida aparte" },
  { pattern: "/pages/**", class: "free", reason: "§4.3: textos, imágenes y bloques" },
  { pattern: "/pages/*/path", class: "protected", reason: "§4.3: rutas, con redirección 308" },
  { pattern: "/pages/*/seo/**", class: "protected", reason: "D4 (rige hasta que se decida A13 en la fase 1)" },
  { pattern: "/news/**", class: "free", reason: "Textos de contenido" },
  { pattern: "/systemPages/**", class: "free", reason: "Textos de páginas de sistema" },
  { pattern: "/systemPages/*/seo/**", class: "protected", reason: "D4" },
  { pattern: "/routes/**", class: "protected", reason: "DP3: direcciones públicas por comercio; cambiarlas exige redirección 308 (bloque 4)" },
];

export const PATH_CLASS_RULES: readonly Readonly<PathClassRule>[] = Object.freeze(RULES.map((rule) => Object.freeze({ ...rule })));

const patternCache = new WeakMap<z.ZodType, readonly string[]>();

function computePatterns(schema: z.ZodType): readonly string[] {
  const cached = patternCache.get(schema);
  if (cached !== undefined) return cached;
  const patterns = Object.freeze([...enumerateJsonSchemaPaths(z.toJSONSchema(schema, { io: "input", unrepresentable: "throw" }))]);
  patternCache.set(schema, patterns);
  return patterns;
}

// La tabla del esquema vigente se calcula y se congela al cargar el módulo: alterar `SiteObjectSchema`
// después de importar el paquete no cambia la clase de ninguna ruta. Ver «Límites» en el README.
computePatterns(SiteObjectSchema);

/** Patrones de ruta del esquema (por defecto `SiteObjectSchema`), enumerados desde su JSON Schema; memorizado. */
export function schemaPathPatterns(schema: z.ZodType = SiteObjectSchema): readonly string[] {
  // Arreglo congelado: quien lo recibe no puede alterar la lista que usa `classOfPath`.
  return computePatterns(schema);
}

function segmentsOf(pattern: string): string[] {
  return pattern === "" ? [] : pattern.slice(1).split("/");
}

/** Indica si la regla (con `*` y un `**` final) cubre el patrón. */
export function ruleMatches(rule: string, pattern: string): boolean {
  const ruleSegments = segmentsOf(rule);
  const doubleStar = ruleSegments.indexOf("**");
  if (doubleStar !== -1 && doubleStar !== ruleSegments.length - 1) {
    throw new Error(`La regla «${rule}» usa «**» fuera de la última posición.`);
  }
  const descendants = doubleStar !== -1;
  const head = descendants ? ruleSegments.slice(0, -1) : ruleSegments;
  const target = segmentsOf(pattern);
  if (descendants ? target.length < head.length : target.length !== head.length) return false;
  return head.every((seg, i) => seg === "*" || seg === target[i]);
}

/** Patrones que ninguna regla cubre. */
export function findUnclassifiedPatterns(patterns: readonly string[], rules: readonly PathClassRule[]): string[] {
  return patterns.filter((p) => !rules.some((r) => ruleMatches(r.pattern, p)));
}

/** Reglas que no cubren ningún patrón. */
export function findUnusedRules(patterns: readonly string[], rules: readonly PathClassRule[]): string[] {
  return rules.filter((r) => !patterns.some((p) => ruleMatches(r.pattern, p))).map((r) => r.pattern);
}

export class UnknownSchemaPathError extends Error {
  readonly pointer: string;

  constructor(pointer: string) {
    super(`La ruta «${pointer}» no existe en el esquema del sitio.`);
    this.name = "UnknownSchemaPathError";
    this.pointer = pointer;
  }
}

/** Convierte un puntero JSON en patrón: los índices (`0`, `12`, `-`) pasan a `*`. */
export function pointerToPattern(pointer: string): string {
  if (pointer === "") return "";
  if (!pointer.startsWith("/")) throw new UnknownSchemaPathError(pointer);
  const segments = pointer.slice(1).split("/");
  // PLAN: un `*` o `**` literal en un puntero se rechaza para que no actúe como comodín (lectura más restrictiva).
  if (segments.some((s) => s === "*" || s === "**")) throw new UnknownSchemaPathError(pointer);
  const last = segments.length - 1;
  // «-» (fin de arreglo) solo es válido como último segmento.
  if (segments.some((s, i) => s === "-" && i !== last)) throw new UnknownSchemaPathError(pointer);
  return `/${segments.map((s) => (/^(0|[1-9][0-9]*|-)$/.test(s) ? "*" : s)).join("/")}`;
}

function rankOfPattern(pattern: string): number {
  let rank = -1;
  for (const rule of PATH_CLASS_RULES) {
    if (ruleMatches(rule.pattern, pattern)) rank = Math.max(rank, PARAM_CLASS_RANK[rule.class]);
  }
  // PLAN: un patrón sin regla cuenta como «locked» (lectura más restrictiva); la prueba «ninguna ruta sin clase» lo impide.
  return rank === -1 ? PARAM_CLASS_RANK.locked : rank;
}

function classFromRank(rank: number): ParamClass {
  return (Object.keys(PARAM_CLASS_RANK) as ParamClass[]).find((c) => PARAM_CLASS_RANK[c] === rank) ?? "locked";
}

/** Clase de cambiar `pointer`: la más restrictiva entre su patrón y todos sus descendientes. */
export function classOfPath(pointer: string): ParamClass {
  if (pointer === "") return "locked";
  const pattern = pointerToPattern(pointer);
  const patterns = computePatterns(SiteObjectSchema);
  if (!patterns.includes(pattern)) throw new UnknownSchemaPathError(pointer);
  let rank = rankOfPattern(pattern);
  for (const p of patterns) {
    if (p.startsWith(`${pattern}/`)) rank = Math.max(rank, rankOfPattern(p));
  }
  return classFromRank(rank);
}

/** Clase de un cambio que toca varias rutas: la más restrictiva. */
export function classOfChange(pointers: readonly string[]): ParamClass {
  if (pointers.length === 0) throw new RangeError("Un cambio debe tocar al menos una ruta.");
  return classFromRank(Math.max(...pointers.map((p) => PARAM_CLASS_RANK[classOfPath(p)])));
}
