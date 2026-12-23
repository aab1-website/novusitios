// Límite de solicitudes en memoria (ventana fija) por instancia de Cloud Run. Es una defensa básica: el almacén compartido
// llega con Firestore (bloque 5 o fase 1).

import { isIPv6 } from "node:net";

type Window = { start: number; count: number };

/** Tope de claves: al superarlo se quitan las vencidas y, si no basta, las más antiguas. */
const MAX_KEYS = 10_000;

const scope = globalThis as { __novusitiosLimites?: Map<string, Window> };
const windows = (scope.__novusitiosLimites ??= new Map<string, Window>());

/** Cuenta una solicitud de `key` y devuelve `false` si pasa de `max` en la ventana. */
export function permitir(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const current = windows.get(key);
  if (current === undefined || now - current.start >= windowMs) {
    // Se reinserta al final: el orden del mapa es el de antigüedad de cada ventana.
    windows.delete(key);
    windows.set(key, { start: now, count: 1 });
    if (windows.size > MAX_KEYS) prune(now, windowMs);
    return true;
  }
  current.count += 1;
  return current.count <= max;
}

function prune(now: number, windowMs: number): void {
  for (const [key, window] of windows) if (now - window.start >= windowMs) windows.delete(key);
  for (const key of windows.keys()) {
    if (windows.size <= MAX_KEYS) break;
    windows.delete(key);
  }
}

/**
 * IP del cliente. Detrás de Cloud Run el único valor fiable de `X-Forwarded-For` es **el último**: lo agrega Cloud Run con
 * la IP que se conectó. Todos los anteriores los envía el propio visitante, y usarlos permitiría evadir el límite cambiando
 * la cabecera en cada solicitud. Si se antepone un balanceador, este agrega además su IP y hay que ajustar la posición.
 * En IPv6 se usa la red /64; una IPv4 mapeada cuenta como la propia IPv4.
 */
export function ipCliente(request: Request): string {
  const ip = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim().split("%")[0];
  if (!ip) return "desconocida";
  return isIPv6(ip) ? ipv6Network(ip) : ip;
}

function ipv6Network(ip: string): string {
  const groups = expandIPv6(ip);
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join(".");
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** Ocho grupos de 16 bits de una IPv6 ya validada con `isIPv6`; una IPv4 final punteada ocupa dos grupos. */
function expandIPv6(ip: string): number[] {
  const hex = ip.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a: string, b: string, c: string, d: string) => `${((Number(a) << 8) | Number(b)).toString(16)}:${((Number(c) << 8) | Number(d)).toString(16)}`);
  const [left = [], right] = hex.split("::").map((part) => (part ? part.split(":") : []));
  const zeros = right === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0");
  return [...left, ...zeros, ...(right ?? [])].map((g) => parseInt(g, 16));
}
