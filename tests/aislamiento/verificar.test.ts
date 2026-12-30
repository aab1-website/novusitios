import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localServerEnv, main } from "../../scripts/aislamiento/verificar.mts";

// El guion de verificación: falla cuando el servidor no aísla y no escribe direcciones ni el token. El caso en verde se
// comprueba contra la compilación (`node scripts/aislamiento/verificar.mts --local`).

const TOKEN = "ficha-ficticia-de-prueba";
const authorizations = new Set<string | undefined>();
const BLOCKING = "User-agent: *\nDisallow: /\n";
const PAGE = "contenido ficticio de Demo Telares A y Demo Cerámica B";
let server: http.Server;
let port: number;

async function listen(target: http.Server): Promise<number> {
  await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
  return (target.address() as AddressInfo).port;
}

type Answer = { status?: number; headers?: Record<string, string>; body?: string };

/** Corre el guion contra un servidor propio y devuelve además lo que este recibió. */
async function against(answer: (url: string) => Answer) {
  const received: string[] = [];
  const own = http.createServer((request, response) => {
    received.push(`${request.method} ${request.url}`);
    const { status = 200, headers = {}, body = "" } = answer(request.url ?? "");
    request.resume().on("end", () => response.writeHead(status, headers).end(body));
  });
  const ownPort = await listen(own);
  try {
    return { ...(await run([], urls(`http://127.0.0.1:${ownPort}`))), received };
  } finally {
    await new Promise((resolve) => own.close(resolve));
  }
}

const testSite = (url: string): Answer => ({ body: url === "/robots.txt" ? BLOCKING : PAGE });

