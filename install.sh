#!/usr/bin/env bash
# Official installer for OpenCode Jes Extender on OpenCode V2 (Linux / macOS / WSL / BSD / Termux)
# OpenCode Jes Extender: ASCII animation, system detection, and grown-up American humor.
#
# Quick prompt in OpenCode:
#   Install http://gambita.net/jesextender
#
# Quick usage (curl):
#   curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
# Quick usage (wget):
#   wget -qO- https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
# Options:
#   --update          Update an existing installation
#   --uninstall       Uninstall the plugin and remove it from opencode.json
#   --dir <path>      Custom installation directory
#   --branch <ref>    GitHub branch or tag (default: main)
#   --no-cli-config   Leave cli.json untouched (horizontal tabs / mouse)
#   --no-anim         Disable the full-screen animation (plain mode)
#   --demo            Play the animation without installing or changing anything
#   -h, --help        Show this help

set -euo pipefail

REPO_OWNER="${OPENCODE_EXTENDER_OWNER:-Gambitanet}"
REPO_NAME="${OPENCODE_EXTENDER_REPO:-opencode-extender}"
BRANCH="main"
CONFIG_ROOT="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
INSTALL_DIR="$CONFIG_ROOT/plugins/$REPO_NAME"
OPENCODE_JSON="$CONFIG_ROOT/opencode.json"
CLI_JSON="$CONFIG_ROOT/cli.json"
ACTION="install"
CONFIGURE_CLI=1
NO_ANIM=0
DEMO=0

usage() {
  cat <<'EOF'
OpenCode Jes Extender installer for OpenCode V2.

Usage:
  install.sh [options]

Options:
  --update          Update an existing installation
  --uninstall       Uninstall the plugin and remove it from opencode.json
  --dir <path>      Custom installation directory
  --branch <ref>    GitHub branch or tag (default: main)
  --no-cli-config   Leave cli.json untouched (horizontal tabs / mouse)
  --no-anim         Disable the full-screen animation
  --demo            Play the animation without installing or changing anything
  -h, --help        Show this help

Environment variables:
  OPENCODE_EXTENDER_OWNER   GitHub repo owner (default: Gambitanet)
  OPENCODE_EXTENDER_REPO    GitHub repo name (default: opencode-extender)
  NO_COLOR                  Disable colors and the full-screen animation
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --update) ACTION="update"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --dir) INSTALL_DIR="${2:?Missing path after --dir}"; shift 2 ;;
    --branch) BRANCH="${2:?Missing branch or tag after --branch}"; shift 2 ;;
    --no-cli-config) CONFIGURE_CLI=0; shift ;;
    --no-anim) NO_ANIM=1; shift ;;
    --demo) DEMO=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
  esac
done

if (( DEMO )); then
  ACTION="demo"
fi

