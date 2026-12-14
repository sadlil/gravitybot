# syntax=docker/dockerfile:1.7
# Multi-stage, multi-arch (linux/amd64, linux/arm64) OCI image for GravityBot Studio
# + Google Antigravity CLI (`agy`) + stripped `chromium-headless-shell` (CDP) + `bwrap`.
# Works identically with both Docker and Podman.

# -----------------------------------------------------------------------------
# Stage 1: Fetch and extract the Antigravity CLI (`agy`) distribution.
# Keeps curl, xz-utils, unzip, and installer artifacts out of the final image.
# -----------------------------------------------------------------------------
FROM debian:bookworm-slim AS agy-builder

ARG AGY_INSTALL_URL=https://antigravity.google/cli/install.sh
ARG AGY_INSTALL_SHA256=""

RUN apt-get update && apt-get install -y --no-install-recommends \
      bash \
      ca-certificates \
      curl \
      unzip \
      xz-utils \
    && rm -rf /var/lib/apt/lists/*

SHELL ["/bin/bash", "-euo", "pipefail", "-c"]

RUN case "${AGY_INSTALL_URL}" in \
      https://*) ;; \
      *) echo "Refusing non-HTTPS AGY_INSTALL_URL: ${AGY_INSTALL_URL}" >&2; exit 1 ;; \
    esac \
    && mkdir -p /opt/agy/.local/bin /tmp/agy-dl \
    && curl -fsSL --proto "=https" --tlsv1.2 "${AGY_INSTALL_URL}" -o /tmp/agy-dl/install.sh \
    && if [ -n "${AGY_INSTALL_SHA256}" ]; then \
         printf "%s  %s\n" "${AGY_INSTALL_SHA256}" /tmp/agy-dl/install.sh | sha256sum -c -; \
       fi \
    && HOME=/opt/agy bash /tmp/agy-dl/install.sh \
    && rm -rf /tmp/agy-dl \
      /opt/agy/.bashrc /opt/agy/.bash_profile /opt/agy/.profile \
      /opt/agy/.zshrc /opt/agy/.zprofile /opt/agy/.cache \
    && agy_bin="$(find /opt/agy /usr/local/bin -maxdepth 5 -name agy \( -type f -o -type l \) 2>/dev/null | head -n 1)" \
    && test -n "${agy_bin}" \
    && agy_real="$(readlink -f "${agy_bin}")" \
    && test -x "${agy_real}" \
    && case "${agy_real}" in \
         /opt/agy/*) ;; \
         *) install -m 0755 "${agy_real}" /opt/agy/agy; agy_real=/opt/agy/agy ;; \
       esac \
    && chmod -R a+rX /opt/agy \
    && "${agy_real}" --version \
    && printf "%s\n" "${agy_real}" > /opt/agy/.agy-bin-path

# -----------------------------------------------------------------------------
# Stage 2: Extract ONLY `chromium-headless-shell` + its real runtime assets and
# shared library package list (omitting chromium-common -> x11-utils -> Mesa/LLVM/Z3/ICU
# and unused Vulkan validation / desktop resource blobs: saves ~265 MB).
# -----------------------------------------------------------------------------
FROM debian:bookworm-slim AS browser-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium-headless-shell \
    && mkdir -p /opt/chromium/locales \
    && for f in \
         chromium-headless-shell \
         headless_command_resources.pak \
         headless_lib_data.pak \
         headless_lib_strings.pak \
         icudtl.dat \
         snapshot_blob.bin \
         v8_context_snapshot.bin \
         libEGL.so \
         libGLESv2.so \
         libvk_swiftshader.so \
         libvulkan.so.1 \
         vk_swiftshader_icd.json; do \
         if [ -e "/usr/lib/chromium/${f}" ]; then cp -a "/usr/lib/chromium/${f}" /opt/chromium/; fi; \
       done \
    && if [ -f /usr/lib/chromium/locales/en-US.pak ]; then \
         cp -a /usr/lib/chromium/locales/en-US.pak /opt/chromium/locales/; \
       fi \
    && dpkg-query -Wf '${Depends}\n' chromium-headless-shell \
       | tr ',' '\n' \
       | sed -E 's/\|.*//; s/\([^)]*\)//g; s/^[[:space:]]+//; s/[[:space:]]+$//' \
       | grep -v -E '^(chromium-common|libc6|libgcc-s1|zlib1g|)$' \
       | sort -u > /opt/chromium/.apt-deps \
    && chmod -R a+rX /opt/chromium \
    && rm -rf /var/lib/apt/lists/*

# -----------------------------------------------------------------------------
# Stage 3: Stage a clean, zero-dependency GravityBot runtime bundle using
# GravityBot's own standalone `--copy` installer and provide the Node 22 binary.
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS app-builder

WORKDIR /src
COPY . .

RUN node bin/gravitybot.mjs install --copy --config-dir /stage \
    && rm -rf /stage/plugins/gravitybot/agents \
    && chmod 0755 \
      /stage/plugins/gravitybot/bin/gravitybot.mjs \
      /stage/plugins/gravitybot/hooks/hook_runner.mjs \
      /stage/plugins/gravitybot/mcp/server.mjs \
      /stage/plugins/gravitybot/sidecars/studio/server.mjs \
    && install -m 0755 docker/entrypoint.sh /stage/gravitybot-entrypoint.sh \
    && install -m 0755 docker/chromium-wrapper.sh /stage/chromium-wrapper

# -----------------------------------------------------------------------------
# Stage 4: Lean all-in-one runtime image on debian:bookworm-slim with ONLY the
# Node 22 binary (no npm/yarn/corepack/headers), `agy` CLI, stripped
# `chromium-headless-shell` (no Mesa/LLVM/Z3/ICU/GTK), bwrap, tini, and GravityBot.
# -----------------------------------------------------------------------------
FROM debian:bookworm-slim AS runtime

ARG INSTALL_GIT=false
ARG GRAVITYBOT_VERSION=dev

LABEL org.opencontainers.image.title="GravityBot" \
      org.opencontainers.image.description="GravityBot Studio + Antigravity CLI (agy) + headless Chromium CDP container for Docker and Podman" \
      org.opencontainers.image.url="https://github.com/sadlil/gravitybot" \
      org.opencontainers.image.source="https://github.com/sadlil/gravitybot" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${GRAVITYBOT_VERSION}"

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    HOME=/home/gravitybot \
    GRAVITYBOT_HOME=/opt/gravitybot \
    GRAVITYBOT_DATA_DIR=/data \
    GRAVITYBOT_HOST=0.0.0.0 \
    GRAVITYBOT_PORT=3456 \
    GRAVITYBOT_RUNTIME=cli \
    GRAVITYBOT_AGY_EXE=/usr/local/bin/agy \
    GRAVITYBOT_CHROME_PATH=/usr/local/bin/chromium-wrapper \
    GRAVITYBOT_CHROME_NO_SANDBOX=1 \
    PATH="/usr/local/bin:/home/gravitybot/.local/bin:${PATH}"

# 1. Copy stripped chromium-headless-shell and install ONLY its exact runtime
#    shared library dependencies + bubblewrap + tini + ca-certificates + fonts.
COPY --from=browser-builder /opt/chromium /opt/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
      bubblewrap \
      ca-certificates \
      fonts-liberation \
      tini \
      $(cat /opt/chromium/.apt-deps) \
    && if [ "${INSTALL_GIT}" = "true" ]; then \
      apt-get install -y --no-install-recommends git; \
    fi \
    && rm -f /opt/chromium/.apt-deps \
    && ! ldd /opt/chromium/chromium-headless-shell | grep -q "not found" \
    && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* /usr/share/doc/* /usr/share/man/* /usr/share/info/* /tmp/*

# 2. Create non-root UID/GID 1000 `gravitybot` user so bind mounts from standard
#    Linux hosts and rootless Podman align cleanly.
RUN groupadd --gid 1000 gravitybot \
    && useradd --uid 1000 --gid gravitybot --shell /bin/bash --create-home gravitybot \
    && mkdir -p /data/agents /home/gravitybot/.gemini /home/gravitybot/.local/bin \
    && chown -R gravitybot:gravitybot /data /home/gravitybot \
    && chmod 0700 /data /home/gravitybot/.gemini

# 3. Copy ONLY the Node 22 binary (skip npm/yarn/corepack/headers), root-owned
#    immutable `agy` distribution, GravityBot bundle, and runtime helpers.
COPY --from=app-builder /usr/local/bin/node /usr/local/bin/node
COPY --from=agy-builder /opt/agy /opt/agy
COPY --from=app-builder /stage/plugins/gravitybot /opt/gravitybot
COPY --from=app-builder /stage/gravitybot-entrypoint.sh /usr/local/bin/gravitybot-entrypoint.sh
COPY --from=app-builder /stage/chromium-wrapper /usr/local/bin/chromium-wrapper

RUN ln -sf "$(cat /opt/agy/.agy-bin-path)" /usr/local/bin/agy \
    && rm -f /opt/agy/.agy-bin-path \
    && ln -s /data/agents /opt/gravitybot/agents \
    && ln -sf /opt/gravitybot/bin/gravitybot.mjs /usr/local/bin/gravitybot \
    && /usr/local/bin/node --version \
    && /usr/local/bin/agy --version \
    && /usr/local/bin/chromium-wrapper --version

USER gravitybot
WORKDIR /opt/gravitybot

EXPOSE 3456
VOLUME ["/data", "/home/gravitybot/.gemini"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["gravitybot", "healthcheck", "--quiet"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/gravitybot-entrypoint.sh"]
CMD ["serve"]
