import type { Site } from "@novusitios/esquema";
import type { MediaResolver } from "./media.tsx";

export type RenderEnv = "local" | "staging" | "production";

/** Todo lo que un componente necesita para dibujarse: nada se lee de variables globales. */
export type RenderContext = {
  site: Site;
  media: MediaResolver;
  env: RenderEnv;
  /** Dirección de la página dibujada, con barra final; vacía si el armazón no la conoce. */
  currentPath: string;
  /** Capacidades habilitadas del comercio; si falta, todo queda deshabilitado (como en el bloque 3). */
  features?: { contactForm: boolean; shopActions: boolean; testPayments?: boolean };
};
