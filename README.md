# OpenCode Jes Extender

> **"Con buena polla, bien se folla"** — *"With a good dick, you fuck well"* *(with the right tool, you nail the job)*

Suite completa de extensión para **OpenCode TUI V2** pensada para trabajar más rápido, con teclado o ratón, y gastando mucho menos en tokens:

- **Botón `[+]` dentro del propio cuadro de texto del chat**: abre un popup **Navegador de Archivos** completo para enviar cualquier archivo (imágenes, PDF, código, JSON, audio, binarios, hasta 20 MB, selección múltiple) a cualquier modelo (OpenRouter, Arena, Anthropic, OpenAI, Gemini, etc.).
- **Sidebar amplia, configurable y 100% navegable con teclado** (`Alt+S`, `Alt+E`, `Alt+W/N`, `Alt+1..7`) + pestañas de sesión horizontales arriba + 7 pestañas en una sola fila: **Sesión** (`Session` en inglés), **Agent**, **MCP**, **Skill**, **Files**, **Git** y **Run**, con flechas `‹ ›` para navegar horizontalmente cuando no caben según el tamaño de pantalla.
- **Gestión total de Agentes V2 (`Agent`) y Skills editables (`Skill`)**:
  - **Agentes**: lista, busca, cambia de agente activo en 1 clic, crea nuevos agentes Markdown V2 (`~/.config/opencode/agents/` o `.opencode/agents/`), edita existentes o crea overrides de agentes integrados, duplica/borra, y busca e instala online desde **VoltAgent (175+)** y **wshobson/agents (500+)** con `Intro` en el buscador o `/hub-agents`.
  - **Skills**: edita **cualquier** `SKILL.md` en el editor interno (tanto locales como copias editables de skills integradas), crea, duplica o borra skills locales, y busca en 5 fuentes online (`skills.sh`, **ClawHub**, repos oficiales de **Anthropic/OpenAI/Vercel/Superpowers/Composio**, **GitHub**, **npm**).
- **MCP multi-fuente (5 fuentes sin `npx`)**: **Registro Oficial MCP**, servidores **Oficiales**, **npm**, **GitHub** (`topic:mcp-server`) y **Awesome MCP (+5.000 servidores)** con autodetección automática.
- **Indicador `"Trabajando…"` entre la barra de botones y el cuadro de texto + HUD propio limpio**: oculta los medidores originales, el spinner y `esc interrupt` de abajo, conserva la barra HUD de Jes Extender (`ctx`, `$`, `⚡% caché`, `AUTO`) y coloca en la misma línea justo encima del input el spinner **`Trabajando…` + `■ Detener`** y **`ctrl+p commands`**.
- **Interfaz bilingüe (`Auto` / `EN` / `ES`)**: todos los diálogos, menús, pestañas, avisos y ayudas se adaptan al idioma del sistema o al elegido en Ajustes; las plantillas de prompts, la compactación y los mensajes automáticos que lee el modelo permanecen siempre en inglés.
- **Biblioteca de Prompts con IA y búsqueda online** (`Alt+P` / `/prompts`):
  - **18 plantillas profesionales** integradas (Git, Calidad, Debug, Seguridad, Rendimiento, SQL, Backend, Frontend, Arquitectura, DevOps, Docs).
  - **`✨ Crear prompt con IA`** (`Ctrl+G`): describe qué necesitas y el modelo activo redacta y guarda automáticamente la plantilla lista para usar.
  - **`🌐 Buscar prompts online`** (`Ctrl+O`): busca e importa plantillas de `awesome-chatgpt-prompts`.
- **Compactar Plus (máximo ahorro de tokens y dinero)**:
  - 4 estrategias (`Ahorro máximo`, `Equilibrado`, `Podar salidas pesadas`, `Micro-resumen extremo`) + pre-poda automática de salidas largas antiguas.
  - **Modo Auto configurable** (umbral recomendado **150k tokens** para evitar la tarifa 2x >200k, umbral por % y uso opcional de `small_model`).
- **Barra HUD sobre el chat**: contexto, coste (`$`), hit-rate del prompt cache (`⚡% caché`), alerta `⚠ >150k`, y accesos rápidos de **Agente**, **Modelo**, **Reasoning**, **Compactar+**, **Plan**, **Prompts** y **⋯**.
- **Pestaña `Git` y Diffs**: rama, archivos modificados/staged/untracked, visor de diff coloreado en popup, commit rápido y creación de **Git Worktrees** con sesión nueva.
- **Pestaña `Run`**: monitor de **Subagentes**, **Shells en segundo plano** (visor de salida en 1 clic) y **Jobs activos**.

