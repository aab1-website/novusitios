import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it, vi } from "vitest";
import { BODY_WEIGHT, DENSITY, FONT_STACKS, RADIUS, themeCssText, themeCssVars } from "./theme.ts";

const COLOR_VARS = [
  "--t-background",
  "--t-text",
  "--t-ink",
  "--t-primary",
  "--t-primary-dark",
  "--t-primary-soft",
  "--t-surface",
  "--t-accent",
  "--t-line",
  "--t-success",
] as const;

describe("themeCssVars", () => {
  it("entrega 14 variables para cada dato de prueba", () => {
    expect(Object.keys(themeCssVars(demoSiteA.theme))).toHaveLength(14);
    expect(Object.keys(themeCssVars(demoSiteB.theme))).toHaveLength(14);
  });

  it("los diez colores son #rrggbb en minúsculas", () => {
    for (const theme of [demoSiteA.theme, demoSiteB.theme]) {
      const vars = themeCssVars(theme);
      for (const name of COLOR_VARS) expect(vars[name]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("A y B difieren en tipografía, radio y densidad", () => {
    const a = themeCssVars(demoSiteA.theme);
    const b = themeCssVars(demoSiteB.theme);
    expect(a["--t-font"]).not.toBe(b["--t-font"]);
    expect(a["--t-radius"]).not.toBe(b["--t-radius"]);
    expect(a["--t-density"]).not.toBe(b["--t-density"]);
  });

  it("los valores no cromáticos salen solo de las tablas", () => {
    for (const theme of [demoSiteA.theme, demoSiteB.theme]) {
      const vars = themeCssVars(theme);
      expect(Object.values(FONT_STACKS)).toContain(vars["--t-font"]);
      expect(Object.values(RADIUS)).toContain(vars["--t-radius"]);
      expect(Object.values(DENSITY)).toContain(vars["--t-density"]);
      expect(Object.values(BODY_WEIGHT)).toContain(vars["--t-body-weight"]);
    }
  });

  it("rechaza un color que no sea #rrggbb (sin inyección de CSS)", () => {
    const hostile = { ...demoSiteA.theme, colors: { ...demoSiteA.theme.colors, text: "red; background: url(x)" } };
    expect(() => themeCssVars(hostile)).toThrow(RangeError);
  });

  it("rechaza una clave fuera de las tablas", () => {
    const hostile = { ...demoSiteA.theme, font: "x; color: red" } as unknown as typeof demoSiteA.theme;
    expect(() => themeCssVars(hostile)).toThrow(RangeError);
  });

  it("rechaza un valor que no sea texto aunque se convierta a uno válido", () => {
    const objectColor = { toString: () => "#aabbcc" } as unknown as string;
    const colors = { ...demoSiteA.theme.colors, text: objectColor };
    expect(() => themeCssVars({ ...demoSiteA.theme, colors })).toThrow(RangeError);
    const arrayRadius = ["soft"] as unknown as typeof demoSiteA.theme.radius;
    expect(() => themeCssVars({ ...demoSiteA.theme, radius: arrayRadius })).toThrow(RangeError);
  });

  it("las tablas están congeladas", () => {
    for (const table of [FONT_STACKS, RADIUS, DENSITY, BODY_WEIGHT]) expect(Object.isFrozen(table)).toBe(true);
  });
});

describe("themeCssText", () => {
  it.each([
    ["A", demoSiteA],
    ["B", demoSiteB],
  ])("el comercio %s da una sola regla :root con 14 variables y sin <, { ni } en los valores", (_label, site) => {
    expect(themeCssText(site.theme)).toMatch(/^:root\{(--t-[a-z-]+:[^;{}<>]+;){14}\}$/);
  });

  it("coincide con las variables de themeCssVars", () => {
    const vars = themeCssVars(demoSiteA.theme);
    const expected = `:root{${Object.entries(vars).map(([k, v]) => `${k}:${v};`).join("")}}`;
    expect(themeCssText(demoSiteA.theme)).toBe(expected);
  });

  it("un tema hostil lanza antes de producir texto", () => {
    const hostile = { ...demoSiteA.theme, colors: { ...demoSiteA.theme.colors, primary: "#000000;}</style><script>" } };
    expect(() => themeCssText(hostile)).toThrow(RangeError);
  });
});

describe("themeCssText: guarda propia de la hoja", () => {
  // `themeCssVars` ya filtra los valores; aquí se simulan las variables para probar la segunda barrera por sí sola.
  it.each([";", "{", "}", "<", ">"])("rechaza un valor con %s", (character) => {
    const spy = vi.spyOn(Object, "entries").mockReturnValueOnce([["--t-text", `#000000${character}`]]);
    try {
      expect(() => themeCssText(demoSiteA.theme)).toThrow("Valor de tema no admitido en la hoja de estilo");
    } finally {
      spy.mockRestore();
    }
  });
});