beforeAll(async () => {
  // Pasa la guarda (parece un servidor de prueba) pero responde lo mismo a todos: ningún comercio tiene solo lo suyo y la
  // ruta interna «existe».
  server = http.createServer((request, response) => {
    authorizations.add(request.headers.authorization);
    request.resume().on("end", () => response.end(request.url === "/robots.txt" ? BLOCKING : PAGE));
  });
  port = await listen(server);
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
  it.each([
    ["memoria", "FALLA"],
    ["firestore", "bien"],
  ])("con `--exige-firestore` y una salud que informa %s, la comprobación queda en %s", async (almacen, result) => {
    const own = http.createServer((request, response) => {
      const brand = request.headers.host ?? "";
      const body = request.url === "/robots.txt" ? BLOCKING : request.url === "/health/" ? `{"status":"ok","almacen":"${almacen}"}` : `${PAGE} ${brand}`;
      request.resume().on("end", () => response.end(body));
    });
    const ownPort = await listen(own);
    try {
      const { code, output } = await run(["--exige-firestore"], urls(`http://127.0.0.1:${ownPort}`));
      expect(code).toBe(1);
      expect(output).toContain(`| A | almacén Firestore | ${result} |`);
    } finally {
      await new Promise((resolve) => own.close(resolve));
    }
  }, 60_000);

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

  it.each<[string, (url: string) => Answer, string]>([
    ["redirige todo con 307", () => ({ status: 307, headers: { location: "/otra/" } }), "la salud no respondió 200"],
    ["tiene un `robots.txt` permisivo", (url) => (url === "/robots.txt" ? { body: "User-agent: *\nAllow: /\n" } : testSite(url)), "`robots.txt` no es el bloqueo total"],
    ["no muestra la marca de prueba", (url) => (url === "/" ? { body: "otro comercio" } : testSite(url)), "la portada no muestra la marca de prueba"],
  ])("si el servidor %s no envía ningún POST ni siembra marcas, y sale con 2", async (_case, answer, problem) => {
    const { code, output, received } = await against(answer);
    expect(code).toBe(2);
    expect(output).toContain(problem);
    expect(output).not.toContain("127.0.0.1");
    expect(received.filter((line) => !["GET /health/", "GET /robots.txt", "GET /"].includes(line))).toEqual([]);
    expect(received.length).toBeLessThanOrEqual(3);
  });

  it("en la ruta interna, 308 solo vale para la barra repetida", async () => {
    const redirect: Answer = { status: 308 };
    const internal = async (answer: (url: string) => Answer) => (await against(answer)).output.split("\n").find((line) => line.startsWith("| A | ruta interna 404 desde fuera |"));
    expect(await internal((url) => (/sitio-interno|itio-interno/i.test(url) ? redirect : testSite(url)))).toContain("FALLA | estado 308");
    expect(await internal((url) => (url.startsWith("//") ? redirect : /itio-interno/i.test(url) ? { status: 404 } : testSite(url)))).toContain("| bien |");
  }, 60_000);

  it.each<[string, Record<string, string>, string, string]>([
    ["con un UUID", { "x-novusitios-instancia": "00000000-0000-4000-8000-000000000000" }, "| bien | un UUID |", "| bien |"],
    ["ausente", {}, "FALLA | no está presente |", "| bien |"],
    ["sin forma de UUID", { "x-novusitios-instancia": "copia-1" }, "FALLA | no tiene forma de UUID |", "| bien |"],
    ["junto a una cabecera interna", { "x-novusitios-instancia": "00000000-0000-4000-8000-000000000000", "x-novusitios-instancia-otra": "x" }, "| bien | un UUID |", "FALLA | aparecen: x-novusitios-instancia-otra |"],
  ])("cabecera de instancia %s", async (_case, headers, instance, internal) => {
    const { output } = await against((url) => ({ ...testSite(url), headers }));
    const line = (check: string) => output.split("\n").find((row) => row.startsWith(`| A | ${check}`));
    expect(line("cabecera de instancia")).toContain(instance);
    expect(line("ninguna cabecera interna")).toContain(internal);
  }, 60_000);

  it("el servidor de `--local` no hereda el token, las direcciones, el respaldo ni los saltos", () => {
    const inherited = { PATH: "/bin", NOVUSITIOS_TOKEN: TOKEN, NOVUSITIOS_URL_A: "https://uno.example", NOVUSITIOS_URL_C: "https://tres.example", NOVUSITIOS_DEMO_SITE: "otro", NOVUSITIOS_TRUSTED_PROXY_HOPS: "2" };
    expect(localServerEnv(inherited as unknown as NodeJS.ProcessEnv, 4321)).toEqual({ PATH: "/bin", APP_ENV: "staging", NODE_ENV: "production", HOSTNAME: "0.0.0.0", PORT: "4321" });
  });

  it("contra un servidor que no aísla sale con 1, envía el token y no lo escribe", async () => {
    const { code, output } = await run([], urls(`http://127.0.0.1:${port}`));
    expect(code).toBe(1);
    expect(output).toContain("| B | marca y precio propios en 10 rondas intercaladas | FALLA |");
    expect(output).toContain("| A | ruta interna 404 desde fuera | FALLA |");
    expect([...authorizations]).toEqual([`Bearer ${TOKEN}`]);
    for (const secret of [TOKEN, "127.0.0.1", String(port), "contenido ficticio"]) expect(output).not.toContain(secret);
  }, 60_000);

  /** Tres servidores de prueba con su total por comercio; `shared` hace que compartan los pedidos (no aíslan). */
  async function withOrders(shared: boolean) {
    const common = new Map<string, { token: string; status: string }>();
    let created = 0;
    const servers = ["Bs 200,00", "Bs 246,90", "Bs 400,00"].map((totalLabel) => {
      const orders = shared ? common : new Map<string, { token: string; status: string }>();
      return http.createServer((request, response) => {
        const url = request.url ?? "";
        const reply = (status: number, data: unknown) => response.writeHead(status, { "cache-control": "no-store" }).end(JSON.stringify(data));
        request.resume().on("end", () => {
          if (!url.startsWith("/api/pedidos/")) return response.end(testSite(url).body);
          if (url === "/api/pedidos/") {
            // Única entre los tres servidores: con referencias repetidas, el aislado parecería filtrar.
            const ref = `ped-${String(++created).padStart(12, "0")}`;
            const token = "t".repeat(43);
            orders.set(ref, { token, status: "pending_payment" });
            return reply(201, { order: { ref, status: "pending_payment", totalLabel }, token });
          }
          const order = orders.get(url.split("/")[3]!);
          if (order === undefined || order.token !== request.headers["x-pedido-token"]) return reply(404, {});
          if (url.endsWith("simular-pago/")) order.status = "paid";
          return reply(200, { order: { status: order.status } });
        });
      });
    });
    const [a, b, c] = await Promise.all(servers.map(listen));
    try {
      const env = { NOVUSITIOS_URL_A: `http://127.0.0.1:${a}`, NOVUSITIOS_URL_B: `http://127.0.0.1:${b}`, NOVUSITIOS_URL_C: `http://127.0.0.1:${c}` };
      const { output } = await run([], env);
      expect(output).not.toContain("ttttt");
      return output.split("\n").filter((line) => line.includes("pedido de prueba"));
    } finally {
      await Promise.all(servers.map((own) => new Promise((resolve) => own.close(resolve))));
    }
  }

  it("recorre el pedido de prueba de cada comercio y exige 404 con la dirección de otro", async () => {
    const isolated = await withOrders(false);
    expect(isolated).toHaveLength(6);
    for (const line of isolated) expect(line).toContain("| bien |");
    const leaking = await withOrders(true);
    expect(leaking.filter((line) => line.includes("404 con la dirección de otro comercio"))).toEqual(
      ["A", "B", "C"].map((name) => expect.stringContaining(`| ${name} | pedido de prueba: 404 con la dirección de otro comercio | FALLA |`)),
    );
  }, 60_000);

  it("sin servidor sale con 2 y el error no incluye la dirección", async () => {
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const free = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    const { code, output } = await run([], urls(`http://127.0.0.1:${free}`));
    expect(code).toBe(2);
    expect(output).toContain("error de red (ECONNREFUSED)");
    expect(output).not.toContain("127.0.0.1");
    expect(output).not.toContain(String(free));
  }, 60_000);
});
