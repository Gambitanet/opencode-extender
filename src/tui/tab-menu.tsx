import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton, Renderable } from "@opentui/core"
import { Show, createEffect, createSignal, onCleanup } from "solid-js"
import type { Store } from "solid-js/store"
import { createNewSession } from "./actions.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { tr } from "./i18n.js"
import { closeTabs, closeTabsByMode, reopenClosedTab } from "./tab-actions.js"
import { closedTabCount, trackOpenTabs, type SessionTabLike } from "./tabs.js"
import type { UiState } from "./ui.js"
import { currentSessionID, errorMessage, sessionRoot, shortText } from "./util.js"

interface TabMenuState {
  title: string
  x: number
  y: number
  items: MenuEntry[]
}

function isTitleShimmer(node: any): boolean {
  return String(node?.id ?? "").startsWith("title_shimmer")
}

/** Las cajas de pestaña nativas (vertical y horizontal) contienen un nodo title_shimmer. */
function subtreeHasTitleShimmer(node: any, depth = 0): boolean {
  if (!node || depth > 6) return false
  if (isTitleShimmer(node)) return true
  const children: any[] = typeof node.getChildren === "function" ? node.getChildren() : []
  for (const child of children) {
    if (subtreeHasTitleShimmer(child, depth + 1)) return true
  }
  return false
}

function isTabBox(node: any): boolean {
  return typeof node?._mouseListeners?.down === "function" && subtreeHasTitleShimmer(node)
}

/**
 * Host global (slot `app`) del menú contextual de las pestañas nativas de OpenCode.
 * Instala un wrapper en `renderer.processSingleMouseEvent` para interceptar el clic
 * derecho sobre una pestaña, mostrar el menú estilo Firefox y evitar el menú nativo `Zj`.
 */
