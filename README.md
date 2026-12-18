# opencode-tui-plus

Plugin completo para **OpenCode TUI V2** que transforma la terminal en un entorno moderno, rápido y ahorrador de tokens:

- **Sesiones en pestañas horizontales arriba** + sidebar derecha limpia con márgenes reales y 6 pestañas en una sola fila: **Sesiones**, **MCP**, **Skills**, **Archivos**, **Git** y **Run (Shells / Subagentes)**.
- **Botón `＋` directo en la caja de texto del chat**: abre un popup **Navegador de Archivos** completo para enviar cualquier archivo (imágenes, PDF, código, JSON, audio, binarios, hasta 20 MB, selección múltiple) a cualquier modelo (OpenRouter, Arena, Anthropic, OpenAI, Gemini, etc.).
- **Búsqueda e instalación online de Skills y MCP sin dependencias externas** (sin `npx`):
  - **Skills**: busca en [skills.sh](https://skills.sh) y GitHub y descarga la skill directamente en global o proyecto.
  - **MCP**: busca en el [Registro Oficial MCP](https://registry.modelcontextprotocol.io) y npm (remotos y locales) e instala en caliente + guarda en `opencode.json`.
- **Compactar Plus (ahorro máximo de dinero)**:
  - 4 estrategias recomendadas (**Ahorro máximo**, **Equilibrado**, **Podar salidas pesadas** y **Micro-resumen extremo**).
  - Pre-poda automática de salidas largas de herramientas viejas antes de compactar (~50-70% menos tokens en la compactación).
  - **Modo Auto configurable** (umbral absoluto recomendado **150k tokens** para evitar la tarifa 2x por encima de 200k en muchos modelos, + umbral por % + uso opcional de `small_model`).
- **Barra HUD sobre el chat**: barra de contexto, coste en tiempo real (`$`), hit-rate del prompt cache (`⚡% caché`), alerta `⚠ >150k`, y chips rápidos para **＋ Archivo**, **Agente**, **Modelo**, **Variante/Reasoning**, **Compactar+**, **Plan**, **Prompts** y **⋯**.
- **Pestaña Git y Diffs**: rama actual, archivos modificados/staged/untracked, visor de diff coloreado en popup, commit rápido y creación de Git Worktrees con sesión nueva.
- **Biblioteca de Prompts rápidos**: plantillas reutilizables con buscador, envío en 1 clic, creación y edición en el editor interno.
- **Monitor de Shells y Subagentes (`Run`)**: inspecciona salida de shells en segundo plano, salta a subagentes hijos o detén procesos al instante.

---

## Instalación rápida

### Linux / macOS (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-tui-plus/main/install.sh | bash
```

### Linux / macOS (`wget`)

```bash
wget -qO- https://raw.githubusercontent.com/Gambitanet/opencode-tui-plus/main/install.sh | bash
```

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/Gambitanet/opencode-tui-plus/main/install.ps1 | iex
```

### Actualizar o desinstalar

```bash
# Actualizar
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-tui-plus/main/install.sh | bash -s -- --update

# Desinstalar
curl -fsSL https://raw.githubusercontent.com/Gambitanet/opencode-tui-plus/main/install.sh | bash -s -- --uninstall
```

### Instalación manual (Git)

```bash
git clone https://github.com/Gambitanet/opencode-tui-plus.git ~/.config/opencode/plugins/opencode-tui-plus
```

Añade la entrada en `~/.config/opencode/opencode.json` dentro de `"plugins"`:

```json
{
  "package": "~/.config/opencode/plugins/opencode-tui-plus",
  "options": {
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

Y en `~/.config/opencode/cli.json` (para sesiones en pestañas horizontales arriba + ratón):

```json
{
  "mouse": true,
  "tabs": {
    "layout": "horizontal",
    "mode": "on",
    "scope": "global",
    "indicators": "status"
  },
  "keybinds": {
    "session.tab.next": "ctrl+tab,alt+down",
    "session.tab.previous": "ctrl+shift+tab,alt+up"
  }
}
```

Ejecuta `/reload` en OpenCode o abre una nueva terminal.

---

## Atajos de teclado y comandos

| Atajo / Slash | Acción |
| --- | --- |
| `Alt+1` .. `Alt+6` | Cambiar pestaña de la sidebar (`Ses`, `MCP`, `Skill`, `Arch`, `Git`, `Run`) |
| `Alt+A` / `/attach` | Abrir el popup **Navegador de Archivos (`＋`)** y enviar archivos al chat |
| `Alt+P` / `/prompts` | Abrir la **Biblioteca de Prompts rápidos** |
| `/compact-plus` | Abrir el menú **Compactar+** y configurar el modo Auto |
| `/hub-skills [consulta]` | Buscar e instalar Skills desde internet |
| `/hub-mcp [consulta]` | Buscar e instalar servidores MCP desde internet |
| `/plan-view` | Ver o editar el plan de la sesión actual |
| `Ctrl+X B` | Mostrar / ocultar la sidebar |
| `Ctrl+Tab` / `Alt+↓` | Siguiente pestaña de sesión |
| `Ctrl+Shift+Tab` / `Alt+↑` | Pestaña anterior de sesión |

---

## Por qué Compactar Plus ahorra dinero

1. **Prompt caching estable**: entre compactaciones el prefijo de la conversación no se muta, logrando hit-rates del 85%-99% de `cache_read` (~90% más barato que `input` normal).
2. **Umbral inteligente antes de 200k tokens (150k por defecto)**: muchos modelos/proveedores duplican el precio por token a partir de 200k tokens de contexto. Auto-compactar a 150k evita ese salto de tarifa.
3. **Pre-poda en compactación**: al compactar, se recortan primero las salidas largas de herramientas antiguas (`read`/`shell`/`grep`), reduciendo drásticamente el coste de la propia llamada de compactación.
4. **Compresión densa (~5-10%)** en lugar de arrastrar 50% de historial inflado: reduce el coste de cada turno posterior y duplica el tiempo hasta la siguiente compactación.

---

## Desarrollo

Ver [`DEVELOPMENT.md`](./DEVELOPMENT.md) para arquitectura, convenciones de OpenTUI y comandos de verificación.

## Licencia

MIT © 2026 Gambitanet
