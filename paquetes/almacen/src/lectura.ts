import type { Firestore } from "@google-cloud/firestore";

export const POINTERS_COLLECTION = "comercios";
export const AUDIT_COLLECTION = "auditoria";

/** Punteros sin validar: cada lector decide qué hacer con uno inválido. */
export async function readPointers(db: Firestore): Promise<{ id: string; data: unknown }[]> {
  const snapshot = await db.collection(POINTERS_COLLECTION).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() as unknown }));
}
