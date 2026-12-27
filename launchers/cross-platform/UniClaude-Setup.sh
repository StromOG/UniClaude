#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ -f "$REPO_ROOT/scripts/setup.sh" ]]; then
  bash "$REPO_ROOT/scripts/setup.sh" "$@"
  if command -v uv >/dev/null 2>&1; then
    (cd "$REPO_ROOT" && SETUPTOOLS_SCM_PRETEND_VERSION="0.1.0" uv tool install --editable . --force)
  fi
else
  curl -fsSL "https://raw.githubusercontent.com/StromOG/UniClaude/main/scripts/install.sh" | sh
fi

UNI_BIN="$(command -v uni || echo "$HOME/.local/bin/uni")"
if [[ ! -x "$UNI_BIN" ]] && [[ -x "$REPO_ROOT/.venv/bin/uni" ]]; then
  UNI_BIN="$REPO_ROOT/.venv/bin/uni"
fi

if [[ -x "$UNI_BIN" ]]; then
  "$UNI_BIN" commands install || true
  "$UNI_BIN" autostart enable --mode silent || true
  echo "Uni-Claude setup complete. Run: $UNI_BIN serve"
fi
