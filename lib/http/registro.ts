/** Registro informativo en una línea JSON. El tipo es cerrado: no admite datos personales, tokens ni claves. */
export function logInfo(message: string, data: { tenantId: string; ref?: string; totalCents?: number }): void {
  const { tenantId, ref, totalCents } = data;
  console.log(JSON.stringify({ severity: "INFO", message, tenantId, ref, totalCents }));
}
