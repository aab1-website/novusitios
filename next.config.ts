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
  cacheLife: { exp30: { stale: 30, revalidate: 30, expire: 300 } },
  async headers() {
    return [
      { source: "/v3", headers: [{ key: "Cache-Control", value: "public, s-maxage=30" }] },
      { source: "/v3/", headers: [{ key: "Cache-Control", value: "public, s-maxage=30" }] },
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
