/** Único filtro por comercio del acceso a datos (es el blanco de la prueba mutante). */
export function belongsTo(record: { config: { tenantId: string } }, tenantId: string): boolean {
  return record.config.tenantId === tenantId;
}
