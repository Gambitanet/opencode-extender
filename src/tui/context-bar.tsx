import type { Plugin } from "@opencode/plugin/tui"
import { Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { Store } from "solid-js/store"
import type { CompactionConfig, ExtenderClient } from "../rpc.js"
import { createNewSession, openModelPicker, openNativeSettings } from "./actions.js"
import { openCompactionMenu } from "./compaction.js"
import { ActionButton } from "./components.js"
import { openFilePicker } from "./file-picker.js"
import { tr } from "./i18n.js"
import { openPlanPopup } from "./plan.js"
import { openPromptsDialog } from "./prompts.js"
import { openExtenderSettings } from "./settings.js"
import { palette, type UiState } from "./ui.js"
import { errorMessage, formatCost, formatTokens, sessionRoot } from "./util.js"

/**
 * Barra HUD encima del chat (configurable desde ⚙ Extender Settings):
 * - Fila 1: barra de contexto, tokens, coste ($), hit-rate del prompt cache (⚡%) y estado Auto de Compact+.
 * - Fila 2: chips clicables (+, Agente, Modelo, Reasoning/Variante, Compact+, Plan, Prompts, ⋯).
 */
export function ContextBar(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  sessionID: string
  prefs: Store<UiState>
  updatePrefs: (mutation: (draft: UiState) => void) => Promise<void>
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(props.prefs.language, en, es)
  const [compCfg, setCompCfg] = createSignal<CompactionConfig>()

  const root = createMemo(() => sessionRoot(ctx, props.sessionID))
  const location = createMemo(() => ({ directory: root() }))

  const loadCompactionCfg = () => {
    void props.rpc
      .compactionGet()
      .then((cfg) => setCompCfg(cfg))
      .catch(() => undefined)
  }

  onMount(() => {
    void ctx.data.location.model.sync(location()).catch(() => undefined)
    void ctx.data.location.agent.sync(location()).catch(() => undefined)
    loadCompactionCfg()
  })

  createEffect(() => {
    const id = props.sessionID
    void ctx.data.session.status(id)
    void ctx.data.session.message.sync(id).catch(() => undefined)
  })

  const selectedModel = createMemo(() => {
    const current = ctx.ui.model.current()
    const models = ctx.data.location.model.list(location()) ?? []
    if (current) {
      const found = models.find((m: any) => m.providerID === current.providerID && m.modelID === current.modelID)
      if (found) return found
    }
    const session = ctx.data.session.get(props.sessionID) as any
    if (session?.model) {
      return models.find((m: any) => m.providerID === session.model.providerID && (m.modelID === session.model.id || m.modelID === session.model.modelID))
    }
    return undefined
  })

  const currentModelShort = createMemo(() => {
    const current = ctx.ui.model.current()
    const meta = selectedModel() as any
    const label = meta?.name || current?.modelID || L("Model", "Modelo")
    return label.length > 18 ? `${label.slice(0, 17)}…` : label
  })

  const currentAgentLabel = createMemo(() => {
    const session = ctx.data.session.get(props.sessionID)
    const id = session?.agent
    const list = ctx.data.location.agent.list(location()) ?? []
    const found = list.find((a) => a.id === id)
    return found?.name || id || L("Agent", "Agente")
  })

  const variants = createMemo(() => ctx.ui.model.variant.list())
  const currentVariant = createMemo(() => ctx.ui.model.current()?.variant)

  const metrics = createMemo(() => {
    const messages = ctx.data.session.message.list(props.sessionID) ?? []
    let tokens: any
    for (let i = messages.length - 1; i >= 0; i--) {
      const entry = messages[i] as any
      if (entry.type === "assistant" && entry.tokens) {
        tokens = entry.tokens
        break
      }
    }
    const limit = Number((selectedModel() as any)?.limit?.context ?? 0)
    const input = Number(tokens?.input ?? 0)
    const cacheRead = Number(tokens?.cache?.read ?? 0)
    const cacheWrite = Number(tokens?.cache?.write ?? 0)
    const output = Number(tokens?.output ?? 0)
    const used = input + cacheRead + cacheWrite + output
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
    const promptTotal = input + cacheRead + cacheWrite
    const cacheHit = promptTotal > 0 ? Math.round((cacheRead / promptTotal) * 100) : undefined
    const cost = ctx.data.session.cost(props.sessionID) ?? 0
    return { used, limit, pct, cacheHit, cost }
  })

  const openAttach = () => {
    openFilePicker(ctx, props.rpc, {
      sessionID: props.sessionID,
      initialDir: root() || "~",
      mode: "attach",
      initialShowHidden: Boolean(props.prefs.showHiddenFiles),
      language: props.prefs.language,
    })
  }

  const switchAgent = async () => {
    try {
      await ctx.data.location.agent.sync(location())
      const list = (ctx.data.location.agent.list(location()) ?? []).filter((a) => !a.hidden && a.mode !== "subagent")
      if (list.length === 0) {
        ctx.ui.toast.show({ message: L("No agents available", "No hay agentes disponibles"), variant: "info" })
        return
      }
      const current = ctx.data.session.get(props.sessionID)?.agent
      const picked = await ctx.ui.dialog.select<string>({
        title: L("Switch session agent", "Cambiar agente de la sesión"),
        current,
        options: list.map((a) => ({
          title: a.name,
          value: a.id,
          description: a.description ?? a.mode,
        })),
      })
      if (!picked) return
      await ctx.client.session.switchAgent({ sessionID: props.sessionID, agent: picked })
      ctx.data.session.invalidate(props.sessionID)
      ctx.ui.toast.show({ message: `${L("Agent", "Agente")}: ${picked}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Agent", "Agente"), message: errorMessage(error), variant: "error" })
    }
  }

  const switchVariant = async () => {
    const list = variants()
    if (list.length === 0) {
      ctx.ui.toast.show({
        message: L("This model exposes no reasoning variants", "Este modelo no expone variantes de reasoning"),
        variant: "info",
      })
      return
    }
    const picked = await ctx.ui.dialog.select<string>({
      title: L("Model reasoning / variant", "Variante / Reasoning del modelo"),
      current: currentVariant() ?? "__default__",
      options: [
        { title: L("Default (model)", "Default (del modelo)"), value: "__default__" },
        ...list.map((v) => ({ title: v, value: v })),
      ],
    })
    if (!picked) return
    const ok = ctx.ui.model.variant.set(picked === "__default__" ? undefined : picked)
    if (ok) ctx.ui.toast.show({ message: `Reasoning: ${picked === "__default__" ? "default" : picked}`, variant: "success" })
  }

  const openModels = () => openModelPicker(ctx, props.sessionID, root(), props.prefs.language)
  const openSettings = () => openNativeSettings(ctx, props.prefs.language)
  const openExtSettings = () => void openExtenderSettings(ctx, props.rpc, props.prefs, props.updatePrefs, props.sessionID)
  const openPlan = () => void openPlanPopup(ctx, props.rpc, props.sessionID, root())
  const openCompact = () => void openCompactionMenu(ctx, props.rpc, props.sessionID, (updated) => setCompCfg(updated))
  const openPrompts = () => void openPromptsDialog(ctx, props.rpc, props.sessionID, props.prefs.language)
  const newSession = () => createNewSession(ctx, root(), props.prefs.language)

  const rename = async () => {
    const session = ctx.data.session.get(props.sessionID) as any
    const title = await ctx.ui.dialog.prompt({ title: L("Rename session", "Renombrar sesión"), value: session?.title ?? "" })
    if (!title || !title.trim()) return
    try {
      await ctx.client.session.update({ sessionID: props.sessionID, title: title.trim() })
      ctx.data.session.invalidate(props.sessionID)
    } catch (error) {
      ctx.ui.toast.show({ title: L("Rename", "Renombrar"), message: errorMessage(error), variant: "error" })
    }
  }

  const interrupt = async () => {
    try {
      await ctx.client.session.interrupt({ sessionID: props.sessionID })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Interrupt", "Interrumpir"), message: errorMessage(error), variant: "error" })
    }
  }

  const more = async () => {
    const picked = await ctx.ui.dialog.select<string>({
      title: L("Session actions", "Acciones de sesión"),
      options: [
        { title: L("⚙ Extender Settings (width, language, HUD, [+])", "⚙ Configuración de Extender (ancho, idioma, HUD, [+])"), value: "extSettings" },
        { title: L("[+] Attach file to chat…", "[+] Adjuntar archivo al chat…"), value: "attach" },
        { title: L("⚡ Quick Prompts (18 English + AI + Online)", "⚡ Biblioteca de Prompts (18 inglés + IA + Online)"), value: "prompts" },
        { title: L("🗜 Compact+ (strategies & Auto mode)", "🗜 Compactar+ (estrategias y modo Auto)"), value: "compact" },
        { title: L("📋 View / edit session plan", "📋 Ver / editar plan de la sesión"), value: "plan" },
        { title: L("🤖 Switch agent", "🤖 Cambiar agente"), value: "agent" },
        { title: L("◆ Switch model", "◆ Cambiar modelo"), value: "models" },
        { title: L("✎ Rename session", "✎ Renombrar sesión"), value: "rename" },
        { title: L("+ New session", "+ Nueva sesión"), value: "new" },
        { title: L("■ Interrupt response", "■ Interrumpir respuesta"), value: "interrupt" },
        { title: L("⚙ OpenCode Settings", "⚙ Ajustes de OpenCode"), value: "settings" },
      ],
    })
    if (picked === "extSettings") openExtSettings()
    if (picked === "attach") openAttach()
    if (picked === "prompts") openPrompts()
    if (picked === "compact") openCompact()
    if (picked === "plan") openPlan()
    if (picked === "agent") void switchAgent()
    if (picked === "models") void openModels()
    if (picked === "rename") void rename()
    if (picked === "new") void newSession()
    if (picked === "interrupt") void interrupt()
    if (picked === "settings") openSettings()
  }

  const bar = () => {
    const pct = metrics().pct
    const filled = Math.round((pct / 100) * 8)
    return `${"█".repeat(filled)}${"░".repeat(8 - filled)} ${pct}%`
  }

  const ctxColor = () => {
    const m = metrics()
    const threshold = compCfg()?.autoTokenThreshold ?? 150_000
    if (m.pct >= 80 || (threshold > 0 && m.used >= threshold)) return c.error
    if (m.pct >= 60 || (threshold > 0 && m.used >= threshold * 0.8)) return c.warning
    return c.muted
  }

  const highCostWarning = () => props.prefs.showTokenWarning !== false && metrics().used >= 150_000

  return (
    <Show when={props.prefs.showContextBar !== false}>
      <box flexDirection="column" width="100%" paddingLeft={1} paddingRight={1} paddingBottom={1} gap={0} flexShrink={0}>
        <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} gap={1}>
          <box flexDirection="row" gap={1} flexShrink={1} minWidth={0}>
            <text fg={ctxColor()} wrapMode="none" truncate>
              {`ctx ${bar()}`}
              <Show when={metrics().limit > 0}>
                <span>{` ${formatTokens(metrics().used)}/${formatTokens(metrics().limit)}`}</span>
              </Show>
            </text>
            <Show when={props.prefs.showCost !== false && metrics().cost > 0}>
              <text fg={c.text} wrapMode="none" flexShrink={0}>
                {`· ${formatCost(metrics().cost)}`}
              </text>
            </Show>
            <Show when={props.prefs.showCache !== false && metrics().cacheHit !== undefined}>
              <text fg={metrics().cacheHit! >= 60 ? c.success : c.warning} wrapMode="none" flexShrink={0}>
                {`· ⚡${metrics().cacheHit}% ${L("cache", "caché")}`}
              </text>
            </Show>
            <Show when={highCostWarning()}>
              <text fg={c.error} wrapMode="none" flexShrink={0}>
                {" ⚠ >150k"}
              </text>
            </Show>
          </box>
          <Show when={compCfg()}>
            {(cfg) => (
              <text fg={cfg().auto ? c.success : c.muted} wrapMode="none" flexShrink={0}>
                {cfg().auto ? `AUTO ${cfg().autoTokenThreshold > 0 ? formatTokens(cfg().autoTokenThreshold) : `${cfg().autoPercentThreshold}%`}` : "AUTO OFF"}
              </text>
            )}
          </Show>
        </box>

        <box flexDirection="row" flexWrap="wrap" gap={1} flexShrink={0} marginTop={0}>
          <ActionButton theme={ctx.theme} label={L("+ File", "+ Archivo")} variant="accent" onPress={openAttach} />
          <ActionButton theme={ctx.theme} label={`⚡ ${currentAgentLabel()}`} onPress={() => void switchAgent()} />
          <ActionButton theme={ctx.theme} label={`◆ ${currentModelShort()}`} onPress={() => void openModels()} />
          <Show when={variants().length > 0}>
            <ActionButton theme={ctx.theme} label={`◇ ${currentVariant() ?? "auto"}`} onPress={() => void switchVariant()} />
          </Show>
          <ActionButton theme={ctx.theme} label={L("Compact+", "Compactar+")} variant="primary" onPress={openCompact} />
          <ActionButton theme={ctx.theme} label="Plan" onPress={openPlan} />
          <ActionButton theme={ctx.theme} label="Prompts" onPress={openPrompts} />
          <ActionButton theme={ctx.theme} label="⚙" compact onPress={openExtSettings} />
          <ActionButton theme={ctx.theme} label="⋯" onPress={() => void more()} />
        </box>
      </box>
    </Show>
  )
}
