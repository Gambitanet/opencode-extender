# OpenCode Jes Extender

> **"With a good dick, you fuck well."**
>
> *The right tool nails the job; this one nails it better.*

OpenCode Jes Extender is a plugin for **OpenCode TUI V2** that works it from behind: a well-loaded `package`, a deep `mount`, and an `extension` you can feel. It gives you a `[+]` file browser, a wide sidebar, editable V2 Agents and Skills, online MCP, AI-powered Prompts, and Compact+ so your context doesn't blow its load before you're done.

**Satisfaction guarantee:** if you don't finish happy, we'll take back your `git clone`. No questions, no lube, and no refund on the time you wasted reading this. Money? No — it's free anyway.

> **Name note:** the project is called **OpenCode Jes Extender**; the repository and URLs still use `opencode-extender` so existing installs and links don't break.

---

## Size Does Matter

And anyone who says otherwise hasn't seen their bill after crossing 200k tokens. We're packing heavy here:

- **Context**: Compact+ fires at the recommended **150,000-token** threshold, right before OpenCode double-bills you past 200k. Automatic mode reads your model's window and price and picks Economy, Balanced, or Max performance on its own.
- **Files**: `[+]` swallows **up to 20 MB per file**, with multi-select: images, PDFs, code, JSON, audio, binaries — whatever you shove in.
- **Sidebar**: wide, configurable, and it stretches live with `Alt+W` / `Alt+N`. When it doesn't all fit, `‹ ›` keeps you moving.
- **Catalog**: 175+ agents from VoltAgent, 500+ from wshobson, 5 MCP sources with 5,000+ servers, and 18 prompts. It's not all size either: there's variety too.

---

## What You're Sticking in Your Body

### `[+]`: Everything Goes In Here

The `[+]` button lives inside the chat text box and opens a **File Browser** popup. Pick one or several files and send them to any model (OpenRouter, Arena, Anthropic, OpenAI, Gemini, etc.). Up to 20 MB per file and no holding back: images, PDFs, code, JSON, audio, binaries... whatever you need.

### Wide Sidebar: Size Counts Here Too

Configurable sidebar, 100% keyboard-navigable (`Alt+S`, `Alt+E`, `Alt+W/N`, `Alt+1..7`), horizontal session tabs, and 7 tabs in one row: **Session**, **Agent**, **MCP**, **Skill**, **Files**, **Git**, and **Run**. If they don't fit, `‹ ›` shows up to move around. Right-click any OpenCode tab for a Firefox-style menu: close tab, close other tabs, close tabs to the left/right, close all, reopen closed tab, new tab, rename, and copy session ID. Wide when you need it, snug when it counts — just how it should be.

### Agents and Skills: Do It Yourself

- **V2 Agents**: list, search, switch the active one with one click, create new Markdown V2 agents in `~/.config/opencode/agents/` or `.opencode/agents/`, edit existing ones, override built-ins, duplicate, delete, and go get lucky online: **VoltAgent (175+)** and **wshobson/agents (500+)** from the search bar or with `/hub-agents`.
- **Skills**: edit any `SKILL.md` in the built-in editor, including editable copies of the built-in ones; create, duplicate, or delete local skills and search 5 sources: `skills.sh`, **ClawHub**, official **Anthropic/OpenAI/Vercel/Superpowers/Composio** repos, **GitHub**, and **npm**.

### MCP: Five Sources and Not a Single `npx`

**Official MCP Registry**, **Official** servers, **npm**, **GitHub** (`topic:mcp-server`), and **Awesome MCP (5,000+ servers)**, with autodetection. No `npx` middleman: it goes straight in.

### HUD and `Working…`: Make It Obvious You're In There

A **`Working…`** indicator sits between the button bar and the text box, with `■ Stop` and `ctrl+p commands`. The OpenCode Jes Extender HUD bar (`ctx`, `$`, `⚡% cache`, `AUTO`) stays clean and visible; the original meters, spinner, and bottom `esc interrupt` are hidden. Less noise, more visual pleasure.

