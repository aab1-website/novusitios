import { describe, expect, it } from "vitest";
import { createClient } from "./cliente.ts";
import { impersonate } from "./suplantacion.ts";

const TARGET = "cuenta-prueba@ejemplo-staging.iam.gserviceaccount.com";

describe("suplantación", () => {
  it("pide el token de la cuenta indicada con el token de la persona", async () => {
    const calls: { url: string; authorization: string | null }[] = [];
    const fetchImplementation = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization") });
      return new Response(JSON.stringify({ accessToken: "token-suplantado", expireTime: new Date(Date.now() + 3_600_000).toISOString() }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const identity = impersonate({ sourceToken: "token-persona", targetPrincipal: TARGET, fetchImplementation });
    await expect(identity.token()).resolves.toBe("token-suplantado");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain(`serviceAccounts/${TARGET}:generateAccessToken`);
    expect(calls[0]!.authorization).toBe("Bearer token-persona");
  });

  it("el SDK usa esas credenciales en sus llamadas REST", async () => {
    const calls: { url: string; authorization: string | null }[] = [];
    const fetchImplementation = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
      const body = url.includes(":generateAccessToken")
        ? { accessToken: "token-suplantado", expireTime: new Date(Date.now() + 3_600_000).toISOString() }
        : { error: { code: 403, message: "denegado", status: "PERMISSION_DENIED" } };
      return new Response(JSON.stringify(body), { status: "error" in body ? 403 : 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const { auth } = impersonate({ sourceToken: "token-persona", targetPrincipal: TARGET, fetchImplementation });
    const db = createClient({ databaseId: "sitio-demo-a", env: "staging", projectId: "ejemplo-staging", auth });
    await expect(db.collection("revisiones").doc("x").create({ a: 1 })).rejects.toMatchObject({ code: 7 });
    const firestore = calls.filter((c) => c.url.startsWith("https://firestore.googleapis.com/"));
    expect(firestore.length).toBeGreaterThan(0);
    expect(firestore.every((c) => c.authorization === "Bearer token-suplantado")).toBe(true);
    await db.terminate();
  });

  it("rechaza lo que no es una cuenta de servicio", () => {
    expect(() => impersonate({ sourceToken: "t", targetPrincipal: "persona@example.com" })).toThrow("cuenta de servicio");
  });
});
