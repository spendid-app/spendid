# spendid server image: Bun runs the TypeScript sources of the server, without a build step, and serves the build of
# the web client. Build from the repository root: docker build --file docker/Dockerfile .

# Builds the web client. Its files are the same on every platform, so it is built once, on the platform of the build.
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS web

WORKDIR /app

COPY . .
RUN bun install --frozen-lockfile --ignore-scripts --filter @spendid/web
RUN bun run --filter @spendid/web build

# Installs the production dependencies of the server, copies its sources and the build of the web client.
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build

WORKDIR /app

# The allow-list of Dockerfile.dockerignore is the only list of what the image contains: every workspace manifest, which
# the frozen lockfile needs to match, the sources and migrations the server runs, and the sources the web client is
# built from.
COPY . .
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @spendid/server
COPY --from=web /app/packages/web/dist packages/web/dist
RUN mkdir /data /backups
# The C++ runtime that the native binding of sharp links to, which the distroless base lacks, staged under the
# multiarch folder of the platform (x86_64 or aarch64) for the distroless stage to copy as is.
RUN lib="/usr/lib/$(uname -m)-linux-gnu" \
 && mkdir -p "/runtime-libs${lib}" \
 && cp -a "${lib}"/libstdc++.so.6* "${lib}/libgcc_s.so.1" "/runtime-libs${lib}/"

# Variant built with --target runtime-distroless: the same server on a distroless base, smaller, with no shell and
# no package manager. Runs as an unprivileged user.
FROM oven/bun:1.5.0-distroless@sha256:68cb4fac8a13b70a8f4921ef471fef7978959debf5b7381210665a873b354df2 AS runtime-distroless

LABEL org.opencontainers.image.title="spendid" \
      org.opencontainers.image.description="Free and open source alternative to Tricount: groups, expenses, balances." \
      org.opencontainers.image.source="https://github.com/spendid-app/spendid" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"

ENV NODE_ENV=production \
    PORT=3000

COPY --from=build /runtime-libs/ /
COPY --from=build /app /app
COPY --from=build --chown=65532:65532 /data /data

USER 65532:65532
WORKDIR /app/packages/server
VOLUME /data
EXPOSE ${PORT}

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s --retries=3 \
  CMD ["bun", "src/commands/healthcheck.ts"]

ENTRYPOINT ["bun"]
CMD ["src/index.ts"]

# Default image, the last stage: the same server on Debian slim, with a shell to debug in
# (docker exec -it <container> sh) and a package manager to install tools. Runs as an unprivileged user.
FROM build AS runtime

LABEL org.opencontainers.image.title="spendid" \
      org.opencontainers.image.description="Free and open source alternative to Tricount: groups, expenses, balances." \
      org.opencontainers.image.source="https://github.com/spendid-app/spendid" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"

ENV NODE_ENV=production \
    PORT=3000

RUN chown 65532:65532 /data /backups

USER 65532:65532
WORKDIR /app/packages/server
VOLUME /data
EXPOSE ${PORT}

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s --retries=3 \
  CMD ["bun", "src/commands/healthcheck.ts"]

ENTRYPOINT ["bun"]
CMD ["src/index.ts"]
