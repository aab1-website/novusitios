import "server-only";
import { ForeignOrderError, OrderError, OrderStateError, type OrderStore } from "@novusitios/comercio";
import { createMemoryOrderStore } from "@novusitios/comercio/almacen-pedidos";
import { outsideRequest } from "../contexto-limpio";
import { permitir } from "../http/limite";
import { stateClient } from "../http/limite-compartido";
import { storeKind } from "./origen";
import { stateFor } from "./pedidos-memoria";

/** Plazo de cada operación con Firestore, incluida la primera carga del cliente. */
const DEADLINE_MS = 5_000;
/** Operaciones sin respuesta que admite la instancia: el SDK no permite cancelarlas. */
const MAX_PENDING = 100;

/** En `globalThis`: las rutas pueden cargar copias distintas de este módulo. */
const STATE = Symbol.for("novusitios.pedidos.compartidos");

function state(): { pending: number } {
  const scope = globalThis as { [STATE]?: { pending: number } };
  return (scope[STATE] ??= { pending: 0 });
}

/** Ventana del aviso de tope de pedidos: uno por ventana, comercio e instancia. */
const WARNING_WINDOW_MS = 10 * 60 * 1000;

/** Códigos gRPC PERMISSION_DENIED y ABORTED. */
const PERMISSION_DENIED = 7;
const ABORTED = 10;

/** Código fijo de por qué falló: el mensaje del error no se registra. */
type Cause = "plazo" | "permiso" | "contencion" | "tope" | "comercio" | "otro";

function causeOf(error: unknown): Cause {
  if (error instanceof ForeignOrderError) return "comercio";
  const code = (error as { code?: unknown } | null)?.code;
  if (code === PERMISSION_DENIED) return "permiso";
  return code === ABORTED ? "contencion" : "otro";
}

function logFailure(tenantId: string, causa: string): void {
  console.error(JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId, causa }));
}

const unavailable = () => new OrderError("Los pedidos de prueba no están disponibles en este momento. Intente más tarde.", 503);

/**
 * Ejecuta una operación sobre los pedidos de Firestore. A diferencia del límite de solicitudes, no hay alternativa local: un
 * pedido guardado en una sola instancia sería invisible para las demás, así que un fallo da 503. Una escritura que vence el
 * plazo puede completarse después: quien repite con su misma clave recibe ese pedido.
 */
async function shared<T>(tenantId: string, operation: (store: OrderStore) => Promise<T>): Promise<T> {
  let causa: Cause | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    const { db } = await stateClient();
    // El paquete se carga desde este módulo, no del guardado con el cliente: los errores de pedido se reconocen por su clase.
    const sdk = await outsideRequest(() => import("@novusitios/almacen"));
    const onDiscard = (discarded: string) => logFailure(tenantId, discarded);
    return outsideRequest(() => operation(sdk.createFirestoreOrderStore(db, tenantId, { onDiscard })));
  };
  const current = state();
  try {
    if (current.pending >= MAX_PENDING) {
      causa = "tope";
      throw new Error(causa);
    }
    current.pending += 1;
    const started = run();
    const settled = () => void (current.pending -= 1);
    started.then(settled, settled);
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        causa = "plazo";
        reject(new Error(causa));
      }, DEADLINE_MS);
    });
    return await Promise.race([started, deadline]);
  } catch (error) {
    // Las respuestas del propio pedido (no existe, clave repetida, tope) no son un fallo.
    if (error instanceof OrderError || error instanceof OrderStateError) throw error;
    // Ni el mensaje ni la pila: podrían llevar datos del pedido.
    logFailure(tenantId, causa ?? causeOf(error));
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
}

/** El tope rechaza con 429: se deja un aviso, porque el comercio queda sin pedidos de prueba. */
function warnWhenFull(tenantId: string, store: OrderStore): OrderStore {
  return {
    ...store,
    create: async (input) => {
      try {
        return await store.create(input);
      } catch (error) {
        if (error instanceof OrderError && error.status === 429 && permitir("aviso-tope-pedidos", tenantId, 1, WARNING_WINDOW_MS)) {
          console.warn(JSON.stringify({ severity: "WARNING", message: "Tope de pedidos de prueba alcanzado", tenantId }));
        }
        throw error;
      }
    },
  };
}

/** El almacén de pedidos de prueba del comercio. No conecta nada hasta la primera operación. */
export function orderStoreFor(tenantId: string): OrderStore {
  if (storeKind() === "memoria") return warnWhenFull(tenantId, createMemoryOrderStore(tenantId, stateFor(tenantId)));
  return warnWhenFull(tenantId, {
    create: (input) => shared(tenantId, (store) => store.create(input)),
    replay: (keyHash, fingerprint, now) => shared(tenantId, (store) => store.replay(keyHash, fingerprint, now)),
    get: (ref) => shared(tenantId, (store) => store.get(ref)),
    save: (order) => shared(tenantId, (store) => store.save(order)),
  });
}
