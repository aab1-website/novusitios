import { demoSiteA } from "@novusitios/esquema/fixtures";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadPageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { demoCatalogA } from "../fixtures/index.ts";
import { nullMediaResolver } from "../media.tsx";
import { BlockRenderer } from "./BlockRenderer.tsx";

vi.mock("./BlockBoundary.tsx", () => ({
  BlockBoundary: ({ children }: { children: ReactNode }) => <div data-barrera="">{children}</div>,
}));

const ctx: RenderContext = { site: demoSiteA, media: nullMediaResolver, env: "staging", currentPath: "/" };

describe("BlockRenderer: barrera de cliente", () => {
  it("envuelve cada bloque dibujado en BlockBoundary", async () => {
    for (const page of demoSiteA.pages) {
      const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
      const html = renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} />);
      const sections = html.match(/<section [^>]*data-block="[^"]*"[^>]*>/g) ?? [];
      expect(sections.length).toBeGreaterThan(0);
      expect(html.match(/<section [^>]*data-block="[^"]*"[^>]*><div data-barrera="">/g)).toHaveLength(sections.length);
    }
  });
});
