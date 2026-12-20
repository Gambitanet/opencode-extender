import { createSignal } from "solid-js"

export interface SessionTabLike {
  sessionID: string
  title?: string
}

export interface ClosedTab {
  sessionID: string
  title?: string
}

export type CloseTabsMode = "others" | "left" | "right" | "all"

/** Devuelve los IDs de pestaña que deben cerrarse según la posición de `targetID`. */
export function selectTabsToClose(
  tabs: readonly SessionTabLike[],
  targetID: string,
  mode: CloseTabsMode,
): string[] {
  if (mode === "all") return tabs.map((tab) => tab.sessionID)
  const index = tabs.findIndex((tab) => tab.sessionID === targetID)
  if (index < 0) return []
  if (mode === "others") {
    return tabs.filter((tab) => tab.sessionID !== targetID).map((tab) => tab.sessionID)
  }
  if (mode === "left") {
    return tabs.slice(0, index).map((tab) => tab.sessionID)
  }
  return tabs.slice(index + 1).map((tab) => tab.sessionID)
}

const MAX_CLOSED_TABS = 25
const [closedTabs, setClosedTabs] = createSignal<ClosedTab[]>([])
let knownTabs = new Map<string, string>()

/** Registra el estado actual de pestañas y apila las que hayan desaparecido. */
export function trackOpenTabs(tabs: readonly SessionTabLike[]): void {
  const current = new Map<string, string>()
  for (const tab of tabs) current.set(tab.sessionID, tab.title ?? "")
  const removed: ClosedTab[] = []
  for (const [sessionID, title] of knownTabs) {
    if (!current.has(sessionID)) removed.push({ sessionID, title: title || undefined })
  }
  knownTabs = current
  if (removed.length === 0) return
  setClosedTabs((list) => [...list, ...removed].slice(-MAX_CLOSED_TABS))
}

export function closedTabList(): ClosedTab[] {
  return closedTabs()
}

export function closedTabCount(): number {
  return closedTabs().length
}

export function pushClosedTab(tab: ClosedTab): void {
  if (!tab.sessionID) return
  setClosedTabs((list) => [...list.filter((item) => item.sessionID !== tab.sessionID), tab].slice(-MAX_CLOSED_TABS))
}

export function popClosedTab(): ClosedTab | undefined {
  const list = closedTabs()
  const last = list[list.length - 1]
  if (!last) return undefined
  setClosedTabs(list.slice(0, -1))
  return last
}

/** Quita una pestaña del historial (por ejemplo, al eliminar su sesión). */
export function removeClosedTab(sessionID: string): void {
  setClosedTabs((list) => list.filter((tab) => tab.sessionID !== sessionID))
}

/** Solo para tests: limpia el historial y las pestañas conocidas. */
export function resetClosedTabHistory(): void {
  knownTabs = new Map()
  setClosedTabs([])
}
