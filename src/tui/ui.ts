import { tr, type UiLanguagePref } from "./i18n.js"

export type TabID = "sessions" | "agents" | "mcp" | "skills" | "files" | "git" | "runtime"

export type SidebarWidthPref = "auto" | number
export type AttachButtonMode = "inside" | "footer" | "hidden"

export interface UiState {
  tab: TabID
  /** "auto" detecta idioma del sistema; "en" o "es" fuerza idioma de la interfaz. */
  language?: UiLanguagePref
  /** "auto" o ancho fijo en columnas (36..90). */
  sidebarWidth?: SidebarWidthPref
  /** Dónde mostrar el botón [+] adjuntar archivos. */
  attachButton?: AttachButtonMode
  /** Mostrar la barra HUD de Extender (contexto, coste, caché y accesos rápidos). */
  showContextBar?: boolean
  /** Mostrar el coste en $ en la barra HUD de Extender. */
  showCost?: boolean
  /** Mostrar el % de prompt cache en la barra HUD de Extender. */
  showCache?: boolean
  /** Mostrar el aviso ⚠ >150k tokens en la barra HUD de Extender. */
  showTokenWarning?: boolean
  /** Mostrar el indicador animado "Trabajando…" en la parte superior del chat. */
  showWorkingBanner?: boolean
  /** Mostrar el medidor original de OpenCode en el pie del prompt (oculto por defecto). */
  showFooterMetrics?: boolean
  /** Mostrar archivos ocultos por defecto en el popup [+]. */
  showHiddenFiles?: boolean
  /** Mostrar siempre la pista de atajos al pie de la sidebar. */
  showKeyboardHints?: boolean
  /** Pestaña inicial al abrir ("last" recuerda la última usada). */
  defaultTab?: "last" | TabID
  /** Resultados por búsqueda en el Hub online (15, 25 o 40). */
  hubLimit?: number
}

export const DEFAULT_UI_STATE: Required<UiState> = {
  tab: "sessions",
  language: "auto",
  sidebarWidth: "auto",
  attachButton: "inside",
  showContextBar: true,
  showCost: true,
  showCache: true,
  showTokenWarning: true,
  showWorkingBanner: true,
  showFooterMetrics: false,
  showHiddenFiles: false,
  showKeyboardHints: false,
  defaultTab: "last",
  hubLimit: 25,
}

export const UI_STORE_KEY = "extender.ui"

export interface TabMeta {
  id: TabID
  /** Etiqueta compacta para la barra de pestañas en inglés. */
  shortEn: string
  /** Etiqueta compacta para la barra de pestañas en español. */
  shortEs: string
  labelEn: string
  labelEs: string
  placeholderEn: string
  placeholderEs: string
}

export interface SidebarNav {
  active: () => boolean
  index: () => number
  setIndex: (idx: number) => void
  setCount: (count: number) => void
  registerActivate: (fn: (idx: number) => void) => void
  registerBack: (fn: () => void) => void
}

export const UI_TABS: TabMeta[] = [
  {
    id: "sessions",
    shortEn: "Session",
    shortEs: "Sesión",
    labelEn: "Sessions",
    labelEs: "Sesiones",
    placeholderEn: "Search sessions or projects…",
    placeholderEs: "Buscar sesiones o proyectos…",
  },
  {
    id: "agents",
    shortEn: "Agent",
    shortEs: "Agent",
    labelEn: "Agents",
    labelEs: "Agentes",
    placeholderEn: "Search agents (Enter = web)…",
    placeholderEs: "Buscar agentes (Intro = internet)…",
  },
  {
    id: "mcp",
    shortEn: "MCP",
    shortEs: "MCP",
    labelEn: "MCP",
    labelEs: "MCP",
    placeholderEn: "Search MCP (Enter = web)…",
    placeholderEs: "Buscar MCP (Intro = internet)…",
  },
  {
    id: "skills",
    shortEn: "Skill",
    shortEs: "Skill",
    labelEn: "Skills",
    labelEs: "Skills",
    placeholderEn: "Search skills (Enter = web)…",
    placeholderEs: "Buscar skill (Intro = internet)…",
  },
  {
    id: "files",
    shortEn: "Files",
    shortEs: "Files",
    labelEn: "Files",
    labelEs: "Archivos",
    placeholderEn: "Filter files…",
    placeholderEs: "Filtrar archivos…",
  },
  {
    id: "git",
    shortEn: "Git",
    shortEs: "Git",
    labelEn: "Git & Diffs",
    labelEs: "Git y Diffs",
    placeholderEn: "Filter git changes…",
    placeholderEs: "Filtrar cambios git…",
  },
  {
    id: "runtime",
    shortEn: "Run",
    shortEs: "Run",
    labelEn: "Shells & Agents",
    labelEs: "Shells y Agentes",
    placeholderEn: "Filter processes…",
    placeholderEs: "Filtrar procesos…",
  },
]

export function tabShort(tab: TabMeta, lang?: UiLanguagePref): string {
  return tr(lang, tab.shortEn, tab.shortEs)
}

