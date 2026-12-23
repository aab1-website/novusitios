import type { ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";

// Dibujo con aspecto de QR que no codifica nada: no se puede escanear ni pagar.

const SIZE = 25;
const MARGIN = 2;

/** Celdas de relleno deterministas a partir de `seed` (FNV-1a para la semilla y xorshift para la serie). */
function cells(seed: string): string {
  let state = 0x811c9dc5;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 0x01000193) >>> 0;
  state ||= 1;
  let path = "";
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      state = (state ^ (state << 13)) >>> 0;
      state = (state ^ (state >>> 17)) >>> 0;
      state = (state ^ (state << 5)) >>> 0;
      // Las tres esquinas quedan libres para sus cuadros.
      const corner = (x < 8 && (y < 8 || y >= SIZE - 8)) || (y < 8 && x >= SIZE - 8);
      if (!corner && state % 2 === 0) path += `M${x + MARGIN} ${y + MARGIN}h1v1h-1z`;
    }
  }
  return path;
}

const CORNERS = [
  [MARGIN, MARGIN],
  [MARGIN + SIZE - 7, MARGIN],
  [MARGIN, MARGIN + SIZE - 7],
] as const;

export function FakeQr({ seed }: { seed: string }): ReactNode {
  return (
    <svg role="img" aria-label={PLATFORM_TEXTS.fakeQrLabel} viewBox="0 0 29 29" className="mx-auto h-64 w-64 text-ink">
      <rect width="29" height="29" fill="var(--t-background)" />
      <path d={cells(seed)} fill="currentColor" />
      {CORNERS.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <path d={`M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5z`} fill="currentColor" fillRule="evenodd" />
          <rect x={x + 2} y={y + 2} width="3" height="3" fill="currentColor" />
        </g>
      ))}
      <rect x="3" y="11" width="23" height="7" fill="var(--t-background)" stroke="currentColor" strokeWidth="0.4" />
      <text x="14.5" y="16.2" textAnchor="middle" fontSize="4.5" fontWeight="bold" fill="currentColor">
        PRUEBA
      </text>
    </svg>
  );
}
