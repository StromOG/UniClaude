#!/bin/sh
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$REPO_ROOT"

WITH_PLAYWRIGHT=0
KEY_ARG=""
INTERACTIVE=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --with-playwright) WITH_PLAYWRIGHT=1 ;;
    --interactive) INTERACTIVE=1 ;;
    --key)
      shift
      KEY_ARG="${1:-}"
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
  shift || true
done

echo "==> Uni-Claude Project Setup"

if ! command -v uv >/dev/null 2>&1; then
  echo "Installing uv package manager..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi

if [ ! -d "$REPO_ROOT/.git" ] && [ -z "${SETUPTOOLS_SCM_PRETEND_VERSION:-}" ]; then
  export SETUPTOOLS_SCM_PRETEND_VERSION="0.1.0"
fi

echo "==> Syncing Python 3.14 environment (.venv)..."
uv sync --locked

if [ "$WITH_PLAYWRIGHT" -eq 1 ]; then
  echo "==> Installing Playwright Chromium..."
  uv run playwright install chromium
fi

UNI_BIN="$REPO_ROOT/.venv/bin/uni"
echo "==> Verified: $($UNI_BIN --version)"

if [ -n "$KEY_ARG" ]; then
  "$UNI_BIN" setup --key "$KEY_ARG"
elif [ "$INTERACTIVE" -eq 1 ]; then
  "$UNI_BIN" setup
else
  echo ""
  echo "Next steps:"
  echo "  1) Configure a key in one paste:  ./.venv/bin/uni setup --key <YOUR_API_KEY>"
  echo "  2) Start proxy & Admin UI:        ./.venv/bin/uni serve"
  echo "  3) Check status anytime:          ./.venv/bin/uni status"
fi
