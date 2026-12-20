import type { Plugin } from "@opencode/plugin/tui"
import type { TextareaRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, onMount } from "solid-js"
import { ActionButton } from "./components.js"
import { t } from "./i18n.js"
import { palette } from "./ui.js"
import { errorMessage } from "./util.js"

export interface EditorOptions {
  title: string
  initial: string
  hint?: string
  onSave: (content: string) => Promise<void | string | false>
}

/** Popup con editor de texto interno. Ctrl+S guarda, Esc cierra. */
export function openEditor(ctx: Plugin.Context, options: EditorOptions): void {
  const c = palette(ctx.theme)

  function Editor() {
    const dimensions = useTerminalDimensions()
    const [status, setStatus] = createSignal("")
    const [busy, setBusy] = createSignal(false)
    let area: TextareaRenderable | undefined

    const height = () => Math.max(12, Math.min(30, dimensions().height - 10))

    const save = async () => {
      if (!area || busy()) return
      setBusy(true)
      setStatus(t("Saving…", "Guardando…"))
      try {
        const result = await options.onSave(area.plainText)
        if (result === false) {
          setStatus(t("Not saved", "No guardado"))
        } else {
          setStatus(typeof result === "string" ? result : t("Saved ✓", "Guardado ✓"))
        }
      } catch (error) {
        setStatus(`Error: ${errorMessage(error)}`)
      } finally {
        setBusy(false)
      }
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      priority: 60,
      commands: [
        {
          id: "extender.editor.save",
          title: t("Save editor", "Guardar editor"),
          group: "Extender",
          bind: "ctrl+s",
          run: () => {
            void save()
          },
        },
        {
          id: "extender.editor.close",
          title: t("Close editor", "Cerrar editor"),
          group: "Extender",
          bind: "escape",
          run: () => ctx.ui.dialog.clear(),
        },
      ],
    }))

    onMount(() => {
      setTimeout(() => {
        try {
          area?.focus()
        } catch {
          // el renderer aún no tiene foco
        }
      }, 40)
    })

    return (
      <box flexDirection="column" width="100%" height={height()} minHeight={12} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} gap={1}>
        <box
          flexGrow={1}
          minHeight={0}
          border
          borderStyle="rounded"
          borderColor={c.border}
          title={` ${options.title} `}
          paddingLeft={1}
          paddingRight={1}
        >
          <textarea
            ref={area}
            initialValue={options.initial}
            focused
            flexGrow={1}
            minHeight={0}
            width="100%"
            backgroundColor={c.bgRaised}
            textColor={c.text}
            focusedBackgroundColor={c.bgRaised}
            focusedTextColor={c.text}
            placeholder={t("Type here…", "Escribe aquí…")}
          />
        </box>
        <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0} gap={1}>
          <text fg={c.muted} wrapMode="none" truncate flexGrow={1} minWidth={0}>
            {status() || options.hint || t("Ctrl+S save · Esc close", "Ctrl+S guardar · Esc cerrar")}
          </text>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <ActionButton
              theme={ctx.theme}
              label={busy() ? t("Saving…", "Guardando…") : t("Save", "Guardar")}
              variant="primary"
              disabled={busy()}
              onPress={() => void save()}
            />
            <ActionButton theme={ctx.theme} label={t("Close", "Cerrar")} onPress={() => ctx.ui.dialog.clear()} />
          </box>
        </box>
      </box>
    )
  }

  ctx.ui.dialog.show(() => <Editor />)
  ctx.ui.dialog.set({ size: "xlarge", centered: true })
}
