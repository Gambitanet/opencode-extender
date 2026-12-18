import type { Plugin } from "@opencode/plugin/tui"
import type { CompactionConfig, CompactionStrategy, TuiPlusClient } from "../rpc.js"
import { errorMessage, formatTokens } from "./util.js"

const STRATEGY_LABEL: Record<CompactionStrategy, string> = {
  economy: "Ahorro máximo (~8% ctx · recomendado)",
  balanced: "Equilibrado (resumen + últimos turnos)",
  prune: "Poda de salidas pesadas (mantiene hilo)",
  micro: "Micro-resumen extremo (~4% ctx)",
}

/** Menú de Compactar Plus: ejecutar compactación con la estrategia elegida o configurar el modo Auto. */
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
    ctx.ui.toast.show({ title: "Compactar+", message: errorMessage(error), variant: "error" })
    return
  }

  const runCompact = async (strategy: CompactionStrategy) => {
    try {
      await rpc.compactionPrepare({ sessionID, strategy })
      await ctx.client.session.compact({ sessionID })
      ctx.data.session.invalidate(sessionID)
      ctx.ui.toast.show({
        title: "Compactar+ iniciado",
        message: `Modo: ${STRATEGY_LABEL[strategy]}`,
        variant: "success",
      })
    } catch (error) {
      ctx.ui.toast.show({ title: "Compactar+", message: errorMessage(error), variant: "error" })
    }
  }

  const configureAuto = async () => {
    while (true) {
      const choice = await ctx.ui.dialog.select<string>({
        title: "⚙ Configurar Compactar+ (Modo Auto)",
        options: [
          {
            title: `Modo automático: ${cfg.auto ? "ACTIVADO (ON)" : "DESACTIVADO (OFF)"}`,
            value: "toggle-auto",
            description: "Compacta automáticamente al superar el umbral de tokens o %",
            category: "AUTOMÁTICO",
          },
          {
            title: `Estrategia por defecto: ${STRATEGY_LABEL[cfg.strategy]}`,
            value: "strategy",
            description: "Se aplica tanto al modo Auto como al botón rápido",
            category: "ESTRATEGIA",
          },
          {
            title: `Umbral absoluto de tokens: ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : "Sin límite"}`,
            value: "tokens",
            description: "Recomendado: 150k (evita la tarifa 2x por encima de 200k en muchos modelos)",
            category: "UMBRALES",
          },
          {
            title: `Umbral por porcentaje: ${cfg.autoPercentThreshold}%`,
            value: "percent",
            description: "Aplica cuando el límite del modelo es menor al umbral absoluto",
            category: "UMBRALES",
          },
          {
            title: `Pre-podar salidas largas de herramientas: ${cfg.pruneBeforeCompact ? "SÍ" : "NO"}`,
            value: "toggle-prune",
            description: "Ahorra ~60% de tokens en la propia llamada de compactación",
            category: "AHORRO EXTRA",
          },
          {
            title: `Usar small_model para resumir: ${cfg.useSmallModel ? "SÍ" : "NO"}`,
            value: "toggle-small",
            description: "Usa el small_model del mismo proveedor si está configurado en opencode.json",
            category: "AHORRO EXTRA",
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
          title: "Estrategia por defecto de Compactar+",
          current: cfg.strategy,
          options: [
            { title: "Ahorro máximo (Recomendado)", value: "economy", description: "Resumen estructurado denso (~8% ctx) + máximo prompt cache" },
            { title: "Equilibrado", value: "balanced", description: "Resume lo antiguo y mantiene detalle alto de los últimos 4 turnos" },
            { title: "Poda de salidas pesadas", value: "prune", description: "Elimina volcados largos de herramientas conservando todo el hilo" },
            { title: "Micro-resumen extremo", value: "micro", description: "Compresión mínima telegráfica (<600 palabras) para coste mínimo" },
          ],
        })
        if (picked) patch = { strategy: picked }
      } else if (choice === "tokens") {
        const picked = await ctx.ui.dialog.select<number>({
          title: "Umbral absoluto de tokens para Auto-compactar",
          current: cfg.autoTokenThreshold,
          options: [
            { title: "100k tokens (muy ahorrador)", value: 100_000 },
            { title: "120k tokens (ahorrador)", value: 120_000 },
            { title: "150k tokens (Recomendado · evita tarifa 2x >200k)", value: 150_000 },
            { title: "180k tokens (antes de 200k)", value: 180_000 },
            { title: "Solo usar porcentaje (sin tope fijo)", value: 0 },
          ],
        })
        if (picked !== undefined) patch = { autoTokenThreshold: picked }
      } else if (choice === "percent") {
        const picked = await ctx.ui.dialog.select<number>({
          title: "Umbral de porcentaje de contexto",
          current: cfg.autoPercentThreshold,
          options: [
            { title: "60% del contexto", value: 60 },
            { title: "70% del contexto (Recomendado)", value: 70 },
            { title: "80% del contexto", value: 80 },
            { title: "90% del contexto", value: 90 },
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

  const action = await ctx.ui.dialog.select<string>({
    title: `Compactar+ · Auto: ${cfg.auto ? `ON (${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : `${cfg.autoPercentThreshold}%`})` : "OFF"}`,
    options: [
      {
        title: "⚡ Ahorro máximo (Recomendado)",
        value: "economy",
        description: "Poda salidas viejas y resume a ~8% del contexto para maximizar prompt cache y ahorrar dinero",
        category: "COMPACTAR AHORA",
      },
      {
        title: "⚖ Equilibrado (resumen + últimos 4 turnos)",
        value: "balanced",
        description: "Compacta el historial antiguo y conserva gran detalle de los últimos turnos",
        category: "COMPACTAR AHORA",
      },
      {
        title: "✂ Podar salidas pesadas de herramientas",
        value: "prune",
        description: "Elimina logs/lecturas gigantes viejas manteniendo la conversación completa",
        category: "COMPACTAR AHORA",
      },
      {
        title: "🗜 Micro-resumen extremo (~4% ctx)",
        value: "micro",
        description: "Viñetas mínimas con decisiones, archivos y próximo paso para gastar lo mínimo",
        category: "COMPACTAR AHORA",
      },
      {
        title: `⚙ Configurar modo Auto (${cfg.auto ? "ON" : "OFF"} · ${cfg.autoTokenThreshold > 0 ? formatTokens(cfg.autoTokenThreshold) : `${cfg.autoPercentThreshold}%`})`,
        value: "config",
        description: "Activar/desactivar auto-compactación, umbrales, pre-poda y uso de small_model",
        category: "AJUSTES",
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
