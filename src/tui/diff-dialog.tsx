import type { Plugin } from "@opencode/plugin/tui"
import { useTerminalDimensions } from "@opentui/solid"
import { For } from "solid-js"
import { ActionButton } from "./components.js"
import { t } from "./i18n.js"
import { palette } from "./ui.js"

/** Popup visor de Diff coloreado (verde +, rojo -, azul @@) para la pestaña Git. */
export function openDiffViewer(ctx: Plugin.Context, title: string, patch: string): void {
  const c = palette(ctx.theme)
  const lines = (patch.trim() ? patch : t("(No text differences)", "(Sin diferencias de texto)")).split(/\r?\n/).slice(0, 1200)

  function DiffDialog() {
    const dimensions = useTerminalDimensions()
    const height = () => Math.max(12, Math.min(30, dimensions().height - 10))

    ctx.keymap.layer(() => ({
      mode: "global",
      priority: 60,
      commands: [
        {
          id: "extender.diff.close",
          title: t("Close diff viewer", "Cerrar visor diff"),
          group: "Extender",
          bind: "escape,q",
          run: () => ctx.ui.dialog.clear(),
        },
      ],
    }))

    const colorFor = (line: string) => {
      if (line.startsWith("+++") || line.startsWith("---")) return c.muted
      if (line.startsWith("+")) return c.diffAdd
      if (line.startsWith("-")) return c.diffDel
      if (line.startsWith("@@")) return c.info
      if (line.startsWith("diff ")) return c.accent
      return c.text
    }

    return (
      <box flexDirection="column" width="100%" height={height()} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} gap={1}>
        <box
          flexGrow={1}
          minHeight={0}
          border
          borderStyle="rounded"
          borderColor={c.border}
          title={` Diff · ${title} `}
          paddingLeft={1}
          paddingRight={1}
        >
          <scrollbox flexGrow={1} minHeight={0} width="100%" scrollY>
            <box flexDirection="column" width="100%">
              <For each={lines}>
                {(line) => (
                  <text fg={colorFor(line)} wrapMode="none" truncate>
                    {line || " "}
                  </text>
                )}
              </For>
            </box>
          </scrollbox>
        </box>
        <box flexDirection="row" justifyContent="space-between" height={1} flexShrink={0}>
          <text fg={c.muted} wrapMode="none">
            {t(`${lines.length} lines · Esc / q close`, `${lines.length} líneas · Esc / q cerrar`)}
          </text>
          <ActionButton theme={ctx.theme} label={t("Close", "Cerrar")} onPress={() => ctx.ui.dialog.clear()} />
        </box>
      </box>
    )
  }

  ctx.ui.dialog.show(() => <DiffDialog />)
  ctx.ui.dialog.set({ size: "xlarge", centered: true })
}
