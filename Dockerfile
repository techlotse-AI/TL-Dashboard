# Base image is pinned by digest (multi-arch index) — Dependabot proposes
# digest bumps as reviewable PRs. Keep all three stages on the same digest.
#
# Build args for multi-arch: build stages run on the host (native) platform
# to avoid QEMU emulation issues with Node.js. Only the runtime stage uses
# the target platform.
ARG BUILDPLATFORM
ARG TARGETPLATFORM

# ── Stage 1: Build frontend ──────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS frontend-build

WORKDIR /build

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts

COPY frontend/ ./

# API base URL is baked at build time; /api works for same-origin deployment
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build

# ── Stage 2: Build backend ───────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS backend-build

WORKDIR /build

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --ignore-scripts

COPY backend/ ./
RUN npm run build

# Install production-only deps in a separate layer so the runtime stage
# can copy node_modules without running npm on the target platform via QEMU.
RUN npm ci --omit=dev --ignore-scripts

# ── Stage 3: Production runtime ──────────────────────────────────────────────
FROM --platform=$TARGETPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime

LABEL org.opencontainers.image.title="TL-Dashboard"
LABEL org.opencontainers.image.version="0.6.1"
LABEL org.opencontainers.image.description="Family home dashboard"

WORKDIR /app

ENV NODE_ENV=production

# Unprivileged user, and no package managers in the runtime image: the app
# never runs npm/yarn, so they are only attack surface (and CVE noise).
RUN addgroup -S dashboard && \
    adduser  -S dashboard -G dashboard && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Production node_modules built natively in the backend-build stage
COPY --from=backend-build /build/node_modules ./node_modules
COPY --from=backend-build /build/package.json ./package.json

# Backend compiled JS
COPY --from=backend-build /build/dist ./dist

# Frontend built assets — served at / by Express
COPY --from=frontend-build /build/dist ./public

# Persistent settings mount point
RUN mkdir -p /app/data && chown -R dashboard:dashboard /app/data

USER dashboard

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "dist/index.js"]
