import type { CompactionConfig, CompactionMode, CompactionStrategy } from "./rpc.js"

export const VALID_COMPACTION_MODES: readonly CompactionMode[] = [
  "auto",
  "economy",
  "balanced",
  "performance",
  "prune",
  "manual",
  "custom",
]

export const VALID_COMPACTION_STRATEGIES: readonly CompactionStrategy[] = ["economy", "balanced", "prune", "micro"]

export type ResolvedProfile = "economy" | "balanced" | "performance" | "prune" | "manual" | "custom"
export type PruneLevel = "off" | "light" | "aggressive"

export interface CompactionModelInfo {
  providerID?: string
  modelID?: string
  id?: string
  name?: string
  limit?: { context?: number; output?: number }
  cost?: Array<{
    tier?: { type?: string; size?: number }
    input?: number
    output?: number
    cache?: { read?: number; write?: number }
  }>
}

export interface ResolvedCompactionPolicy {
  /** Modo configurado (auto/economy/balanced/performance/prune/manual/custom). */
  mode: CompactionMode
  /** Perfil realmente aplicado (en auto, el elegido según el modelo). */
  profile: ResolvedProfile
  auto: boolean
  strategy: CompactionStrategy
  thresholdTokens: number
  thresholdPercent: number
  /** true solo en Personalizado: aplicar la lógica histórica de umbral tokens OR porcentaje. */
  usePercentThreshold: boolean
  minTokens: number
  cooldownMs: number
  pruneBeforeCompact: boolean
  proactivePrune: boolean
  pruneLevel: PruneLevel
  useSmallModel: boolean
  keepRecentTurns: number
  modelContextLimit: number
  modelOutputLimit: number
  modelUsableTokens: number
  priceTierLimit: number
  priceCapTokens: number
  costInputPerMillion: number
  freeModel: boolean
  usedFallback: boolean
}

export const DEFAULT_MIN_TOKENS = 20_000

interface ProfileSpec {
  factor: number
  strategy: CompactionStrategy
  pruneBeforeCompact: boolean
  proactivePrune: boolean
  pruneLevel: PruneLevel
  useSmallModel: boolean
  keepRecentTurns: number
  cooldownMs: number
}

const PROFILES: Record<"economy" | "balanced" | "performance" | "prune", ProfileSpec> = {
  economy: {
    factor: 0.55,
    strategy: "micro",
    pruneBeforeCompact: true,
    proactivePrune: true,
    pruneLevel: "aggressive",
    useSmallModel: true,
    keepRecentTurns: 2,
    cooldownMs: 120_000,
  },
  balanced: {
    factor: 0.7,
    strategy: "economy",
    pruneBeforeCompact: true,
    proactivePrune: true,
    pruneLevel: "light",
    useSmallModel: true,
    keepRecentTurns: 4,
    cooldownMs: 180_000,
  },
  performance: {
    factor: 0.9,
    strategy: "balanced",
    pruneBeforeCompact: false,
    proactivePrune: false,
    pruneLevel: "off",
    useSmallModel: false,
    keepRecentTurns: 8,
    cooldownMs: 300_000,
  },
  prune: {
    factor: 0,
    strategy: "prune",
    pruneBeforeCompact: true,
    proactivePrune: true,
    pruneLevel: "aggressive",
    useSmallModel: true,
    keepRecentTurns: 4,
    cooldownMs: 300_000,
  },
}

const FALLBACK_THRESHOLD_TOKENS = 150_000
const FALLBACK_THRESHOLD_PERCENT = 70
const HIGH_COST_INPUT_PER_MILLION = 10
const HIGH_COST_CAP_TOKENS = 150_000

function positive(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0
  return n > 0 ? n : 0
}

function pickAutoProfile(
  modelCtx: number,
  freeModel: boolean,
  costInput: number,
): "economy" | "balanced" | "performance" {
  if (modelCtx <= 0) return "balanced"
  if (modelCtx < 64_000) return "balanced"
  if (freeModel) return "performance"
  if (costInput >= 10) return "economy"
  return "balanced"
}

/**
 * Calcula la política efectiva de Compact+ para un modelo concreto.
 *
 * - `auto` elige Economía / Equilibrado / Máximo rendimiento según coste y ventana del modelo.
 * - El umbral se calcula sobre el "techo útil" (contexto - reserva de salida - margen) y nunca
 *   cruza un tramo de precio (`cost[].tier.size`).
 * - Los modelos gratuitos/locales no reciben tope de coste; los de pago sí.
 * - En `custom` se conserva el comportamiento histórico (umbral tokens OR porcentaje).
 */
