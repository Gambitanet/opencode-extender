import type { Plugin } from "@opencode/plugin/tui"
import { resolveCompactionPolicy, type ResolvedCompactionPolicy } from "../compaction-policy.js"
import type { CompactionConfig, CompactionMode, CompactionStrategy, ExtenderClient } from "../rpc.js"
import { t } from "./i18n.js"
import { compactionModeLabel, errorMessage, formatTokens, sessionRoot } from "./util.js"

const MODES: readonly CompactionMode[] = [
  "auto",
  "economy",
  "balanced",
  "performance",
  "prune",
  "manual",
  "custom",
]

function strategyLabel(strategy: CompactionStrategy): string {
  if (strategy === "economy") return t("Max savings (~8% ctx · recommended)", "Ahorro máximo (~8% ctx · recomendado)")
  if (strategy === "balanced") return t("Balanced (summary + recent turns)", "Equilibrado (resumen + últimos turnos)")
  if (strategy === "prune") return t("Prune heavy outputs (keeps thread)", "Poda de salidas pesadas (mantiene hilo)")
  return t("Extreme micro-summary (~4% ctx)", "Micro-resumen extremo (~4% ctx)")
}

function modeDescription(mode: CompactionMode): string {
  if (mode === "auto") {
    return t(
      "Picks Economy, Balanced, or Max performance from the model's context window and price",
      "Elige Economía, Equilibrado o Máximo rendimiento según la ventana y el precio del modelo",
    )
  }
  if (mode === "economy") {
    return t(
      "Max savings: aggressive pruning + micro-summary around 55% of usable context",
      "Ahorro máximo: poda agresiva + micro-resumen en torno al 55% del contexto útil",
    )
  }
  if (mode === "balanced") {
    return t(
      "Balanced: light pruning + summary around 70% of usable context",
      "Equilibrado: poda ligera + resumen en torno al 70% del contexto útil",
    )
  }
  if (mode === "performance") {
    return t(
      "Max performance: no pruning, summarizes late (~90% of usable context)",
      "Máximo rendimiento: sin poda, resume tarde (~90% del contexto útil)",
    )
  }
  if (mode === "prune") {
    return t(
      "Prune only: never summarizes, just trims old giant tool outputs on outgoing requests",
      "Solo poda: nunca resume, solo recorta salidas gigantes viejas en las peticiones salientes",
    )
  }
  if (mode === "manual") {
    return t("Manual (Alt+C): only compacts when you trigger it", "Manual (Alt+C): solo compacta cuando lo lanzas tú")
  }
  return t(
    "Custom: uses the exact strategy, thresholds, and toggles configured below",
    "Personalizado: usa la estrategia, umbrales e interruptores configurados abajo",
  )
}