export function TabMenuHost(props: { context: Plugin.Context; prefs: Store<UiState> }) {
  const ctx = props.context
  const L = (en: string, es: string) => tr(props.prefs.language, en, es)
  const [menu, setMenu] = createSignal<TabMenuState>()

  // Historial global de pestañas cerradas: funciona aunque la sidebar propia no esté montada.
  createEffect(() => {
    if (!ctx.ui.tabs.enabled()) return
    trackOpenTabs(ctx.ui.tabs.list())
  })

  const resolveTabAt = (
    x: number,
    y: number,
  ): { tab: SessionTabLike; index: number; tabs: readonly SessionTabLike[] } | undefined => {
    if (!ctx.ui.tabs.enabled()) return undefined
    const renderer = ctx.renderer as any
    if (!renderer || typeof renderer.hitTest !== "function") return undefined
    let hitID: number
    try {
      hitID = renderer.hitTest(x, y)
    } catch {
      return undefined
    }
    const hit = Renderable.renderablesByNumber.get(hitID)
    if (!hit) return undefined
    let node: any = hit
    let tabBox: any
    for (let depth = 0; node && depth < 14; depth++, node = node.parent) {
      if (isTabBox(node)) {
        tabBox = node
        break
      }
    }
    if (!tabBox?.parent) return undefined
    const siblings: any[] = typeof tabBox.parent.getChildren === "function" ? tabBox.parent.getChildren() : []
    const tabBoxes = siblings.filter(isTabBox)
    const index = tabBoxes.indexOf(tabBox)
    if (index < 0) return undefined
    const tabs: readonly SessionTabLike[] = ctx.ui.tabs.list()
    // Si hay transición/animación y no cuadra el orden, dejamos actuar al comportamiento nativo.
    if (tabs.length === 0 || tabBoxes.length !== tabs.length) return undefined
    const tab = tabs[index]
    if (!tab) return undefined
    return { tab, index, tabs }
  }

  const renameTab = async (sessionID: string, currentTitle: string) => {
    const nextTitle = await ctx.ui.dialog.prompt({
      title: L("Rename tab", "Renombrar pestaña"),
      value: currentTitle,
      placeholder: L("Title", "Título"),
    })
    if (!nextTitle || !nextTitle.trim() || nextTitle.trim() === currentTitle.trim()) return
    try {
      await ctx.client.session.update({ sessionID, title: nextTitle.trim() })
      ctx.data.session.invalidate(sessionID)
      await ctx.data.session.sync(sessionID).catch(() => undefined)
    } catch (error) {
      ctx.ui.toast.show({
        title: L("Rename", "Renombrar"),
        message: errorMessage(error),
        variant: "error",
      })
    }
  }

  const copySessionID = (sessionID: string) => {
    const renderer = ctx.renderer as any
    let copied = false
    try {
      if (typeof renderer?.copyToClipboardOSC52 === "function") copied = Boolean(renderer.copyToClipboardOSC52(sessionID))
    } catch {
      copied = false
    }
    ctx.ui.toast.show({
      message: copied
        ? L("Session ID copied to clipboard", "ID de sesión copiado al portapapeles")
        : L("Could not copy the session ID from this terminal", "No se pudo copiar el ID de sesión desde este terminal"),
      variant: copied ? "info" : "warning",
      duration: 1800,
    })
  }

  const newTab = () => {
    void createNewSession(ctx, sessionRoot(ctx, currentSessionID(ctx)), props.prefs.language)
  }

  const tabMenuItems = (tab: SessionTabLike, index: number, tabs: readonly SessionTabLike[]): MenuEntry[] => {
    const id = tab.sessionID
    const currentTitle = shortText(
      ((ctx.data.session.get(id) as any)?.title ?? tab.title) as string | undefined,
      "",
    )
    const total = tabs.length
    return [
      {
        label: L("Close tab", "Cerrar pestaña"),
        run: () => closeTabs(ctx, [id], props.prefs.language),
      },
      {
        label: L("Close other tabs", "Cerrar las otras pestañas"),
        disabled: total <= 1,
        run: () => closeTabsByMode(ctx, id, "others", props.prefs.language),
      },
      {
        label: L("Close tabs to the left", "Cerrar pestañas a la izquierda"),
        disabled: index <= 0,
        run: () => closeTabsByMode(ctx, id, "left", props.prefs.language),
      },
      {
        label: L("Close tabs to the right", "Cerrar pestañas a la derecha"),
        disabled: index >= total - 1,
        run: () => closeTabsByMode(ctx, id, "right", props.prefs.language),
      },
      {
        label: L("Close all tabs", "Cerrar todas las pestañas"),
        disabled: total === 0,
        run: () => closeTabsByMode(ctx, id, "all", props.prefs.language),
      },
      {
        label: L("Reopen closed tab", "Reabrir pestaña cerrada"),
        disabled: closedTabCount() === 0,
        run: () => reopenClosedTab(ctx, props.prefs.language),
      },
      {
        label: L("New tab", "Nueva pestaña"),
        run: newTab,
      },
      {
        label: L("Rename tab…", "Renombrar pestaña…"),
        run: () => void renameTab(id, currentTitle || tab.title || ""),
      },
      {
        label: L("Copy session ID", "Copiar ID de sesión"),
        run: () => copySessionID(id),
      },
    ]
  }

  const openTabMenu = (mouseEvent: any): boolean => {
    if (mouseEvent?.type !== "down" || mouseEvent.button !== MouseButton.RIGHT) return false
    const found = resolveTabAt(mouseEvent.x, mouseEvent.y)
    if (!found) return false
    const title = shortText(found.tab.title, L("Untitled session", "Sesión sin título"))
    setMenu({
      title,
      x: mouseEvent.x,
      y: mouseEvent.y,
      items: tabMenuItems(found.tab, found.index, found.tabs),
    })
    return true
  }

  const renderer = ctx.renderer as any
  let uninstallMouseHook: (() => void) | undefined
  if (renderer && typeof renderer.processSingleMouseEvent === "function") {
    const original = renderer.processSingleMouseEvent
    const hadOwn = Object.prototype.hasOwnProperty.call(renderer, "processSingleMouseEvent")
    let awaitingRightUp = false
    const patched = (mouseEvent: any) => {
      try {
        if (openTabMenu(mouseEvent)) {
          awaitingRightUp = true
          try {
            mouseEvent.preventDefault?.()
            mouseEvent.stopPropagation?.()
          } catch {
            // evento de solo lectura: no importa, ya devolvemos true
          }
          return true
        }
        if (awaitingRightUp) {
          if (mouseEvent?.type === "up" && mouseEvent.button === MouseButton.RIGHT) {
            awaitingRightUp = false
            return true
          }
          if (mouseEvent?.type !== "move" && mouseEvent?.type !== "drag") awaitingRightUp = false
        }
      } catch {
        // nunca romper el ratón de la app
      }
      return original.call(renderer, mouseEvent)
    }
    renderer.processSingleMouseEvent = patched
    uninstallMouseHook = () => {
      if (renderer.processSingleMouseEvent !== patched) return
      if (hadOwn) renderer.processSingleMouseEvent = original
      else delete renderer.processSingleMouseEvent
    }
  }
  onCleanup(() => uninstallMouseHook?.())

  return (
    <Show when={menu()}>
      {(value) => (
        <ContextMenu
          context={ctx}
          title={value().title}
          x={value().x}
          y={value().y}
          items={value().items}
          onClose={() => setMenu(undefined)}
        />
      )}
    </Show>
  )
}
