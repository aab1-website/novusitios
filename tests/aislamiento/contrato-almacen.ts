// Contrato de `TenantStore`: lo ejecutan la implementación en memoria y la de Firestore con los mismos registros.
import { expect, it } from "vitest";
import type { TenantStore } from "@/lib/tenancy/almacen";
import { createMemoryStore, type TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { secretName } from "@/lib/tenancy/secretos";
import { testMedia } from "./suite";

export const TENANTS = ["demo-a", "demo-b", "demo-c"] as const;

/** Los comercios de prueba con medios, que en los datos de prueba están vacíos. */
export async function contractRecords(): Promise<TenantRecord[]> {
  return (await testRecords("staging")).map((record) => ({ ...record, media: testMedia(record.config.tenantId) }));
}

export function storeContract(makeStore: (records: TenantRecord[]) => Promise<TenantStore>): void {
  async function both() {
    const records = await contractRecords();
    return { store: await makeStore(records), reference: createMemoryStore(records, "staging") };
  }

  it("identificador, dominio, sitio, catálogo, medios y secreto de cada comercio", async () => {
    const { store, reference } = await both();
    for (const id of TENANTS) {
      expect(store.byId(id)).toEqual(reference.byId(id));
      expect(store.byDomain(`${id}.example`)?.tenantId).toBe(id);
      expect(store.site(id)).toEqual(reference.site(id));
      expect(store.commerceData(id)).toEqual(reference.commerceData(id));
      expect(store.media(id)).toEqual(reference.media(id));
      expect(store.media(id).size).toBeGreaterThan(0);
      const name = secretName(id, "commerce-api-key");
      expect(store.secret(name)).toBe(reference.secret(name));
    }
  });

  it("`version` identifica lo publicado y `at` devuelve un almacén en esa versión", async () => {
    const { store, reference } = await both();
    for (const id of TENANTS) {
      const version = store.version(id)!;
      expect(version).toMatch(/^[0-9a-f]{64}$/);
      expect(version).toBe(reference.version(id));
      expect(store.at(id, version)?.site(id)).toEqual(store.site(id));
      expect(store.at(id, "0".repeat(64))).toBeNull();
    }
    expect(new Set(TENANTS.map((id) => store.version(id))).size).toBe(3);
    expect(store.at("demo-b", store.version("demo-a")!)).toBeNull();
  });

  it("los desconocidos no existen", async () => {
    const { store } = await both();
    expect(store.byId("nadie")).toBeNull();
    expect(store.byDomain("nadie.example")).toBeNull();
    expect(store.site("nadie")).toBeNull();
    expect(store.commerceData("nadie")).toBeNull();
    expect(store.media("nadie").size).toBe(0);
    expect(store.secret("tenant-nadie--commerce-api-key")).toBeNull();
    expect(store.version("nadie")).toBeNull();
    expect(store.at("nadie", "0".repeat(64))).toBeNull();
  });
}
