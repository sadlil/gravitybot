#!/usr/bin/env bash
set -euo pipefail

GRAVITYBOT_HOME="${GRAVITYBOT_HOME:-/opt/gravitybot}"
GRAVITYBOT_DATA_DIR="${GRAVITYBOT_DATA_DIR:-/data}"
GEMINI_DIR="${HOME:-/home/gravitybot}/.gemini"

# Load secret from <VAR>_FILE (Docker/Podman/Kubernetes secrets) if <VAR> is unset.
load_secret_env() {
  local var_name="$1"
  local file_var_name="${var_name}_FILE"
  local current_val="${!var_name:-}"
  local file_path="${!file_var_name:-}"

  if [ -n "${current_val}" ] && [ -n "${file_path}" ]; then
    echo "[gravitybot] Error: Both ${var_name} and ${file_var_name} are set; specify only one." >&2
    exit 1
  fi
  if [ -n "${file_path}" ]; then
    if [ ! -r "${file_path}" ]; then
      echo "[gravitybot] Error: ${file_var_name} (${file_path}) is not readable." >&2
      exit 1
    fi
    local val
    val="$(tr -d '\r\n' < "${file_path}")"
    export "${var_name}=${val}"
    unset "${file_var_name}"
  fi
}

ensure_writable_dirs() {
  if ! mkdir -p "${GRAVITYBOT_DATA_DIR}/agents" "${GEMINI_DIR}/config/plugins" "${GEMINI_DIR}/antigravity-cli" 2>/dev/null; then
    echo "[gravitybot] Error: Cannot create directories under ${GRAVITYBOT_DATA_DIR} or ${GEMINI_DIR}." >&2
    echo "[gravitybot] Ensure mounted volumes are writable by UID $(id -u) (and append ':Z' on SELinux/Podman bind mounts)." >&2
    exit 1
  fi
  if [ ! -w "${GRAVITYBOT_DATA_DIR}" ] || [ ! -w "${GEMINI_DIR}" ]; then
    echo "[gravitybot] Error: ${GRAVITYBOT_DATA_DIR} or ${GEMINI_DIR} is not writable by UID $(id -u)." >&2
    echo "[gravitybot] Ensure mounted volumes are owned by UID $(id -u) (or append ':Z' on SELinux/Podman bind mounts)." >&2
    exit 1
  fi
  chmod 0700 "${GEMINI_DIR}" 2>/dev/null || true

  if [ "${GRAVITYBOT_DATA_DIR}" != "/data" ] && [ -z "${GRAVITYBOT_AGENTS_DIR:-}" ]; then
    export GRAVITYBOT_AGENTS_DIR="${GRAVITYBOT_DATA_DIR}/agents"
  fi
}

# Ensure GravityBot plugin inside the mounted ~/.gemini volume is linked directly to
# the active immutable image bundle so upgrades never leave a stale plugin copy behind.
ensure_plugin_installed() {
  local target="${GEMINI_DIR}/config/plugins/gravitybot"
  local expected_home
  expected_home="$(readlink -f "${GRAVITYBOT_HOME}" 2>/dev/null || printf '%s' "${GRAVITYBOT_HOME}")"

  if [ -L "${target}" ] && [ "$(readlink -f "${target}" 2>/dev/null || true)" = "${expected_home}" ]; then
    return 0
  fi

  if ! node "${GRAVITYBOT_HOME}/bin/gravitybot.mjs" install --link --config-dir "${GEMINI_DIR}/config" >/dev/null; then
    echo "[gravitybot] Warning: Could not link GravityBot plugin into ${target}; retrying with copy install." >&2
    node "${GRAVITYBOT_HOME}/bin/gravitybot.mjs" install --copy --config-dir "${GEMINI_DIR}/config" >/dev/null \
      || echo "[gravitybot] Warning: Failed to install GravityBot plugin into ${target}." >&2
  fi
}

