// Revisiones, puntero y auditoría sobre Firestore. Sin Next: utilizable desde `node *.mts`.

export * from "./bases.ts";
export * from "./cliente.ts";
export * from "./modelo.ts";
export * from "./contenido.ts";
export * from "./publicacion.ts";
export * from "./limites.ts";
export * from "./pedidos.ts";
export { AUDIT_COLLECTION, POINTERS_COLLECTION, readPointers } from "./lectura.ts";
// Para armar punteros de prueba sin importar el SDK fuera del paquete.
export { Timestamp } from "@google-cloud/firestore";
