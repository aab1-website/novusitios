// El paquete se usa desde guiones `node *.mts`: debe cargar con Node puro, que solo quita los tipos.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("carga con Node", () => {
  it("importa el punto de entrada en un proceso aparte", () => {
    const entry = new URL("./index.ts", import.meta.url).href;
    const code = `const paquete = await import(${JSON.stringify(entry)}); process.stdout.write(typeof paquete.planChange);`;
    // Sin `NODE_OPTIONS`, para que nada del ejecutor de pruebas transforme el código.
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, NODE_OPTIONS: "" }, encoding: "utf8" });
    expect(output).toBe("function");
  }, 30_000);
});