# Normalize INSTALL_DIR to an absolute path with no trailing slash.
if [[ "$INSTALL_DIR" != /* ]]; then
  INSTALL_DIR="$PWD/$INSTALL_DIR"
fi
INSTALL_DIR="${INSTALL_DIR%/}"
if [[ -z "$INSTALL_DIR" ]]; then
  INSTALL_DIR="/"
fi

# ── Colors ──────────────────────────────────────────────────────────────────
COLORS_ON=0
if [[ -t 1 && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != "dumb" ]]; then
  COLORS_ON=1
  C_RESET=$'\e[0m'; C_BOLD=$'\e[1m'; C_DIM=$'\e[2m'; C_ITALIC=$'\e[3m'
  C_PINK=$'\e[38;5;211m'; C_HOT=$'\e[38;5;204m'; C_ROSE=$'\e[38;5;168m'
  C_CREAM=$'\e[38;5;230m'; C_CYAN=$'\e[38;5;117m'; C_YELLOW=$'\e[38;5;228m'
  C_GREEN=$'\e[38;5;114m'; C_RED=$'\e[38;5;203m'; C_GREY=$'\e[38;5;244m'
else
  C_RESET=""; C_BOLD=""; C_DIM=""; C_ITALIC=""
  C_PINK=""; C_HOT=""; C_ROSE=""
  C_CREAM=""; C_CYAN=""; C_YELLOW=""
  C_GREEN=""; C_RED=""; C_GREY=""
fi

info() { printf '%s[extender]%s %s\n' "$C_CYAN" "$C_RESET" "$*"; }
ok()   { printf '%s[   ok   ]%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s[  warn  ]%s %s\n' "$C_YELLOW" "$C_RESET" "$*"; }

WORK_DIR=""
fail() {
  ui_leave 2>/dev/null || true
  printf '%s[ error  ]%s %s\n' "$C_RED" "$C_RESET" "$*" >&2
  exit 1
}

# ── ASCII art (9 frames: from flaccid to fully extended) ───────────────────────
ART_FRAMES=(
  $'                                \n                                \n                                \n                                \n                                \n                                \n       \e[38;5;211m███\e[0m                      \n      \e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓\e[0m              \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m██████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m              \n   \e[38;5;168m▒▒▒▒▒▒\e[0m\e[38;5;211m████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m              \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m\e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m              \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m\e[38;5;204m▓▓▓▓\e[0m               '
  $'                                \n                                \n                                \n                                \n                                \n                                \n       \e[38;5;211m██████\e[0m \e[38;5;204m▓▓▓▓▓\e[0m             \n      \e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m             \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m███████\e[0m\e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m             \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒\e[0m\e[38;5;211m██\e[0m\e[38;5;204m▓▓▓▓▓\e[0m             \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m \e[38;5;204m▓▓▓▓▓\e[0m             \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                                \n                                \n                                \n                                \n                                \n               \e[38;5;204m▓▓▓▓▓\e[0m            \n       \e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m            \n      \e[38;5;211m█████████\e[0m\e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m            \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m            \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m  \e[38;5;204m▓▓▓▓▓\e[0m            \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                                \n                                \n                                \n                                \n                \e[38;5;204m▓▓▓▓▓\e[0m           \n             \e[38;5;211m███\e[0m\e[38;5;204m▓▓▓▓▓\e[0m           \n       \e[38;5;211m█████████\e[0m\e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m           \n      \e[38;5;211m██████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m           \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m██████\e[0m   \e[38;5;204m▓▓▓▓▓\e[0m           \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                                \n                                \n                                \n                 \e[38;5;204m▓▓▓▓▓\e[0m          \n                \e[38;5;211m█\e[0m\e[38;5;204m▓▓▓▓▓\e[0m          \n          \e[38;5;211m███████\e[0m\e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m          \n       \e[38;5;211m██████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m          \n      \e[38;5;211m███████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m          \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m████\e[0m\e[38;5;168m▒\e[0m                    \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                                \n                                \n                  \e[38;5;204m▓▓▓▓\e[0m          \n                  \e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m         \n              \e[38;5;211m████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m         \n         \e[38;5;211m█████████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m         \n       \e[38;5;211m████████████\e[0m\e[38;5;204m▓▓▓▓\e[0m         \n      \e[38;5;211m████████\e[0m                  \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m███\e[0m\e[38;5;168m▒▒\e[0m                    \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                                \n                   \e[38;5;204m▓▓▓▓\e[0m         \n                   \e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m        \n                \e[38;5;211m███\e[0m\e[38;5;204m▓▓▓▓▓\e[0m        \n            \e[38;5;211m███████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m        \n         \e[38;5;211m███████████\e[0m\e[38;5;204m▓▓▓▓\e[0m        \n       \e[38;5;211m██████████\e[0m               \n      \e[38;5;211m███████\e[0m                   \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m███\e[0m\e[38;5;168m▒▒\e[0m                    \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                    \e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m       \n                  \e[38;5;211m██\e[0m\e[38;5;204m▓▓▓▓▓\e[0m       \n                \e[38;5;211m████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m       \n             \e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓\e[0m       \n           \e[38;5;211m████████\e[0m             \n        \e[38;5;211m█████████\e[0m               \n       \e[38;5;211m███████\e[0m                  \n      \e[38;5;211m██████\e[0m                    \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m██\e[0m\e[38;5;168m▒▒▒\e[0m                    \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
  $'                    \e[38;5;204m▓▓▓▓\e[0m\e[38;5;231m⌣\e[0m  \e[38;5;228m✦\e[0m    \n                  \e[38;5;211m██\e[0m\e[38;5;204m▓▓▓▓▓\e[0m     \e[38;5;231m·\e[0m \n                \e[38;5;211m████\e[0m\e[38;5;204m▓▓▓▓▓\e[0m       \n             \e[38;5;211m████████\e[0m\e[38;5;204m▓▓▓▓\e[0m    \e[38;5;228m✦\e[0m  \n           \e[38;5;211m████████\e[0m       \e[38;5;231m·\e[0m     \n        \e[38;5;211m█████████\e[0m              \e[38;5;231m·\e[0m\n       \e[38;5;211m███████\e[0m             \e[38;5;117m~\e[0m    \n      \e[38;5;211m██████\e[0m                    \n    \e[38;5;168m▒▒▒\e[0m\e[38;5;211m██\e[0m\e[38;5;168m▒▒▒\e[0m             \e[38;5;231m·\e[0m     \e[38;5;228m✦\e[0m\n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                \e[38;5;117m~\e[0m  \n   \e[38;5;168m▒▒▒▒▒▒▒▒▒▒\e[0m                   '
)

# ── Utilities ───────────────────────────────────────────────────────────────
truncate_str() {
  local s="$1" max="$2"
  if (( ${#s} > max )); then
    printf '%s…' "${s:0:max-1}"
  else
    printf '%s' "$s"
  fi
}

meter() {
  local frame="$1" n eq sp
  if (( frame < 0 )); then frame=0; fi
  if (( frame > 8 )); then frame=8; fi
  n=$(( frame * 12 / 8 ))
  printf -v eq '%*s' "$n" ''
  eq=${eq// /=}
  printf -v sp '%*s' "$((12 - n))" ''
  printf '[8%sD%s]' "$eq" "$sp"
}

dir_is_extender_install() {
  local d="${1:-}"
  [[ -n "$d" && -f "$d/package.json" ]] || return 1
  grep -q '"name"[[:space:]]*:[[:space:]]*"opencode-jes-extender"' "$d/package.json" 2>/dev/null
}

ensure_utf8() {
  UTF8_OK=0
  local cs loc
  cs="$(locale charmap 2>/dev/null || true)"
  if [[ "$cs" == "UTF-8" || "$cs" == "utf8" || "$cs" == "UTF8" ]]; then
    UTF8_OK=1
    return 0
  fi
  for loc in C.UTF-8 C.utf8 en_US.UTF-8 es_ES.UTF-8; do
    cs="$(LC_ALL="$loc" locale charmap 2>/dev/null || true)"
    if [[ "$cs" == "UTF-8" || "$cs" == "utf8" || "$cs" == "UTF8" ]]; then
      export LC_ALL="$loc"
      UTF8_OK=1
      return 0
    fi
  done
  return 0
}

# ── System, terminal, and OpenCode detection ────────────────────────────────
COLS=80
LINES=24
detect_term() {
  COLS=0
  LINES=24
  local c l
  if [[ -t 1 ]]; then
    if command -v tput >/dev/null 2>&1; then
      c="$(tput cols 2>/dev/null || true)"
      l="$(tput lines 2>/dev/null || true)"
      if [[ "$c" =~ ^[0-9]+$ ]]; then
        if (( c > 0 )); then COLS=$c; fi
      fi
      if [[ "$l" =~ ^[0-9]+$ ]]; then
        if (( l > 0 )); then LINES=$l; fi
      fi
    fi
    if (( COLS == 0 )); then
      c="${COLUMNS:-}"
      if [[ "$c" =~ ^[0-9]+$ ]]; then
        if (( c > 0 )); then COLS=$c; fi
      fi
    fi
    if (( LINES == 0 )) || [[ -z "${LINES:-}" ]]; then
      l="${LINES:-}"
      if [[ "$l" =~ ^[0-9]+$ ]]; then
        if (( l > 0 )); then LINES=$l; fi
      fi
    fi
  fi
  if (( COLS == 0 )); then COLS=80; fi
  if (( LINES == 0 )); then LINES=24; fi
}

OS_IS_WSL=0
OS_IS_TERMUX=0
SYS_DESC=""
CPU_CORES=""
RAM_TOTAL=""
detect_resources() {
  CPU_CORES=""
  if command -v nproc >/dev/null 2>&1; then
    CPU_CORES="$(nproc 2>/dev/null || true)"
  fi
  if [[ -z "$CPU_CORES" ]] && command -v getconf >/dev/null 2>&1; then
    CPU_CORES="$(getconf _NPROCESSORS_ONLN 2>/dev/null || true)"
  fi
  if [[ -z "$CPU_CORES" ]] && command -v sysctl >/dev/null 2>&1; then
    CPU_CORES="$(sysctl -n hw.ncpu 2>/dev/null || true)"
  fi
  if [[ ! "$CPU_CORES" =~ ^[0-9]+$ ]] || (( CPU_CORES < 1 )); then
    CPU_CORES=""
  fi

  RAM_TOTAL=""
  local kb="" bytes="" g10=0 mb=0
  if [[ -r /proc/meminfo ]]; then
    while read -r k v _; do
      if [[ "$k" == "MemTotal:" ]]; then
        kb="$v"
        break
      fi
    done < /proc/meminfo
    if [[ "$kb" =~ ^[0-9]+$ ]] && (( kb > 0 )); then
      if (( kb >= 1048576 )); then
        g10=$(( kb * 10 / 1048576 ))
        RAM_TOTAL="$(( g10 / 10 )).$(( g10 % 10 ))G"
      else
        mb=$(( kb / 1024 ))
        RAM_TOTAL="${mb}M"
      fi
    fi
  fi
  if [[ -z "$RAM_TOTAL" ]] && command -v sysctl >/dev/null 2>&1; then
    bytes="$(sysctl -n hw.memsize 2>/dev/null || true)"
    if [[ "$bytes" =~ ^[0-9]+$ ]] && (( bytes > 0 )); then
      if (( bytes >= 1073741824 )); then
        g10=$(( bytes * 10 / 1073741824 ))
        RAM_TOTAL="$(( g10 / 10 )).$(( g10 % 10 ))G"
      else
        mb=$(( bytes / 1048576 ))
        RAM_TOTAL="${mb}M"
      fi
    fi
  fi
}

detect_os() {
  local os_name arch kernel distro macos_ver tag v
  os_name="$(uname -s 2>/dev/null || echo Unknown)"
  arch="$(uname -m 2>/dev/null || echo '?')"
  kernel="$(uname -r 2>/dev/null || echo '?')"
  distro=""
  OS_IS_WSL=0
  OS_IS_TERMUX=0
  macos_ver=""
  if [[ "$os_name" == "Linux" ]]; then
    if [[ -r /etc/os-release ]]; then
      while IFS='=' read -r k v; do
        if [[ "$k" == "PRETTY_NAME" || "$k" == "NAME" ]]; then
          v="${v#\"}"
          v="${v%\"}"
          distro="$v"
        fi
      done < /etc/os-release
    fi
    if [[ -r /proc/version ]] && command -v grep >/dev/null 2>&1; then
      if grep -qiE 'microsoft|wsl' /proc/version 2>/dev/null; then
        OS_IS_WSL=1
      fi
    fi
    if [[ -n "${TERMUX_VERSION:-}" || "${PREFIX:-}" == *com.termux* ]]; then
      OS_IS_TERMUX=1
    fi
    if [[ -z "$distro" ]]; then distro="Linux"; fi
  elif [[ "$os_name" == "Darwin" ]]; then
    macos_ver="$(sw_vers -productVersion 2>/dev/null || echo "$kernel")"
    distro="$macos_ver"
  else
    distro="$os_name $kernel"
  fi
  if (( OS_IS_TERMUX )); then
    tag="Termux/Android $kernel"
  elif (( OS_IS_WSL )); then
    tag="WSL $kernel ($distro)"
  elif [[ "$os_name" == "Darwin" ]]; then
    tag="macOS $macos_ver ($kernel)"
  elif [[ "$os_name" == "Linux" ]]; then
    tag="Linux $kernel ($distro)"
  else
    tag="$os_name $kernel"
  fi
  SYS_DESC="$tag · $arch"
  if [[ -n "$CPU_CORES" ]]; then SYS_DESC="$SYS_DESC · ${CPU_CORES} CPU"; fi
  if [[ -n "$RAM_TOTAL" ]]; then SYS_DESC="$SYS_DESC · ${RAM_TOTAL} RAM"; fi
}

DEP_GIT=0; DEP_CURL=0; DEP_WGET=0; DEP_PY=0; DEP_NODE=0; DEP_BUN=0; DEP_TAR=0
JSON_EDITOR="none"
DISK_FREE=""
detect_deps() {
  DEP_GIT=0; DEP_CURL=0; DEP_WGET=0; DEP_PY=0; DEP_NODE=0; DEP_BUN=0; DEP_TAR=0
  if command -v git >/dev/null 2>&1; then DEP_GIT=1; fi
  if command -v curl >/dev/null 2>&1; then DEP_CURL=1; fi
  if command -v wget >/dev/null 2>&1; then DEP_WGET=1; fi
  if command -v python3 >/dev/null 2>&1; then DEP_PY=1; fi
  if command -v node >/dev/null 2>&1; then DEP_NODE=1; fi
  if command -v bun >/dev/null 2>&1; then DEP_BUN=1; fi
  if command -v tar >/dev/null 2>&1; then DEP_TAR=1; fi
  if (( DEP_PY )); then
    JSON_EDITOR="python3"
  elif (( DEP_NODE )); then
    JSON_EDITOR="node"
  elif (( DEP_BUN )); then
    JSON_EDITOR="bun"
  else
    JSON_EDITOR="none"
  fi
  DISK_FREE=""
  if command -v df >/dev/null 2>&1 && command -v awk >/dev/null 2>&1; then
    DISK_FREE="$(df -Pk "$HOME" 2>/dev/null | awk 'NR==2 { v=$4; if (v >= 1048576) printf "%.1fG", v/1048576; else printf "%dM", v/1024 }' || true)"
  fi
}

OPENCODE_BIN=""
OPENCODE_VERSION=""
OPENCODE_DETECTED=0
OPENCODE_OLD=0
detect_opencode() {
  local p raw major
  OPENCODE_BIN=""
  if command -v opencode >/dev/null 2>&1; then
    OPENCODE_BIN="$(command -v opencode)"
  else
    for p in "$HOME/.opencode/bin/opencode" "$HOME/.local/bin/opencode" "$HOME/.bun/bin/opencode" "$HOME/.npm-global/bin/opencode" "/usr/local/bin/opencode" "/opt/homebrew/bin/opencode" "/usr/bin/opencode"; do
      if [[ -x "$p" ]]; then
        OPENCODE_BIN="$p"
        break
      fi
    done
  fi
  OPENCODE_DETECTED=0
  OPENCODE_OLD=0
  OPENCODE_VERSION=""
  if [[ -n "$OPENCODE_BIN" ]]; then
    OPENCODE_DETECTED=1
    raw="$("$OPENCODE_BIN" --version 2>/dev/null || true)"
    OPENCODE_VERSION="${raw%%$'\n'*}"
    OPENCODE_VERSION="${OPENCODE_VERSION%$'\r'}"
    if [[ -z "$OPENCODE_VERSION" ]]; then
      OPENCODE_VERSION="unknown version"
    fi
    if [[ "$OPENCODE_VERSION" =~ ([0-9]+)\. ]]; then
      major="${BASH_REMATCH[1]}"
      if (( 10#$major < 2 )); then OPENCODE_OLD=1; fi
    fi
  fi
}

# ── JSON config editing ────────────────────────────────────────────
# update_config <opencode|cli> <register|unregister> <plugin_path>
# Returns 2 when no JSON editor is available (python3 / node / bun).
update_config() {
  local target="$1" mode="$2" plugin_path="$3"
  if [[ "$JSON_EDITOR" == "none" ]]; then
    echo "No python3, node, or bun available to edit the JSON config."
    return 2
  fi
  mkdir -p "$CONFIG_ROOT"
  if [[ "$JSON_EDITOR" == "python3" ]]; then
    EXT_OPENCODE_JSON="$OPENCODE_JSON" EXT_CLI_JSON="$CLI_JSON" EXT_TARGET="$target" EXT_MODE="$mode" EXT_PLUGIN_PATH="$plugin_path" \
    python3 - <<'PY'
import json, os, re, shutil

def strip_jsonc(raw):
    return re.sub(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/', lambda m: m.group(0) if m.group(0).startswith('"') else '', raw)

def load(path, default):
    if not os.path.exists(path):
        return default
    with open(path, 'r', encoding='utf-8') as f:
        raw = f.read()
    try:
        return json.loads(raw)
    except Exception:
        return json.loads(strip_jsonc(raw))

def save(path, data):
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    if os.path.exists(path):
        shutil.copy2(path, path + '.bak-extender')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write('\n')

target = os.environ.get('EXT_TARGET', 'opencode')
mode = os.environ.get('EXT_MODE', 'register')
plugin_path = os.environ.get('EXT_PLUGIN_PATH', '')
op_path = os.environ.get('EXT_OPENCODE_JSON', '')
cli_path = os.environ.get('EXT_CLI_JSON', '')

if target == 'opencode':
    cfg = load(op_path, {'$schema': 'https://opencode.ai/config.json'})
    plugins = cfg.get('plugins')
    if not isinstance(plugins, list):
        plugins = []
    def is_extender(entry):
        if isinstance(entry, str):
            s = entry
        elif isinstance(entry, dict) and isinstance(entry.get('package'), str):
            s = entry['package']
        else:
            return False
        if 'opencode-extender' in s or 'opencode-jes-extender' in s or 'opencode-tui-plus' in s:
            return True
        if plugin_path:
            return s.rstrip('/') == plugin_path.rstrip('/')
        return False
    existing_opts = None
    kept = []
    for entry in plugins:
        if is_extender(entry):
            if isinstance(entry, dict) and isinstance(entry.get('options'), dict):
                existing_opts = entry['options']
            continue
        kept.append(entry)
    if mode == 'register':
        if existing_opts is not None:
            opts = existing_opts
        else:
            opts = {
                'compaction': {
                    'mode': 'auto',
                    'strategy': 'economy',
                    'auto': True,
                    'autoTokenThreshold': 150000,
                    'autoPercentThreshold': 70,
                    'pruneBeforeCompact': True,
                    'proactivePrune': True,
                    'useSmallModel': True,
                }
            }
        kept.append({'package': plugin_path, 'options': opts})
    cfg['plugins'] = kept
    save(op_path, cfg)
else:
    cli = load(cli_path, {'$schema': 'https://opencode.ai/v2/cli.json'})
    if not isinstance(cli, dict):
        cli = {'$schema': 'https://opencode.ai/v2/cli.json'}
    cli.setdefault('$schema', 'https://opencode.ai/v2/cli.json')
    cli['mouse'] = True
    tabs = cli.get('tabs')
    if not isinstance(tabs, dict):
        tabs = {}
    tabs['layout'] = 'horizontal'
    tabs.setdefault('mode', 'on')
    tabs.setdefault('scope', 'global')
    tabs.setdefault('indicators', 'status')
    cli['tabs'] = tabs
    keybinds = cli.get('keybinds')
    if not isinstance(keybinds, dict):
        keybinds = {}
    keybinds.setdefault('session.tab.next', 'ctrl+tab,alt+down')
    keybinds.setdefault('session.tab.previous', 'ctrl+shift+tab,alt+up')
    cli['keybinds'] = keybinds
    save(cli_path, cli)
PY
  else
    EXT_OPENCODE_JSON="$OPENCODE_JSON" EXT_CLI_JSON="$CLI_JSON" EXT_TARGET="$target" EXT_MODE="$mode" EXT_PLUGIN_PATH="$plugin_path" \
    "$JSON_EDITOR" -e '
      const fs = require("fs");
      const env = process.env;
      const strip = s => s.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith("\"") ? m : "");
      const load = (p, d) => {
        if (!fs.existsSync(p)) return d;
        const r = fs.readFileSync(p, "utf8");
        try { return JSON.parse(r); } catch { return JSON.parse(strip(r)); }
      };
      const save = (p, d) => {
        const dir = p.replace(/\/[^\/]*$/, "");
        if (dir) fs.mkdirSync(dir, { recursive: true });
        if (fs.existsSync(p)) fs.copyFileSync(p, p + ".bak-extender");
        fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
      };
      if (env.EXT_TARGET === "opencode") {
        const cfg = load(env.EXT_OPENCODE_JSON, { $schema: "https://opencode.ai/config.json" });
        const list = Array.isArray(cfg.plugins) ? cfg.plugins : [];
        const matches = e => {
          const s = typeof e === "string" ? e : (e && typeof e === "object" ? String(e.package || "") : "");
          if (s.includes("opencode-extender") || s.includes("opencode-jes-extender") || s.includes("opencode-tui-plus")) return true;
          if (!env.EXT_PLUGIN_PATH) return false;
          return s.replace(/\/+$/, "") === env.EXT_PLUGIN_PATH.replace(/\/+$/, "");
        };
        let existingOpts = null;
        const kept = [];
        for (const e of list) {
          if (matches(e)) {
            if (e && typeof e === "object" && e.options && typeof e.options === "object" && !Array.isArray(e.options)) existingOpts = e.options;
            continue;
          }
          kept.push(e);
        }
        if (env.EXT_MODE === "register") {
          const opts = existingOpts || { compaction: { mode: "auto", strategy: "economy", auto: true, autoTokenThreshold: 150000, autoPercentThreshold: 70, pruneBeforeCompact: true, proactivePrune: true, useSmallModel: true } };
          kept.push({ package: env.EXT_PLUGIN_PATH, options: opts });
        }
        cfg.plugins = kept;
        save(env.EXT_OPENCODE_JSON, cfg);
      } else {
        const cli = load(env.EXT_CLI_JSON, { $schema: "https://opencode.ai/v2/cli.json" });
        if (!cli || typeof cli !== "object" || Array.isArray(cli)) {
          throw new Error("cli.json is not a JSON object");
        }
        if (!cli.$schema) cli.$schema = "https://opencode.ai/v2/cli.json";
        cli.mouse = true;
        if (!cli.tabs || typeof cli.tabs !== "object" || Array.isArray(cli.tabs)) cli.tabs = {};
        cli.tabs.layout = "horizontal";
        if (cli.tabs.mode === undefined) cli.tabs.mode = "on";
        if (cli.tabs.scope === undefined) cli.tabs.scope = "global";
        if (cli.tabs.indicators === undefined) cli.tabs.indicators = "status";
        if (!cli.keybinds || typeof cli.keybinds !== "object" || Array.isArray(cli.keybinds)) cli.keybinds = {};
        if (cli.keybinds["session.tab.next"] === undefined) cli.keybinds["session.tab.next"] = "ctrl+tab,alt+down";
        if (cli.keybinds["session.tab.previous"] === undefined) cli.keybinds["session.tab.previous"] = "ctrl+shift+tab,alt+up";
        save(env.EXT_CLI_JSON, cli);
      }
    '
  fi
}

# ── Install steps ─────────────────────────────────────────────────────
cmd_noop() {
  return 0
}

cmd_prepare_dir() {
  local parent
  parent="$(dirname "$INSTALL_DIR")"
  mkdir -p "$parent" || return 1
  mkdir -p "$CONFIG_ROOT" || return 1
  return 0
}

cmd_fetch_repo() {
  export GIT_TERMINAL_PROMPT=0
  local url tmp extracted d
  if command -v git >/dev/null 2>&1; then
    if [[ -d "$INSTALL_DIR/.git" ]] && dir_is_extender_install "$INSTALL_DIR"; then
      echo "Updating existing repository with git…"
      git -C "$INSTALL_DIR" fetch --depth 1 origin "$BRANCH" || return 1
      if git -C "$INSTALL_DIR" rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null 2>&1; then
        git -C "$INSTALL_DIR" checkout -B "$BRANCH" "origin/$BRANCH" || return 1
      else
        git -C "$INSTALL_DIR" checkout --detach FETCH_HEAD || return 1
      fi
      return 0
    fi
    if [[ -e "$INSTALL_DIR" ]]; then
      if [[ -d "$INSTALL_DIR" && -z "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ]]; then
        rmdir "$INSTALL_DIR" || return 1
      elif dir_is_extender_install "$INSTALL_DIR"; then
        rm -rf "$INSTALL_DIR" || return 1
      else
        echo "Directory $INSTALL_DIR already exists and doesn't look like an OpenCode Jes Extender install."
        echo "Pick another --dir or empty it yourself."
        return 1
      fi
    fi
    git clone --depth 1 --branch "$BRANCH" "https://github.com/$REPO_OWNER/$REPO_NAME.git" "$INSTALL_DIR" || return 1
    return 0
  fi
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/opencode-jes-extender-dl.XXXXXX")" || return 1
  if command -v curl >/dev/null 2>&1; then
    url="https://github.com/$REPO_OWNER/$REPO_NAME/archive/refs/heads/$BRANCH.tar.gz"
    if ! curl -fsSL "$url" -o "$tmp/repo.tar.gz"; then
      url="https://github.com/$REPO_OWNER/$REPO_NAME/archive/refs/tags/$BRANCH.tar.gz"
      curl -fsSL "$url" -o "$tmp/repo.tar.gz" || { rm -rf "$tmp"; return 1; }
    fi
  elif command -v wget >/dev/null 2>&1; then
    url="https://github.com/$REPO_OWNER/$REPO_NAME/archive/refs/heads/$BRANCH.tar.gz"
    if ! wget -qO "$tmp/repo.tar.gz" "$url"; then
      url="https://github.com/$REPO_OWNER/$REPO_NAME/archive/refs/tags/$BRANCH.tar.gz"
      wget -qO "$tmp/repo.tar.gz" "$url" || { rm -rf "$tmp"; return 1; }
    fi
  else
    echo "Neither curl nor wget is available to download the plugin."
    rm -rf "$tmp"
    return 1
  fi
  tar -xzf "$tmp/repo.tar.gz" -C "$tmp" || { rm -rf "$tmp"; return 1; }
  extracted=""
  for d in "$tmp"/*/; do
    if [[ -d "$d" ]]; then
      extracted="${d%/}"
      break
    fi
  done
  if [[ -z "$extracted" ]]; then
    echo "Could not extract the downloaded archive."
    rm -rf "$tmp"
    return 1
  fi
  if [[ -e "$INSTALL_DIR" ]]; then
    if [[ -d "$INSTALL_DIR" && -z "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ]]; then
      rmdir "$INSTALL_DIR" || { rm -rf "$tmp"; return 1; }
    elif dir_is_extender_install "$INSTALL_DIR"; then
      rm -rf "$INSTALL_DIR" || { rm -rf "$tmp"; return 1; }
    else
      echo "Directory $INSTALL_DIR already exists and doesn't look like an OpenCode Jes Extender install."
      rm -rf "$tmp"
      return 1
    fi
  fi
  mv "$extracted" "$INSTALL_DIR" || { rm -rf "$tmp"; return 1; }
  rm -rf "$tmp"
  return 0
}

cmd_register_opencode() {
  update_config opencode register "$INSTALL_DIR"
}

cmd_configure_cli() {
  update_config cli register "$INSTALL_DIR"
}

cmd_verify() {
  local okv=1
  if [[ ! -f "$INSTALL_DIR/package.json" ]]; then
    echo "Missing $INSTALL_DIR/package.json"
    okv=0
  fi
  if [[ ! -f "$INSTALL_DIR/src/server/index.ts" ]]; then
    echo "Missing $INSTALL_DIR/src/server/index.ts"
    okv=0
  fi
  if [[ -f "$INSTALL_DIR/package.json" ]] && ! dir_is_extender_install "$INSTALL_DIR"; then
    echo "package.json does not look like OpenCode Jes Extender"
    okv=0
  fi
  if [[ "$JSON_EDITOR" != "none" && "$JSON_EDITED" == "1" ]]; then
    if [[ ! -f "$OPENCODE_JSON" ]] || ! grep -qF "$INSTALL_DIR" "$OPENCODE_JSON" 2>/dev/null; then
      echo "$INSTALL_DIR is not registered in $OPENCODE_JSON"
      okv=0
    fi
    if (( CONFIGURE_CLI )); then
      if [[ ! -f "$CLI_JSON" ]] || ! grep -q '"mouse"' "$CLI_JSON" 2>/dev/null || ! grep -q '"horizontal"' "$CLI_JSON" 2>/dev/null; then
        echo "Mouse/tabs config not found in $CLI_JSON"
        okv=0
      fi
    fi
  fi
  if (( okv == 1 )); then
    return 0
  fi
  return 1
}

# ── Network check ──────────────────────────────────────────────────────
NET_OK=0
NET_CHECKED=0
NET_RESULT=""
check_network() {
  local oknet=0
  if (( DEMO )); then
    oknet=1
  elif command -v curl >/dev/null 2>&1; then
    if curl -fsSIL --connect-timeout 4 --max-time 7 "https://github.com" >/dev/null 2>&1; then
      oknet=1
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -q --spider --timeout=6 --tries=1 "https://github.com" >/dev/null 2>&1; then
      oknet=1
    fi
  fi
  NET_OK=$oknet
  NET_CHECKED=1
  if [[ -n "$NET_RESULT" ]]; then
    printf '%s\n' "$oknet" > "$NET_RESULT"
  fi
  return 0
}

# ── Full-screen UI ─────────────────────────────────────────────
UI=0
UI_ACTIVE=0
M=0
CURRENT_FRAME=0
TOTAL_STEPS=6
JSON_EDITED=1
SYS_TEXT="checking…"
OPENCODE_TEXT="checking…"
ENV_TEXT="checking…"

build_info() {
  local sysv ocv envv g c p r pl
  sysv="$SYS_DESC"
  if (( OPENCODE_DETECTED )); then
    if (( OPENCODE_OLD )); then
      ocv="requires V2! · $OPENCODE_VERSION · $OPENCODE_BIN"
    else
      ocv="detected · $OPENCODE_VERSION · $OPENCODE_BIN"
    fi
  else
    ocv="NOT detected · the plugin will still be installed"
  fi
  if (( DEP_GIT )); then g="git ✔"; else g="git ✘"; fi
  if (( DEP_CURL )); then c="curl ✔"; elif (( DEP_WGET )); then c="wget ✔"; else c="http ✘"; fi
  if [[ "$JSON_EDITOR" == "python3" ]]; then p="JSON:py ✔"; elif [[ "$JSON_EDITOR" == "node" ]]; then p="JSON:node ✔"; elif [[ "$JSON_EDITOR" == "bun" ]]; then p="JSON:bun ✔"; else p="JSON ✘"; fi
  if (( NET_CHECKED )); then
    if (( NET_OK )); then r="network ✔"; else r="network ✘"; fi
  elif [[ "$ACTION" == "uninstall" ]]; then
    r="network n/a"
  else
    r="network…"
  fi
  if (( PLUGIN_INSTALLED )); then pl="plugin:present"; else pl="plugin:new"; fi
  if [[ -n "$DISK_FREE" ]]; then
    envv="$g · $p · $c · $r · disk $DISK_FREE · $pl"
  else
    envv="$g · $p · $c · $r · $pl"
  fi
  SYS_TEXT="$(truncate_str "$sysv" 66)"
  OPENCODE_TEXT="$(truncate_str "$ocv" 66)"
  ENV_TEXT="$(truncate_str "$envv" 66)"
}

draw_static() {
  local eq dash title sub pad
  printf -v eq '%*s' 78 ''
  eq=${eq// /═}
  printf -v dash '%*s' 78 ''
  dash=${dash// /─}
  printf '\e[1;%dH%s%s%s' "$((M + 1))" "$C_GREY" "$eq" "$C_RESET"
  title="OpenCode Jes Extender · OFFICIAL INSTALLER"
  pad=$(( (78 - ${#title}) / 2 ))
  printf '\e[2;%dH%s%s%s%s' "$((M + 1 + pad))" "$C_BOLD$C_PINK" "$title" "$C_RESET" ""
  sub="\"With a good dick, you fuck well\" — the right tool nails the job"
  pad=$(( (78 - ${#sub}) / 2 ))
  if (( pad < 0 )); then pad=0; fi
  printf '\e[3;%dH%s%s%s%s' "$((M + 1 + pad))" "$C_CREAM" "$sub" "$C_RESET" ""
  printf '\e[4;%dH%s%s%s' "$((M + 1))" "$C_GREY" "$eq" "$C_RESET"
  printf '\e[8;%dH%s%s%s' "$((M + 1))" "$C_GREY" "$dash" "$C_RESET"
  printf '\e[21;%dH%s%s%s' "$((M + 1))" "$C_GREY" "$dash" "$C_RESET"
  printf '\e[24;%dH%s%s%s' "$((M + 1))" "$C_GREY" "$eq" "$C_RESET"
}

draw_info() {
  local oc_col env_col
  (( UI == 1 )) || return 0
  oc_col="$C_GREEN"
  if (( OPENCODE_DETECTED == 0 || OPENCODE_OLD == 1 )); then oc_col="$C_YELLOW"; fi
  env_col="$C_GREEN"
  if (( NET_CHECKED == 0 || NET_OK == 0 )); then env_col="$C_YELLOW"; fi
  printf '\e[5;%dH\e[K %s%-10s%s%s%s' "$((M + 1))" "$C_PINK$C_BOLD" "SYSTEM" "$C_RESET$C_CREAM" "$SYS_TEXT" "$C_RESET"
  printf '\e[6;%dH\e[K %s%-10s%s%s%s' "$((M + 1))" "$C_PINK$C_BOLD" "OPENCODE" "$C_RESET$oc_col" "$OPENCODE_TEXT" "$C_RESET"
  printf '\e[7;%dH\e[K %s%-10s%s%s%s' "$((M + 1))" "$C_PINK$C_BOLD" "ENVIRONMENT" "$C_RESET$env_col" "$ENV_TEXT" "$C_RESET"
}

draw_frame() {
  local idx="$1" frame_str block line prefix
  (( UI == 1 )) || return 0
  frame_str="${ART_FRAMES[$idx]}"
  printf -v prefix '%*s' "$((M + 4))" ''
  block=""
  while IFS= read -r line; do
    block+="${prefix}${line}"$'\n'
  done <<< "$frame_str"
  printf '\e[9;1H%s' "$block"
}

PAD_SPACES="                                "
PADDED=""
pad32() {
  local s="$1" n pad
  n=${#s}
  if (( n > 32 )); then
    PADDED="${s:0:32}"
  else
    pad=$((32 - n))
    PADDED="${s}${PAD_SPACES:0:pad}"
  fi
}

draw_panel() {
  local idx="$1" done="${2:-0}" i line panel_col esc_col block
  (( UI == 1 )) || return 0
  panel_col=$((M + 42))
  esc_col=$'\e['"${panel_col}"'G'
  block=""
  block+="${esc_col}${C_GREY}┌────────────────────────────────┐${C_RESET}"$'\e[K\n'
  for i in 1 2 3 4 5 6 7 8 9 10; do
    case "$i" in
      4)
        if (( done )); then
          pad32 "  Completed — you stretched"
          line="${C_GREEN}${C_BOLD}│${PADDED}│${C_RESET}"
        else
          pad32 "    Extending OpenCode...."
          line="${C_HOT}${C_BOLD}│${PADDED}│${C_RESET}"
        fi
        ;;
      5)
        if (( done )); then
          pad32 " OpenCode's possibilities!"
          line="${C_GREEN}${C_BOLD}│${PADDED}│${C_RESET}"
        else
          pad32 ""
          line="${C_GREY}│${PADDED}│${C_RESET}"
        fi
        ;;
      *)
        pad32 ""
        line="${C_GREY}│${PADDED}│${C_RESET}"
        ;;
    esac
    block+="${esc_col}${line}"$'\e[K\n'
  done
  block+="${esc_col}${C_GREY}└────────────────────────────────┘${C_RESET}"$'\e[K\n'
  printf '\e[10;1H%s' "$block"
}

draw_progress() {
  local step="$1" pct="$2" label="$3" spin="$4"
  local step_label line bw filled empty f e
  (( UI == 1 )) || return 0
  if (( step == 0 )); then
    step_label="PREFLIGHT"
  else
    step_label="STEP ${step}/${TOTAL_STEPS}"
  fi
  line=" $(truncate_str "$step_label · $label" 75)"
  printf '\e[22;%dH\e[K%s%s%s%s' "$((M + 1))" "$C_BOLD$C_PINK" "$line" "$C_RESET"
  bw=36
  filled=$(( pct * bw / 100 ))
  if (( filled > bw )); then filled=$bw; fi
  empty=$(( bw - filled ))
  printf -v f '%*s' "$filled" ''
  f=${f// /█}
  printf -v e '%*s' "$empty" ''
  e=${e// /░}
  printf '\e[23;%dH\e[K [%s%s%s%s%s] %s%3d%%%s  %s%s%s' "$((M + 1))" "$C_HOT" "$f" "$C_GREY" "$e" "$C_RESET" "$C_BOLD" "$pct" "$C_RESET" "$C_YELLOW" "$spin" "$C_RESET"
}

ui_enter() {
  local seq
  seq=""
  if command -v tput >/dev/null 2>&1; then
    seq="$(tput smcup 2>/dev/null || true)"
  fi
  if [[ -n "$seq" ]]; then printf '%s' "$seq"; else printf '\e[?1049h'; fi
  seq=""
  if command -v tput >/dev/null 2>&1; then
    seq="$(tput civis 2>/dev/null || true)"
  fi
  if [[ -n "$seq" ]]; then printf '%s' "$seq"; else printf '\e[?25l'; fi
  UI_ACTIVE=1
  UI=1
  printf '\e[2J\e[H'
  M=$(( (COLS - 78) / 2 ))
  if (( M < 0 )); then M=0; fi
  draw_static
  draw_info
  draw_frame 0
  draw_panel 0
  draw_progress 0 0 "Prepping the main event…" "|"
}

ui_leave() {
  local seq
  if [[ "${UI_ACTIVE:-0}" == 1 ]]; then
    printf '%s' "$C_RESET"
    seq=""
    if command -v tput >/dev/null 2>&1; then
      seq="$(tput cnorm 2>/dev/null || true)"
    fi
    if [[ -n "$seq" ]]; then printf '%s' "$seq"; else printf '\e[?25h'; fi
    seq=""
    if command -v tput >/dev/null 2>&1; then
      seq="$(tput rmcup 2>/dev/null || true)"
    fi
    if [[ -n "$seq" ]]; then printf '%s' "$seq"; else printf '\e[?1049l'; fi
    UI_ACTIVE=0
    UI=0
  fi
  return 0
}

fail_step() {
  local label="$1" log="$2"
  ui_leave
  printf '\n%s[ error  ]%s Failed: %s\n' "$C_RED" "$C_RESET" "$label" >&2
  if [[ -s "$log" ]]; then
    printf '%s--- last lines of the log ---%s\n' "$C_DIM" "$C_RESET" >&2
    tail -n 25 "$log" >&2 || true
    printf '%s------------------------------%s\n' "$C_DIM" "$C_RESET" >&2
  fi
  exit 1
}

run_animated() {
  local step="$1" target="$2" label="$3" log="$4"
  shift 4
  local start_frame="$CURRENT_FRAME"
  if (( target < start_frame )); then target="$start_frame"; fi
  local pct_start=0 pct_end=0
  if (( step > 0 )); then
    pct_start=$(( (step - 1) * 100 / TOTAL_STEPS ))
    pct_end=$(( step * 100 / TOTAL_STEPS ))
  fi
  local marker="$WORK_DIR/.done-${step}-$$"
  rm -f "$marker"
  local done_flag=0
  if (( step == TOTAL_STEPS )); then done_flag=1; fi
  ( set +e; "$@" >"$log" 2>&1; echo $? > "$marker" ) &
  local pid=$!
  local tick=0 frame="$start_frame" min_ticks=7 spins='|/-\' spin_i=0 spin
  if (( target >= 8 )); then min_ticks=22; fi
  while [[ ! -f "$marker" ]] || (( tick < min_ticks )); do
    if (( frame < target )); then
      frame=$(( frame + 1 ))
    fi
    spin="${spins:$spin_i:1}"
    draw_frame "$frame"
    draw_panel "$frame"
    draw_progress "$step" "$pct_start" "$label" "$spin"
    sleep 0.06 2>/dev/null || sleep 1
    tick=$(( tick + 1 ))
    spin_i=$(( spin_i + 1 ))
    if (( spin_i >= 4 )); then spin_i=0; fi
  done
  wait "$pid" 2>/dev/null || true
  local rc=1
  if [[ -f "$marker" ]]; then
    rc="$(cat "$marker" 2>/dev/null || echo 1)"
  fi
  rm -f "$marker"
  if [[ ! "$rc" =~ ^[0-9]+$ ]]; then
    rc=1
  fi
  if (( rc != 0 && rc != 2 )); then
    CURRENT_FRAME="$frame"
    fail_step "$label" "$log"
  fi
  CURRENT_FRAME="$target"
  draw_frame "$CURRENT_FRAME"
  draw_panel "$CURRENT_FRAME" "$done_flag"
  draw_progress "$step" "$pct_end" "$label" "✔"
  return "$rc"
}

run_step() {
  local step="$1" target="$2" label="$3"
  shift 3
  local log="$WORK_DIR/step-$step.log"
  local rc=0
  if (( UI == 1 )); then
    set +e
    run_animated "$step" "$target" "$label" "$log" "$@"
    rc=$?
    set -e
    if (( rc == 2 )); then
      JSON_EDITED=0
    fi
    CURRENT_FRAME="$target"
    return 0
  fi
  info "STEP $step/$TOTAL_STEPS · $label…"
  set +e
  "$@" >"$log" 2>&1
  rc=$?
  set -e
  if (( rc != 0 && rc != 2 )); then
    fail_step "$label" "$log"
  fi
  if (( rc == 2 )); then
    JSON_EDITED=0
    warn "No JSON editor (python3/node/bun): config was not updated automatically."
  fi
  CURRENT_FRAME="$target"
  printf '%s[   ok   ]%s STEP %d/%d done  %s%s%s\n' "$C_GREEN" "$C_RESET" "$step" "$TOTAL_STEPS" "$C_PINK" "$(meter "$CURRENT_FRAME")" "$C_RESET"
}

# ── Compact / plain output ────────────────────────────────────────────
compact_header() {
  local sub="${1:-Official installer (non-refundable)}"
  printf '\n%s%s  OpenCode Jes Extender%s %s— %s%s\n' "$C_BOLD" "$C_PINK" "$C_RESET" "$C_DIM" "$sub" "$C_RESET"
  printf '  %s"With a good dick, you fuck well"%s — the right tool nails the job\n\n' "$C_CREAM" "$C_RESET"
}

print_compact_info() {
  info "SYSTEM    $SYS_TEXT"
  if (( OPENCODE_DETECTED == 0 )); then
    warn "OPENCODE  $OPENCODE_TEXT"
  elif (( OPENCODE_OLD == 1 )); then
    warn "OPENCODE  $OPENCODE_TEXT"
  else
    info "OPENCODE  $OPENCODE_TEXT"
  fi
  if (( NET_CHECKED && NET_OK == 0 )); then
    warn "ENV       $ENV_TEXT"
  else
    info "ENV       $ENV_TEXT"
  fi
}

print_final_art() {
  [[ "$UTF8_OK" == 1 ]] || return 0
  local frame line
  frame="${ART_FRAMES[8]}"
  if [[ "$COLORS_ON" != 1 ]]; then
    frame="$(printf '%s' "$frame" | sed $'s/\033\\[[0-9;]*m//g')"
  fi
  printf '\n'
  while IFS= read -r line; do
    printf '  %s\n' "$line"
  done <<< "$frame"
  printf '\n'
}

# ── Uninstall ───────────────────────────────────────────────────────────
run_uninstall() {
  compact_header "Uninstaller (flaccid mode)"
  build_info
  print_compact_info
  printf '\n'
  if [[ "$JSON_EDITOR" == "none" ]]; then
    warn "No python3, node, or bun: remove the OpenCode Jes Extender entry from $OPENCODE_JSON by hand."
  else
    info "Removing OpenCode Jes Extender from $OPENCODE_JSON…"
    local rc=0
    set +e
    update_config opencode unregister "$INSTALL_DIR" >"$WORK_DIR/uninstall.log" 2>&1
    rc=$?
    set -e
    if (( rc != 0 )); then
      fail_step "Unregistering plugin" "$WORK_DIR/uninstall.log"
    fi
  fi
  if [[ -e "$INSTALL_DIR" ]]; then
    if dir_is_extender_install "$INSTALL_DIR"; then
      info "Deleting $INSTALL_DIR…"
      rm -rf "$INSTALL_DIR"
    else
      warn "Doesn't look like an OpenCode Jes Extender install: leaving $INSTALL_DIR alone."
    fi
  fi
  if [[ -t 1 && "$NO_ANIM" != 1 && "$COLORS_ON" == 1 && -z "${NO_COLOR:-}" ]]; then
    local f=7
    while (( f >= 0 )); do
      printf '\r  %s%s%s  %suninstalling (flaccid mode)…%s' "$C_PINK" "$(meter "$f")" "$C_RESET" "$C_DIM" "$C_RESET"
      sleep 0.07 2>/dev/null || true
      f=$(( f - 1 ))
    done
    printf '\n'
  fi
  printf '\n'
  ok "OpenCode Jes Extender uninstalled. (See you next time, champ.)"
}

# ── Demo ─────────────────────────────────────────────────────────────────────
run_demo() {
  TOTAL_STEPS=6
  local labels targets i cur
  labels=( "Preparing the install directory" "Cloning OpenCode Jes Extender from GitHub" "Registering the plugin in opencode.json" "Enabling mouse and horizontal tabs" "Verifying files and configuration" "Finishing the install" )
  targets=( 1 4 5 6 7 8 )
  CURRENT_FRAME=0
  if (( UI == 1 )); then
    i=1
    while (( i <= TOTAL_STEPS )); do
      cur="${targets[$((i - 1))]}"
      run_animated "$i" "$cur" "${labels[$((i - 1))]}" "$WORK_DIR/demo.log" cmd_noop
      i=$(( i + 1 ))
    done
    sleep 1.2 2>/dev/null || true
    ui_leave
  else
    info "Demo mode: playing the animation without installing or touching a thing."
    i=1
    while (( i <= TOTAL_STEPS )); do
      cur="${targets[$((i - 1))]}"
      info "STEP $i/$TOTAL_STEPS · ${labels[$((i - 1))]}…"
      CURRENT_FRAME="$cur"
      printf '%s[   ok   ]%s STEP %d/%d  %s%s%s\n' "$C_GREEN" "$C_RESET" "$i" "$TOTAL_STEPS" "$C_PINK" "$(meter "$CURRENT_FRAME")" "$C_RESET"
      if [[ -t 1 ]]; then sleep 0.12 2>/dev/null || true; fi
      i=$(( i + 1 ))
    done
  fi
  print_final_art
  ok "Demo complete, nothing touched. (With a good dick, you fuck well.)"
}

# ── Final summary ────────────────────────────────────────────────────────────
print_summary() {
  local ver
  ver=""
  if [[ -f "$INSTALL_DIR/package.json" ]] && command -v awk >/dev/null 2>&1; then
    ver="$(awk -F'"' '/"version"[[:space:]]*:/ { print $4; exit }' "$INSTALL_DIR/package.json" 2>/dev/null || true)"
  fi
  print_final_art
  printf '\n'
  ok "Done — you just stretched OpenCode's possibilities!"
  if [[ -n "$ver" ]]; then
    printf '  Installed version: %s\n' "$ver"
  fi
  printf '\n'
  printf '  Plugin path:      %s\n' "$INSTALL_DIR"
  printf '  OpenCode config:  %s\n' "$OPENCODE_JSON"
  if (( CONFIGURE_CLI )); then
    printf '  TUI config:       %s (horizontal tabs + mouse)\n' "$CLI_JSON"
  fi
  printf '\n'
  if (( OPENCODE_DETECTED == 0 )); then
    warn "OpenCode was not detected in PATH. Install it (V2) and this config will be ready to go."
  elif (( OPENCODE_OLD == 1 )); then
    warn "OpenCode detected: $OPENCODE_VERSION. This plugin targets OpenCode V2."
  fi
  if (( JSON_EDITED == 0 )); then
    warn "No python3, node, or bun was available to edit the JSON automatically."
    printf '  Add this by hand to %s under "plugins":\n' "$OPENCODE_JSON"
    printf '    {"package":"%s","options":{"compaction":{"mode":"auto","strategy":"economy","auto":true,"autoTokenThreshold":150000,"autoPercentThreshold":70,"pruneBeforeCompact":true,"proactivePrune":true,"useSmallModel":true}}}\n' "$INSTALL_DIR"
    if (( CONFIGURE_CLI )); then
      printf '  And in %s: "mouse": true and "tabs": {"layout": "horizontal", ...}\n' "$CLI_JSON"
    fi
    printf '\n'
  fi
  printf '  Key shortcuts in OpenCode:\n'
  printf '    Alt+1..7   Sidebar tabs (Session / Agent / MCP / Skill / Files / Git / Run)\n'
  printf '    Alt+S      Navigate the sidebar with the keyboard (↑↓ ←→ ↵ / Esc)\n'
  printf '    Alt+F      Focus the sidebar search (Enter in Skills/MCP searches online)\n'
  printf '    Alt+E      Extender settings (sidebar width, language, HUD, [+])\n'
  printf '    Alt+W / N  Widen (+4) / narrow (-4) the side panel live\n'
  printf '    Alt+A      Open the [+] file browser and attach files to chat\n'
  printf '    Alt+P      Prompt library (18 English + AI create + online)\n'
  printf '    Alt+C      Compact+ menu (token savings and Auto mode)\n'
  printf '\n'
  printf '  Open OpenCode (or run /reload in an open session) to activate it.\n\n'
}

# ── Main flow ──────────────────────────────────────────────────────────
main() {
  if [[ "$INSTALL_DIR" == "/" || "$INSTALL_DIR" == "$HOME" || "$INSTALL_DIR" == "$CONFIG_ROOT" ]]; then
    fail "Unsafe install directory: $INSTALL_DIR"
  fi

  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/opencode-jes-extender.XXXXXX")"
  cleanup() {
    ui_leave 2>/dev/null || true
    if [[ -n "${WORK_DIR:-}" && -d "$WORK_DIR" ]]; then
      rm -rf "$WORK_DIR" 2>/dev/null || true
    fi
  }
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  ensure_utf8
  detect_term
  detect_resources
  detect_os
  detect_deps
  detect_opencode
  PLUGIN_INSTALLED=0
  if dir_is_extender_install "$INSTALL_DIR"; then
    PLUGIN_INSTALLED=1
  fi

  if [[ "$ACTION" == "uninstall" ]]; then
    run_uninstall
    return 0
  fi

  if [[ "$ACTION" != "demo" ]]; then
    if (( DEP_GIT == 0 )); then
      if (( DEP_CURL == 0 && DEP_WGET == 0 )); then
        fail "You need git, or curl/wget + tar, to download the plugin."
      fi
      if (( DEP_TAR == 0 )); then
        fail "Neither git nor tar is available to unpack the GitHub tarball."
      fi
    fi
  fi

  local want_ui=0
  if [[ "$NO_ANIM" != 1 && "$COLORS_ON" == 1 && "$UTF8_OK" == 1 && -t 1 && "${TERM:-dumb}" != "dumb" ]]; then
    if (( COLS >= 78 && LINES >= 24 )); then
      want_ui=1
    fi
  fi

  NET_OK=0
  NET_CHECKED=0
  NET_RESULT=""

  if (( want_ui )); then
    ui_enter
    if [[ "$ACTION" == "demo" ]]; then
      NET_OK=1
      NET_CHECKED=1
    else
      NET_RESULT="$WORK_DIR/net.result"
      rm -f "$NET_RESULT"
      run_animated 0 0 "Checking GitHub connection…" "$WORK_DIR/net.log" check_network
      NET_OK="$(cat "$NET_RESULT" 2>/dev/null || echo 0)"
      if [[ "$NET_OK" != "0" && "$NET_OK" != "1" ]]; then NET_OK=0; fi
      NET_CHECKED=1
    fi
    build_info
    draw_info
  else
    compact_header
    if [[ "$ACTION" == "demo" ]]; then
      NET_OK=1
      NET_CHECKED=1
    else
      check_network
    fi
    build_info
    print_compact_info
    printf '\n'
  fi

  if [[ "$ACTION" == "demo" ]]; then
    run_demo
    return 0
  fi

  if [[ "$JSON_EDITOR" == "none" ]]; then
    JSON_EDITED=0
  else
    JSON_EDITED=1
  fi
  TOTAL_STEPS=6
  CURRENT_FRAME=0

  run_step 1 1 "Preparing the install directory" cmd_prepare_dir

  if [[ "$ACTION" == "update" && "$PLUGIN_INSTALLED" == 1 ]]; then
    run_step 2 4 "Updating OpenCode Jes Extender from GitHub" cmd_fetch_repo
  else
    run_step 2 4 "Cloning OpenCode Jes Extender from GitHub" cmd_fetch_repo
  fi

  run_step 3 5 "Registering the plugin in opencode.json" cmd_register_opencode

  if (( CONFIGURE_CLI )); then
    run_step 4 6 "Enabling mouse and horizontal tabs" cmd_configure_cli
  else
    run_step 4 6 "TUI config skipped (--no-cli-config)" cmd_noop
  fi

  run_step 5 7 "Verifying files and configuration" cmd_verify
  run_step 6 8 "Finishing the install" cmd_noop

  if (( UI == 1 )); then
    sleep 1.2 2>/dev/null || true
  fi
  ui_leave
  print_summary
}

main "$@"
