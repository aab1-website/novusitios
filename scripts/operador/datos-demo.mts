// Los tres comercios ficticios de staging, armados con los mismos datos de ejemplo que `lib/tenancy/datos-prueba.ts`.
// Ese archivo no se puede importar desde `node` puro (importa sin extensión); tests/operador/datos-demo.test.ts
// comprueba que ambos coincidan.

import { demoCommerceA, demoCommerceB, demoCommerceC } from "../../paquetes/comercio/src/fixtures/index.ts";
import { demoSiteA, demoSiteB } from "../../paquetes/esquema/src/fixtures/index.ts";
import type { Site, TenantConfig } from "../../paquetes/esquema/src/index.ts";

export type DemoTenant = { config: TenantConfig; site: Site; catalog: unknown; media: Record<string, never> };

function tenant(tenantId: string, site: Site, catalog: unknown): DemoTenant {
  const domain = `${tenantId}.example`;
  return {
    config: {
      tenantId,
      domains: [domain],
      canonicalOrigin: `https://${domain}`,
      commerce: { provider: "simulated", leads: true },
      acceptedContrastPairs: [],
    },
    site,
    catalog,
    media: {},
  };
}

export const DEMO_TENANTS: readonly DemoTenant[] = [
  tenant("demo-a", demoSiteA, demoCommerceA),
  tenant("demo-b", demoSiteB, demoCommerceB),
  // El mismo sitio que A con otro dominio y otro catálogo.
  tenant("demo-c", demoSiteA, demoCommerceC),
];
