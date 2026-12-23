import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../../scripts/aislamiento/verificar.mts";

// El guion de verificación: falla cuando el servidor no aísla y no escribe direcciones ni el token. El caso en verde se
// comprueba contra la compilación (`node scripts/aislamiento/verificar.mts --local`).

const TOKEN = "ficha-ficticia-de-prueba";
const authorizations = new Set<string | undefined>();
let server: http.Server;
let port: number;

beforeAll(async () => {
  // Responde lo mismo a todo: ningún comercio tiene lo suyo y la ruta interna «existe».
  server = http.createServer((request, response) => {
    authorizations.add(request.headers.authorization);
    request.resume().on("end", () => response.end("contenido ficticio"));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function run(argv: string[], env: Record<string, string>) {
  const lines: string[] = [];
  const code = await main(argv, env as unknown as NodeJS.ProcessEnv, (line) => lines.push(line));
  return { code, output: lines.join("\n") };
}

const urls = (base: string) => ({ NOVUSITIOS_URL_A: base, NOVUSITIOS_URL_B: base, NOVUSITIOS_URL_C: base, NOVUSITIOS_TOKEN: TOKEN });

describe("scripts/aislamiento/verificar.mts", () => {
  it("sin las tres direcciones sale con 2 y nombra la variable que falta", async () => {
    expect(await run([], {})).toEqual({ code: 2, output: "Falta la variable NOVUSITIOS_URL_A" });
    expect((await run([], { NOVUSITIOS_URL_A: "https://uno.example" })).output).toBe("Falta la variable NOVUSITIOS_URL_B");
    expect((await run(["--otro"], {})).code).toBe(2);
  });

  it.each(["http://privado.example", "https://privado.example/ruta/", "https://usuario:clave@privado.example", "https://privado.example/?t=1", "privado"])(
    "rechaza %s sin repetir el valor: el token no viaja sin cifrar ni a otra parte",
    async (value) => {
      const { code, output } = await run([], urls(value));
      expect(code).toBe(2);
      expect(output).not.toContain("privado");
    },
  );

  it("contra un servidor que no aísla sale con 1, envía el token y no lo escribe", async () => {
    const { code, output } = await run([], urls(`http://127.0.0.1:${port}`));
    expect(code).toBe(1);
    expect(output).toContain("| B | marca y precio propios en 10 rondas intercaladas | FALLA |");
    expect(output).toContain("| A | ruta interna 404 desde fuera | FALLA |");
    expect([...authorizations]).toEqual([`Bearer ${TOKEN}`]);
    for (const secret of [TOKEN, "127.0.0.1", String(port), "contenido ficticio"]) expect(output).not.toContain(secret);
  }, 60_000);

  it("sin servidor sale con 1 y el error no incluye la dirección", async () => {
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const free = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    const { code, output } = await run([], urls(`http://127.0.0.1:${free}`));
    expect(code).toBe(1);
    expect(output).toContain("error de red (ECONNREFUSED)");
    expect(output).not.toContain("127.0.0.1");
    expect(output).not.toContain(String(free));
  }, 60_000);
});
