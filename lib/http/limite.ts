// Límite de solicitudes en memoria (ventana fija) por instancia de Cloud Run. Con `NOVUSITIOS_STORE=firestore`, las
// rutas cuentan además entre instancias (`limite-compartido.ts`).

import { isIPv6 } from "node:net";

type Window = { expiresAt: number; count: number };

/** Tope de claves por ámbito: al superarlo se quitan las vencidas y, si no basta, las más antiguas. */
const MAX_KEYS = 10_000;

/** Ventana del aviso de cabecera incompleta: uno por ventana y por instancia. */
const WARNING_WINDOW_MS = 10 * 60 * 1000;

const scope = globalThis as { __novusitiosAmbitos?: Map<string, Map<string, Window>> };
const scopes = (scope.__novusitiosAmbitos ??= new Map<string, Map<string, Window>>());

/**
 * Cuenta una solicitud de `key` dentro de `ambito` y devuelve `false` si pasa de `max` en la ventana. Cada ámbito tiene su
 * propio mapa y su tope: las claves de uno no desalojan las de otro. El ámbito lo fija el servidor (ruta y comercio), nunca
 * el visitante, porque el número de ámbitos no tiene tope.
 */
export function permitir(ambito: string, key: string, max: number, windowMs: number, now = Date.now()): boolean {
  let windows = scopes.get(ambito);
  if (windows === undefined) scopes.set(ambito, (windows = new Map()));
  const current = windows.get(key);
  if (current === undefined || now >= current.expiresAt) {
    // Se reinserta al final: el orden del mapa es el de antigüedad de cada ventana.
    windows.delete(key);
    windows.set(key, { expiresAt: now + windowMs, count: 1 });
    if (windows.size > MAX_KEYS) prune(windows, now);
    return true;
  }
  current.count += 1;
  return current.count <= max;
}

/** Ventana local vigente de una clave: cuántas solicitudes lleva y cuándo vence. */
export function localWindow(ambito: string, key: string): Readonly<{ count: number; expiresAt: number }> | undefined {
  return scopes.get(ambito)?.get(key);
}

/** Adelanta el vencimiento de la ventana local al de la compartida: nunca vence después de ella. */
export function capWindow(ambito: string, key: string, expiresAt: number): void {
  const window = scopes.get(ambito)?.get(key);
  if (window !== undefined) window.expiresAt = Math.min(window.expiresAt, expiresAt);
}

function prune(windows: Map<string, Window>, now: number): void {
  for (const [key, window] of windows) if (now >= window.expiresAt) windows.delete(key);
  for (const key of windows.keys()) {
    if (windows.size <= MAX_KEYS) break;
    windows.delete(key);
  }
}

/**
 * Saltos de confianza de `X-Forwarded-For` (`NOVUSITIOS_TRUSTED_PROXY_HOPS`, leída en cada llamada; por omisión 1). Un valor
 * inválido es un error de configuración y se lanza: no se adivina qué posición es fiable.
 */
export function trustedHops(): number {
  const raw = process.env.NOVUSITIOS_TRUSTED_PROXY_HOPS;
  if (raw === undefined) return 1;
  if (!/^[1-9]\d?$/.test(raw)) throw new Error("NOVUSITIOS_TRUSTED_PROXY_HOPS debe ser un entero entre 1 y 99");
  return Number(raw);
}

/**
 * IP del cliente: el valor de `X-Forwarded-For` situado a tantos saltos del final como indique la configuración. Con 1
 * (Cloud Run directo) es **el último**, que agrega Cloud Run con la IP que se conectó; con un balanceador delante son 2 y
 * el cliente es el penúltimo. Todo lo anterior lo envía el propio visitante y usarlo permitiría evadir el límite.
 *
 * Al anteponer un balanceador hay que restringir además el ingreso del servicio de Cloud Run (solo balanceador): con el
 * ingreso abierto, quien llame directo a Cloud Run elige el penúltimo valor. Si hay menos valores que saltos se devuelve
 * «desconocida» y se deja una advertencia (sin direcciones): todos esos visitantes comparten un mismo límite. En IPv6 se usa
 * la red /64; una IPv4 mapeada cuenta como la propia IPv4.
 */
export function ipCliente(request: Request): string {
  const hops = trustedHops();
  const values = request.headers.get("x-forwarded-for")?.split(",") ?? [];
  if (values.length < hops && permitir("aviso-saltos", "x-forwarded-for", 1, WARNING_WINDOW_MS)) {
    console.warn(JSON.stringify({ severity: "WARNING", message: "X-Forwarded-For trae menos valores que los saltos de confianza: esos visitantes comparten un mismo límite", hops, values: values.length }));
  }
  const ip = values.at(-hops)?.trim().split("%")[0];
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
