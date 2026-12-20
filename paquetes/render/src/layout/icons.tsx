import type { ReactNode } from "react";

// Íconos propios de la plataforma: decorativos (`aria-hidden`); el nombre accesible lo da el enlace o botón que los contiene.
const BASE = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false } as const;

export function IconSearch({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

export function IconBag({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <path d="M5 8h14l-1 12H6L5 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

export function IconMenu({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function IconClose({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function IconPin({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10Z" />
      <circle cx="12" cy="11" r="2" />
    </svg>
  );
}

export function IconPhone({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <path d="M6 4h3l1.5 4-2 1.2a11 11 0 0 0 5.3 5.3L15 12.5l4 1.5v3a2 2 0 0 1-2 2A13 13 0 0 1 4 6a2 2 0 0 1 2-2Z" />
    </svg>
  );
}

export function IconMail({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

export function IconClock({ className }: { className?: string }): ReactNode {
  return (
    <svg {...BASE} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
