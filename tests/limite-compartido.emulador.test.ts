// Ráfaga a través de `permitirCompartido` con el paquete real contra el emulador (`npm run test:rules`).
import { createClient, LIMITS_COLLECTION, STATE_DATABASE } from "@novusitios/almacen";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { captureCleanContext } from "@/lib/contexto-limpio";
import { permitirCompartido, preloadSharedLimit } from "@/lib/http/limite-compartido";

vi.mock("server-only", () => ({}));

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

const db = createClient({ databaseId: STATE_DATABASE, env: "local", projectId: PROJECT });

beforeAll(async () => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("NOVUSITIOS_STORE", "firestore");
  vi.stubEnv("GCLOUD_PROJECT", PROJECT);
  const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${STATE_DATABASE}/documents`, { method: "DELETE" });
  if (!response.ok) throw new Error(`No se pudo vaciar la base: ${response.status}`);
  captureCleanContext();
  await preloadSharedLimit();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.terminate();
});

const otherInstance = () => (globalThis as { __novusitiosAmbitos?: Map<string, unknown> }).__novusitiosAmbitos?.clear();

it("ráfaga de 40 instancias sobre una clave con tope 5: la cuenta escrita no pasa de 5 y se informa cuántas pasan", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const calls = Array.from({ length: 40 }, () => (otherInstance(), permitirCompartido("contacto:demo-a", "192.0.2.1", 5, 600_000)));
  const passed = (await Promise.all(calls)).filter(Boolean).length;
  process.stdout.write(`Ráfaga de 40 sobre una clave con tope 5: pasan ${passed}\n`);
  expect(passed).toBeGreaterThanOrEqual(5);
  // Las transacciones que vencieron el plazo pueden seguir en curso.
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const [window] = (await db.collection(LIMITS_COLLECTION).get()).docs;
  expect(window!.get("cuenta")).toBeLessThanOrEqual(5);
});
