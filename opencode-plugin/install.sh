#!/usr/bin/env bash
# Install the prompttimer plugin into OpenCode config.
# Idempotent: safe to run multiple times.
#
# What it does:
#   1. Adds the repo-local plugin path to ~/.config/opencode/opencode.jsonc
#   2. Removes the old standalone session-id-plugin entry if present
#
# Usage: ./opencode-plugin/install.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_PATH="file://${SCRIPT_DIR}/index.ts"
TUI_PATH="file://${SCRIPT_DIR}/tui.tsx"
CONFIG_FILE="${HOME}/.config/opencode/opencode.jsonc"

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "ERROR: OpenCode config not found at $CONFIG_FILE"
  exit 1
fi

npm install --prefix "$SCRIPT_DIR" --silent

if grep -q 'session-id-plugin' "$CONFIG_FILE"; then
  sed -i '/session-id-plugin/d' "$CONFIG_FILE"
  echo "Removed old session-id-plugin entry"
fi

if grep -qF "$PLUGIN_PATH" "$CONFIG_FILE"; then
  echo "Plugin already registered: $PLUGIN_PATH"
else
  sed -i "s|\"opencode-dir\"|\"${PLUGIN_PATH}\",\n    \"opencode-dir\"|" "$CONFIG_FILE"
  echo "Added plugin: $PLUGIN_PATH"
fi

TUI_CONFIG="${HOME}/.config/opencode/tui.json"
if [[ -f "$TUI_CONFIG" ]] && grep -qF "$TUI_PATH" "$TUI_CONFIG"; then
  echo "TUI plugin already registered: $TUI_PATH"
else
  if [[ -f "$TUI_CONFIG" ]]; then
    sed -i "s|\"plugin\": \[|\"plugin\": [\n    \"${TUI_PATH}\",|" "$TUI_CONFIG"
  else
    printf '{\n  "plugin": [\n    "%s"\n  ]\n}\n' "$TUI_PATH" > "$TUI_CONFIG"
  fi
  echo "Added TUI plugin: $TUI_PATH"
fi

echo "Done. Restart OpenCode to pick up changes."
