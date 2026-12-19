# Guía rápida de desarrollo (`opencode-extender`)

Documento compacto diseñado para iterar rápido (incluso con modelos económicos) sin releer toda la base de código.

## Mapa de archivos

- `src/rpc.ts`: **contrato RPC único** (`ExtenderRpc` + `extenderClient`). Toda comunicación TUI ↔ servidor pasa por aquí.
- `src/shared.ts`: constantes y helpers puros compartidos servidor/TUI (límite de adjuntos de 20 MB, prompt de adjuntos en inglés, `slugify`, frontmatter YAML de skills y `splitAbsolutePath` POSIX/Windows).
- `src/server/`:
  - `index.ts`: registra `ExtenderRpc` (plugin id `extender`) y los hooks `compaction` + `experimental.model.resolve`.
  - `fs.ts`: operaciones de proyecto (`listDir`, `readTextFile`, `writeTextFile`, CRUD), explorador global (`browseDir`), planes y skills.
  - `hub.ts`: búsqueda multi-fuente sin `npx` con caché en memoria (Skills: `skills.sh`, `clawhub`, repos oficiales, `github`, `npm`; MCP: `mcpregistry`, `official`, `npm`, `github`, `awesome-mcp` +5k) e instalación/autodetección (`hubInstallSkill`, `hubResolveMcp`, `hubInstallMcp`, `hubRemoveMcp`).
  - `compaction.ts`: estrategias (`economy`, `balanced`, `prune`, `micro`), `pruneCompactionMessages` y lectura de `small_model`.
  - `prompts.ts`: 18 plantillas integradas, CRUD persistente en `~/.config/opencode/extender-prompts.json` (con lectura de migración desde `tui-plus-prompts.json`) y búsqueda online en `awesome-chatgpt-prompts`.
  - `git.ts`: `gitStatus`, `gitDiff`, `gitCommit`, `gitWorktree` con `execFile`.
- `src/tui/`:
  - `index.tsx`: entrada TUI (`extender.tui`), keymaps (`Alt+E`, `Alt+W/N`, `Alt+1..7`, `Alt+S`, `Alt+F`, `Alt+A`, `Alt+P`, `Alt+C`), slots y auto-compactación.
  - `actions.ts`: helpers compartidos (`getTerminalColumns`, `openNativeSettings`, `openModelPicker`, `createNewSession`, `refreshLocationSkills/Mcp`).
  - `i18n.ts`: detección automática del idioma de la interfaz (`Auto` / `EN` / `ES`), helpers `tr(pref, en, es)` y `t(en, es)` (idioma activo para diálogos sin props). Los prompts y mensajes al modelo siempre van en inglés.
  - `settings.tsx`: panel interactivo **⚙ Extender Settings** (ancho de sidebar, idioma, botón `[+]`, HUD, coste/caché, ocultos, límite Hub).
  - `components.tsx`: **`ActionButton`**, `Divider`, `EmptyState`.
  - `ui.ts`: pestañas (`UI_TABS`: `Session`/`Sesión`, `Agent`, `MCP`, `Skill`, `Files`, `Git`, `Run`), `tabShort`/`tabLabel`, `resolveTabWindow` (ventana horizontal con flechas `‹ ›` si no caben), `SidebarNav` y `palette(theme)`.
  - `util.ts`: `deferAction`, `openSession`, `pathToFileUri`, `formatTokens/Bytes/Cost`, `fileIcon`.
  - `sidebar.tsx`: ancho dinámico de la sidebar (`resolveSidebarWidth`, configurable con `options.sidebarWidth`), buscador (`onSubmit` → búsqueda online en `Agent`/`Skill`/`MCP`), barra de 7 pestañas con ventana deslizante y flechas `‹ ›` cuando no caben en pantalla, y capa completa de navegación por teclado (`Alt+S`).
  - `prompt-attach.tsx`: monta el botón `[+]` directamente dentro del contenedor del `textarea` del chat (`position: "absolute"`, `top: 1`, `right: 1`, `zIndex: 25`), con limpieza en `onCleanup` y fallback en `prompt.footer`.
  - `context-bar.tsx`: barra HUD encima del composer (contexto, `$`, `% caché`, agente, modelo, reasoning, `Compactar+`, `Plan`, `Prompts`, `⋯`).
  - `file-picker.tsx`: popup navegador de archivos (adjuntar hasta 20 MB vía `file://` URI, teclado completo + selección múltiple).
  - `hub-dialog.tsx`: popups multi-fuente para Skills y MCP (con autodetección `hubResolveMcp` para repos de GitHub/Awesome).
  - `prompts.tsx`: popup de Prompts (18 plantillas, búsqueda local, `✨ Crear con IA` en sesión efímera, `🌐 Buscar online`).
  - `compaction.tsx`, `plan.tsx`, `editor-dialog.tsx`, `diff-dialog.tsx`, `context-menu.tsx`.
  - `sessions.tsx`, `agents.tsx`, `mcp.tsx`, `skills.tsx`, `files.tsx`, `git.tsx`, `runtime.tsx`: las 7 pestañas de la sidebar con soporte `nav?: SidebarNav` y textos bilingües `L(...)`.

## Reglas críticas

1. **Nunca abras un diálogo en `onMouseDown`**: usa `<ActionButton>` o `onMouseUp` + `deferAction(...)`. Si abres en `onMouseDown`, el `onMouseUp` cae en el backdrop y cierra el diálogo al instante.
2. **Respuestas RPC siempre JSON puro**: pasa objetos por `jsonSafe(...)` para evitar `undefined`.
3. **Sin dependencias externas en runtime**: el servidor solo usa módulos `node:*` y `fetch` nativo.
4. **No registrar la carpeta del plugin como symlink en `opencode.json`**: `inotify_add_watch` de OpenCode falla con `Not a directory` sobre symlinks.

## Verificación

```bash
bun run typecheck
bun test
bash -n install.sh
```
