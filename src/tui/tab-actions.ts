import type { Plugin } from "@opencode/plugin/tui"
import { tr, type UiLanguagePref } from "./i18n.js"
import { popClosedTab, selectTabsToClose, type CloseTabsMode } from "./tabs.js"
import { openSession } from "./util.js"

/** Cierra una lista de pestañas y avisa cuando se cierran varias a la vez. */
export function closeTabs(ctx: Plugin.Context, ids: readonly string[], lang?: UiLanguagePref): void {
  if (!ctx.ui.tabs.enabled()) return
  let closed = 0
  for (const id of ids) {
    if (ctx.ui.tabs.close(id)) closed++
  }
  if (closed > 1) {
    ctx.ui.toast.show({
      message: tr(lang, `${closed} tabs closed`, `${closed} pestañas cerradas`),
      variant: "info",
      duration: 1600,
    })
  }
}

/** Cierra pestañas alrededor de `targetID` siguiendo los modos estilo Firefox. */
export function closeTabsByMode(
  ctx: Plugin.Context,
  targetID: string,
  mode: CloseTabsMode,
  lang?: UiLanguagePref,
): void {
  if (!ctx.ui.tabs.enabled()) return
  closeTabs(ctx, selectTabsToClose(ctx.ui.tabs.list(), targetID, mode), lang)
}

/** Reabre la última pestaña cerrada que siga teniendo sesión viva. */
export function reopenClosedTab(ctx: Plugin.Context, lang?: UiLanguagePref): void {
  const sessions = ctx.data.session.list() ?? []
  let last = popClosedTab()
  while (last) {
    const exists = sessions.some((session: any) => String(session.id) === last!.sessionID)
    if (exists) {
      openSession(ctx, last.sessionID)
      return
    }
    last = popClosedTab()
  }
  ctx.ui.toast.show({
    message: tr(lang, "No recently closed tabs to reopen", "No hay pestañas cerradas recientes que reabrir"),
    variant: "info",
  })
}
