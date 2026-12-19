import { describe, expect, it } from "vitest";
import { formatBobCents } from "./currency.ts";

describe("formatBobCents", () => {
  it("formatea centavos enteros en bolivianos", () => {
    expect(formatBobCents(0)).toBe("Bs 0,00");
    expect(formatBobCents(5)).toBe("Bs 0,05");
    expect(formatBobCents(10)).toBe("Bs 0,10");
    expect(formatBobCents(10000)).toBe("Bs 100,00");
    expect(formatBobCents(99999)).toBe("Bs 999,99");
    expect(formatBobCents(100000)).toBe("Bs 1.000,00");
    expect(formatBobCents(125050)).toBe("Bs 1.250,50");
    expect(formatBobCents(123456789)).toBe("Bs 1.234.567,89");
  });

  it("no pierde centavos donde la coma flotante los pierde", () => {
    // 0,1 + 0,2 en coma flotante da 0,30000000000000004; con enteros, 10 + 20 centavos son exactamente Bs 0,30.
    expect(formatBobCents(10 + 20)).toBe("Bs 0,30");
    expect(formatBobCents(Number.MAX_SAFE_INTEGER)).toBe("Bs 90.071.992.547.409,91");
  });

  it("rechaza lo que no es un entero seguro no negativo", () => {
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => formatBobCents(bad)).toThrow(RangeError);
    }
  });
});
