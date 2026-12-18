# Guía rápida de desarrollo (`opencode-tui-plus`)

Documento compacto pensado para continuar iterando rápido (incluyendo con modelos económicos) sin releer todo el proyecto.

## Mapa de archivos

- `src/rpc.ts`: **contrato RPC único** (`TuiPlusRpc` + `tuiPlusClient`). Toda comunicación TUI ↔ servidor pasa por aquí.
- `src/server/`:
  - `index.ts`: registra `TuiPlusRpc` y los hooks `compaction` + `experimental.model.resolve`.
  - `fs.ts`: operaciones de proyecto (`listDir`, `readTextFile`, `writeTextFile`, CRUD), explorador libre (`browseDir`), planes y skills.
  - `hub.ts`: búsqueda online sin `npx` (`skills.sh`, GitHub, Registro Oficial MCP, npm) e instalación directa con `fetch` + `node:fs`.
  - `compaction.ts`: estrategias (`economy`, `balanced`, `prune`, `micro`), `pruneCompactionMessages` y lectura de `small_model`.
  - `prompts.ts`: CRUD persistente en `~/.config/opencode/tui-plus-prompts.json`.
  - `git.ts`: `gitStatus`, `gitDiff`, `gitCommit`, `gitWorktree` con `execFile`.
- `src/tui/`:
  - `index.tsx`: entrada TUI, keymaps, slots (`sidebar.content`, `session.composer.top`, `prompt.footer`) y listener `session.idle` para auto-compactación.
  - `components.tsx`: **`ActionButton`**, `Divider`, `EmptyState`.
  - `ui.ts`: lista de pestañas (`UI_TABS`) y `palette(theme)` con fallbacks seguros.
  - `util.ts`: `deferAction`, `openSession`, `pathToFileUri`, `formatTokens/Bytes/Cost`, `fileIcon`.
  - `sidebar.tsx`: cabecera, buscador, barra de 6 pestañas en 1 fila y conmutador de vistas.
  - `context-bar.tsx`: barra HUD encima del composer (contexto, `$`, `% caché`, agente, modelo, reasoning, `Compactar+`, `Plan`, `Prompts`, `⋯`).
  - `prompt-attach.tsx`: botón `＋` en `prompt.footer`.
  - `file-picker.tsx`: popup navegador de archivos (adjuntar hasta 20 MB vía `file://` URI o elegir carpeta de proyecto).
  - `hub-dialog.tsx`: popups de búsqueda e instalación online de Skills y MCP.
  - `compaction.tsx`: menú de estrategias de Compactar+ y configuración del modo Auto.
  - `prompts.tsx`: popup biblioteca de prompts rápidos.
  - `editor-dialog.tsx` y `diff-dialog.tsx`: popups internos de edición y diff coloreado.
  - `sessions.tsx`, `mcp.tsx`, `skills.tsx`, `files.tsx`, `git.tsx`, `runtime.tsx`: las 6 pestañas de la sidebar.

## Reglas críticas que NO debes romper

1. **Nunca abras un diálogo en `onMouseDown`**: usa siempre `<ActionButton>` o `onMouseUp` + `deferAction(...)`. Abrir un modal en `onMouseDown` hace que el `mouseUp` del propio clic caiga en el backdrop y cierre el diálogo al instante.
2. **Respuestas RPC siempre JSON puro**: pasa objetos por `jsonSafe(...)` o evita valores `undefined`, o OpenCode lanzará `Expected JSON value`.
3. **Sin dependencias externas en runtime**: todo el servidor usa solo módulos estándar `node:*` y `fetch` nativo. No dependas de `npx` en PATH.
4. **Sidebar en ~38 columnas**: mantén las etiquetas `short` de `UI_TABS` compactas para que quepan en 1 sola fila y respeta `paddingLeft/Right={1}` y `gap={1}`.
5. **No instalar como symlink en `opencode.json`**: OpenCode usa `inotify_add_watch` sobre la carpeta del plugin y los symlinks fallan con `Not a directory`.

## Verificación

```bash
# Typecheck servidor + TUI (con bunx o npx)
bunx tsc -p tsconfig.json --noEmit
bunx tsc -p tsconfig.tui.json --noEmit

# Sintaxis del instalador
bash -n install.sh
```

Para probar visualmente y con clics SGR reales sin tocar tu sesión activa, lanza `opencode --standalone` dentro de `tmux` (150×42) y envía clics SGR (`\x1b[<0;col;rowM` + pausa 180ms + `\x1b[<0;col;rowm`) con `tmux send-keys -H`.
