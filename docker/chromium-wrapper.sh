#!/usr/bin/env bash
set -euo pipefail

# Container wrapper for stripped `chromium-headless-shell` used by GravityBot's
# CDP browser engine. Adds container-safe flags and strips `--headless*` flags
# that are redundant on `chromium-headless-shell`.

CHROME_BIN=""
IS_HEADLESS_SHELL="0"
for cand in \
  /opt/chromium/chromium-headless-shell \
  /usr/bin/chromium-headless-shell \
  /usr/bin/chromium \
  /usr/bin/chromium-browser \
  /usr/bin/google-chrome \
  /usr/bin/google-chrome-stable; do
  if [ -x "${cand}" ]; then
    CHROME_BIN="${cand}"
    case "${cand}" in
      *chromium-headless-shell) IS_HEADLESS_SHELL="1" ;;
    esac
    break
  fi
done

if [ -z "${CHROME_BIN}" ]; then
  echo "[gravitybot] Chromium binary not found in container image." >&2
  exit 127
fi

EXTRA_ARGS=(
  --disable-dev-shm-usage
  --disable-gpu
)

NO_SANDBOX_VAL="$(printf '%s' "${GRAVITYBOT_CHROME_NO_SANDBOX:-1}" | tr '[:upper:]' '[:lower:]')"
case "${NO_SANDBOX_VAL}" in
  0|false|no|off) ;;
  *) EXTRA_ARGS+=(--no-sandbox --disable-setuid-sandbox) ;;
esac

FILTERED_ARGS=()
for arg in "$@"; do
  if [ "${IS_HEADLESS_SHELL}" = "1" ] && [[ "${arg}" == --headless* ]]; then
    continue
  fi
  FILTERED_ARGS+=("${arg}")
done

exec "${CHROME_BIN}" "${EXTRA_ARGS[@]}" "${FILTERED_ARGS[@]}"
