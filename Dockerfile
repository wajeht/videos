# syntax=docker/dockerfile:1.19@sha256:b6afd42430b15f2d2a4c5a02b919e98a525b785b1aaff16747d2f623364e39b6

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS deps

WORKDIR /app

RUN apt-get update \
  && apt-get install --yes --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS production-deps
RUN npm prune --omit=dev

FROM deps AS server-build
COPY tsconfig.base.json tsconfig.server.json ./
COPY --exclude=vue src ./src
RUN npm run build:server

FROM deps AS client-build
COPY tsconfig.base.json tsconfig.json tsconfig.server.json tsconfig.server-test.json tsconfig.client.json tsconfig.pwa.json vite.config.ts ./
COPY src ./src
COPY public ./public
ARG APP_VERSION
RUN npm run build:client

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS runtime

ENV APP_ENV=production \
  APP_HOST=0.0.0.0 \
  APP_PORT=80 \
  VIDEOS_DIR=/videos \
  DATA_DIR=/data \
  QSV_DEVICE=/dev/dri/renderD128

WORKDIR /app

RUN sed -i 's/Components: main/Components: main contrib non-free non-free-firmware/' /etc/apt/sources.list.d/debian.sources \
  && apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates ffmpeg tini \
  && if [ "$(dpkg --print-architecture)" = "amd64" ]; then \
    apt-get install --yes --no-install-recommends intel-media-va-driver-non-free; \
  fi \
  && rm -rf /var/lib/apt/lists/*

COPY --link --from=production-deps /app/package.json /app/package-lock.json ./
COPY --link --from=production-deps /app/node_modules ./node_modules
COPY --link --from=server-build /app/dist/server ./dist/server
COPY --link --from=client-build /app/dist/client ./dist/client

VOLUME ["/data", "/videos"]
EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:80/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server/src/server.js"]
