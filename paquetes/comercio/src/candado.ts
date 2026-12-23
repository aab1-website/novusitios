// Candado del pago simulado. Puro y sin dependencias: lo importa también el `proxy`.

/**
 * Indica si el ambiente admite el pago simulado. Falla cerrado: solo los valores exactos «local» y «staging» lo admiten, y
 * no existe ninguna variable que lo abra en producción.
 */
export function simulatedPaymentsAllowed(rawEnv: string | undefined): boolean {
  return rawEnv === "local" || rawEnv === "staging";
}
