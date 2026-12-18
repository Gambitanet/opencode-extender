import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { CompactionConfig, CompactionStrategy } from "../rpc.js"
import { configDir, jsonSafe } from "./fs.js"

export const COMPACTION_STORAGE_KEY = "extender.compaction"

export const DEFAULT_COMPACTION: CompactionConfig = {
  strategy: "economy",
  auto: true,
  autoTokenThreshold: 150_000,
  autoPercentThreshold: 70,
  pruneBeforeCompact: true,
  useSmallModel: true,
  keepRecentTurns: 4,
}

const VALID_STRATEGIES: readonly CompactionStrategy[] = ["economy", "balanced", "prune", "micro"]

export function normalizeCompaction(raw: unknown): CompactionConfig {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>
  const strategy = VALID_STRATEGIES.includes(input.strategy) ? (input.strategy as CompactionStrategy) : DEFAULT_COMPACTION.strategy
  const clamp = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === "number" && Number.isFinite(val) ? Math.min(max, Math.max(min, Math.round(val))) : fallback

  return jsonSafe({
    strategy,
    auto: typeof input.auto === "boolean" ? input.auto : DEFAULT_COMPACTION.auto,
    autoTokenThreshold: clamp(input.autoTokenThreshold, DEFAULT_COMPACTION.autoTokenThreshold, 0, 1_000_000),
    autoPercentThreshold: clamp(input.autoPercentThreshold, DEFAULT_COMPACTION.autoPercentThreshold, 25, 95),
    pruneBeforeCompact: typeof input.pruneBeforeCompact === "boolean" ? input.pruneBeforeCompact : DEFAULT_COMPACTION.pruneBeforeCompact,
    useSmallModel: typeof input.useSmallModel === "boolean" ? input.useSmallModel : DEFAULT_COMPACTION.useSmallModel,
    keepRecentTurns: clamp(input.keepRecentTurns, DEFAULT_COMPACTION.keepRecentTurns, 1, 12),
  })
}

/**
 * Instrucción de sistema para que la compactación sea densa, fiel y lo más barata posible
 * (reduce el contexto a ~5-12% para maximizar el hit-rate del prompt cache en los siguientes turnos).
 */
export function compactionPromptFor(strategy: CompactionStrategy, keepRecentTurns: number): string {
  if (strategy === "micro") {
    return `[Compactar Plus · Micro-resumen máximo ahorro]
Comprime la conversación al MÍNIMO absoluto de tokens (objetivo < 600 palabras) usando viñetas telegráficas exactas:
1. Objetivo y requisitos activos del usuario.
2. Decisiones cerradas y restricciones confirmadas.
3. Archivos creados/modificados (rutas exactas y qué cambió).
4. Errores ya resueltos (evitar repetirlos).
5. Estado actual exacto y siguiente paso inmediato.
Prohibido repetir bloques largos de código, logs o salidas de herramientas.`
  }

  if (strategy === "prune") {
    return `[Compactar Plus · Poda de salidas pesadas]
Conserva la continuidad detallada de la conversación, decisiones técnicas y contexto del usuario, pero elimina por completo volcados largos de archivos, logs, listados extensos y salidas repetidas de herramientas que ya fueron procesadas. Mantén todas las rutas de archivo, símbolos, comandos exactos que funcionaron y pendientes abiertos.`
  }

  if (strategy === "balanced") {
    return `[Compactar Plus · Equilibrado]
Resume el historial antiguo de forma estructurada (Objetivo, Decisiones, Archivos con rutas exactas, Estado verificado y Pendientes) y conserva con alto nivel de detalle el contexto, resultados y decisiones de los últimos ${keepRecentTurns} turnos para continuar sin fricción. No copies logs ni archivos enteros.`
  }

  // "economy" (recomendado por defecto)
  return `[Compactar Plus · Ahorro máximo (recomendado)]
Genera un resumen estructurado y ultra-denso (~5-10% del contexto original) optimizado para retomar el trabajo sin re-leer archivos innecesariamente y maximizar el prompt cache en los turnos siguientes:
- **Objetivo**: qué pide el usuario y criterios de aceptación.
- **Decisiones y preferencias**: elecciones explícitas del usuario.
- **Estado del código**: rutas exactas de archivos leídos/editados y cambios aplicados.
- **Verificaciones y errores**: comandos ejecutados, qué pasó y fallos descartados.
- **Pendiente inmediato**: próximo paso exacto.
Omite saludos, explicaciones redundantes, volcados largos de archivos y salidas crudas de herramientas.`
}