export function resolveCompactionPolicy(cfg: CompactionConfig, model?: CompactionModelInfo): ResolvedCompactionPolicy {
  const mode: CompactionMode = VALID_COMPACTION_MODES.includes(cfg.mode) ? cfg.mode : "auto"
  const costs = Array.isArray(model?.cost) ? (model!.cost as NonNullable<CompactionModelInfo["cost"]>) : []
  const baseCost = costs.find((c) => !c?.tier) ?? costs[0]
  const modelCtx = positive(model?.limit?.context)
  const modelOut = positive(model?.limit?.output)
  const costInput = positive(baseCost?.input)
  const freeModel = costs.length === 0 || costInput <= 0

  const tierSizes = costs
    .map((c) => {
      const tier = c?.tier
      if (!tier || (tier.type && tier.type !== "context")) return 0
      return positive(tier.size)
    })
    .filter((n) => n > 0)
  const priceTierLimit = tierSizes.length > 0 ? Math.min(...tierSizes) : 0

  const reserveOut =
    modelCtx > 0 ? Math.min(modelOut > 0 ? modelOut : Math.round(modelCtx * 0.1), Math.round(modelCtx * 0.2)) : 0
  const margin = modelCtx > 0 ? Math.max(4096, Math.min(8192, Math.round(modelCtx * 0.05))) : 0
  const usable = modelCtx > 0 ? Math.max(1024, Math.round(modelCtx - reserveOut - margin)) : 0
  const priceCap = priceTierLimit > 0 ? Math.max(1024, Math.round(priceTierLimit - margin)) : 0
  const modelFields = {
    modelContextLimit: modelCtx,
    modelOutputLimit: modelOut,
    modelUsableTokens: usable,
    priceTierLimit,
    priceCapTokens: priceCap,
    costInputPerMillion: costInput,
    freeModel,
  }

  if (mode === "manual") {
    return {
      mode,
      profile: "manual",
      auto: false,
      strategy: cfg.strategy,
      thresholdTokens: cfg.autoTokenThreshold,
      thresholdPercent: cfg.autoPercentThreshold,
      usePercentThreshold: true,
      minTokens: 0,
      cooldownMs: 120_000,
      pruneBeforeCompact: cfg.pruneBeforeCompact,
      proactivePrune: false,
      pruneLevel: "off",
      useSmallModel: cfg.useSmallModel,
      keepRecentTurns: cfg.keepRecentTurns,
      ...modelFields,
      usedFallback: modelCtx === 0,
    }
  }

  if (mode === "custom") {
    return {
      mode,
      profile: "custom",
      auto: cfg.auto,
      strategy: cfg.strategy,
      thresholdTokens: cfg.autoTokenThreshold,
      thresholdPercent: cfg.autoPercentThreshold,
      usePercentThreshold: true,
      minTokens: 0,
      cooldownMs: 120_000,
      pruneBeforeCompact: cfg.pruneBeforeCompact,
      proactivePrune: cfg.proactivePrune,
      pruneLevel: cfg.proactivePrune ? "light" : "off",
      useSmallModel: cfg.useSmallModel,
      keepRecentTurns: cfg.keepRecentTurns,
      ...modelFields,
      usedFallback: modelCtx === 0,
    }
  }

  const profile: "economy" | "balanced" | "performance" | "prune" =
    mode === "auto" ? pickAutoProfile(modelCtx, freeModel, costInput) : mode
  const spec = PROFILES[profile]

  let thresholdTokens = 0
  let usedFallback = false
  if (profile !== "prune") {
    if (usable > 0) {
      let factor = spec.factor
      // Modelos gratuitos/locales: sin tope de coste y umbral algo más alto (+5%).
      if (freeModel) factor = Math.min(0.95, factor + 0.05)
      // Modelos caros (>10 $/M input): umbral más conservador (-5%) y tope ~150k.
      if (costInput >= HIGH_COST_INPUT_PER_MILLION) factor = Math.max(0.35, factor - 0.05)
      // Ventanas pequeñas (<64k): mantener el umbral en ~60-65% del contexto.
      if (modelCtx < 64_000) factor = Math.min(factor, profile === "economy" ? 0.58 : 0.62)

      thresholdTokens = Math.round(usable * factor)
      if (priceCap > 0) thresholdTokens = Math.min(thresholdTokens, priceCap)
      if (!freeModel && costInput >= HIGH_COST_INPUT_PER_MILLION) {
        thresholdTokens = Math.min(thresholdTokens, HIGH_COST_CAP_TOKENS)
      }
    } else {
      usedFallback = true
      thresholdTokens = FALLBACK_THRESHOLD_TOKENS
    }
    thresholdTokens = Math.max(1, Math.round(thresholdTokens))
  } else {
    usedFallback = modelCtx === 0
  }

  const thresholdPercent =
    profile === "prune"
      ? 0
      : usedFallback
        ? FALLBACK_THRESHOLD_PERCENT
        : modelCtx > 0
          ? Math.min(100, Math.round((thresholdTokens / modelCtx) * 100))
          : cfg.autoPercentThreshold

  const baseMin = modelCtx > 0 ? Math.max(1024, Math.round(usable * 0.25)) : DEFAULT_MIN_TOKENS
  const minTokens =
    profile !== "prune" && thresholdTokens > 0
      ? Math.min(DEFAULT_MIN_TOKENS, baseMin, thresholdTokens)
      : profile === "prune"
        ? 0
        : 0

  const proactivePrune = spec.proactivePrune && cfg.proactivePrune
  const auto = cfg.auto && profile !== "prune"

  return {
    mode,
    profile,
    auto,
    strategy: spec.strategy,
    thresholdTokens,
    thresholdPercent,
    usePercentThreshold: false,
    minTokens,
    cooldownMs: spec.cooldownMs,
    pruneBeforeCompact: spec.pruneBeforeCompact,
    proactivePrune,
    pruneLevel: proactivePrune ? spec.pruneLevel : "off",
    useSmallModel: spec.useSmallModel,
    keepRecentTurns: spec.keepRecentTurns,
    ...modelFields,
    usedFallback,
  }
}
