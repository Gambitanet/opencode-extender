import type { Plugin } from "@opencode/plugin/tui"
import { BoxRenderable, MouseButton, TextRenderable, type Renderable } from "@opentui/core"
import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"
import type { Store } from "solid-js/store"
import type { ExtenderClient } from "../rpc.js"
import { ActionButton } from "./components.js"
import { openFilePicker } from "./file-picker.js"
import { tr } from "./i18n.js"
import { palette, type UiState } from "./ui.js"
import { currentSessionID, deferAction, sessionRoot } from "./util.js"

const INLINE_BTN_ID = "extender-inline-attach-btn"

function hasLocationDescendant(node: any): boolean {
  if (!node) return false
  if (node.id === "prompt.footer.location") return true
  const kids = typeof node.getChildren === "function" ? node.getChildren() : []
  return kids.some((k: any) => hasLocationDescendant(k))
}

function findFooterMetricsBox(anchor: any): any {
  const row = anchor?.parent
  if (!row || typeof row.getChildren !== "function") return undefined
  const kids = row.getChildren()
  // En prompt.footer: [attach, locationBox, metricsBox (contexto/gasto/caché), commandsText]
  // Elegimos el Box hijo que NO es nuestro anchor ni contiene prompt.footer.location ni es el último texto "ctrl+p commands".
  for (let i = kids.length - 2; i >= 0; i--) {
    const child = kids[i]
    if (!child || child === anchor) continue
    if (hasLocationDescendant(child)) continue
    if (typeof child.getChildren === "function" && child.getChildren().length > 0) {
      return child
    }
  }
  return undefined
}

function findTextarea(root: any, depth = 0): any {
  if (!root || depth > 5) return undefined
  if (typeof root.id === "string" && root.id.startsWith("textarea")) return root
  if (typeof root.insertText === "function" && root.editBuffer) return root
  const children = typeof root.getChildren === "function" ? root.getChildren() : []
  for (const child of children) {
    const found = findTextarea(child, depth + 1)
    if (found) return found
  }
  return undefined
}

/**
 * Monta el botón [+] según la preferencia `prefs.attachButton`:
 * - "inside" (defecto): directamente DENTRO del recuadro donde se introduce texto.
 * - "footer": en la barra inferior `prompt.footer`.
 * - "hidden": oculto (solo Alt+A / barra HUD).
 */