/**
 * Recorta salidas gigantes de herramientas en mensajes antiguos ANTES de enviar la petición
 * de compactación al modelo, ahorrando hasta 50-70% de tokens en la propia llamada de compactación.
 */
export function pruneCompactionMessages(messages: Array<Record<string, any>>, keepRecentMessages: number): number {
  const cutoff = Math.max(0, messages.length - keepRecentMessages)
  let savedChars = 0
  const MAX_TOOL_CHARS = 1800
  const MAX_TEXT_CHARS = 6000

  for (let i = 0; i < cutoff; i++) {
    const msg = messages[i]
    if (!msg) continue
    const role = String(msg.role ?? "")
    const content = msg.content

    if (typeof content === "string") {
      const limit = role === "tool" ? MAX_TOOL_CHARS : MAX_TEXT_CHARS
      if (content.length > limit) {
        savedChars += content.length - limit
        msg.content = `${content.slice(0, Math.round(limit * 0.65))}\n\n[… salida antigua podada por Compactar Plus: ${content.length - limit} caracteres omitidos …]\n\n${content.slice(-Math.round(limit * 0.25))}`
      }
      continue
    }

    if (!Array.isArray(content)) continue
    for (const part of content) {
      if (!part || typeof part !== "object") continue
      const isToolPart = role === "tool" || String(part.type ?? "").includes("tool")
      const limit = isToolPart ? MAX_TOOL_CHARS : MAX_TEXT_CHARS

      if (typeof part.text === "string" && part.text.length > limit) {
        savedChars += part.text.length - limit
        part.text = `${part.text.slice(0, Math.round(limit * 0.65))}\n[… podado ${part.text.length - limit} chars …]\n${part.text.slice(-Math.round(limit * 0.25))}`
      }
      if (typeof part.output === "string" && part.output.length > MAX_TOOL_CHARS) {
        savedChars += part.output.length - MAX_TOOL_CHARS
        part.output = `${part.output.slice(0, 1100)}\n[… salida de herramienta podada: ${part.output.length - MAX_TOOL_CHARS} chars …]\n${part.output.slice(-400)}`
      }
      if (Array.isArray(part.content)) {
        for (const nested of part.content) {
          if (nested && typeof nested === "object" && typeof nested.text === "string" && nested.text.length > MAX_TOOL_CHARS) {
            savedChars += nested.text.length - MAX_TOOL_CHARS
            nested.text = `${nested.text.slice(0, 1100)}\n[… podado ${nested.text.length - MAX_TOOL_CHARS} chars …]\n${nested.text.slice(-400)}`
          }
        }
      }
    }
  }
  return savedChars
}

/** Lee `small_model` de ~/.config/opencode/opencode.json si existe (formato `provider/model`). */
export async function readSmallModelRef(): Promise<{ providerID: string; modelID: string } | undefined> {
  try {
    const raw = await readFile(join(configDir(), "opencode.json"), "utf8")
    const stripped = raw.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m.startsWith('"') ? m : ""))
    const cfg = JSON.parse(stripped) as { small_model?: string }
    const ref = typeof cfg.small_model === "string" ? cfg.small_model.trim() : ""
    const slash = ref.indexOf("/")
    if (slash <= 0 || slash === ref.length - 1) return undefined
    return { providerID: ref.slice(0, slash), modelID: ref.slice(slash + 1) }
  } catch {
    return undefined
  }
}
