# syntax=docker/dockerfile:1.29@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build

WORKDIR /app

COPY package.json bun.lock ./
COPY patches ./patches
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

COPY bunfig.toml tsconfig.json build.ts ./
COPY tools/bun ./tools/bun
COPY public ./public
COPY src ./src
ARG APP_VERSION
RUN bun run build

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS media

RUN sed -i 's/Components: main/Components: main contrib non-free non-free-firmware/' /etc/apt/sources.list.d/debian.sources \
  && apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl ffmpeg tini \
  && if [ "$(dpkg --print-architecture)" = "amd64" ]; then \
    apt-get install --yes --no-install-recommends intel-media-va-driver-non-free; \
  fi \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["curl", "--fail", "--silent", "--output", "/dev/null", "http://127.0.0.1:80/healthz"]

ENTRYPOINT ["/usr/bin/tini", "--"]

# Local development only. compose.yaml targets this stage and mounts the source over /app.
FROM media AS dev

COPY --link --from=build /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx

COPY package.json bun.lock ./
COPY patches ./patches
RUN bun install --frozen-lockfile \
  && bun run test:pwa:install

CMD ["bun", "run", "dev"]

FROM media AS runtime

ENV APP_ENV=production \
  APP_HOST=0.0.0.0 \
  APP_PORT=80 \
  VIDEOS_DIR=/videos \
  DATA_DIR=/data \
  QSV_DEVICE=/dev/dri/renderD128

COPY --link --from=build /app/dist/videos /usr/local/bin/videos

VOLUME ["/data", "/videos"]

CMD ["videos"]
