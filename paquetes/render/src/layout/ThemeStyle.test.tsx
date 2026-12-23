import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeStyle } from "./ThemeStyle.tsx";

function href(theme: typeof demoSiteA.theme): string {
  const found = /data-href="(tema-[0-9a-f]{16})"/.exec(renderToStaticMarkup(<ThemeStyle theme={theme} />))?.[1];
  if (found === undefined) throw new Error("La hoja del tema no tiene data-href");
  return found;
}

describe("ThemeStyle: huella de la hoja", () => {
  it("el mismo tema da siempre el mismo data-href", () => {
    expect(href(structuredClone(demoSiteA.theme))).toBe(href(demoSiteA.theme));
  });

  it("dos temas distintos dan data-href distintos", () => {
    expect(href(demoSiteB.theme)).not.toBe(href(demoSiteA.theme));
  });
});