export function PromptAttachButton(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  prefs: Store<UiState>
  sessionID?: string
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const [inlineMounted, setInlineMounted] = createSignal(false)
  let anchorEl: any
  let mountedParent: any
  let mountedBtn: BoxRenderable | undefined
  let patchedTextarea: any
  let prevMarginRight: any
  let footerMetricsBox: any
  let origMetricsWidth: any
  let footerLocationBox: any
  let footerCommandsText: any
  let origCommandsWidth: any

  const mode = () => props.prefs.attachButton ?? "inside"
  const showFooterMetrics = () => Boolean(props.prefs.showFooterMetrics)
  const hideBottomSpinner = () => {
    const sid = props.sessionID || currentSessionID(ctx)
    return Boolean(sid && ctx.data.session.status(sid) === "running" && props.prefs.showWorkingBanner !== false)
  }
  const hideBottomCommands = () => props.prefs.showContextBar !== false

  const syncFooterVisibility = () => {
    if (!anchorEl) return
    const row = anchorEl.parent
    const kids = typeof row?.getChildren === "function" ? row.getChildren() : []
    if (!footerMetricsBox) {
      footerMetricsBox = findFooterMetricsBox(anchorEl)
      if (footerMetricsBox) origMetricsWidth = footerMetricsBox.width
    }
    if (!footerLocationBox) {
      footerLocationBox = kids.find((child: any) => child !== anchorEl && hasLocationDescendant(child))
    }
    if (!footerCommandsText && kids.length > 0) {
      const last = kids[kids.length - 1]
      if (last && last !== anchorEl && last !== footerMetricsBox && last !== footerLocationBox) {
        footerCommandsText = last
        origCommandsWidth = last.width
      }
    }
    // 1. Ocultar el medidor original de OpenCode (tokens / gasto / caché) en prompt.footer
    if (footerMetricsBox) {
      const show = showFooterMetrics()
      try {
        footerMetricsBox.visible = show
        footerMetricsBox.width = show ? (origMetricsWidth ?? "auto") : 0
        footerMetricsBox.requestRender?.()
      } catch {
        // ignorar
      }
    }
    // 2. Ocultar el "ctrl+p commands" original de abajo (ya está en la línea superior del cuadro de texto)
    if (footerCommandsText) {
      const hideCmd = hideBottomCommands()
      try {
        footerCommandsText.visible = !hideCmd
        footerCommandsText.width = hideCmd ? 0 : (origCommandsWidth ?? "auto")
        footerCommandsText.requestRender?.()
      } catch {
        // ignorar
      }
    }
    // 3. Mientras trabaja, ocultar la animación y "esc interrupt" originales de abajo
    if (footerLocationBox) {
      const hideSpinner = hideBottomSpinner()
      try {
        footerLocationBox.visible = !hideSpinner
        footerLocationBox.requestRender?.()
      } catch {
        // ignorar
      }
    }
    try {
      row?.requestRender?.()
    } catch {
      // ignorar
    }
  }

  const openPicker = () => {
    const sid = props.sessionID || currentSessionID(ctx)
    if (!sid) {
      ctx.ui.toast.show({
        message: tr(props.prefs.language, "Open a session to attach files", "Abre o inicia una sesión para adjuntar archivos"),
        variant: "warning",
      })
      return
    }
    openFilePicker(ctx, props.rpc, {
      sessionID: sid,
      initialDir: sessionRoot(ctx, sid) || "~",
      mode: "attach",
      initialShowHidden: Boolean(props.prefs.showHiddenFiles),
      language: props.prefs.language,
    })
  }

  const detachInline = () => {
    if (mountedParent && mountedBtn) {
      try {
        mountedParent.remove(mountedBtn)
      } catch {
        // el nodo padre pudo destruirse antes
      }
    }
    if (patchedTextarea) {
      try {
        patchedTextarea.marginRight = prevMarginRight ?? 0
      } catch {
        // ignorar
      }
    }
    mountedParent = undefined
    mountedBtn = undefined
    patchedTextarea = undefined
    setInlineMounted(false)
  }

  const attachInline = () => {
    if (!anchorEl || mode() !== "inside") return
    let cur: any = anchorEl
    let textarea: any
    for (let i = 0; i < 4 && cur; i++) {
      cur = cur.parent
      if (!cur) break
      textarea = findTextarea(cur, 0)
      if (textarea) break
    }
    const inputBox = textarea?.parent
    if (!textarea || !inputBox || typeof inputBox.add !== "function") return

    const existing = (typeof inputBox.getChildren === "function" ? inputBox.getChildren() : []).find(
      (child: any) => child?.id === INLINE_BTN_ID,
    )
    if (existing) {
      try {
        inputBox.remove(existing)
      } catch {
        // ignorar
      }
    }

    let armed = false
    const btn = new BoxRenderable(ctx.renderer, {
      id: INLINE_BTN_ID,
      position: "absolute",
      top: 1,
      right: 1,
      height: 1,
      paddingLeft: 1,
      paddingRight: 1,
      zIndex: 25,
      backgroundColor: c.bgActive ?? c.bgHigh ?? "#3c3836",
      onMouseDown(event) {
        if (event.button !== MouseButton.LEFT) return
        event.preventDefault()
        event.stopPropagation()
        armed = true
      },
      onMouseUp(event) {
        if (event.button !== MouseButton.LEFT) return
        event.preventDefault()
        event.stopPropagation()
        if (!armed) return
        armed = false
        deferAction(openPicker)
      },
      onMouseOut() {
        armed = false
      },
    })

    const label = new TextRenderable(ctx.renderer, {
      id: `${INLINE_BTN_ID}-label`,
      content: "[+]",
      fg: c.accent,
    })
    btn.add(label)

    prevMarginRight = textarea.marginRight
    try {
      textarea.marginRight = 6
    } catch {
      // ignorar
    }
    inputBox.add(btn)

    mountedParent = inputBox
    mountedBtn = btn
    patchedTextarea = textarea
    setInlineMounted(true)
  }

  onMount(() => {
    const t1 = setTimeout(() => {
      if (mode() === "inside") {
        attachInline()
        if (!mountedBtn) setTimeout(attachInline, 180)
      }
      syncFooterVisibility()
    }, 30)
    const t2 = setTimeout(syncFooterVisibility, 350)
    onCleanup(() => {
      clearTimeout(t1)
      clearTimeout(t2)
      detachInline()
      if (footerMetricsBox) {
        try {
          footerMetricsBox.visible = true
          if (origMetricsWidth !== undefined) footerMetricsBox.width = origMetricsWidth
        } catch {
          // ignorar
        }
      }
      if (footerLocationBox) {
        try {
          footerLocationBox.visible = true
        } catch {
          // ignorar
        }
      }
      if (footerCommandsText) {
        try {
          footerCommandsText.visible = true
          if (origCommandsWidth !== undefined) footerCommandsText.width = origCommandsWidth
        } catch {
          // ignorar
        }
      }
    })
  })

  createEffect(() => {
    const current = mode()
    if (current === "inside") {
      if (!mountedBtn && anchorEl) setTimeout(attachInline, 20)
    } else {
      detachInline()
    }
  })

  createEffect(() => {
    void showFooterMetrics()
    void hideBottomSpinner()
    void hideBottomCommands()
    syncFooterVisibility()
  })

  return (
    <box ref={(el: Renderable) => (anchorEl = el)} flexDirection="row" flexShrink={0}>
      <Show when={mode() === "footer" || (mode() === "inside" && !inlineMounted())}>
        <box paddingRight={1} flexShrink={0}>
          <ActionButton theme={ctx.theme} label="[+]" variant="accent" compact onPress={openPicker} />
        </box>
      </Show>
    </box>
  )
}