### Bilingual: So You Can Fuck in Two Languages

**Auto / EN / ES** interface across dialogs, menus, tabs, notices, and help. Prompt templates, compaction, and automatic messages read by the model stay in English — it's the language models understand best.

### Prompts: Ask Nicely and It'll Do It

`Alt+P` / `/prompts` opens 18 professional templates (Git, Quality, Debug, Security, Performance, SQL, Backend, Frontend, Architecture, DevOps, Docs). You get `✨ Create prompt with AI` (`Ctrl+G`) to describe what you want and let the active model write it, plus `🌐 Search prompts online` (`Ctrl+O`) to import from `awesome-chatgpt-prompts`. Communication is the foundation of a good session.

### Compact+: Don't Blow Your Load Early

Four strategies (**Max savings**, **Balanced**, **Prune heavy outputs**, **Extreme micro-summary**) and automatic pre-pruning of old long outputs. **Auto mode** is configurable: recommended **150k-token** threshold to dodge the 2x pricing past 200k, percentage threshold, and optional `small_model`. If context gets tight, Compact+ polishes it off before the bill bends you over double.

### HUD Bar: Control Without Taking Your Hand Off It

Above the chat you get context, cost (`$`), prompt cache hit rate (`⚡% cache`), a `⚠ >150k` warning, and quick access to **Agent**, **Model**, **Reasoning**, **Compact+**, **Plan**, **Prompts**, and `⋯`.

### Git and Diffs: See What You Touched

Git tab with branch, modified/staged/untracked files, a colorized diff viewer popup, quick commit, and **Git Worktree** creation with a new session. So you can see exactly where you stuck it before you commit.

### Run: Watching Is Hot Too

**Subagents** monitor, **background shells** with one-click output viewer, and **active jobs**. You can sit there and watch others work; I won't judge.

---

## One-Command Install (or Do It by Hand, If You're Into That)

### Install by Pasting a Prompt in OpenCode

Copy this prompt and paste it as-is into the OpenCode chat:

```text
Install http://gambita.net/jesextender
```

The agent will open that URL, read the official instructions, run the installer, and show you the full output with the final ASCII art.

The content that must be served at `http://gambita.net/jesextender` lives in [`docs/jesextender.md`](docs/jesextender.md), and the short prompt lives in [`INSTALL_PROMPT.md`](INSTALL_PROMPT.md).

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

### Windows (Classic CMD)

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1 | iex"
```

### Update or Uninstall

```bash
# Linux / macOS: update
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --update

# Linux / macOS: uninstall
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --uninstall
```

```powershell
# Windows: uninstall
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1))) -Uninstall
```

### Try the Animation (No Install)

```bash
# Play the animation without installing or touching anything
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --demo

