/**
 * Bolivianos desde centavos enteros, con aritmética de enteros (sin coma flotante ni conversión de moneda): `10000` es
 * `Bs 100,00` y `125050` es `Bs 1.250,50`. Lanza `RangeError` si no es un entero seguro no negativo.
 */
export function formatBobCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError("Los centavos deben ser un entero no negativo");
  const rest = cents % 100;
  const units = (cents - rest) / 100;
  const grouped = String(units).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `Bs ${grouped},${rest < 10 ? "0" : ""}${rest}`;
}
