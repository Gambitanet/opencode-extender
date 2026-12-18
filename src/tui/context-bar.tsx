import type { Plugin } from "@opencode/plugin/tui"
import { Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { CompactionConfig, TuiPlusClient } from "../rpc.js"
import { openCompactionMenu } from "./compaction.js"
import { ActionButton } from "./components.js"
import { openFilePicker } from "./file-picker.js"
import { openPlanPopup } from "./plan.js"
import { openPromptsDialog } from "./prompts.js"
import { palette } from "./ui.js"
import { errorMessage, formatCost, formatTokens, openSession, sessionRoot } from "./util.js"

/**
 * Barra HUD encima del chat:
 * - Fila 1: barra de contexto, tokens, coste ($), hit-rate del prompt cache (⚡%) y estado Auto de Compactar+.
 * - Fila 2: chips clicables (+, Agente, Modelo, Reasoning/Variante, Compactar+, Plan, Prompts, ⋯).
 */
export function ContextBar(props: { context: Plugin.Context; rpc: TuiPlusClient; sessionID: string }) {
  const ctx = props.context
  const c = palette(ctx.theme)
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
    const label = meta?.name || current?.modelID || "Modelo"
    return label.length > 18 ? `${label.slice(0, 17)}…` : label
  })

  const currentAgentLabel = createMemo(() => {
    const session = ctx.data.session.get(props.sessionID)
    const id = session?.agent
    const list = ctx.data.location.agent.list(location()) ?? []
    const found = list.find((a) => a.id === id)
    return found?.name || id || "Agente"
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

  const hasCommand = (id: string) => ctx.keymap.commands().some((command) => command.id === id)

  const openAttach = () => {
    openFilePicker(ctx, props.rpc, {
      sessionID: props.sessionID,
      initialDir: root() || "~",
      mode: "attach",
    })
  }

  const switchAgent = async () => {
    try {
      await ctx.data.location.agent.sync(location())
      const list = (ctx.data.location.agent.list(location()) ?? []).filter((a) => !a.hidden && a.mode !== "subagent")
      if (list.length === 0) {
        ctx.ui.toast.show({ message: "No hay agentes disponibles", variant: "info" })
        return
      }
      const current = ctx.data.session.get(props.sessionID)?.agent
      const picked = await ctx.ui.dialog.select<string>({
        title: "Cambiar agente de la sesión",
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
      ctx.ui.toast.show({ message: `Agente: ${picked}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Agente", message: errorMessage(error), variant: "error" })
    }
  }

  const switchVariant = async () => {
    const list = variants()
    if (list.length === 0) {
      ctx.ui.toast.show({ message: "Este modelo no expone variantes de reasoning", variant: "info" })
      return
    }
    const picked = await ctx.ui.dialog.select<string>({
      title: "Variante / Reasoning del modelo",
      current: currentVariant() ?? "__default__",
      options: [
        { title: "Default (del modelo)", value: "__default__" },
        ...list.map((v) => ({ title: v, value: v })),
      ],
    })
    if (!picked) return
    const ok = ctx.ui.model.variant.set(picked === "__default__" ? undefined : picked)
    if (ok) ctx.ui.toast.show({ message: `Reasoning: ${picked === "__default__" ? "default" : picked}`, variant: "success" })
  }

  const openModels = async () => {
    if (hasCommand("model.list")) {
      ctx.keymap.dispatch("model.list")
      return
    }
    try {
      await ctx.data.location.model.sync(location())
      const models = (ctx.data.location.model.list(location()) ?? []).filter((model: any) => model.enabled !== false)
      const picked = await ctx.ui.dialog.select<{ id: string; providerID: string }>({
        title: "Modelos",
        options: models.map((model: any) => ({
          title: `${model.providerID}/${model.modelID}`,
          value: { id: model.modelID, providerID: model.providerID },
          description: model.name,
          category: model.providerID,
        })),
        search: (text, options) => {
          const needle = text.toLowerCase()
          return options.filter((option) => option.title.toLowerCase().includes(needle))
        },
      })
      if (!picked) return
      await ctx.client.session.switchModel({ sessionID: props.sessionID, model: picked })
      ctx.ui.toast.show({ message: "Modelo cambiado", variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Modelos", message: errorMessage(error), variant: "error" })
    }
  }

  const openSettings = () => {
    if (hasCommand("opencode.settings")) ctx.keymap.dispatch("opencode.settings")
    else ctx.ui.toast.show({ message: "Ajustes: pulsa Ctrl+P y elige Open settings", variant: "info" })
  }

  const openPlan = () => {
    void openPlanPopup(ctx, props.rpc, props.sessionID, root())
  }

  const openCompact = () => {
    void openCompactionMenu(ctx, props.rpc, props.sessionID, (updated) => setCompCfg(updated))
  }

  const openPrompts = () => {
    void openPromptsDialog(ctx, props.rpc, props.sessionID)
  }

  const newSession = async () => {
    try {
      const directory = root()
      const created: any = await ctx.client.session.create(directory ? { location: { directory } } : {})
      if (created?.id) openSession(ctx, String(created.id))
    } catch (error) {
      ctx.ui.toast.show({ title: "Nueva sesión", message: errorMessage(error), variant: "error" })
    }
  }

  const rename = async () => {
    const session = ctx.data.session.get(props.sessionID) as any
    const title = await ctx.ui.dialog.prompt({ title: "Renombrar sesión", value: session?.title ?? "" })
    if (!title || !title.trim()) return
    try {
      await ctx.client.session.update({ sessionID: props.sessionID, title: title.trim() })
      ctx.data.session.invalidate(props.sessionID)
    } catch (error) {
      ctx.ui.toast.show({ title: "Renombrar", message: errorMessage(error), variant: "error" })
    }
  }

  const interrupt = async () => {
    try {
      await ctx.client.session.interrupt({ sessionID: props.sessionID })
    } catch (error) {
      ctx.ui.toast.show({ title: "Interrumpir", message: errorMessage(error), variant: "error" })
    }
  }

  const more = async () => {
    const picked = await ctx.ui.dialog.select<string>({
      title: "Acciones de sesión",
      options: [
        { title: "＋ Adjuntar archivo al chat…", value: "attach" },
        { title: "⚡ Biblioteca de Prompts rápidos", value: "prompts" },
        { title: "🗜 Compactar+ (estrategias y modo Auto)", value: "compact" },
        { title: "📋 Ver / editar plan de la sesión", value: "plan" },
        { title: "🤖 Cambiar agente", value: "agent" },
        { title: "◆ Cambiar modelo", value: "models" },
        { title: "✎ Renombrar sesión", value: "rename" },
        { title: "+ Nueva sesión", value: "new" },
        { title: "■ Interrumpir respuesta", value: "interrupt" },
        { title: "⚙ Ajustes de OpenCode", value: "settings" },
      ],
    })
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

  const highCostWarning = () => {
    const used = metrics().used
    return used >= 150_000
  }

  return (
    <box flexDirection="column" width="100%" paddingLeft={1} paddingRight={1} paddingBottom={1} gap={0} flexShrink={0}>
      <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} gap={1}>
        <box flexDirection="row" gap={1} flexShrink={1} minWidth={0}>
          <text fg={ctxColor()} wrapMode="none" truncate>
            {`ctx ${bar()}`}
            <Show when={metrics().limit > 0}>
              <span>{` ${formatTokens(metrics().used)}/${formatTokens(metrics().limit)}`}</span>
            </Show>
          </text>
          <Show when={metrics().cost > 0}>
            <text fg={c.text} wrapMode="none" flexShrink={0}>
              {`· ${formatCost(metrics().cost)}`}
            </text>
          </Show>
          <Show when={metrics().cacheHit !== undefined}>
            <text fg={metrics().cacheHit! >= 60 ? c.success : c.warning} wrapMode="none" flexShrink={0}>
              {`· ⚡${metrics().cacheHit}% caché`}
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
        <ActionButton theme={ctx.theme} label="＋ Archivo" variant="accent" onPress={openAttach} />
        <ActionButton theme={ctx.theme} label={`⚡ ${currentAgentLabel()}`} onPress={() => void switchAgent()} />
        <ActionButton theme={ctx.theme} label={`◆ ${currentModelShort()}`} onPress={() => void openModels()} />
        <Show when={variants().length > 0}>
          <ActionButton theme={ctx.theme} label={`◇ ${currentVariant() ?? "auto"}`} onPress={() => void switchVariant()} />
        </Show>
        <ActionButton theme={ctx.theme} label="Compactar+" variant="primary" onPress={openCompact} />
        <ActionButton theme={ctx.theme} label="Plan" onPress={openPlan} />
        <ActionButton theme={ctx.theme} label="Prompts" onPress={openPrompts} />
        <ActionButton theme={ctx.theme} label="⋯" onPress={() => void more()} />
      </box>
    </box>
  )
}
