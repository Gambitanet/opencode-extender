#!/usr/bin/env bash
# Instalador oficial de opencode-extender para OpenCode V2 (Linux / macOS / WSL / BSD / Termux)
# Uso rápido (curl):
#   curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
# Uso rápido (wget):
#   wget -qO- https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
# Opciones:
#   --update          Actualiza una instalación existente
#   --uninstall       Desinstala el plugin y lo quita de opencode.json
#   --dir <ruta>      Directorio de instalación personalizado
#   --branch <rama>   Rama o tag de GitHub (por defecto: main)
#   --no-cli-config   No modifica cli.json (pestañas horizontales / ratón)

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

while [[ $# -gt 0 ]]; do
  case "$1" in
    --update) ACTION="update"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --dir) INSTALL_DIR="${2:?Falta ruta tras --dir}"; shift 2 ;;
    --branch) BRANCH="${2:?Falta rama tras --branch}"; shift 2 ;;
    --no-cli-config) CONFIGURE_CLI=0; shift ;;
    -h|--help)
      sed -n '2,13p' "$0" | sed 's/^# \?//'
      exit 0
      ;;
    *) echo "Opción desconocida: $1" >&2; exit 1 ;;
  esac
done

info()  { printf '\033[1;36m[extender]\033[0m %s\n' "$*"; }
ok()    { printf '\033[1;32m[   ok   ]\033[0m %s\n' "$*"; }
warn()  { printf '\033[1;33m[ aviso  ]\033[0m %s\n' "$*"; }
fail()  { printf '\033[1;31m[ error  ]\033[0m %s\n' "$*" >&2; exit 1; }

download_file() {
  local url="$1" dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    fail "Se necesita curl o wget para descargar $url"
  fi
}

update_json_config() {
  local mode="$1" # register | unregister
  local plugin_path="$2"
  mkdir -p "$CONFIG_ROOT"

  if command -v python3 >/dev/null 2>&1; then
    python3 - "$OPENCODE_JSON" "$CLI_JSON" "$mode" "$plugin_path" "$CONFIGURE_CLI" <<'PY'
import json, os, re, shutil, sys

opencode_path, cli_path, mode, plugin_path, configure_cli = sys.argv[1:6]
configure_cli = configure_cli == "1"

def strip_jsonc(raw: str) -> str:
    return re.sub(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/', lambda m: m.group(0) if m.group(0).startswith('"') else '', raw)

def load_json(path: str, default: dict) -> dict:
    if not os.path.exists(path):
        return default
    raw = open(path, "r", encoding="utf-8").read()
    try:
        return json.loads(raw)
    except Exception:
        return json.loads(strip_jsonc(raw))

def save_json(path: str, data: dict):
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.bak-extender")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")

cfg = load_json(opencode_path, {"$schema": "https://opencode.ai/config.json"})
plugins = cfg.get("plugins")
if not isinstance(plugins, list):
    plugins = []

def is_extender(entry) -> bool:
    if isinstance(entry, str):
        return "opencode-extender" in entry or "opencode-tui-plus" in entry
    if isinstance(entry, dict) and isinstance(entry.get("package"), str):
        return "opencode-extender" in entry["package"] or "opencode-tui-plus" in entry["package"]
    return False

existing_opts = None
new_plugins = []
for entry in plugins:
    if is_extender(entry):
        if isinstance(entry, dict) and isinstance(entry.get("options"), dict):
            existing_opts = entry["options"]
        continue
    new_plugins.append(entry)

if mode == "register":
    opts = existing_opts if existing_opts else {
        "compaction": {
            "strategy": "economy",
            "auto": True,
            "autoTokenThreshold": 150000,
            "autoPercentThreshold": 70,
            "pruneBeforeCompact": True,
            "useSmallModel": True,
        }
    }
    new_plugins.append({"package": plugin_path, "options": opts})

cfg["plugins"] = new_plugins
save_json(opencode_path, cfg)

if mode == "register" and configure_cli:
    cli = load_json(cli_path, {"$schema": "https://opencode.ai/v2/cli.json"})
    cli.setdefault("$schema", "https://opencode.ai/v2/cli.json")
    cli["mouse"] = True
    tabs = cli.get("tabs") if isinstance(cli.get("tabs"), dict) else {}
    tabs["layout"] = "horizontal"
    tabs.setdefault("mode", "on")
    tabs.setdefault("scope", "global")
    tabs.setdefault("indicators", "status")
    cli["tabs"] = tabs
    kb = cli.get("keybinds") if isinstance(cli.get("keybinds"), dict) else {}
    kb.setdefault("session.tab.next", "ctrl+tab,alt+down")
    kb.setdefault("session.tab.previous", "ctrl+shift+tab,alt+up")
    cli["keybinds"] = kb
    save_json(cli_path, cli)
PY
  elif command -v node >/dev/null 2>&1 || command -v bun >/dev/null 2>&1; then
    local jsbin="node"
    command -v bun >/dev/null 2>&1 && jsbin="bun"
    "$jsbin" -e '
      const fs = require("node:fs");
      const [opPath, cliPath, mode, pluginPath, cfgCli] = process.argv.slice(1);
      const strip = s => s.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith("\"") ? m : "");
      const load = (p, d) => { if (!fs.existsSync(p)) return d; const r = fs.readFileSync(p, "utf8"); try { return JSON.parse(r); } catch { return JSON.parse(strip(r)); } };
      const save = (p, d) => { if (fs.existsSync(p)) fs.copyFileSync(p, p + ".bak-extender"); fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n"); };
      const cfg = load(opPath, { $schema: "https://opencode.ai/config.json" });
      const list = Array.isArray(cfg.plugins) ? cfg.plugins : [];
      const match = e => {
        const s = typeof e === "string" ? e : (e && typeof e === "object" ? String(e.package || "") : "");
        return s.includes("opencode-extender") || s.includes("opencode-tui-plus");
      };
      const kept = list.filter(e => !match(e));
      if (mode === "register") {
        kept.push({ package: pluginPath, options: { compaction: { strategy: "economy", auto: true, autoTokenThreshold: 150000, autoPercentThreshold: 70, pruneBeforeCompact: true, useSmallModel: true } } });
      }
      cfg.plugins = kept;
      save(opPath, cfg);
      if (mode === "register" && cfgCli === "1") {
        const cli = load(cliPath, { $schema: "https://opencode.ai/v2/cli.json" });
        cli.mouse = true;
        cli.tabs = { mode: "on", scope: "global", indicators: "status", ...(cli.tabs || {}), layout: "horizontal" };
        cli.keybinds = { "session.tab.next": "ctrl+tab,alt+down", "session.tab.previous": "ctrl+shift+tab,alt+up", ...(cli.keybinds || {}) };
        save(cliPath, cli);
      }
    ' "$OPENCODE_JSON" "$CLI_JSON" "$mode" "$plugin_path" "$CONFIGURE_CLI"
  else
    warn "No se encontró python3, bun ni node para editar $OPENCODE_JSON automáticamente."
    warn "Añade manualmente en plugins de $OPENCODE_JSON: {\"package\": \"$plugin_path\"}"
  fi
}

