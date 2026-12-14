#!/usr/bin/env bash
set -euo pipefail

# Build (and optionally push) multi-arch GravityBot + Antigravity CLI (`agy`) +
# headless Chromium (CDP) images using either Docker (buildx) or Podman.
#
# Examples:
#   ./docker/build.sh                                      # Local build for host arch
#   ./docker/build.sh --push                               # Multi-arch build & push to GHCR
#   ./docker/build.sh --engine podman --push               # Multi-arch manifest build & push with Podman
#   ./docker/build.sh --registry docker.io/myuser/gravitybot --tag 0.1.1 --push

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

ENGINE="auto"
REGISTRY="${GRAVITYBOT_IMAGE_REGISTRY:-ghcr.io/sadlil/gravitybot}"
PLATFORMS="${GRAVITYBOT_PLATFORMS:-linux/amd64,linux/arm64}"
PLATFORMS_SET="false"
INSTALL_GIT="false"
AGY_INSTALL_SHA256="${AGY_INSTALL_SHA256:-}"
PUSH="false"
LOAD="false"
NO_CACHE="false"
EXTRA_TAGS=()

# Read version from package.json (works even when Node.js is not installed on the build host).
if command -v node >/dev/null 2>&1; then
  PKG_VERSION="$(node -e 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version)' "${REPO_ROOT}/package.json" 2>/dev/null || echo "dev")"
else
  PKG_VERSION="$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${REPO_ROOT}/package.json" | head -n 1)"
  PKG_VERSION="${PKG_VERSION:-dev}"
fi

usage() {
  cat <<EOF
GravityBot Container Builder (Docker & Podman)

Usage:
  ./docker/build.sh [options]

Options:
  --engine <auto|docker|podman>  Container engine to use (default: auto)
  --registry <repo>              Target image repo (default: ${REGISTRY})
  --tag <tag>                    Image tag (repeatable; default: ${PKG_VERSION} and latest)
  --platforms <csv>              Target platforms (default for --push: ${PLATFORMS})
  --with-git                     Include git inside the container (adds ~92MB with perl)
  --agy-sha256 <hex>             Optional SHA-256 checksum for agy install.sh verification
  --push                         Build multi-arch image and push to registry
  --load                         Build single-arch image and load into local daemon
  --no-cache                     Disable build layer cache
  -h, --help                     Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --engine)
      ENGINE="${2:?Missing value for --engine}"
      shift 2
      ;;
    --engine=*)
      ENGINE="${1#*=}"
      shift
      ;;
    --registry)
      REGISTRY="${2:?Missing value for --registry}"
      shift 2
      ;;
    --registry=*)
      REGISTRY="${1#*=}"
      shift
      ;;
    --tag|-t)
      EXTRA_TAGS+=("${2:?Missing value for --tag}")
      shift 2
      ;;
    --tag=*)
      EXTRA_TAGS+=("${1#*=}")
      shift
      ;;
    --platforms|--platform)
      PLATFORMS="${2:?Missing value for --platforms}"
      PLATFORMS_SET="true"
      shift 2
      ;;
    --platforms=*|--platform=*)
      PLATFORMS="${1#*=}"
      PLATFORMS_SET="true"
      shift
      ;;
    --with-git)
      INSTALL_GIT="true"
      shift
      ;;
    --agy-sha256)
      AGY_INSTALL_SHA256="${2:?Missing value for --agy-sha256}"
      shift 2
      ;;
    --agy-sha256=*)
      AGY_INSTALL_SHA256="${1#*=}"
      shift
      ;;
    --push)
      PUSH="true"
      shift
      ;;
    --load)
      LOAD="true"
      shift
      ;;
    --no-cache)
      NO_CACHE="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "${PUSH}" = "true" ] && [ "${LOAD}" = "true" ]; then
  echo "Error: --push and --load cannot be combined." >&2
  exit 1
fi

if [ -z "${REGISTRY}" ]; then
  echo "Error: --registry cannot be empty." >&2
  exit 1
fi

if [ "${ENGINE}" = "auto" ]; then
  if command -v docker >/dev/null 2>&1; then
    ENGINE="docker"
  elif command -v podman >/dev/null 2>&1; then
    ENGINE="podman"
  else
    echo "Error: Neither 'docker' nor 'podman' was found in PATH." >&2
    exit 1
  fi
fi

