import type { Plugin } from "@opencode/plugin/tui"
import type { CompactionConfig, CompactionStrategy, TuiPlusClient } from "../rpc.js"
import { t } from "./i18n.js"
import { errorMessage, formatTokens } from "./util.js"

function strategyLabel(strategy: CompactionStrategy): string {
  if (strategy === "economy") return t("Max savings (~8% ctx · recommended)", "Ahorro máximo (~8% ctx · recomendado)")
  if (strategy === "balanced") return t("Balanced (summary + recent turns)", "Equilibrado (resumen + últimos turnos)")
  if (strategy === "prune") return t("Prune heavy outputs (keeps thread)", "Poda de salidas pesadas (mantiene hilo)")
  return t("Extreme micro-summary (~4% ctx)", "Micro-resumen extremo (~4% ctx)")
}

/** Compact+ menu: run compaction with the chosen strategy or configure Auto mode. */
export async function openCompactionMenu(
  ctx: Plugin.Context,
  rpc: TuiPlusClient,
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
      const choice = await ctx.ui.dialog.select<string>({
        title: t("⚙ Configure Compact+ (Auto mode)", "⚙ Configurar Compactar+ (Modo Auto)"),
        options: [
          {
            title: t(
              `Auto mode: ${cfg.auto ? "ENABLED (ON)" : "DISABLED (OFF)"}`,
              `Modo automático: ${cfg.auto ? "ACTIVADO (ON)" : "DESACTIVADO (OFF)"}`,
            ),
            value: "toggle-auto",
            description: t(
              "Automatically compacts when crossing the token or % threshold",
              "Compacta automáticamente al superar el umbral de tokens o %",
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
              "Applies to both Auto mode and the quick button",
              "Se aplica tanto al modo Auto como al botón rápido",
            ),
            category: t("STRATEGY", "ESTRATEGIA"),
          },
          {
            title: t(
              `Absolute token threshold: ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : "No limit"}`,
              `Umbral absoluto de tokens: ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : "Sin límite"}`,
            ),
            value: "tokens",
            description: t(
              "Recommended: 150k (avoids 2x pricing above 200k on many models)",
              "Recomendado: 150k (evita la tarifa 2x por encima de 200k en muchos modelos)",
            ),
            category: t("THRESHOLDS", "UMBRALES"),
          },
          {
            title: t(`Percentage threshold: ${cfg.autoPercentThreshold}%`, `Umbral por porcentaje: ${cfg.autoPercentThreshold}%`),
            value: "percent",
            description: t(
              "Used when the model limit is lower than the absolute threshold",
              "Aplica cuando el límite del modelo es menor al umbral absoluto",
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
              "Saves ~60% of tokens in the compaction call itself",
              "Ahorra ~60% de tokens en la propia llamada de compactación",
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
      if (choice === "toggle-auto") {
        patch = { auto: !cfg.auto }
      } else if (choice === "toggle-prune") {
        patch = { pruneBeforeCompact: !cfg.pruneBeforeCompact }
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
          title: t("Absolute token threshold for Auto-compact", "Umbral absoluto de tokens para Auto-compactar"),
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

  const threshold = cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : `${cfg.autoPercentThreshold}%`
  const action = await ctx.ui.dialog.select<string>({
    title: t(
      `Compact+ · Auto: ${cfg.auto ? `ON (${threshold})` : "OFF"}`,
      `Compactar+ · Auto: ${cfg.auto ? `ON (${threshold})` : "OFF"}`,
    ),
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
          `⚙ Configure Auto mode (${cfg.auto ? "ON" : "OFF"} · ${threshold})`,
          `⚙ Configurar modo Auto (${cfg.auto ? "ON" : "OFF"} · ${threshold})`,
        ),
        value: "config",
        description: t(
          "Enable/disable auto-compaction, thresholds, pre-pruning and small_model usage",
          "Activar/desactivar auto-compactación, umbrales, pre-poda y uso de small_model",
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
