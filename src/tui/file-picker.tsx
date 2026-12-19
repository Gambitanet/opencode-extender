import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton, type InputRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { For, Show, createMemo, createSignal, onMount } from "solid-js"
import type { BrowseEntry, ExtenderClient } from "../rpc.js"
import { MAX_ATTACH_BYTES, buildAttachmentPromptText, isAttachSizeAllowed } from "../shared.js"
import { ActionButton, Divider } from "./components.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette } from "./ui.js"
import { baseName, errorMessage, fileIcon, formatBytes, isDoubleClick, pathToFileUri } from "./util.js"

export interface FilePickerOptions {
  sessionID?: string
  initialDir: string
  /** Si se pasa `onPickDir`, el navegador actúa como selector de carpeta (p. ej. para Nuevo Proyecto). */
  mode?: "attach" | "directory"
  onPickDir?: (directory: string) => void
  initialShowHidden?: boolean
  language?: UiLanguagePref
}

/**
 * Popup Navegador de Archivos completo para el botón [+] de la caja de texto del chat.
 * Permite explorar cualquier carpeta del PC, seleccionar 1 o varios archivos (imágenes, PDF,
 * código, audio, binarios, hasta 20 MB cada uno) y enviarlos al modelo activo en el chat.
 */
export function openFilePicker(ctx: Plugin.Context, rpc: ExtenderClient, options: FilePickerOptions): void {
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(options.language, en, es)
  const isDirMode = options.mode === "directory"

  function FilePickerDialog() {
    const dimensions = useTerminalDimensions()
    const [dir, setDir] = createSignal(options.initialDir || "~")
    const [parent, setParent] = createSignal<string | null>(null)
    const [home, setHome] = createSignal("")
    const [entries, setEntries] = createSignal<BrowseEntry[]>([])
    const [showHidden, setShowHidden] = createSignal(Boolean(options.initialShowHidden))
    const [filter, setFilter] = createSignal("")
    const [message, setMessage] = createSignal("")
    const [cursor, setCursor] = createSignal(0)
    const [selected, setSelected] = createSignal<BrowseEntry[]>([])
    const [loading, setLoading] = createSignal(false)
    const [sending, setSending] = createSignal(false)
    const [failure, setFailure] = createSignal<string>()
    let filterInput: InputRenderable | undefined
    let messageInput: InputRenderable | undefined

    const height = () => Math.max(16, Math.min(30, dimensions().height - 10))

    const applyResult = (res: Awaited<ReturnType<ExtenderClient["browseDir"]>>) => {
      setDir(res.directory)
      setParent(res.parent)
      setHome(res.home)
      setEntries(res.entries)
      setCursor(0)
      setFilter("")
      setFailure(undefined)
    }

    const load = async (targetDir: string, hidden = showHidden()) => {
      setLoading(true)
      setFailure(undefined)
      try {
        const res = await rpc.browseDir({ directory: targetDir, showHidden: hidden })
        applyResult(res)
      } catch (error) {
        setFailure(errorMessage(error))
      } finally {
        setLoading(false)
      }
    }

    /** Prueba nombres localizados (p. ej. Downloads / Descargas) hasta encontrar una carpeta válida. */
    const loadFirstAvailable = async (paths: string[]) => {
      let lastError: unknown
      for (const path of paths) {
        try {
          const res = await rpc.browseDir({ directory: path, showHidden: showHidden() })
          applyResult(res)
          return
        } catch (error) {
          lastError = error
        }
      }
      setFailure(errorMessage(lastError) || L("Folder not found", "Carpeta no encontrada"))
    }

    onMount(() => {
      void load(options.initialDir || "~", Boolean(options.initialShowHidden))
    })

    const filtered = createMemo(() => {
      const needle = filter().trim().toLowerCase()
      return entries().filter((entry) => {
        if (isDirMode && entry.type !== "directory") return false
        if (!needle) return true
        return entry.name.toLowerCase().includes(needle)
      })
    })

    const isSelected = (path: string) => selected().some((item) => item.path === path)

    const toggleSelect = (entry: BrowseEntry) => {
      if (isDirMode) return
      if (entry.type === "file" && !isAttachSizeAllowed(entry.size)) {
        ctx.ui.toast.show({
          title: L("File too large", "Archivo demasiado grande"),
          message: L(
            `${entry.name} exceeds the 20 MB limit (${formatBytes(entry.size)})`,
            `${entry.name} supera el límite de 20 MB (${formatBytes(entry.size)})`,
          ),
          variant: "warning",
        })
        return
      }
      setSelected((current) =>
        current.some((item) => item.path === entry.path)
          ? current.filter((item) => item.path !== entry.path)
          : [...current, entry],
      )
    }

    const totalSize = createMemo(() => selected().reduce((sum, item) => sum + (item.size || 0), 0))

    const sendFiles = async () => {
      if (isDirMode) {
        const chosen = dir()
        ctx.ui.dialog.clear()
        options.onPickDir?.(chosen)
        return
      }
      const sid = options.sessionID
      if (!sid) {
        ctx.ui.toast.show({
          message: L("Open a session before attaching files", "Abre una sesión antes de adjuntar archivos"),
          variant: "warning",
        })
        return
      }
      let list = selected()
      if (list.length === 0) {
        const current = filtered()[cursor()]
        if (current && current.type === "file") {
          if (!isAttachSizeAllowed(current.size)) {
            ctx.ui.toast.show({
              message: L("The file exceeds the 20 MB limit", "El archivo supera los 20 MB permitidos"),
              variant: "warning",
            })
            return
          }
          list = [current]
        }
      }
      if (list.length === 0) {
        ctx.ui.toast.show({
          message: L("Select at least one file to send", "Selecciona al menos un archivo para enviar"),
          variant: "info",
        })
        return
      }

      setSending(true)
      try {
        const userText = message().trim()
        // El mensaje automático va en inglés (lo lee el modelo); el texto del usuario se respeta tal cual.
        const promptText = userText || buildAttachmentPromptText(list.map((file) => file.name))
        const files = list.map((file) => {
          const uri = pathToFileUri(file.path)
          return {
            uri,
            name: file.name,
            source: { type: "uri" as const, uri },
          }
        })
        await ctx.client.session.prompt({
          sessionID: sid,
          text: promptText,
          files,
        })
        ctx.ui.dialog.clear()
        ctx.ui.toast.show({
          title: L("Attachment sent", "Adjunto enviado"),
          message: list.length === 1 ? list[0].name : L(`${list.length} files (${formatBytes(totalSize())})`, `${list.length} archivos (${formatBytes(totalSize())})`),
          variant: "success",
        })
      } catch (error) {
        ctx.ui.toast.show({
          title: L("Failed to send files", "Error al enviar archivo"),
          message: errorMessage(error),
          variant: "error",
        })
      } finally {
        setSending(false)
      }
    }

    const activateRow = (entry: BrowseEntry | undefined) => {
      if (!entry) return
      if (entry.type === "directory") {
        void load(entry.path)
        return
      }
      toggleSelect(entry)
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      priority: 65,
      commands: [
        {
          id: "extender.picker.close",
          title: L("Close file browser", "Cerrar navegador de archivos"),
          group: "Extender",
          bind: "escape",
          run: () => ctx.ui.dialog.clear(),
        },
        {
          id: "extender.picker.up",
          title: L("Move selection up", "Subir selección"),
          group: "Extender",
          bind: "up",
          run: () => setCursor((i) => Math.max(0, i - 1)),
        },
        {
          id: "extender.picker.down",
          title: L("Move selection down", "Bajar selección"),
          group: "Extender",
          bind: "down",
          run: () => setCursor((i) => Math.min(Math.max(0, filtered().length - 1), i + 1)),
        },
        {
          id: "extender.picker.enter",
          title: L("Open folder or toggle file", "Abrir carpeta o marcar archivo"),
          group: "Extender",
          bind: "return",
          run: () => {
            const focused = ctx.renderer.currentFocusedRenderable
            if (focused === messageInput) {
              void sendFiles()
              return
            }
            activateRow(filtered()[cursor()])
          },
        },
        {
          id: "extender.picker.tab",
          title: L("Switch focus (list / filter / message)", "Cambiar foco (lista / filtro / mensaje)"),
          group: "Extender",
          bind: "tab",
          run: () => {
            const focused = ctx.renderer.currentFocusedRenderable
            if (focused === filterInput) {
              if (!isDirMode && messageInput) messageInput.focus()
              else filterInput?.blur()
            } else if (focused === messageInput) {
              messageInput?.blur()
            } else {
              filterInput?.focus()
            }
          },
        },
        {
          id: "extender.picker.hidden",
          title: L("Toggle hidden files", "Mostrar u ocultar archivos ocultos"),
          group: "Extender",
          bind: "ctrl+h",
          run: () => {
            const next = !showHidden()
            setShowHidden(next)
            void load(dir(), next)
          },
        },
        {
          id: "extender.picker.parent",
          title: L("Go to parent folder", "Subir a carpeta padre"),
          group: "Extender",
          bind: "ctrl+u",
          run: () => {
            const p = parent()
            if (p) void load(p)
          },
        },
        {
          id: "extender.picker.send",
          title: L("Send selected files", "Enviar archivos seleccionados"),
          group: "Extender",
          bind: "ctrl+enter,ctrl+s",
          run: () => void sendFiles(),
        },
      ],
    }))

    const jumpHome = (sub?: string) => {
      const base = home() || "~"
      void load(sub ? `${base}/${sub}` : base)
    }

    const jumpDownloads = () => {
      const base = home() || "~"
      void loadFirstAvailable([`${base}/Downloads`, `${base}/Descargas`])
    }

    const jumpDesktop = () => {
      const base = home() || "~"
      void loadFirstAvailable([`${base}/Desktop`, `${base}/Escritorio`])
    }

    return (
      <box flexDirection="column" width="100%" height={height()} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} gap={1}>
        <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0} gap={1}>
          <text fg={c.accent} wrapMode="none" truncate flexGrow={1} minWidth={0}>
            <b>{isDirMode ? L("📁 Select project folder", "📁 Seleccionar carpeta de proyecto") : L("[+] Attach file(s) to chat", "[+] Adjuntar archivo(s) al chat")}</b>
            <span style={{ fg: c.muted }}>{` · ${ctx.ui.format.path(dir())}`}</span>
          </text>
          <ActionButton
            theme={ctx.theme}
            label={showHidden() ? L("● Hidden", "● Ocultos") : L("○ Hidden", "○ Ocultos")}
            onPress={() => {
              const next = !showHidden()
              setShowHidden(next)
              void load(dir(), next)
            }}
          />
        </box>

        <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
          <ActionButton theme={ctx.theme} label={L("↑ Up", "↑ Subir")} disabled={!parent()} onPress={() => parent() && void load(parent()!)} />
          <Show when={options.initialDir}>
            <ActionButton theme={ctx.theme} label={L("Project", "Proyecto")} onPress={() => void load(options.initialDir)} />
          </Show>
          <ActionButton theme={ctx.theme} label="~ Home" onPress={() => jumpHome()} />
          <ActionButton theme={ctx.theme} label={L("Downloads", "Descargas")} onPress={jumpDownloads} />
          <ActionButton theme={ctx.theme} label={L("Desktop", "Escritorio")} onPress={jumpDesktop} />
          <ActionButton theme={ctx.theme} label="/tmp" onPress={() => void load("/tmp")} />
        </box>

        <box
          flexDirection="row"
          height={1}
          flexShrink={0}
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={c.bgHigh}
          onMouseUp={(event) => {
            if (event.button !== MouseButton.LEFT) return
            event.preventDefault()
            event.stopPropagation()
            filterInput?.focus()
          }}
        >
          <text fg={c.muted} wrapMode="none" flexShrink={0}>
            {"⌕ "}
          </text>
          <input
            ref={(el: InputRenderable) => (filterInput = el)}
            value={filter()}
            onInput={(v: string) => {
              setFilter(v)
              setCursor(0)
            }}
            placeholder={L("Filter files or folders in this directory…", "Filtrar archivos o carpetas en este directorio…")}
            flexGrow={1}
            minWidth={0}
          />
        </box>

        <box
          flexGrow={1}
          minHeight={4}
          border
          borderStyle="rounded"
          borderColor={c.border}
          paddingLeft={1}
          paddingRight={1}
        >
          <Show when={loading()}>
            <text fg={c.muted}>{L("Loading folder…", "Cargando carpeta…")}</text>
          </Show>
          <Show when={!loading() && failure()}>
            <text fg={c.error} wrapMode="word">
              {failure()}
            </text>
          </Show>
          <Show when={!loading() && !failure()}>
            <scrollbox flexGrow={1} minHeight={0} width="100%" scrollY>
              <box flexDirection="column" width="100%">
                <Show when={filtered().length === 0}>
                  <text fg={c.muted}>{L("Empty folder or no matches.", "Carpeta vacía o sin coincidencias.")}</text>
                </Show>
                <For each={filtered()}>
                  {(entry, idx) => {
                    const checked = () => isSelected(entry.path)
                    const active = () => cursor() === idx()
                    const tooLarge = entry.type === "file" && !isAttachSizeAllowed(entry.size)
                    return (
                      <box
                        flexDirection="row"
                        height={1}
                        paddingLeft={1}
                        paddingRight={1}
                        backgroundColor={active() ? c.bgActive : checked() ? c.bgHigh : undefined}
                        onMouseDown={(event) => {
                          if (event.button !== MouseButton.LEFT) return
                          event.preventDefault()
                          event.stopPropagation()
                          setCursor(idx())
                        }}
                        onMouseUp={(event) => {
                          if (event.button !== MouseButton.LEFT) return
                          event.preventDefault()
                          event.stopPropagation()
                          if (entry.type === "directory") {
                            if (isDoubleClick(`pick-dir:${entry.path}`)) {
                              void load(entry.path)
                            } else {
                              void load(entry.path)
                            }
                            return
                          }
                          toggleSelect(entry)
                        }}
                      >
                        <Show when={!isDirMode}>
                          <text fg={checked() ? c.success : c.muted} wrapMode="none" flexShrink={0}>
                            {entry.type === "directory" ? "    " : checked() ? "[✓] " : "[ ] "}
                          </text>
                        </Show>
                        <text fg={entry.type === "directory" ? c.accent : c.muted} wrapMode="none" flexShrink={0}>
                          {`${fileIcon(entry.name, entry.type)} `}
                        </text>
                        <text
                          fg={tooLarge ? c.error : entry.type === "directory" ? c.text : c.text}
                          wrapMode="none"
                          truncate
                          flexGrow={1}
                          minWidth={0}
                        >
                          {entry.name}
                          {entry.type === "directory" ? "/" : ""}
                        </text>
                        <Show when={entry.type === "file"}>
                          <text fg={tooLarge ? c.error : c.muted} wrapMode="none" flexShrink={0}>
                            {`  ${formatBytes(entry.size)}`}
                          </text>
                        </Show>
                      </box>
                    )
                  }}
                </For>
              </box>
            </scrollbox>
          </Show>
        </box>

        <Show when={!isDirMode}>
          <box flexDirection="column" gap={1} flexShrink={0}>
            <Show when={selected().length > 0}>
              <box flexDirection="row" justifyContent="space-between" height={1} gap={1}>
                <text fg={c.success} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                  {L(
                    `Selected (${selected().length} · ${formatBytes(totalSize())}): ${selected().map((f) => baseName(f.path)).join(", ")}`,
                    `Seleccionados (${selected().length} · ${formatBytes(totalSize())}): ${selected().map((f) => baseName(f.path)).join(", ")}`,
                  )}
                </text>
                <ActionButton theme={ctx.theme} label={L("Clear", "Limpiar")} onPress={() => setSelected([])} />
              </box>
            </Show>
            <box
              flexDirection="row"
              height={1}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={c.bgHigh}
              onMouseUp={(event) => {
                if (event.button !== MouseButton.LEFT) return
                event.preventDefault()
                event.stopPropagation()
                messageInput?.focus()
              }}
            >
              <text fg={c.muted} wrapMode="none" flexShrink={0}>
                {"💬 "}
              </text>
              <input
                ref={(el: InputRenderable) => (messageInput = el)}
                value={message()}
                onInput={(v: string) => setMessage(v)}
                placeholder={L(
                  "Optional message to send with the file(s) (e.g. Summarize this PDF / Review this image)…",
                  "Mensaje opcional para enviar con el archivo (ej. Resume este PDF / Revisa esta imagen)…",
                )}
                flexGrow={1}
                minWidth={0}
              />
            </box>
          </box>
        </Show>

        <Divider theme={ctx.theme} />

        <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0} gap={1}>
          <text fg={c.muted} wrapMode="none" truncate flexGrow={1} minWidth={0}>
            {isDirMode
              ? L(
                  "↑↓ move · Enter open · Ctrl+U up · Confirm picks current path",
                  "↑↓ mover · ↵ entrar · Ctrl+U subir · Confirmar elige la ruta actual",
                )
              : L(
                  "↑↓ move · Enter toggle/open · Tab filter/msg · Ctrl+U up · Ctrl+H hidden · Ctrl+S send · Esc",
                  "↑↓ mover · ↵ marcar/entrar · Tab filtro/msg · Ctrl+U subir · Ctrl+H ocultos · Ctrl+S enviar · Esc",
                )}
          </text>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <ActionButton
              theme={ctx.theme}
              label={
                isDirMode
                  ? L("Use this folder", "Usar esta carpeta")
                  : sending()
                    ? L("Sending…", "Enviando…")
                    : selected().length > 0
                      ? L(`Send (${selected().length})`, `Enviar (${selected().length})`)
                      : L("Send file", "Enviar archivo")
              }
              variant="primary"
              disabled={sending()}
              onPress={() => void sendFiles()}
            />
            <ActionButton theme={ctx.theme} label={L("Close", "Cerrar")} onPress={() => ctx.ui.dialog.clear()} />
          </box>
        </box>
      </box>
    )
  }

  ctx.ui.dialog.show(() => <FilePickerDialog />)
  ctx.ui.dialog.set({ size: "xlarge", centered: true })
}
