import { expect, it, vi } from "vitest";
import { permitirCompartido } from "@/lib/http/limite-compartido";

// Cada llamada al SDK de Firestore tiene que salir del contexto de la petición (`contexto-limpio.ts`).

const context = vi.hoisted(() => ({ outside: 0, calls: {} as Record<string, boolean> }));

vi.mock("@/lib/contexto-limpio", () => ({
  outsideRequest: <T>(task: () => T): T => {
    context.outside += 1;
    try {
      return task();
    } finally {
      context.outside -= 1;
    }
  },
}));
vi.mock("@/lib/tenancy/resolucion", () => ({ storeKind: () => "firestore" }));
vi.mock("@novusitios/almacen", () => {
  const record = (name: string) => (context.calls[name] = context.outside > 0);
  return {
    STATE_DATABASE: "plataforma-estado",
    createClient: () => (record("createClient"), {}),
    readSharedSalt: () => (record("readSharedSalt"), Promise.resolve(Buffer.alloc(32))),
    createSharedLimiter: () => () => (record("limit"), Promise.resolve({ admitted: true, count: 1, expiresAt: Date.now() + 1_000 })),
  };
});

it("el cliente, la sal y la transacción corren fuera del contexto de la petición", async () => {
  vi.stubEnv("APP_ENV", "staging");
  expect(await permitirCompartido("s:demo-a", "a", 5, 60_000)).toBe(true);
  expect(context.calls).toEqual({ createClient: true, readSharedSalt: true, limit: true });
  vi.unstubAllEnvs();
});
