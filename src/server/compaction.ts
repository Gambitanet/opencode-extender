import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { CompactionConfig, CompactionStrategy } from "../rpc.js"
import { configDir, jsonSafe, parseJsonc } from "./fs.js"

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
 * System prompt for dense, faithful, cost-efficient compaction in English
 * (compresses context to ~5-12% to maximize prompt cache hits on subsequent turns).
 */
export function compactionPromptFor(strategy: CompactionStrategy, keepRecentTurns: number): string {
  if (strategy === "micro") {
    return `[Compact+ · Micro-summary (ultra-low cost)]
Compress the conversation to the absolute minimum number of tokens (target < 600 words) using crisp telegraphic bullets:
1. Active user goal and requirements.
2. Confirmed decisions and constraints.
3. Files created/modified (exact paths and what changed).
4. Errors already resolved (do not repeat failed attempts).
5. Current exact state and immediate next step.
Do NOT repeat long code blocks, logs, or raw tool outputs.`
  }

  if (strategy === "prune") {
    return `[Compact+ · Prune heavy outputs]
Preserve detailed conversational continuity, technical decisions, and user context, but completely drop large file dumps, raw logs, verbose directory listings, and repeated tool outputs already processed. Keep all exact file paths, symbols, commands that worked, and open action items.`
  }

  if (strategy === "balanced") {
    return `[Compact+ · Balanced]
Summarize older history in structured sections (Objective, Decisions, Exact File Paths, Verified State, Pending) and retain high-detail context, results, and decisions from the last ${keepRecentTurns} turns to continue seamlessly. Do not copy raw logs or entire files.`
  }

  // "economy" (default recommended)
  return `[Compact+ · Maximum savings (recommended)]
Produce a structured, ultra-dense summary (~5-10% of original context) optimized to resume work without re-reading files unnecessarily and maximize prompt caching on future turns:
- **Objective**: user goal and acceptance criteria.
- **Decisions & preferences**: explicit user choices.
- **Code state**: exact paths of read/edited files and applied changes.
- **Checks & errors**: commands run, outcomes, and ruled-out failures.
- **Immediate next step**: exact action to take next.
Omit greetings, redundant explanations, long code dumps, and raw tool outputs.`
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
    const cfg = parseJsonc<{ small_model?: string }>(raw)
    const ref = typeof cfg.small_model === "string" ? cfg.small_model.trim() : ""
    const slash = ref.indexOf("/")
    if (slash <= 0 || slash === ref.length - 1) return undefined
    return { providerID: ref.slice(0, slash), modelID: ref.slice(slash + 1) }
  } catch {
    return undefined
  }
}