if [ ${#EXTRA_TAGS[@]} -eq 0 ]; then
  EXTRA_TAGS=("${PKG_VERSION}" "latest")
fi

BUILD_ARGS=(
  --file "${REPO_ROOT}/docker/Dockerfile"
  --build-arg "INSTALL_GIT=${INSTALL_GIT}"
  --build-arg "GRAVITYBOT_VERSION=${PKG_VERSION}"
)

if [ -n "${AGY_INSTALL_SHA256}" ]; then
  BUILD_ARGS+=(--build-arg "AGY_INSTALL_SHA256=${AGY_INSTALL_SHA256}")
fi

if [ "${NO_CACHE}" = "true" ]; then
  BUILD_ARGS+=(--no-cache)
fi

echo "[gravitybot] Engine:    ${ENGINE}"
echo "[gravitybot] Registry:  ${REGISTRY}"
echo "[gravitybot] Tags:      ${EXTRA_TAGS[*]}"
echo "[gravitybot] Git:       ${INSTALL_GIT}"
echo "[gravitybot] Push:      ${PUSH}"

if [ "${ENGINE}" = "docker" ]; then
  TAG_FLAGS=()
  for t in "${EXTRA_TAGS[@]}"; do
    TAG_FLAGS+=(-t "${REGISTRY}:${t}")
  done

  if [ "${PUSH}" = "true" ]; then
    echo "[gravitybot] Platforms: ${PLATFORMS}"
    docker buildx build \
      --platform "${PLATFORMS}" \
      "${BUILD_ARGS[@]}" \
      "${TAG_FLAGS[@]}" \
      --push \
      "${REPO_ROOT}"
  else
    PLATFORM_FLAGS=()
    if [ "${PLATFORMS_SET}" = "true" ]; then
      if [[ "${PLATFORMS}" == *","* ]]; then
        echo "Error: Local --load builds support a single platform; use --push for multi-arch (${PLATFORMS})." >&2
        exit 1
      fi
      PLATFORM_FLAGS=(--platform "${PLATFORMS}")
      echo "[gravitybot] Platform:  ${PLATFORMS}"
    fi

    if [ "${LOAD}" = "true" ] || docker buildx version >/dev/null 2>&1; then
      docker buildx build \
        --load \
        "${PLATFORM_FLAGS[@]}" \
        "${BUILD_ARGS[@]}" \
        "${TAG_FLAGS[@]}" \
        "${REPO_ROOT}"
    else
      docker build \
        "${PLATFORM_FLAGS[@]}" \
        "${BUILD_ARGS[@]}" \
        "${TAG_FLAGS[@]}" \
        "${REPO_ROOT}"
    fi
  fi
elif [ "${ENGINE}" = "podman" ]; then
  if [ "${PUSH}" = "true" ]; then
    echo "[gravitybot] Platforms: ${PLATFORMS}"
    PRIMARY_MANIFEST="${REGISTRY}:${EXTRA_TAGS[0]}"
    podman manifest rm "${PRIMARY_MANIFEST}" >/dev/null 2>&1 || true
    podman manifest create "${PRIMARY_MANIFEST}"

    IFS=',' read -r -a ARCH_LIST <<< "${PLATFORMS}"
    for plat in "${ARCH_LIST[@]}"; do
      podman build \
        --platform "${plat}" \
        --manifest "${PRIMARY_MANIFEST}" \
        "${BUILD_ARGS[@]}" \
        "${REPO_ROOT}"
    done

    for t in "${EXTRA_TAGS[@]}"; do
      podman manifest push --all "${PRIMARY_MANIFEST}" "docker://${REGISTRY}:${t}"
    done
  else
    PLATFORM_FLAGS=()
    if [ "${PLATFORMS_SET}" = "true" ]; then
      if [[ "${PLATFORMS}" == *","* ]]; then
        echo "Error: Local Podman builds support a single platform; use --push for multi-arch (${PLATFORMS})." >&2
        exit 1
      fi
      PLATFORM_FLAGS=(--platform "${PLATFORMS}")
      echo "[gravitybot] Platform:  ${PLATFORMS}"
    fi

    TAG_FLAGS=()
    for t in "${EXTRA_TAGS[@]}"; do
      TAG_FLAGS+=(-t "${REGISTRY}:${t}")
    done
    podman build \
      "${PLATFORM_FLAGS[@]}" \
      "${BUILD_ARGS[@]}" \
      "${TAG_FLAGS[@]}" \
      "${REPO_ROOT}"
  fi
else
  echo "Error: Unsupported engine '${ENGINE}'. Use 'docker' or 'podman'." >&2
  exit 1
fi

echo "[gravitybot] Done."
