#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
UNI_BIN="$(command -v uni || echo "$HOME/.local/bin/uni")"
if [[ ! -x "$UNI_BIN" ]] && [[ -x "$REPO_ROOT/.venv/bin/uni" ]]; then
  UNI_BIN="$REPO_ROOT/.venv/bin/uni"
fi

if [[ ! -x "$UNI_BIN" ]]; then
  echo "uni not found. Running UniClaude-Setup.sh..."
  exec bash "$SCRIPT_DIR/UniClaude-Setup.sh" "$@"
fi

exec "$UNI_BIN" serve "$@"
