// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { BlockBoundary } from "./BlockBoundary.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Boom(): never {
  throw new Error("fallo de cliente simulado");
}

describe("BlockBoundary", () => {
  it("un error de cliente en un bloque no desmonta a sus hermanos", async () => {
    // React registra el error capturado en la consola; aquí se espera.
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <>
          <section id="uno">
            <BlockBoundary>
              <p>Uno</p>
            </BlockBoundary>
          </section>
          <section id="dos">
            <BlockBoundary>
              <Boom />
            </BlockBoundary>
          </section>
          <section id="tres">
            <BlockBoundary>
              <p>Tres</p>
            </BlockBoundary>
          </section>
        </>,
      );
    });
    expect(container.querySelector("#uno")?.textContent).toBe("Uno");
    expect(container.querySelector("#dos")?.textContent).toBe("");
    expect(container.querySelector("#tres")?.textContent).toBe("Tres");
    await act(async () => root.unmount());
    spy.mockRestore();
  });
});
