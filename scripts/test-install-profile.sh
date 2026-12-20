#!/usr/bin/env bash
# Test the installer in an isolated profile without touching the real OpenCode config.
# Usage: scripts/test-install-profile.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE_ROOT="${JES_INSTALL_PROFILE:-/tmp/opencode/profiles/jes-install-test}"
PLUGIN_URL="https://github.com/Gambitanet/opencode-extender.git"

rm -rf "$PROFILE_ROOT"
mkdir -p "$PROFILE_ROOT/home" "$PROFILE_ROOT/config" "$PROFILE_ROOT/data" "$PROFILE_ROOT/state" "$PROFILE_ROOT/cache"

export HOME="$PROFILE_ROOT/home"
export XDG_CONFIG_HOME="$PROFILE_ROOT/config"
export XDG_DATA_HOME="$PROFILE_ROOT/data"
export XDG_STATE_HOME="$PROFILE_ROOT/state"
export XDG_CACHE_HOME="$PROFILE_ROOT/cache"
unset OPENCODE OPENCODE_SESSION_ID OPENCODE_TERMINAL AI_AGENT
unset OPENCODE_CONFIG OPENCODE_CONFIG_DIR OPENCODE_CONFIG_CONTENT
unset OPENCODE_SERVER OPENCODE_SERVER_PASSWORD

LOG="$PROFILE_ROOT/install.log"
echo "[test] Installing into isolated profile: $PROFILE_ROOT"
GIT_CONFIG_COUNT=1 \
GIT_CONFIG_KEY_0="url.file://${REPO_ROOT}.insteadOf" \
GIT_CONFIG_VALUE_0="$PLUGIN_URL" \
  bash "$REPO_ROOT/install.sh" --no-anim >"$LOG" 2>&1

if ! grep -q '▓▓▓▓' "$LOG"; then
  echo "[test] ERROR: installer output does not include the final ASCII art" >&2
  tail -30 "$LOG" >&2
  exit 1
fi

python3 - "$PROFILE_ROOT" <<'PY'
import json
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
config = root / "config" / "opencode"
plugin = config / "plugins" / "opencode-extender"

assert (plugin / "package.json").is_file(), "missing plugin package.json"
assert (plugin / "src" / "server" / "index.ts").is_file(), "missing plugin src/server/index.ts"
assert json.loads((plugin / "package.json").read_text(encoding="utf-8")).get("name") == "opencode-jes-extender"

opencode = json.loads((config / "opencode.json").read_text(encoding="utf-8"))
plugins = opencode.get("plugins") or []
entries = [
    item
    for item in plugins
    if isinstance(item, dict) and str(item.get("package", "")).rstrip("/") == str(plugin)
]
assert len(entries) == 1, f"plugin is not registered exactly once in opencode.json: {plugins!r}"
compaction = (entries[0].get("options") or {}).get("compaction") or {}
assert compaction.get("mode") == "auto", compaction
assert compaction.get("strategy") == "economy", compaction
assert compaction.get("auto") is True, compaction
assert compaction.get("autoTokenThreshold") == 150000, compaction
assert compaction.get("autoPercentThreshold") == 70, compaction
assert compaction.get("pruneBeforeCompact") is True, compaction
assert compaction.get("proactivePrune") is True, compaction
assert compaction.get("useSmallModel") is True, compaction

cli = json.loads((config / "cli.json").read_text(encoding="utf-8"))
assert cli.get("mouse") is True, cli
tabs = cli.get("tabs") or {}
assert tabs.get("layout") == "horizontal", tabs
assert tabs.get("mode") == "on", tabs
keybinds = cli.get("keybinds") or {}
assert "session.tab.next" in keybinds, keybinds
assert "session.tab.previous" in keybinds, keybinds
PY

echo "[test] OK: plugin installed, opencode.json and cli.json are correct."
echo "[test] OK: non-interactive output includes the final ASCII art."
echo "[test] Log: $LOG"
echo "[test] To open OpenCode in this isolated profile:"
printf '  env HOME=%q XDG_CONFIG_HOME=%q XDG_DATA_HOME=%q XDG_STATE_HOME=%q XDG_CACHE_HOME=%q opencode\n' \
  "$HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_STATE_HOME" "$XDG_CACHE_HOME"
