# syntax=docker/dockerfile:1
# =============================================================================
# Imagen de NovuSitios (Next.js standalone → Cloud Run)
# - Runtime distroless sin shell ni gestor de paquetes, usuario sin privilegios.
# - Sin secretos en la imagen: la configuración llega en tiempo de ejecución.
#   La misma imagen sirve a staging y a producción.
# - Bases fijadas por digest; Dependabot (ecosistema docker) propone las actualizaciones.
# =============================================================================

FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# La versión de pnpm es la de `packageManager` en package.json.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && corepack prepare --activate

FROM base AS compilacion
# --ignore-scripts: ningún paquete ejecuta código durante la instalación.
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm run build

FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:985b7a195968208e02e7af9713e0941b395b71a0cc861f218991076a73a28533
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8080 \
    HOSTNAME=0.0.0.0
COPY --from=compilacion --chown=nonroot:nonroot /app/.next/standalone ./
COPY --from=compilacion --chown=nonroot:nonroot /app/.next/static ./.next/static
COPY --from=compilacion --chown=nonroot:nonroot /app/public ./public
USER nonroot
EXPOSE 8080
# Cloud Run ignora HEALTHCHECK (usa sus propias sondas); sirve para docker/compose.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:8080/health/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["server.js"]
