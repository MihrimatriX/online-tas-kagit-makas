# syntax=docker/dockerfile:1

FROM node:26-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci

COPY backend ./backend
COPY frontend ./frontend

# Same-origin socket in the single-container image
ENV VITE_SOCKET_URL=
RUN npm run build

# Runtime packages only: no Vite, TypeScript or test tools in the published image.
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci --omit=dev -w backend

FROM node:26-alpine AS runner
WORKDIR /app

# Shown in /health and the boot log; CI passes the commit SHA.
ARG GIT_SHA=dev

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    SERVE_FRONTEND=1 \
    DATA_FILE=/data/store.json \
    FRONTEND_ORIGIN=* \
    GIT_SHA=$GIT_SHA

COPY backend/package.json ./backend/
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/frontend/dist ./frontend/dist

RUN mkdir -p /data \
  && addgroup -S tmk \
  && adduser -S tmk -G tmk \
  && chown tmk:tmk /data

USER tmk
EXPOSE 4000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health >/dev/null || exit 1

# Node itself is PID 1, so `docker stop` (SIGTERM) reaches the handler that flushes state to disk.
CMD ["node", "backend/dist/server.js"]