# Install without the full-screen animation (plain mode)
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --no-anim
```

In an interactive terminal the installer shows your system (OS, CPU, RAM, disk), checks whether OpenCode is installed, and animates the progress. If output isn't an interactive terminal or `NO_COLOR=1` is set, it uses the compact output. Run `install.sh --help` for the rest of the options (`--dir`, `--branch`, `--no-cli-config`, etc.).

### Manual Install (Git)

```bash
git clone https://github.com/Gambitanet/opencode-extender.git ~/.config/opencode/plugins/opencode-extender
```

Add this to `~/.config/opencode/opencode.json` under `"plugins"`:

```json
{
  "package": "~/.config/opencode/plugins/opencode-extender",
  "options": {
    "sidebarWidth": 56,
    "compaction": {
      "mode": "auto",
      "strategy": "economy",
      "auto": true,
      "autoTokenThreshold": 150000,
      "autoPercentThreshold": 70,
      "pruneBeforeCompact": true,
      "proactivePrune": true,
      "useSmallModel": true
    }
  }
}
```

And in `~/.config/opencode/cli.json` (horizontal tabs on top + mouse):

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

Open OpenCode or run `/reload` in an active session. If you do it by hand, you supply the `package`; OpenCode handles the `mount`.

---

## Full Keyboard Navigation and Live Settings

| Shortcut / Slash | Action |
| --- | --- |
| `Alt+E` / `/extender-settings` | **Extender Settings** (sidebar width, EN/ES/Auto language, `[+]` position, HUD bar, cost/cache, hidden files, online Hub limit) |
| `Alt+W` / `Alt+N` | Widen (`+4 cols`) / narrow (`-4 cols`) the side panel in real time |
| `Alt+1` .. `Alt+7` | Switch sidebar tab (`Session`, `Agent`, `MCP`, `Skill`, `Files`, `Git`, `Run`) and focus the keyboard |
| `Alt+S` | Enter sidebar keyboard mode (`↑↓`/`jk` move · `↵` open · `←→`/`hl` tab · `Backspace` collapse/up · `/` search · `o` search online · `Esc` back to chat) |
| `Alt+F` | Focus the sidebar search (press `Enter` in `Agent`, `Skill`, or `MCP` to search the internet directly) |
| `/hub-agents [query]` | Search and install V2 Agents online (VoltAgent + wshobson) |
| `Alt+A` / `/attach` | Open the **File Browser (`[+]`)** popup (`↑↓` move · `↵` enter/toggle · `Tab` filter/message · `Ctrl+U` up · `Ctrl+H` hidden · `Ctrl+S` send) |
| `Alt+P` / `/prompts` | Open **Quick Prompts** (18 English templates · `↑↓` · `↵` send · `Ctrl+G` create with AI · `Ctrl+O` search online · `Ctrl+E` edit · `Ctrl+D` delete) |
| `Alt+C` / `/compact-plus` | Open **Compact+** and configure Auto mode |
| `/hub-skills [query]` | Search and install Skills across 5 online sources |
| `/hub-mcp [query]` | Search and install MCP servers across 5 online sources |
| `/plan-view` | View or edit the current session's plan |
| `Ctrl+Tab` / `Alt+↓` | Next session tab |
| `Ctrl+Shift+Tab` / `Alt+↑` | Previous session tab |

---

## Development

Check [`DEVELOPMENT.md`](./DEVELOPMENT.md) for the file map, OpenTUI rules, and verification commands. If you're going to put your hands on the code, use protection: `typecheck` and tests before you bust a commit.

## License

MIT © 2026 Gambitanet. Do whatever you want with the code, but keep it consensual and use protection.

---
---

# OpenCode Jes Extender (Español)

> **«Con buena polla, bien se folla.»**
>
> *With a good dick, you fuck well.* Con la herramienta adecuada, el trabajo sale bien; con esta, sale mejor.

OpenCode Jes Extender es un plugin para **OpenCode TUI V2** que se lo monta por detrás: `package` bien cargado, `mount` profundo y una `extension` que se nota. Te pone navegador de archivos `[+]`, sidebar ancha, Agentes V2 y Skills editables, MCP online, Prompts con IA y Compactar+ para que el contexto no se te corra antes de tiempo.

**Garantía de satisfacción:** si no terminas contento, te devolvemos el `git clone`. Sin preguntas, sin lubricante y sin devolverte el tiempo perdido leyendo esto. El dinero no, que es gratis.

> **Nota de nombre:** el proyecto se llama **OpenCode Jes Extender**; el repositorio y las URLs siguen usando `opencode-extender` para no romper instalaciones ni enlaces.

---

## El tamaño sí importa

Y el que diga lo contrario no ha visto su factura después de pasar de 200k tokens. Aquí lo tenemos grande:

- **Contexto**: Compactar+ actúa en el umbral recomendado de **150.000 tokens**, justo antes de que OpenCode te cobre el doble por pasar de 200k. El modo Automático lee la ventana y el precio de tu modelo y elige Economía, Equilibrado o Máximo rendimiento por sí mismo.
- **Archivos**: el `[+]` se traga **hasta 20 MB por archivo**, con selección múltiple: imágenes, PDF, código, JSON, audio, binarios, lo que le eches.
- **Sidebar**: ancha, configurable y se estira en vivo con `Alt+W` / `Alt+N`. Cuando no cabe todo, `‹ ›` y a seguir.
- **Catálogo**: 175+ agentes de VoltAgent, 500+ de wshobson, 5 fuentes de MCP con +5.000 servidores y 18 prompts. No todo va a ser tamaño: también hay variedad.

---

## Lo que te metes en el cuerpo

### `[+]`: por aquí entra todo

El botón `[+]` vive dentro del propio cuadro de texto del chat y abre un **Navegador de Archivos** en popup. Selecciona uno o varios archivos y mándalos a cualquier modelo (OpenRouter, Arena, Anthropic, OpenAI, Gemini, etc.). Hasta 20 MB por archivo y sin hacerte el remolón: imágenes, PDF, código, JSON, audio, binarios... lo que haga falta.

### Sidebar ancha: el tamaño también cuenta aquí

Sidebar configurable y 100% navegable con teclado (`Alt+S`, `Alt+E`, `Alt+W/N`, `Alt+1..7`), pestañas de sesión horizontales y 7 pestañas en una fila: **Session**, **Agent**, **MCP**, **Skill**, **Files**, **Git** y **Run**. Si no caben, aparecen `‹ ›` para moverte. Clic derecho en cualquier pestaña de OpenCode para un menú estilo Firefox: cerrar pestaña, cerrar las otras, cerrar a izquierda/derecha, cerrar todas, reabrir cerrada, nueva pestaña, renombrar y copiar ID de sesión. Ancha cuando hace falta, recogida cuando toca: como debe ser.

### Agentes y Skills: te lo montas tú

- **Agentes V2**: lista, busca, cambia el activo en un clic, crea nuevos agentes Markdown V2 en `~/.config/opencode/agents/` o `.opencode/agents/`, edita los existentes, crea overrides de integrados, duplica, borra y búscate la vida online: **VoltAgent (175+)** y **wshobson/agents (500+)** desde el buscador o con `/hub-agents`.
- **Skills**: edita cualquier `SKILL.md` en el editor interno, también copias editables de las integradas; crea, duplica o borra skills locales y busca en 5 fuentes: `skills.sh`, **ClawHub**, repos oficiales de **Anthropic/OpenAI/Vercel/Superpowers/Composio**, **GitHub** y **npm**.

### MCP: cinco fuentes y ni un `npx`

**Registro Oficial MCP**, servidores **Oficiales**, **npm**, **GitHub** (`topic:mcp-server`) y **Awesome MCP (+5.000 servidores)**, con autodetección. Sin `npx` de por medio: se mete directo.

### HUD y `Trabajando…`: que se note que estás dentro

Indicador **`Trabajando…`** entre la barra de botones y el cuadro de texto, con `■ Detener` y `ctrl+p commands`. La barra HUD de OpenCode Jes Extender (`ctx`, `$`, `⚡% caché`, `AUTO`) se queda limpia y visible; los medidores originales, el spinner y el `esc interrupt` de abajo se ocultan. Menos ruido, más placer visual.

### Bilingüe: para follar en dos idiomas

Interfaz **Auto / EN / ES** en diálogos, menús, pestañas, avisos y ayudas. Las plantillas de prompts, la compactación y los mensajes automáticos que lee el modelo siguen en inglés, que para eso es el idioma en el que mejor se entiende con los modelos.

### Prompts: pídelo bien y te lo hará

`Alt+P` / `/prompts` abre 18 plantillas profesionales (Git, Calidad, Debug, Seguridad, Rendimiento, SQL, Backend, Frontend, Arquitectura, DevOps, Docs). Tienes `✨ Crear prompt con IA` (`Ctrl+G`) para describir lo que quieres y que el modelo activo te lo escriba, y `🌐 Buscar prompts online` (`Ctrl+O`) para importar de `awesome-chatgpt-prompts`. La comunicación es la base de una buena sesión.

### Compactar+: no te corras antes de tiempo

Cuatro estrategias (**Ahorro máximo**, **Equilibrado**, **Podar salidas pesadas**, **Micro-resumen extremo**) y pre-poda automática de salidas largas antiguas. El **Modo Auto** es configurable: umbral recomendado de **150k tokens** para evitar la tarifa 2x al pasar de 200k, umbral por porcentaje y `small_model` opcional. Si el contexto se pone turgente, Compactar+ lo deja a punto antes de que la factura te la meta doblada.

### Barra HUD: control sin sacar la mano

Sobre el chat tienes contexto, coste (`$`), hit-rate del prompt cache (`⚡% caché`), alerta `⚠ >150k` y accesos rápidos a **Agente**, **Modelo**, **Reasoning**, **Compactar+**, **Plan**, **Prompts** y `⋯`.

### Git y Diffs: mira lo que has tocado

Pestaña Git con rama, archivos modificados/staged/untracked, visor de diff coloreado en popup, commit rápido y creación de **Git Worktrees** con sesión nueva. Para que veas exactamente dónde la has metido antes de hacer el commit.

### Run: mirar también mola

Monitor de **Subagentes**, **Shells en segundo plano** con visor de salida en un clic y **Jobs activos**. Puedes quedarte mirando cómo trabajan otros; no voy a juzgar.

---

## Instalación en 1 comando (o a mano, si te gusta el riesgo)

### Instalar pegando un prompt en OpenCode

Copia este prompt y pégalo tal cual en el chat de OpenCode:

```text
Install http://gambita.net/jesextender
```

El agente abrirá esa URL, leerá las instrucciones oficiales, ejecutará el instalador y te mostrará la salida completa con el arte ASCII final.

El contenido que debe servirse en `http://gambita.net/jesextender` está en [`docs/jesextender.md`](docs/jesextender.md), y el prompt resumido en [`INSTALL_PROMPT.md`](INSTALL_PROMPT.md).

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

