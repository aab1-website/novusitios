// Límite de solicitudes compartido entre instancias: ventana fija en una transacción sobre `limites/{id}` de
// `plataforma-estado`. Sin borrado: `expiraEn` alimenta el vencimiento automático de Firestore, que puede tardar, así que
// la vigencia se comprueba siempre con `venceEn`.
import { createHmac, randomBytes } from "node:crypto";
import { Timestamp, type Firestore } from "@google-cloud/firestore";

export const LIMITS_COLLECTION = "limites";
const SALT_DOCUMENT = "ajustes/sal";
const SALT_BYTES = 32;
/** Código gRPC ALREADY_EXISTS. */
const ALREADY_EXISTS = 6;

/**
 * Cuenta una solicitud de `key` dentro de `scope` y devuelve `false` si la ventana ya tiene `max`. El `scope` lleva el
 * comercio y lo fija el servidor. `onCount` recibe la cuenta que quedó escrita.
 */
export type SharedLimiter = (scope: string, key: string, max: number, windowMs: number, now: number, onCount?: (count: number) => void) => Promise<boolean>;

/** Sal de la plataforma; la primera instancia la crea. Si dos compiten, `create` deja una y ambas leen esa. */
export async function readSharedSalt(db: Firestore): Promise<Buffer> {
  const ref = db.doc(SALT_DOCUMENT);
  let snapshot = await ref.get();
  if (!snapshot.exists) {
    try {
      await ref.create({ sal: randomBytes(SALT_BYTES) });
    } catch (error) {
      if ((error as { code?: unknown }).code !== ALREADY_EXISTS) throw error;
    }
    snapshot = await ref.get();
  }
  const salt: unknown = snapshot.get("sal");
  if (!Buffer.isBuffer(salt) || salt.length !== SALT_BYTES) throw new Error("La sal de los límites no es válida");
  return salt;
}

export function createSharedLimiter(db: Firestore, { salt }: { salt: Buffer }): SharedLimiter {
  return async (scope, key, max, windowMs, now, onCount) => {
    // La clave puede ser una dirección IP: solo se guarda su HMAC, nunca en claro.
    const id = createHmac("sha256", salt).update(JSON.stringify([scope, key])).digest("hex");
    const ref = db.collection(LIMITS_COLLECTION).doc(id);
    const count = await db.runTransaction(async (transaction) => {
      const window = (await transaction.get(ref)).data() as { cuenta: number; venceEn: Timestamp } | undefined;
      if (window === undefined || now >= window.venceEn.toMillis()) {
        const until = Timestamp.fromMillis(now + windowMs);
        transaction.set(ref, { cuenta: 1, venceEn: until, expiraEn: until });
        return 1;
      }
      // Un rechazo no escribe.
      if (window.cuenta >= max) return null;
      transaction.update(ref, { cuenta: window.cuenta + 1 });
      return window.cuenta + 1;
    });
    if (count === null) return false;
    onCount?.(count);
    return true;
  };
}
