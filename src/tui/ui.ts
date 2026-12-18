export type TabID = "sessions" | "mcp" | "skills" | "files" | "git" | "runtime"

export interface UiState {
  tab: TabID
}

export const UI_STORE_KEY = "extender.ui"

export interface TabMeta {
  id: TabID
  /** Etiqueta compacta para que todas las pestañas quepan siempre en 1 sola fila de la sidebar. */
  short: string
  /** Nombre completo para paleta de comandos y subtítulos. */
  label: string
  placeholder: string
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
  { id: "sessions", short: "Ses", label: "Sesiones", placeholder: "Buscar sesiones o proyectos…" },
  { id: "mcp", short: "MCP", label: "MCP", placeholder: "Buscar MCP (Intro = internet)…" },
  { id: "skills", short: "Skills", label: "Skills", placeholder: "Buscar skill (Intro = internet)…" },
  { id: "files", short: "Files", label: "Archivos", placeholder: "Filtrar archivos…" },
  { id: "git", short: "Git", label: "Git y Diffs", placeholder: "Filtrar cambios git…" },
  { id: "runtime", short: "Run", label: "Shells y Agentes", placeholder: "Filtrar procesos…" },
]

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