if [[ "$ACTION" == "uninstall" ]]; then
  info "Desinstalando opencode-extender…"
  update_json_config "unregister" "$INSTALL_DIR"
  if [[ -d "$INSTALL_DIR" ]]; then
    rm -rf "$INSTALL_DIR"
  fi
  ok "opencode-extender desinstalado correctamente."
  exit 0
fi

info "Instalando opencode-extender ($REPO_OWNER/$REPO_NAME@$BRANCH) en $INSTALL_DIR…"
mkdir -p "$(dirname "$INSTALL_DIR")"

REPO_URL="https://github.com/$REPO_OWNER/$REPO_NAME.git"
TARBALL_URL="https://github.com/$REPO_OWNER/$REPO_NAME/archive/refs/heads/$BRANCH.tar.gz"

if command -v git >/dev/null 2>&1; then
  if [[ -d "$INSTALL_DIR/.git" ]]; then
    info "Actualizando repositorio existente con git…"
    git -C "$INSTALL_DIR" fetch --depth 1 origin "$BRANCH"
    git -C "$INSTALL_DIR" checkout -B "$BRANCH" "origin/$BRANCH"
  else
    if [[ -e "$INSTALL_DIR" ]]; then
      rm -rf "$INSTALL_DIR"
    fi
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
  fi
else
  info "git no está disponible; descargando tarball desde GitHub…"
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  download_file "$TARBALL_URL" "$TMP_DIR/repo.tar.gz"
  tar -xzf "$TMP_DIR/repo.tar.gz" -C "$TMP_DIR"
  EXTRACTED="$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [[ -n "$EXTRACTED" ]] || fail "No se pudo extraer el archivo descargado"
  rm -rf "$INSTALL_DIR"
  mv "$EXTRACTED" "$INSTALL_DIR"
fi

info "Registrando plugin en $OPENCODE_JSON…"
update_json_config "register" "$INSTALL_DIR"

ok "¡opencode-extender instalado con éxito!"
echo ""
echo "  Ruta del plugin:  $INSTALL_DIR"
echo "  Config OpenCode:  $OPENCODE_JSON"
if [[ "$CONFIGURE_CLI" == "1" ]]; then
  echo "  Config TUI:       $CLI_JSON (sesiones en pestañas horizontales + ratón activado)"
fi
echo ""
echo "  Atajos clave en OpenCode:"
echo "    Alt+1..6   Pestañas sidebar (Ses / MCP / Skills / Files / Git / Run)"
echo "    Alt+S      Navegar la sidebar con teclado (↑↓ ←→ ↵ / Esc)"
echo "    Alt+F      Enfocar buscador sidebar (Intro en Skills/MCP busca online)"
echo "    Alt+E      Configuración de Extender (ancho sidebar, idioma, HUD, [+])"
echo "    Alt+W / N  Ensanchar (+4) / Estrechar (-4) el panel lateral en vivo"
echo "    Alt+A      Abrir navegador de archivos [+] y adjuntar al chat"
echo "    Alt+P      Biblioteca de Prompts (18 inglés + crear con IA + online)"
echo "    Alt+C      Menú Compactar+ (ahorro de tokens y modo Auto)"
echo ""
echo "  Abre OpenCode (o ejecuta /reload en una sesión abierta) para activarlo."