# If GEMINI_API_KEY is provided, atomically ensure ~/.gemini/antigravity-cli/settings.json
# has modelProvider set to "gemini" (without overwriting an explicit user choice).
configure_gemini_api_key_if_needed() {
  if [ -z "${GEMINI_API_KEY:-}" ]; then
    return 0
  fi
  local settings_file="${GEMINI_DIR}/antigravity-cli/settings.json"
  node -e '
    const fs = require("node:fs");
    const target = process.argv[1];
    let data = {};
    if (fs.existsSync(target)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
      } catch {}
    }
    if (!data.modelProvider) {
      data.modelProvider = "gemini";
      const tmp = `${target}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
      fs.chmodSync(tmp, 0o600);
      fs.renameSync(tmp, target);
    }
  ' "${settings_file}"
}

# On non-loopback binds (0.0.0.0 inside containers), GravityBot requires a >=32-char
# auth token. Persist an auto-generated token in ${GRAVITYBOT_DATA_DIR}/studio.local.json
# (mode 0600, explicitly blocked from Bot file reads by GravityBot policy.mjs) without
# printing the raw secret to container stdout logs.
ensure_serve_token() {
  local has_cli_token="0"
  local effective_host="${GRAVITYBOT_HOST:-0.0.0.0}"
  local prev=""
  for arg in "$@"; do
    if [ "${prev}" = "--token" ]; then
      has_cli_token="1"
      prev=""
      continue
    fi
    if [ "${prev}" = "--host" ]; then
      effective_host="${arg}"
      prev=""
      continue
    fi
    case "${arg}" in
      --token=*) has_cli_token="1" ;;
      --token) prev="--token" ;;
      --host=*) effective_host="${arg#*=}" ;;
      --host) prev="--host" ;;
    esac
  done

  if [ -n "${GRAVITYBOT_TOKEN:-}" ] || [ "${has_cli_token}" = "1" ]; then
    return 0
  fi

  if [ "${effective_host}" = "127.0.0.1" ] || [ "${effective_host}" = "localhost" ] || [ "${effective_host}" = "::1" ]; then
    return 0
  fi

  local local_cfg="${GRAVITYBOT_DATA_DIR}/studio.local.json"
  local status
  status="$(node -e '
    const crypto = require("node:crypto");
    const fs = require("node:fs");
    const target = process.argv[1];
    let data = {};
    if (fs.existsSync(target)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(target, "utf8"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
      } catch {}
    }
    if (typeof data.token === "string" && data.token.trim().length >= 32) {
      try { fs.chmodSync(target, 0o600); } catch {}
      process.stdout.write("existing");
      return;
    }
    data.token = crypto.randomBytes(32).toString("hex");
    const tmp = `${target}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, target);
    process.stdout.write("generated");
  ' "${local_cfg}")"

  if [ "${status}" = "generated" ]; then
    echo "[gravitybot] Generated persistent Studio access token in ${local_cfg} (mode 0600)."
    echo "[gravitybot] Retrieve it with: docker exec <container> gravitybot-entrypoint.sh show-token"
    echo "[gravitybot] Tip: pass -e GRAVITYBOT_TOKEN=... or GRAVITYBOT_TOKEN_FILE=/run/secrets/... to supply your own token."
  fi

  # In dry-run / local-config-disabled modes, studio.config.mjs skips studio.local.json,
  # so export the token for this process only when those flags are active.
  local dry_run_val
  dry_run_val="$(printf '%s' "${GRAVITYBOT_DRY_RUN:-}" | tr '[:upper:]' '[:lower:]')"
  if [ "${dry_run_val}" = "1" ] || [ "${dry_run_val}" = "true" ] || [ "${dry_run_val}" = "yes" ] || [ "${GRAVITYBOT_DISABLE_LOCAL_CONFIG:-}" = "1" ]; then
    GRAVITYBOT_TOKEN="$(node -e '
      const fs = require("node:fs");
      const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      process.stdout.write(String(data.token || "").trim());
    ' "${local_cfg}")"
    export GRAVITYBOT_TOKEN
  fi
}

print_configured_token() {
  if [ -n "${GRAVITYBOT_TOKEN:-}" ]; then
    printf '%s\n' "${GRAVITYBOT_TOKEN}"
    return 0
  fi
  local local_cfg="${GRAVITYBOT_DATA_DIR}/studio.local.json"
  if [ -f "${local_cfg}" ]; then
    local tok
    tok="$(node -e '
      const fs = require("node:fs");
      try {
        const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        process.stdout.write(typeof data.token === "string" ? data.token.trim() : "");
      } catch {}
    ' "${local_cfg}")"
    if [ -n "${tok}" ]; then
      printf '%s\n' "${tok}"
      return 0
    fi
  fi
  echo "[gravitybot] No persistent token configured yet in GRAVITYBOT_TOKEN or ${local_cfg}." >&2
  return 1
}

load_secret_env GRAVITYBOT_TOKEN
load_secret_env GEMINI_API_KEY

# Only expose GRAVITYBOT_CHROME_PATH when the wrapper and a Chromium binary exist.
if [ "${GRAVITYBOT_CHROME_PATH:-}" = "/usr/local/bin/chromium-wrapper" ]; then
  if [ ! -x /usr/local/bin/chromium-wrapper ] || { [ ! -x /opt/chromium/chromium-headless-shell ] && [ ! -x /usr/bin/chromium-headless-shell ] && [ ! -x /usr/bin/chromium ] && [ ! -x /usr/bin/chromium-browser ] && [ ! -x /usr/bin/google-chrome ]; }; then
    unset GRAVITYBOT_CHROME_PATH
  fi
fi

if [ $# -eq 0 ]; then
  set -- serve
fi

case "$1" in
  show-token)
    print_configured_token
    exit $?
    ;;
  healthcheck|health)
    exec node "${GRAVITYBOT_HOME}/bin/gravitybot.mjs" "$@"
    ;;
  serve|server)
    ensure_writable_dirs
    ensure_plugin_installed
    configure_gemini_api_key_if_needed
    shift
    ensure_serve_token "$@"
    exec node "${GRAVITYBOT_HOME}/bin/gravitybot.mjs" serve "$@"
    ;;
  doctor|status|sync-agents|run-routine|install|uninstall|help|--help|-h)
    ensure_writable_dirs
    ensure_plugin_installed
    configure_gemini_api_key_if_needed
    exec node "${GRAVITYBOT_HOME}/bin/gravitybot.mjs" "$@"
    ;;
  agy)
    ensure_writable_dirs
    ensure_plugin_installed
    configure_gemini_api_key_if_needed
    shift
    exec "${GRAVITYBOT_AGY_EXE:-/usr/local/bin/agy}" "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
