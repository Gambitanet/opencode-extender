import { MouseButton } from "@opentui/core"
import { createSignal } from "solid-js"
import { palette } from "./ui.js"
import { deferAction } from "./util.js"

export interface ActionButtonProps {
  theme: any
  label: string
  onPress: () => void
  variant?: "default" | "primary" | "ghost" | "danger" | "accent"
  compact?: boolean
  disabled?: boolean
}

/**
 * Botón TUI seguro para diálogos y overlays:
 * - `onMouseDown` solo arma el clic y absorbe el evento (sin abrir todavía el modal).
 * - `onMouseUp` dispara la acción diferida (`deferAction`), evitando que el evento de soltar
 *   el ratón cierre el diálogo recién abierto.
 */
export function ActionButton(props: ActionButtonProps) {
  const [pressed, setPressed] = createSignal(false)
  const colors = () => palette(props.theme)

  const bg = () => {
    const c = colors()
    if (props.disabled) return c.bgRaised
    if (pressed()) return c.bgPressed
    if (props.variant === "primary") return c.bgActive
    if (props.variant === "ghost") return undefined
    return c.bgHigh
  }

  const fg = () => {
    const c = colors()
    if (props.disabled) return c.muted
    if (props.variant === "danger") return c.error
    if (props.variant === "accent") return c.accent
    return c.text
  }

  const pad = () => (props.compact ? 1 : 1)

  return (
    <box
      paddingLeft={pad()}
      paddingRight={pad()}
      height={1}
      flexShrink={0}
      backgroundColor={bg()}
      onMouseDown={(event) => {
        if (props.disabled || event.button !== MouseButton.LEFT) return
        event.preventDefault()
        event.stopPropagation()
        setPressed(true)
      }}
      onMouseUp={(event) => {
        if (event.button !== MouseButton.LEFT) return
        const fire = pressed() && !props.disabled
        setPressed(false)
        event.preventDefault()
        event.stopPropagation()
        if (fire) deferAction(props.onPress)
      }}
    >
      <text fg={fg()} wrapMode="none">
        {props.label}
      </text>
    </box>
  )
}

/** Separador horizontal sutil que respeta los márgenes del contenedor. */
export function Divider(props: { theme: any; marginTop?: number; marginBottom?: number }) {
  const c = () => palette(props.theme)
  return (
    <box
      width="100%"
      height={1}
      flexShrink={0}
      marginTop={props.marginTop ?? 0}
      marginBottom={props.marginBottom ?? 0}
      overflow="hidden"
    >
      <text fg={c().border} wrapMode="none">
        {"─".repeat(160)}
      </text>
    </box>
  )
}

/** Estado vacío con margen y color atenuado. */
export function EmptyState(props: { theme: any; message: string }) {
  const c = () => palette(props.theme)
  return (
    <box paddingLeft={1} paddingRight={1} paddingTop={1} paddingBottom={1}>
      <text fg={c().muted} wrapMode="word">
        {props.message}
      </text>
    </box>
  )
}
