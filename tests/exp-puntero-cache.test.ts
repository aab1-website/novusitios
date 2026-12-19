import { describe, expect, it } from "vitest";
import { crearMemoriaPuntero } from "@/lib/exp/puntero-cache";

function preparar(ttl = 5000) {
  let reloj = 1000;
  let valor: string | null = "r1";
  let falla = false;
  let llamadas = 0;
  const obtener = crearMemoriaPuntero(
    async () => {
      llamadas += 1;
      if (falla) throw new Error("fallo");
      return valor;
    },
    ttl,
    () => reloj,
  );
  return {
    obtener,
    avanzar: (ms: number) => (reloj += ms),
    fijar: (v: string | null) => (valor = v),
    fallar: (f: boolean) => (falla = f),
    llamadas: () => llamadas,
  };
}

describe("memoria del puntero", () => {
  it("no relee dentro del TTL", async () => {
    const m = preparar();
    await m.obtener("demo-a");
    m.fijar("r2");
    m.avanzar(4999);
    const r = await m.obtener("demo-a");
    expect(r.revision).toBe("r1");
    expect(m.llamadas()).toBe(1);
  });

  it("relee al vencer el TTL", async () => {
    const m = preparar();
    await m.obtener("demo-a");
    m.fijar("r2");
    m.avanzar(5000);
    const r = await m.obtener("demo-a");
    expect(r.revision).toBe("r2");
    expect(r.error).toBe(false);
    expect(m.llamadas()).toBe(2);
  });

  it("ante un error con valor previo devuelve el previo", async () => {
    const m = preparar();
    await m.obtener("demo-a");
    m.fallar(true);
    m.avanzar(6000);
    const r = await m.obtener("demo-a");
    expect(r.revision).toBe("r1");
    expect(r.error).toBe(true);
  });

  it("ante un error sin valor previo devuelve null", async () => {
    const m = preparar();
    m.fallar(true);
    const r = await m.obtener("demo-a");
    expect(r.revision).toBeNull();
    expect(r.error).toBe(true);
  });

  it("cuenta las lecturas reales", async () => {
    const m = preparar();
    expect((await m.obtener("demo-a")).lecturas).toBe(1);
    expect((await m.obtener("demo-a")).lecturas).toBe(1);
    m.avanzar(5000);
    expect((await m.obtener("demo-a")).lecturas).toBe(2);
    expect((await m.obtener("demo-b")).lecturas).toBe(3);
  });
});
