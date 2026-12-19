import { describe, expect, it } from "vitest";
import {
  THEME_CONTRAST_PAIRS,
  checkThemeContrast,
  contrastMessage,
  contrastRatio,
  type ContrastPairId,
} from "./contrast.ts";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";

function themeWith(color: Partial<typeof demoSiteA.theme.colors>): typeof demoSiteA.theme {
  return { ...demoSiteA.theme, colors: { ...demoSiteA.theme.colors, ...color } };
}

describe("contrastRatio", () => {
  it("negro sobre blanco da 21", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  it("#777777 sobre blanco da 4,48", () => {
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("#767676 sobre blanco da 4,54", () => {
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("es simétrica", () => {
    expect(contrastRatio("#1f5f7a", "#fbfaf7")).toBe(contrastRatio("#fbfaf7", "#1f5f7a"));
  });

  it("rechaza un color mal formado", () => {
    expect(() => contrastRatio("rojo", "#ffffff")).toThrow(RangeError);
  });
});

describe("checkThemeContrast", () => {
  it("los dos datos de prueba cumplen todos los pares", () => {
    expect(checkThemeContrast(demoSiteA.theme)).toEqual([]);
    expect(checkThemeContrast(demoSiteB.theme)).toEqual([]);
  });

  it("un texto #777777 incumple text-on-background y no está aceptado", () => {
    const issues = checkThemeContrast(themeWith({ text: "#777777", background: "#ffffff", surface: "#ffffff" }));
    const issue = issues.find((i) => i.pair === "text-on-background");
    expect(issue).toEqual({ pair: "text-on-background", ratio: 4.47, min: 4.5, accepted: false });
  });

  it("un par registrado como excepción sale con accepted:true", () => {
    const theme = themeWith({ text: "#777777", background: "#ffffff", surface: "#ffffff" });
    const accepted: ContrastPairId[] = ["text-on-background"];
    const issue = checkThemeContrast(theme, accepted).find((i) => i.pair === "text-on-background");
    expect(issue?.accepted).toBe(true);
    // Los demás pares incumplidos siguen sin aceptarse.
    expect(checkThemeContrast(theme, accepted).filter((i) => i.pair !== "text-on-background").every((i) => !i.accepted)).toBe(true);
  });

  it("el contorno de foco exige 3:1 y no 4,5:1", () => {
    const issue = checkThemeContrast(themeWith({ accent: "#d98a2b", background: "#fbfaf7" })).find(
      (i) => i.pair === "accent-on-background",
    );
    expect(issue?.min).toBe(3);
    expect(issue?.ratio).toBeLessThan(3);
  });

  it("redacta el mensaje para la persona", () => {
    const [issue] = checkThemeContrast(themeWith({ text: "#777777", background: "#ffffff", surface: "#ffffff" }));
    expect(contrastMessage(issue)).toBe("El contraste entre «text» y «background» es 4.47:1; se exige 4.5:1");
  });

  it("contrastMessage rechaza un par desconocido", () => {
    expect(() => contrastMessage({ pair: "no-existe" as ContrastPairId, ratio: 1, min: 4.5, accepted: false })).toThrow(RangeError);
  });
});

describe("THEME_CONTRAST_PAIRS", () => {
  it("está congelado, tabla y filas", () => {
    expect(Object.isFrozen(THEME_CONTRAST_PAIRS)).toBe(true);
    expect(THEME_CONTRAST_PAIRS.every((pair) => Object.isFrozen(pair))).toBe(true);
  });

  it("tiene 8 pares con ids únicos", () => {
    expect(new Set(THEME_CONTRAST_PAIRS.map((p) => p.id)).size).toBe(8);
  });

  it("no redondea hacia arriba un contraste que no cumple (4,4951 se informa como 4.49)", () => {
    const issues = checkThemeContrast(themeWith({ text: "#607a8e", background: "#ffffff" }));
    const issue = issues.find((i) => i.pair === "text-on-background");
    expect(issue).toBeDefined();
    expect(issue?.ratio).toBe(4.49);
  });
});