/** Compact+ menu: run compaction with the chosen strategy or configure the compaction mode. */
export async function openCompactionMenu(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  sessionID: string,
  onConfigChanged?: (cfg: CompactionConfig) => void,
): Promise<void> {
  let cfg: CompactionConfig
  try {
    cfg = await rpc.compactionGet()
  } catch (error) {
    ctx.ui.toast.show({ title: t("Compact+", "Compactar+"), message: errorMessage(error), variant: "error" })
    return
  }

  const modelDir = sessionRoot(ctx, sessionID)
  if (modelDir) await ctx.data.location.model.sync({ directory: modelDir }).catch(() => undefined)

  const selectedModel = () => {
    const current = ctx.ui.model.current()
    const dir = sessionRoot(ctx, sessionID)
    const models = dir ? (ctx.data.location.model.list({ directory: dir }) ?? []) : []
    if (current) {
      const found = models.find((m: any) => m.providerID === current.providerID && m.modelID === current.modelID)
      if (found) return found
    }
    const session = ctx.data.session.get(sessionID) as any
    if (session?.model) {
      return models.find(
        (m: any) =>
          m.providerID === session.model.providerID &&
          (m.modelID === session.model.id || m.modelID === session.model.modelID),
      )
    }
    return undefined
  }

  const policyFor = (config: CompactionConfig): ResolvedCompactionPolicy =>
    resolveCompactionPolicy(config, selectedModel() as any)

  const profileLabel = (policy: ResolvedCompactionPolicy) =>
    policy.profile === "custom" ? strategyLabel(policy.strategy) : compactionModeLabel(policy.profile)

  const policyCap = (policy: ResolvedCompactionPolicy) => {
    if (policy.profile === "prune") return t("prune only", "solo poda")
    if (policy.thresholdTokens > 0) return formatTokens(policy.thresholdTokens)
    return `${policy.thresholdPercent}%`
  }

  const policySummary = (policy: ResolvedCompactionPolicy) => {
    const parts = [profileLabel(policy), policyCap(policy)]
    if (policy.proactivePrune) parts.push(t("proactive prune", "poda proactiva"))
    if (policy.usedFallback) parts.push(t("fallback", "respaldo"))
    return `${compactionModeLabel(policy.mode)} → ${parts.join(" · ")}`
  }

  const runCompact = async (strategy: CompactionStrategy) => {
    try {
      await rpc.compactionPrepare({ sessionID, strategy })
      await ctx.client.session.compact({ sessionID })
      ctx.data.session.invalidate(sessionID)
      ctx.ui.toast.show({
        title: t("Compact+ started", "Compactar+ iniciado"),
        message: t(`Mode: ${strategyLabel(strategy)}`, `Modo: ${strategyLabel(strategy)}`),
        variant: "success",
      })
    } catch (error) {
      ctx.ui.toast.show({ title: t("Compact+", "Compactar+"), message: errorMessage(error), variant: "error" })
    }
  }

  const configureAuto = async () => {
    while (true) {
      const policy = policyFor(cfg)
      const choice = await ctx.ui.dialog.select<string>({
        title: t(`⚙ Configure Compact+ · ${policySummary(policy)}`, `⚙ Configurar Compactar+ · ${policySummary(policy)}`),
        options: [
          {
            title: t(`Mode: ${compactionModeLabel(cfg.mode)}`, `Modo: ${compactionModeLabel(cfg.mode)}`),
            value: "mode",
            description: modeDescription(cfg.mode),
            category: t("MODE", "MODO"),
          },
          {
            title: t(
              `Auto-compact on idle: ${policy.auto ? "ON" : "OFF"}`,
              `Auto-compactar al quedar inactiva: ${policy.auto ? "ON" : "OFF"}`,
            ),
            value: "toggle-auto",
            description:
              policy.profile === "prune"
                ? t(
                    "Prune-only mode never summarizes; pick another mode to enable auto-compaction",
                    "El modo Solo poda nunca resume; elige otro modo para activar la auto-compactación",
                  )
                : policy.profile === "manual"
                  ? t(
                      "Manual mode only compacts when you trigger Compact+",
                      "El modo Manual solo compacta cuando lo lanzas tú",
                    )
                  : t(
                      "Automatically compacts when the model-aware threshold is reached",
                      "Compacta automáticamente al alcanzar el umbral calculado para el modelo",
                    ),
            category: t("AUTOMATIC", "AUTOMÁTICO"),
          },
          {
            title: t(
              `Default strategy: ${strategyLabel(cfg.strategy)}`,
              `Estrategia por defecto: ${strategyLabel(cfg.strategy)}`,
            ),
            value: "strategy",
            description: t(
              "Used for the quick Compact+ buttons and for the Custom and Manual modes",
              "Se usa en los botones rápidos de Compactar+ y en los modos Personalizado y Manual",
            ),
            category: t("STRATEGY", "ESTRATEGIA"),
          },
          {
            title: t(
              `Absolute token threshold (Manual/Custom): ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : "No limit"}`,
              `Umbral absoluto de tokens (Manual/Personalizado): ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : "Sin límite"}`,
            ),
            value: "tokens",
            description: t(
              "Auto profiles compute their cap from the model; Manual/Custom use this value",
              "Los perfiles Auto calculan el tope según el modelo; Manual/Personalizado usan este valor",
            ),
            category: t("THRESHOLDS", "UMBRALES"),
          },
          {
            title: t(
              `Percentage threshold (Custom): ${cfg.autoPercentThreshold}%`,
              `Umbral por porcentaje (Personalizado): ${cfg.autoPercentThreshold}%`,
            ),
            value: "percent",
            description: t(
              "Used by Custom mode when the model has a known context limit",
              "Lo usa el modo Personalizado cuando el modelo tiene un límite de contexto conocido",
            ),
            category: t("THRESHOLDS", "UMBRALES"),
          },
          {
            title: t(
              `Pre-prune long tool outputs: ${cfg.pruneBeforeCompact ? "YES" : "NO"}`,
              `Pre-podar salidas largas de herramientas: ${cfg.pruneBeforeCompact ? "SÍ" : "NO"}`,
            ),
            value: "toggle-prune",
            description: t(
              "Trims giant old outputs before summarizing (Manual/Custom; Auto profiles use their own setting)",
              "Recorta salidas viejas gigantes antes de resumir (Manual/Personalizado; los perfiles Auto usan su ajuste)",
            ),
            category: t("EXTRA SAVINGS", "AHORRO EXTRA"),
          },
          {
            title: t(
              `Proactive prune on outgoing requests: ${cfg.proactivePrune ? "YES" : "NO"}`,
              `Poda proactiva en peticiones salientes: ${cfg.proactivePrune ? "SÍ" : "NO"}`,
            ),
            value: "toggle-proactive",
            description: t(
              "Trims old giant tool outputs on every request without touching saved history",
              "Recorta salidas viejas gigantes en cada petición sin tocar el historial guardado",
            ),
            category: t("EXTRA SAVINGS", "AHORRO EXTRA"),
          },
          {
            title: t(
              `Use small_model for summarizing: ${cfg.useSmallModel ? "YES" : "NO"}`,
              `Usar small_model para resumir: ${cfg.useSmallModel ? "SÍ" : "NO"}`,
            ),
            value: "toggle-small",
            description: t(
              "Uses the same provider's small_model when configured in opencode.json",
              "Usa el small_model del mismo proveedor si está configurado en opencode.json",
            ),
            category: t("EXTRA SAVINGS", "AHORRO EXTRA"),
          },
        ],
      })
      if (!choice) return

      let patch: Partial<CompactionConfig> | undefined
      if (choice === "mode") {
        const picked = await ctx.ui.dialog.select<CompactionMode>({
          title: t("Compact+ mode", "Modo de Compactar+"),
          current: cfg.mode,
          options: MODES.map((mode) => ({
            title: compactionModeLabel(mode),
            value: mode,
            description: modeDescription(mode),
          })),
        })
        if (picked) patch = { mode: picked }
      } else if (choice === "toggle-auto") {
        patch = { auto: !cfg.auto }
      } else if (choice === "toggle-prune") {
        patch = { pruneBeforeCompact: !cfg.pruneBeforeCompact }
      } else if (choice === "toggle-proactive") {
        patch = { proactivePrune: !cfg.proactivePrune }
      } else if (choice === "toggle-small") {
        patch = { useSmallModel: !cfg.useSmallModel }
      } else if (choice === "strategy") {
        const picked = await ctx.ui.dialog.select<CompactionStrategy>({
          title: t("Default Compact+ strategy", "Estrategia por defecto de Compactar+"),
          current: cfg.strategy,
          options: [
            {
              title: t("Max savings (Recommended)", "Ahorro máximo (Recomendado)"),
              value: "economy",
              description: t(
                "Dense structured summary (~8% ctx) + maximum prompt cache",
                "Resumen estructurado denso (~8% ctx) + máximo prompt cache",
              ),
            },
            {
              title: t("Balanced", "Equilibrado"),
              value: "balanced",
              description: t(
                "Summarizes older content and keeps high detail for the last 4 turns",
                "Resume lo antiguo y mantiene detalle alto de los últimos 4 turnos",
              ),
            },
            {
              title: t("Prune heavy outputs", "Poda de salidas pesadas"),
              value: "prune",
              description: t(
                "Removes long tool dumps while keeping the whole thread",
                "Elimina volcados largos de herramientas conservando todo el hilo",
              ),
            },
            {
              title: t("Extreme micro-summary", "Micro-resumen extremo"),
              value: "micro",
              description: t(
                "Telegraphic minimal compression (<600 words) for minimum cost",
                "Compresión mínima telegráfica (<600 palabras) para coste mínimo",
              ),
            },
          ],
        })
        if (picked) patch = { strategy: picked }
      } else if (choice === "tokens") {
        const picked = await ctx.ui.dialog.select<number>({
          title: t("Absolute token threshold (Manual/Custom)", "Umbral absoluto de tokens (Manual/Personalizado)"),
          current: cfg.autoTokenThreshold,
          options: [
            { title: t("100k tokens (very thrifty)", "100k tokens (muy ahorrador)"), value: 100_000 },
            { title: t("120k tokens (thrifty)", "120k tokens (ahorrador)"), value: 120_000 },
            {
              title: t(
                "150k tokens (Recommended · avoids 2x pricing >200k)",
                "150k tokens (Recomendado · evita tarifa 2x >200k)",
              ),
              value: 150_000,
            },
            { title: t("180k tokens (before 200k)", "180k tokens (antes de 200k)"), value: 180_000 },
            { title: t("Use percentage only (no fixed cap)", "Solo usar porcentaje (sin tope fijo)"), value: 0 },
          ],
        })
        if (picked !== undefined) patch = { autoTokenThreshold: picked }
      } else if (choice === "percent") {
        const picked = await ctx.ui.dialog.select<number>({
          title: t("Context percentage threshold", "Umbral de porcentaje de contexto"),
          current: cfg.autoPercentThreshold,
          options: [
            { title: t("60% of context", "60% del contexto"), value: 60 },
            { title: t("70% of context (Recommended)", "70% del contexto (Recomendado)"), value: 70 },
            { title: t("80% of context", "80% del contexto"), value: 80 },
            { title: t("90% of context", "90% del contexto"), value: 90 },
          ],
        })
        if (picked !== undefined) patch = { autoPercentThreshold: picked }
      }

      if (patch) {
        cfg = await rpc.compactionSet(patch)
        onConfigChanged?.(cfg)
      }
    }
  }

  const policy = policyFor(cfg)
  const autoSummary = policy.auto
    ? `ON (${profileLabel(policy)} · ${policyCap(policy)})`
    : policy.profile === "prune"
      ? t("PRUNE ONLY", "SOLO PODA")
      : "OFF"
  const action = await ctx.ui.dialog.select<string>({
    title: t(`Compact+ · Auto: ${autoSummary}`, `Compactar+ · Auto: ${autoSummary}`),
    options: [
      {
        title: t("⚡ Max savings (Recommended)", "⚡ Ahorro máximo (Recomendado)"),
        value: "economy",
        description: t(
          "Prunes old outputs and summarizes to ~8% of context to maximize prompt cache and save money",
          "Poda salidas viejas y resume a ~8% del contexto para maximizar prompt cache y ahorrar dinero",
        ),
        category: t("COMPACT NOW", "COMPACTAR AHORA"),
      },
      {
        title: t("⚖ Balanced (summary + last 4 turns)", "⚖ Equilibrado (resumen + últimos 4 turnos)"),
        value: "balanced",
        description: t(
          "Compacts older history and keeps rich detail for recent turns",
          "Compacta el historial antiguo y conserva gran detalle de los últimos turnos",
        ),
        category: t("COMPACT NOW", "COMPACTAR AHORA"),
      },
      {
        title: t("✂ Prune heavy tool outputs", "✂ Podar salidas pesadas de herramientas"),
        value: "prune",
        description: t(
          "Removes old giant logs/reads while keeping the full conversation",
          "Elimina logs/lecturas gigantes viejas manteniendo la conversación completa",
        ),
        category: t("COMPACT NOW", "COMPACTAR AHORA"),
      },
      {
        title: t("🗜 Extreme micro-summary (~4% ctx)", "🗜 Micro-resumen extremo (~4% ctx)"),
        value: "micro",
        description: t(
          "Minimal bullets with decisions, files and next step to spend as little as possible",
          "Viñetas mínimas con decisiones, archivos y próximo paso para gastar lo mínimo",
        ),
        category: t("COMPACT NOW", "COMPACTAR AHORA"),
      },
      {
        title: t(
          `⚙ Configure Compact+ (mode: ${compactionModeLabel(cfg.mode)})`,
          `⚙ Configurar Compactar+ (modo: ${compactionModeLabel(cfg.mode)})`,
        ),
        value: "config",
        description: t(
          `Effective policy: ${policySummary(policy)}`,
          `Política efectiva: ${policySummary(policy)}`,
        ),
        category: t("SETTINGS", "AJUSTES"),
      },
    ],
  })

  if (!action) return
  if (action === "config") {
    await configureAuto()
    return
  }
  await runCompact(action as CompactionStrategy)
}
