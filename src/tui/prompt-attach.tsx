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

  const mode = () => props.prefs.attachButton ?? "inside"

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
    }, 30)
    onCleanup(() => {
      clearTimeout(t1)
      detachInline()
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