### Probar la animación (sin instalar)

```bash
# Ver la animación sin instalar ni tocar nada
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --demo

# Instalación sin animación a pantalla completa (modo sobrio)
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.sh | bash -s -- --no-anim
```

En una terminal interactiva el instalador muestra el sistema (SO, CPU, RAM, disco), comprueba si OpenCode está instalado y anima el progreso. Si la salida no es una terminal interactiva o se define `NO_COLOR=1`, usa la salida compacta. Consulta `install.sh --help` para el resto de opciones (`--dir`, `--branch`, `--no-cli-config`, etc.).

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
      "mode": "auto",
      "strategy": "economy",
      "auto": true,
      "autoTokenThreshold": 150000,
      "autoPercentThreshold": 70,
      "pruneBeforeCompact": true,
      "proactivePrune": true,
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

Abre OpenCode o ejecuta `/reload` en una sesión activa. Si lo haces a mano, el `package` lo pones tú; el `mount` ya lo hace OpenCode.

---

## Navegación completa por teclado y configuración en vivo

| Atajo / Slash | Acción |
| --- | --- |
| `Alt+E` / `/extender-settings` | **⚙ Configuración de Extender** (ancho del panel lateral, idioma EN/ES/Auto, posición `[+]`, barra HUD, coste/caché, archivos ocultos, límite Hub online) |
| `Alt+W` / `Alt+N` | Ensanchar (`+4 cols`) / Estrechar (`-4 cols`) el panel lateral en tiempo real |
| `Alt+1` .. `Alt+7` | Cambiar pestaña sidebar (`Session`, `Agent`, `MCP`, `Skill`, `Files`, `Git`, `Run`) y enfocar teclado |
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

Consulta [`DEVELOPMENT.md`](./DEVELOPMENT.md) para ver el mapa de archivos, las reglas de OpenTUI y los comandos de verificación. Si vas a meterle mano al código, usa protección: `typecheck` y tests antes de correrte con un commit.

## Licencia

MIT © 2026 Gambitanet. Haz lo que quieras con el código, pero con consentimiento y protección.
