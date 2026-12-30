import { demoSiteA, fakeMediaRef } from "@novusitios/esquema/fixtures";
import { snapshotVersion } from "@novusitios/esquema/hash";
import { describe, expect, it, vi } from "vitest";
import { createMemoryStore, type TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { bindStore, type TenantContext } from "@/lib/tenancy/contexto";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { getMediaResolver } from "@/lib/tenancy/repositorio";

vi.mock("server-only", () => ({}));

// Versión publicada: cambia con lo que se muestra o se admite (configuración, sitio, catálogo y medios), no con un secreto.

const base = async (): Promise<TenantRecord> => structuredClone((await testRecords("staging"))[0]!);
const versionOf = (record: TenantRecord): string => createMemoryStore([record]).version("demo-a")!;

type Catalog = { products: { priceCents: number }[] };

async function changed(mutate: (record: TenantRecord) => void): Promise<boolean> {
  const record = await base();
  mutate(record);
  return versionOf(record) !== versionOf(await base());
}

describe("versión publicada", () => {
  it("es estable y con forma de SHA-256", async () => {
    expect(versionOf(await base())).toBe(versionOf(await base()));
    expect(versionOf(await base())).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each<[string, (record: TenantRecord) => void]>([
    ["el precio", (r) => void ((r.commerce.catalog as Catalog).products[0]!.priceCents += 1)],
    ["un medio", (r) => void (r.media = new Map([[fakeMediaRef(1), { width: 1, height: 1, alt: "medio" }]]))],
    ["`leads`", (r) => void (r.config.commerce.leads = false)],
    ["el sitio", (r) => void (r.site = { ...demoSiteA, brand: { ...demoSiteA.brand, name: "Otra marca ficticia" } })],
  ])("cambiar solo %s cambia la versión", async (_what, mutate) => {
    expect(await changed(mutate)).toBe(true);
  });

  it("cambiar un secreto no cambia la versión", async () => {
    expect(
      await changed((r) => {
        r.secrets = Object.fromEntries(Object.keys(r.secrets).map((name) => [name, "otro-valor-ficticio"]));
        r.commerce.expectedApiKey = "otro-valor-ficticio";
      }),
    ).toBe(false);
  });

  it("un registro de catálogo inválido se descarta: el almacén carga y la versión es la del catálogo válido", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const record = await base();
    const products = (record.commerce.catalog as Catalog).products;
    products.push({ ...products[0]!, priceCents: 1.5 });
    expect(versionOf(record)).toBe(versionOf(await base()));
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("los registros sin JSON canónico se descartan: los demás cargan y la versión se calcula", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const record = await base();
    type Product = { slug: string; name: string; images: { src: string; alt: string; width: number; height: number }[] };
    const { products } = record.commerce.catalog as unknown as { products: Product[] };
    const image = { src: "/imagenes/muestra.jpg", alt: "muestra", width: 10, height: 10 };
    const bad = (slug: string, changes: Partial<Product>): Product => ({ ...structuredClone(products[0]!), slug, ...changes });
    products.push(
      bad("src-sin-nfc", { images: [{ ...image, src: "/imagenes/cerámica.jpg".normalize("NFD") }] }),
      bad("alt-suelto", { images: [{ ...image, alt: "muestra \uD800" }] }),
      bad("nombre-suelto", { name: "Chal \uDC00 de ejemplo" }),
    );
    const store = createMemoryStore([record]);
    expect(store.commerceData("demo-a")!.catalog.products.map((p) => p.slug)).toEqual(["chal-demo", "manta-demo"]);
    expect(store.version("demo-a")).toBe(versionOf(await base()));
    expect(warn.mock.calls[0]![0]).toContain('"count":3');
    warn.mockRestore();
  });

  it.each<[string, Partial<{ alt: string; width: number; height: number }>]>([
    ["`alt` en NFD", { alt: "cerámica".normalize("NFD") }],
    ["`alt` con un sustituto suelto", { alt: "muestra \uD800" }],
    ["`width` decimal", { width: 1.5 }],
  ])("un medio con %s se descarta: el almacén carga, no se resuelve y los demás comercios no cambian", async (_what, changes) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const records = structuredClone(await testRecords("staging"));
    const good = { width: 10, height: 10, alt: "medio válido" };
    records[0]!.media = new Map([
      [fakeMediaRef(1), good],
      [fakeMediaRef(2), { ...good, ...changes }],
    ]);
    const store = createMemoryStore(records, "staging");
    const ctx = { tenantId: "demo-a", env: "staging" } as TenantContext;
    bindStore(ctx, store);
    const resolver = await getMediaResolver(ctx);
    expect(resolver.resolve(fakeMediaRef(1))).toMatchObject(good);
    expect(resolver.resolve(fakeMediaRef(2))).toBeNull();
    const clean = createMemoryStore(await testRecords("staging"), "staging");
    for (const id of ["demo-b", "demo-c"]) expect(store.version(id), id).toBe(clean.version(id));
    expect(warn.mock.calls).toEqual([[JSON.stringify({ severity: "WARNING", message: "Medios descartados", tenantId: "demo-a", count: 1 })]]);
    warn.mockRestore();
  });

  it("cada una de las cuatro partes cuenta", () => {
    const parts = { config: "1", site: "2", catalog: "3", media: "4" };
    for (const key of Object.keys(parts)) expect(snapshotVersion({ ...parts, [key]: "x" }), key).not.toBe(snapshotVersion(parts));
  });

  it("`at` da el propio almacén con la versión vigente y `null` con cualquier otra", async () => {
    const store = createMemoryStore(await testRecords("staging"));
    const version = store.version("demo-a")!;
    expect(store.at("demo-a", version)).toBe(store);
    expect(store.at("demo-b", version)).toBeNull();
    expect(store.at("demo-a", "f".repeat(64))).toBeNull();
    expect(store.at("nadie", version)).toBeNull();
    expect(store.version("nadie")).toBeNull();
  });
});
