import type { Plugin } from "@opencode/plugin/tui"
import { BoxRenderable, MouseButton } from "@opentui/core"
import { Portal, useTerminalDimensions } from "@opentui/solid"
import { For, createSignal, onCleanup } from "solid-js"
import { t } from "./i18n.js"
import { palette } from "./ui.js"
import { deferAction } from "./util.js"

export interface MenuEntry {
  label: string
  danger?: boolean
  disabled?: boolean
  run: () => void
}

/** Menú flotante anclado al puntero; se abre con clic derecho y dispara en mouseUp diferido. */
export function ContextMenu(props: {
  context: Plugin.Context
  title: string
  x: number
  y: number
  items: MenuEntry[]
  onClose: () => void
}) {
  const c = palette(props.context.theme)
  const dimensions = useTerminalDimensions()
  const [index, setIndex] = createSignal(Math.max(0, props.items.findIndex((item) => !item.disabled)))
  const [armedIndex, setArmedIndex] = createSignal<number | undefined>(undefined)

  const width = () =>
    Math.min(Math.max(props.title.length + 2, ...props.items.map((item) => item.label.length)) + 6, Math.max(20, dimensions().width - 2))
  const height = () => props.items.length + 2
  const left = () => Math.max(1, Math.min(props.x, dimensions().width - width() - 1))
  const top = () => Math.max(1, Math.min(props.y, dimensions().height - height() - 1))

  const run = (entry: MenuEntry | undefined) => {
    if (!entry || entry.disabled) return
    props.onClose()
    deferAction(entry.run, 24)
  }

  const moveIndex = (delta: number) => {
    const total = props.items.length
    if (total === 0) return
    let next = index()
    for (let step = 0; step < total; step++) {
      next = (next + delta + total) % total
      if (!props.items[next]?.disabled) {
        setIndex(next)
        return
      }
    }
  }

  onCleanup(props.context.keymap.mode.push("menu"))
  props.context.keymap.layer(() => ({
    mode: "menu",
    commands: [
      { bind: "escape,ctrl+c", title: t("Close menu", "Cerrar menú"), group: "Extender", run: props.onClose },
      {
        bind: "up,k",
        title: t("Previous action", "Acción anterior"),
        group: "Extender",
        run: () => moveIndex(-1),
      },
      {
        bind: "down,j",
        title: t("Next action", "Acción siguiente"),
        group: "Extender",
        run: () => moveIndex(1),
      },
      { bind: "return", title: t("Run action", "Ejecutar acción"), group: "Extender", run: () => run(props.items[index()]) },
    ],
  }))

  return (
    <Portal
      ref={(container) => {
        if (!(container instanceof BoxRenderable)) return
        container.position = "absolute"
        container.left = 0
        container.top = 0
        container.zIndex = 2600
      }}
    >
      <box
        position="absolute"
        left={0}
        top={0}
        width={dimensions().width}
        height={dimensions().height}
        zIndex={2600}
        onMouseDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onMouseUp={(event) => {
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }}
      >
        <box
          position="absolute"
          left={left()}
          top={top()}
          width={width()}
          height={height()}
          zIndex={2601}
          flexDirection="column"
          border
          borderStyle="rounded"
          borderColor={c.border}
          backgroundColor={c.bgHigh}
          title={` ${props.title} `}
        >
          <For each={props.items}>
            {(entry, i) => (
              <box
                flexDirection="row"
                height={1}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={i() === index() && !entry.disabled ? c.bgActive : undefined}
                onMouseOver={() => {
                  if (!entry.disabled) setIndex(i())
                }}
                onMouseDown={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (event.button === MouseButton.LEFT && !entry.disabled) setArmedIndex(i())
                }}
                onMouseUp={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  const armed = armedIndex()
                  setArmedIndex(undefined)
                  if (event.button === MouseButton.LEFT && armed === i() && !entry.disabled) run(entry)
                  if (event.button === MouseButton.RIGHT) props.onClose()
                }}
              >
                <text fg={entry.disabled ? c.muted : entry.danger ? c.error : c.text} wrapMode="none" truncate>
                  {entry.label}
                </text>
              </box>
            )}
          </For>
        </box>
      </box>
    </Portal>
  )
}