export function tabLabel(tab: TabMeta, lang?: UiLanguagePref): string {
  return tr(lang, tab.labelEn, tab.labelEs)
}

export function tabPlaceholder(tab: TabMeta, lang?: UiLanguagePref): string {
  return tr(lang, tab.placeholderEn, tab.placeholderEs)
}

export interface TabWindowLayout {
  visible: TabMeta[]
  start: number
  end: number
  overflow: boolean
  hasLeft: boolean
  hasRight: boolean
}

const TAB_GAP = 1
const TAB_ARROW_WIDTH = 1

export function tabCellWidth(tab: TabMeta, active: boolean, lang?: UiLanguagePref): number {
  return tabShort(tab, lang).length + (active ? 2 : 0)
}

/**
 * Calcula qué pestañas caben en el ancho disponible de la sidebar.
 * Si no caben todas, devuelve una ventana contigua que siempre incluye la pestaña activa
 * y reserva 2 columnas para las flechas ‹ › de navegación horizontal.
 */
export function resolveTabWindow(
  tabs: TabMeta[],
  availableCols: number,
  activeId: string,
  lang?: UiLanguagePref,
): TabWindowLayout {
  const n = tabs.length
  if (n === 0) return { visible: [], start: 0, end: 0, overflow: false, hasLeft: false, hasRight: false }
  const widths = tabs.map((tab) => tabCellWidth(tab, tab.id === activeId, lang))
  const total = widths.reduce((acc, width) => acc + width, 0) + TAB_GAP * (n - 1)
  const cols = Math.max(1, Math.floor(availableCols))
  if (total <= cols) {
    return { visible: tabs.slice(), start: 0, end: n, overflow: false, hasLeft: false, hasRight: false }
  }
  const tabBudget = Math.max(1, cols - TAB_ARROW_WIDTH * 2)
  const found = tabs.findIndex((tab) => tab.id === activeId)
  const activeIndex = found >= 0 ? found : 0
  let start = activeIndex
  let end = activeIndex + 1
  let used = widths[activeIndex]
  while (start > 0 || end < n) {
    let added = false
    if (start > 0) {
      const nextWidth = widths[start - 1] + TAB_GAP
      if (used + nextWidth <= tabBudget) {
        start -= 1
        used += nextWidth
        added = true
      }
    }
    if (end < n) {
      const nextWidth = widths[end] + TAB_GAP
      if (used + nextWidth <= tabBudget) {
        end += 1
        used += nextWidth
        added = true
      }
    }
    if (!added) break
  }
  return {
    visible: tabs.slice(start, end),
    start,
    end,
    overflow: true,
    hasLeft: start > 0,
    hasRight: end < n,
  }
}

/** Calcula el ancho efectivo de la sidebar en columnas según el tamaño de terminal y la preferencia. */
export function resolveSidebarWidth(termCols: number, pref: SidebarWidthPref | undefined, fallbackOption?: unknown): number {
  const maxSafe = Math.max(38, Math.floor(termCols * 0.55))
  const effective = pref !== undefined ? pref : typeof fallbackOption === "number" ? fallbackOption : "auto"
  if (typeof effective === "number" && Number.isFinite(effective)) {
    return Math.min(maxSafe, Math.max(36, Math.round(effective)))
  }
  if (termCols >= 165) return 60
  if (termCols >= 145) return 56
  if (termCols >= 125) return 52
  if (termCols >= 108) return 46
  return 42
}

/** Extrae tokens semánticos del tema activo de OpenCode con fallbacks seguros. */
export function palette(theme: any) {
  return {
    text: theme?.text?.base ?? "#eeeeee",
    muted: theme?.text?.muted ?? "#999999",
    faint: theme?.text?.faint ?? theme?.text?.muted ?? "#777777",
    accent: theme?.text?.action?.primary?.base ?? theme?.text?.feedback?.info?.base ?? theme?.text?.base ?? "#8ec07c",
    success: theme?.text?.feedback?.success?.base ?? theme?.diff?.added ?? "#98971a",
    warning: theme?.text?.feedback?.warning?.base ?? "#d79921",
    error: theme?.text?.feedback?.error?.base ?? theme?.diff?.removed ?? "#cc241d",
    info: theme?.text?.feedback?.info?.base ?? theme?.text?.action?.primary?.base ?? "#458588",
    bgBase: theme?.background?.base,
    bgRaised: theme?.background?.raised?.base ?? theme?.background?.raised?.high,
    bgHigh: theme?.background?.raised?.high ?? theme?.background?.raised?.base,
    bgActive: theme?.background?.action?.primary?.hovered ?? theme?.background?.selection ?? theme?.background?.raised?.max,
    bgPressed: theme?.background?.raised?.max ?? theme?.background?.action?.primary?.hovered,
    border: theme?.border?.base ?? theme?.text?.muted ?? "#666666",
    diffAdd: theme?.diff?.added ?? theme?.text?.feedback?.success?.base ?? "#98971a",
    diffDel: theme?.diff?.removed ?? theme?.text?.feedback?.error?.base ?? "#cc241d",
  }
}
