import type { Plugin } from "@opencode/plugin/tui"
import type { CompactionMode } from "../rpc.js"
import { t } from "./i18n.js"

export function errorMessage(error: unknown): string {
  return formatError(error, new Set())
}

function formatError(error: unknown, seen: Set<unknown>): string {
  if (error === null || error === undefined) return ""
  if (typeof error === "string") return error
  if (typeof error === "number" || typeof error === "boolean" || typeof error === "bigint") return String(error)
  if (error instanceof Error) {
    const base = error.message || error.name || "Error"
    const cause = (error as Error & { cause?: unknown }).cause
    if (cause !== undefined && cause !== error) {
      const nested = formatError(cause, seen)
      if (nested && !base.includes(nested)) return base ? `${base}: ${nested}` : nested
    }
    return base
  }
  if (typeof error === "object") {
    if (seen.has(error)) return ""
    seen.add(error)
    const obj = error as Record<string, any>
    const direct = [obj.message, obj.error, obj.reason, obj.data?.message, obj.data?.error]
    for (const candidate of direct) {
      if (typeof candidate === "string" && candidate.trim()) return candidate
    }
    const nested = [obj.cause, obj.data, obj.error, obj.details]
    for (const candidate of nested) {
      if (candidate && typeof candidate === "object") {
        const message = formatError(candidate, seen)
        if (message) return message
      } else if (typeof candidate === "string" && candidate.trim()) {
        return candidate
      }
    }
    if (typeof obj.type === "string" && obj.type.trim()) {
      const data = obj.data
      if (data !== undefined) {
        try {
          const serialized = JSON.stringify(data)
          if (serialized && serialized !== "{}") return `${obj.type}: ${serialized}`
        } catch {
          // ignorar datos no serializables
        }
      }
      return obj.type
    }
    try {
      const serialized = JSON.stringify(error)
      if (serialized && serialized !== "{}") {
        return serialized.length > 500 ? `${serialized.slice(0, 500)}…` : serialized
      }
    } catch {
      // ignorar referencias circulares
    }
    return typeof obj.name === "string" && obj.name.trim() ? obj.name : "Unknown error"
  }
  return String(error)
}

/**
 * Difiere la ejecución de una acción que abre un diálogo/popup un instante tras `mouseUp`,
 * evitando que el propio evento de soltar el clic impacte en el backdrop del modal y lo cierre.
 */
export function deferAction(action: () => void, delayMs = 24): void {
  setTimeout(() => {
    try {
      action()
    } catch {
      // los handlers propios muestran toast
    }
  }, delayMs)
}

/** Abre una sesión en una pestaña si están activas, o navega a ella. */
export function openSession(ctx: Plugin.Context, sessionID: string): void {
  if (ctx.ui.tabs.enabled()) {
    const focused = ctx.ui.tabs.focus(sessionID)
    if (focused) return
  }
  ctx.ui.router.navigate({ type: "session", sessionID })
}

export function sessionRoot(ctx: Plugin.Context, sessionID: string | undefined): string {
  if (sessionID) {
    const session = ctx.data.session.get(sessionID)
    if (session?.location?.directory) return session.location.directory
  }
  if (ctx.location?.directory) return ctx.location.directory
  return ctx.data.location.default()?.directory ?? ""
}

/** Sesión del chat activo: la pestaña activa si hay pestañas, o la ruta actual. */
export function currentSessionID(ctx: Plugin.Context): string | undefined {
  if (ctx.ui.tabs.enabled()) {
    const active = ctx.ui.tabs.list().find((tab) => tab.active)
    if (active?.sessionID) return active.sessionID
  }
  const route = ctx.ui.router.current()
  return route.type === "session" ? route.sessionID : undefined
}

let lastClick: { key: string; at: number } | undefined

/** OpenTUI no trae dblclick: dos pulsaciones izquierdas seguidas sobre la misma clave. */
export function isDoubleClick(key: string, windowMs = 450): boolean {
  const now = Date.now()
  const hit = !!lastClick && lastClick.key === key && now - lastClick.at <= windowMs
  lastClick = hit ? undefined : { key, at: now }
  return hit
}

export function baseName(path: string): string {
  const clean = path.replace(/[/\\]+$/, "")
  const parts = clean.split(/[/\\]/)
  return parts[parts.length - 1] || clean || "/"
}

export function joinPath(root: string, rel: string): string {
  const base = root.replace(/[/\\]+$/, "")
  const child = rel.replace(/^[/\\]+/, "")
  return child ? `${base}/${child}` : base
}

export function shortText(value: string | undefined, fallback: string): string {
  return value && value.trim() ? value.trim() : fallback
}

export function matchesSearch(query: string, ...fields: Array<string | undefined>): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return fields.some((field) => (field ?? "").toLowerCase().includes(needle))
}

export function filterSelectOptions<T extends { title: string; description?: string; category?: string; value: unknown }>(
  query: string,
  options: readonly T[],
  alwaysKeepValues?: ReadonlySet<unknown>,
): readonly T[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return options
  return options.filter(
    (opt) => alwaysKeepValues?.has(opt.value) || matchesSearch(needle, opt.title, opt.description, opt.category),
  )
}

/** Convierte una ruta local absoluta en una URI `file://` válida para `session.prompt({ files })`. */
export function pathToFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/")
  // Windows drive paths: file:///C:/Users/... (no percent-encode the drive colon)
  if (/^[A-Za-z]:\//.test(normalized)) {
    const drive = normalized.slice(0, 2)
    const rest = normalized
      .slice(2)
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/")
    return `file:///${drive}${rest}`
  }
  const withSlash = normalized.startsWith("/") ? normalized : `/${normalized}`
  const encoded = withSlash
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")
  return `file://${encoded}`
}

export function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0"
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1000) return `${Math.round(value / 1000)}k`
  return String(Math.round(value))
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0.00"
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(2)}`
}

export function compactionModeLabel(mode: CompactionMode | string): string {
  switch (mode) {
    case "auto":
      return t("Automatic (by model)", "Automático (según modelo)")
    case "economy":
      return t("Economy", "Economía")
    case "balanced":
      return t("Balanced", "Equilibrado")
    case "performance":
      return t("Max performance", "Máximo rendimiento")
    case "prune":
      return t("Prune only", "Solo poda")
    case "manual":
      return t("Manual (Alt+C)", "Manual (Alt+C)")
    case "custom":
      return t("Custom", "Personalizado")
    default:
      return String(mode)
  }
}

export function fileIcon(name: string, type: "file" | "directory"): string {
  if (type === "directory") return "▸"
  const ext = name.toLowerCase().split(".").pop() ?? ""
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp"].includes(ext)) return "▣"
  if (ext === "pdf") return "▤"
  if (["mp3", "wav", "ogg", "m4a", "flac"].includes(ext)) return "♪"
  if (["mp4", "mkv", "webm", "mov"].includes(ext)) return "▶"
  if (["zip", "tar", "gz", "7z", "rar"].includes(ext)) return "◈"
  if (["ts", "tsx", "js", "jsx", "py", "rs", "go", "kt", "java", "c", "cpp", "sh"].includes(ext)) return "◇"
  if (["json", "yaml", "yml", "toml", "xml", "csv", "env"].includes(ext)) return "≡"
  if (["md", "txt", "log"].includes(ext)) return "¶"
  return "·"
}
