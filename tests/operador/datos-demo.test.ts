import { MAX_CONTENT_BYTES, tooManyRecords } from "@novusitios/almacen";
import { canonicalJson } from "@novusitios/esquema";
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "@/lib/tenancy/almacen-memoria";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { DEMO_TENANTS } from "../../scripts/operador/datos-demo.mts";
import { expectedVersion } from "../../scripts/operador/sembrar-demo.mts";

describe("datos que siembra el operador", () => {
  it("son los mismos comercios de prueba que sirve la aplicación", async () => {
    const records = await testRecords("staging");
    expect(DEMO_TENANTS.map(({ config, site, catalog }) => ({ config, site, catalog }))).toEqual(
      records.map(({ config, site, commerce }) => ({ config, site, catalog: commerce.catalog })),
    );
  });

  it("publican la misma versión que el almacén en memoria de la aplicación", async () => {
    const store = createMemoryStore(await testRecords("staging"), "staging");
    expect(DEMO_TENANTS.map((tenant) => expectedVersion(tenant))).toEqual(DEMO_TENANTS.map(({ config }) => store.version(config.tenantId)));
  });

  it("caben en los topes con que la aplicación los lee", () => {
    for (const { site, catalog, media } of DEMO_TENANTS) {
      for (const value of [site, catalog, media]) expect(Buffer.byteLength(canonicalJson(value, { allowNull: true }))).toBeLessThan(MAX_CONTENT_BYTES);
      expect(tooManyRecords("catalogos", catalog)).toBe(false);
    }
  });
});
