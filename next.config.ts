import type { NextConfig } from "next";

/**
 * Política de contenido. Next.js inserta scripts en línea para la hidratación, por lo
 * que se admite 'unsafe-inline'; no detiene un script en línea. La defensa real de la
 * plataforma es que el esquema de contenido no admite HTML ni código.
 * En desarrollo React requiere eval(); nunca se permite en la compilación de producción.
 */
const EVAL_DESARROLLO = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${EVAL_DESARROLLO}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  trailingSlash: true,
  poweredByHeader: false,
  cacheComponents: true,
  // El SDK de Firestore no está en la lista de paquetes externos de Next: se carga con `require`, sin empaquetarlo.
  serverExternalPackages: ["@google-cloud/firestore"],
  // El `proxy` necesita ver `_rsc` y la cabecera `RSC`: Next guarda la dirección completa en la caché, y sin esto un `_rsc`
  // escrito por un visitante pasaría inadvertido.
  skipProxyUrlNormalize: true,
  // Sin escritura en disco de la caché de rutas: cada dirección inexistente crearía una entrada en `.next/server/route-cache`,
  // sin límite. Queda la caché en memoria, que sí tiene tope.
  // También apaga la caché en disco del optimizador de imágenes (`next/server/image-optimizer`): hoy no hay imágenes; es un
  // pendiente del bloque 5.
  experimental: {
    isrFlushToDisk: false,
    // El `proxy` copia en memoria el cuerpo de cada petición (10 MB por omisión). Lo que pasa de aquí se descarta por
    // fragmentos completos y sin error: la ruta recibe un cuerpo recortado sin poder notarlo. Por eso el `proxy` rechaza antes
    // los cuerpos de `/api/` sin `Content-Length` o mayores que `MAX_API_BODY_BYTES`, que debe quedar por debajo de este valor.
    proxyClientMaxBodySize: "16kb",
  },
  // Plazo de las páginas de un comercio (el medido en el bloque 1); la cabecera para la CDN la pone Next, nunca a mano.
  cacheLife: { sitio: { stale: 30, revalidate: 30, expire: 300 } },
  // Tailwind 4 se procesa con su cargador de Turbopack (guía de Next 16: getting-started/css).
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