---

## Instalación en 1 comando

### Linux / macOS / WSL / BSD / Termux (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
```

### Linux / macOS (`wget`)

```bash
wget -qO- https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash
```

### Windows (PowerShell 5.1 / 7+)

```powershell
irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1 | iex
```

### Windows (CMD clásico)

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1 | iex"
```

### Actualizar o desinstalar

```bash
# Linux / macOS: actualizar
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --update

# Linux / macOS: desinstalar
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --uninstall
```

```powershell
# Windows: desinstalar
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1))) -Uninstall
```

### Instalación manual (Git)

```bash
git clone https://github.com/Gambitanet/opencode-extender.git ~/.config/opencode/plugins/opencode-extender
```

Añade en `~/.config/opencode/opencode.json` dentro de `"plugins"`:

```json
{
  "package": "~/.config/opencode/plugins/opencode-extender",
  "options": {
    "sidebarWidth": 56,
    "compaction": {
      "strategy": "economy",
      "auto": true,
      "autoTokenThreshold": 150000,
      "autoPercentThreshold": 70,
      "pruneBeforeCompact": true,
      "useSmallModel": true
    }
  }
}
```

Y en `~/.config/opencode/cli.json` (pestañas horizontales arriba + ratón):

```json
{
  "mouse": true,
  "tabs": {
    "layout": "horizontal",
    "mode": "on",
    "scope": "global",
    "indicators": "status"
  }
}
```

Abre OpenCode o ejecuta `/reload` en una sesión activa.

---

## Navegación completa por teclado y configuración en vivo

| Atajo / Slash | Acción |
| --- | --- |
| `Alt+E` / `/extender-settings` | **⚙ Configuración de Extender** (ancho del panel lateral, idioma EN/ES/Auto, posición `[+]`, barra HUD, coste/caché, archivos ocultos, límite Hub online) |
| `Alt+W` / `Alt+N` | Ensanchar (`+4 cols`) / Estrechar (`-4 cols`) el panel lateral en tiempo real |
| `Alt+1` .. `Alt+7` | Cambiar pestaña sidebar (`Sesión`/`Session`, `Agent`, `MCP`, `Skill`, `Files`, `Git`, `Run`) y enfocar teclado |
| `Alt+S` | Entrar en modo teclado de la sidebar (`↑↓`/`jk` mover · `↵` abrir · `←→`/`hl` pestaña · `Backspace` plegar/subir · `/` buscar · `o` buscar online · `Esc` volver al chat) |
| `Alt+F` | Enfocar el buscador de la sidebar (pulsar `Intro` en `Agent`, `Skill` o `MCP` busca directamente en internet) |
| `/hub-agents [consulta]` | Buscar e instalar Agentes V2 en internet (VoltAgent + wshobson) |
| `Alt+A` / `/attach` | Abrir el popup **Navegador de Archivos (`[+]`)** (`↑↓` mover · `↵` entrar/marcar · `Tab` filtro/mensaje · `Ctrl+U` subir · `Ctrl+H` ocultos · `Ctrl+S` enviar) |
| `Alt+P` / `/prompts` | Abrir **Prompts rápidos** (18 plantillas en inglés · `↑↓` · `↵` enviar · `Ctrl+G` crear con IA · `Ctrl+O` buscar online · `Ctrl+E` editar · `Ctrl+D` borrar) |
| `Alt+C` / `/compact-plus` | Abrir **Compactar+** y configurar el modo Auto |
| `/hub-skills [consulta]` | Buscar e instalar Skills en 5 fuentes online |
| `/hub-mcp [consulta]` | Buscar e instalar servidores MCP en 5 fuentes online |
| `/plan-view` | Ver o editar el plan de la sesión actual |
| `Ctrl+Tab` / `Alt+↓` | Siguiente pestaña de sesión |
| `Ctrl+Shift+Tab` / `Alt+↑` | Pestaña anterior de sesión |

---

## Desarrollo

Consulta [`DEVELOPMENT.md`](./DEVELOPMENT.md) para ver el mapa de archivos, las reglas de OpenTUI y los comandos de verificación.

## Licencia

MIT © 2026 Gambitanet
