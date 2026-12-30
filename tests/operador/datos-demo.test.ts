import { describe, expect, it } from "vitest";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { DEMO_TENANTS } from "../../scripts/operador/datos-demo.mts";

describe("datos que siembra el operador", () => {
  it("son los mismos comercios de prueba que sirve la aplicación", async () => {
    const records = await testRecords("staging");
    expect(DEMO_TENANTS.map(({ config, site, catalog }) => ({ config, site, catalog }))).toEqual(
      records.map(({ config, site, commerce }) => ({ config, site, catalog: commerce.catalog })),
    );
  });
});
