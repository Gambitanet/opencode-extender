import type { Plugin } from "@opencode/plugin/tui"
import { BoxRenderable, MouseButton, TextRenderable, type Renderable } from "@opentui/core"
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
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
import { deferAction, errorMessage, formatCost, formatTokens, sessionRoot } from "./util.js"

const WORKING_BANNER_ID = "extender-top-working-banner"
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  return `${min}m ${String(rem).padStart(2, "0")}s`
}

function hasScrollboxChild(node: any): boolean {
  if (!node || typeof node.getChildren !== "function") return false
  for (const child of node.getChildren()) {
    if (typeof child?.id === "string" && child.id.startsWith("scrollbox")) return true
    if (typeof child?.getChildren === "function") {
      for (const grand of child.getChildren()) {
        if (typeof grand?.id === "string" && grand.id.startsWith("scrollbox")) return true
      }
    }
  }
  return false
}

function isDescendant(ancestor: any, node: any): boolean {
  let cur = node
  for (let i = 0; i < 12 && cur; i++) {
    if (cur === ancestor) return true
    cur = cur.parent
  }
  return false
}

function findChatParts(anchor: any): { column: any; nativeStatusRow?: any } | undefined {
  let cur = anchor
  for (let i = 0; i < 7 && cur; i++) {
    cur = cur.parent
    if (!cur || typeof cur.getChildren !== "function") continue
    const kids = cur.getChildren()
    if (kids.length >= 2 && hasScrollboxChild(kids[0])) {
      const nativeStatusRow = kids.find(
        (child: any) => child !== kids[0] && child?.id !== WORKING_BANNER_ID && !isDescendant(child, anchor),
      )
      return { column: cur, nativeStatusRow }
    }
  }
  return undefined
}

/**
 * Barra compacta de controles rápidos encima del chat + indicador animado "Trabajando…"
 * montado en la PARTE SUPERIOR del área de chat (encima de los mensajes).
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

  let anchorEl: any
  let chatColumn: any
  let nativeStatusRow: any
  let bannerBox: BoxRenderable | undefined
  let statusText: TextRenderable | undefined
  let stopBtnText: TextRenderable | undefined
  let tickTimer: ReturnType<typeof setInterval> | undefined
  let frame = 0
  let startedAt = 0

  const root = createMemo(() => sessionRoot(ctx, props.sessionID))
  const location = createMemo(() => ({ directory: root() }))
  const [compCfg, setCompCfg] = createSignal<CompactionConfig>()
  const [eventRunning, setEventRunning] = createSignal(false)
  const isRunning = createMemo(() => ctx.data.session.status(props.sessionID) === "running" || eventRunning())

  const loadCompactionCfg = () => {
    void props.rpc
      .compactionGet()
      .then((cfg) => setCompCfg(cfg))
      .catch(() => undefined)
  }

  const selectedModel = createMemo(() => {
    const current = ctx.ui.model.current()
    const models = ctx.data.location.model.list(location()) ?? []
    if (current) {
      const found = models.find((m: any) => m.providerID === current.providerID && m.modelID === current.modelID)
      if (found) return found
    }
    const session = ctx.data.session.get(props.sessionID) as any
    if (session?.model) {
      return models.find(
        (m: any) =>
          m.providerID === session.model.providerID &&
          (m.modelID === session.model.id || m.modelID === session.model.modelID),
      )
    }
    return undefined
  })

  const currentModelShort = createMemo(() => {
    const current = ctx.ui.model.current()
    const meta = selectedModel() as any
    const label = meta?.name || current?.modelID || L("Model", "Modelo")
    return label.length > 13 ? `${label.slice(0, 12)}…` : label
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

  const interrupt = async () => {
    try {
      await ctx.client.session.interrupt({ sessionID: props.sessionID })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Interrupt", "Interrumpir"), message: errorMessage(error), variant: "error" })
    }
  }

  const updateBannerText = () => {
    if (!statusText || !stopBtnText) return
    const spin = SPINNER_FRAMES[frame % SPINNER_FRAMES.length]
    const elapsed = formatElapsed(Date.now() - startedAt)
    const agent = currentAgentLabel()
    const model = currentModelShort()
    statusText.content = `${spin} ${L("Working…", "Trabajando…")} ${elapsed} · ${agent} · ${model}`
    stopBtnText.content = L("Ctrl+B bg · [■ Stop]", "Ctrl+B fondo · [■ Detener]")
  }

  const stopTicker = () => {
    if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = undefined
    }
  }

  const detachBanner = () => {
    stopTicker()
    if (nativeStatusRow) {
      try {
        nativeStatusRow.visible = true
      } catch {
        // ignorar
      }
    }
    if (chatColumn && bannerBox) {
      try {
        chatColumn.remove(bannerBox)
      } catch {
        // el contenedor pudo destruirse antes
      }
    }
    chatColumn = undefined
    nativeStatusRow = undefined
    bannerBox = undefined
    statusText = undefined
    stopBtnText = undefined
  }

  const ensureBannerMounted = () => {
    if (bannerBox || !anchorEl) return
    const parts = findChatParts(anchorEl)
    const column = parts?.column
    if (!column || typeof column.add !== "function") return
    nativeStatusRow = parts?.nativeStatusRow

    // Limpiar posible remanente tras hot-reload
    const existing = (typeof column.getChildren === "function" ? column.getChildren() : []).find(
      (child: any) => child?.id === WORKING_BANNER_ID,
    )
    if (existing) {
      try {
        column.remove(existing)
      } catch {
        // ignorar
      }
    }

    const box = new BoxRenderable(ctx.renderer, {
      id: WORKING_BANNER_ID,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      width: "100%",
      height: 0,
      visible: false,
      flexShrink: 0,
      paddingLeft: 2,
      paddingRight: 2,
      backgroundColor: c.bgHigh ?? c.bgRaised ?? "#282828",
    })

    const leftText = new TextRenderable(ctx.renderer, {
      id: `${WORKING_BANNER_ID}-text`,
      content: "",
      fg: c.accent,
      wrapMode: "none",
      truncate: true,
      flexGrow: 1,
      minWidth: 0,
    })

    let stopArmed = false
    const rightBtn = new BoxRenderable(ctx.renderer, {
      id: `${WORKING_BANNER_ID}-stop`,
      flexShrink: 0,
      height: 1,
      paddingLeft: 1,
      onMouseDown(event) {
        if (event.button !== MouseButton.LEFT) return
        event.preventDefault()
        event.stopPropagation()
        stopArmed = true
      },
      onMouseUp(event) {
        if (event.button !== MouseButton.LEFT) return
        event.preventDefault()
        event.stopPropagation()
        if (!stopArmed) return
        stopArmed = false
        deferAction(() => void interrupt())
      },
      onMouseOut() {
        stopArmed = false
      },
    })

    const rightText = new TextRenderable(ctx.renderer, {
      id: `${WORKING_BANNER_ID}-stop-text`,
      content: L("[■ Stop]", "[■ Detener]"),
      fg: c.error,
      wrapMode: "none",
    })
    rightBtn.add(rightText)
    box.add(leftText)
    box.add(rightBtn)

    // Índice 0: parte superior del chat, encima de la lista de mensajes
    column.add(box, 0)
    chatColumn = column
    bannerBox = box
    statusText = leftText
    stopBtnText = rightText
  }

  const syncWorkingBanner = () => {
    const enabled = props.prefs.showWorkingBanner !== false
    const show = isRunning() && enabled
    if (nativeStatusRow) {
      try {
        nativeStatusRow.visible = !show
      } catch {
        // ignorar
      }
    }
    if (show) {
      ensureBannerMounted()
      if (!bannerBox) return
      if (nativeStatusRow) {
        try {
          nativeStatusRow.visible = false
        } catch {
          // ignorar
        }
      }
      if (!startedAt) startedAt = Date.now()
      bannerBox.height = 1
      bannerBox.visible = true
      updateBannerText()
      try {
        bannerBox.requestRender()
        chatColumn?.requestRender?.()
      } catch {
        // ignorar
      }
      if (!tickTimer) {
        tickTimer = setInterval(() => {
          frame = (frame + 1) % SPINNER_FRAMES.length
          updateBannerText()
          try {
            statusText?.requestRender()
          } catch {
            // ignorar
          }
        }, 100)
      }
      return
    }
    stopTicker()
    startedAt = 0
    if (bannerBox) {
      bannerBox.height = 0
      bannerBox.visible = false
      try {
        bannerBox.requestRender()
        chatColumn?.requestRender?.()
      } catch {
        // ignorar
      }
    }
  }

  onMount(() => {
    void ctx.data.location.model.sync(location()).catch(() => undefined)
    void ctx.data.location.agent.sync(location()).catch(() => undefined)
    loadCompactionCfg()
    const stopStart = ctx.data.on("session.execution.started", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") === props.sessionID) setEventRunning(true)
    })
    const stopStatus = ctx.data.on("session.status", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") !== props.sessionID) return
      const st = String(ev?.data?.status?.type ?? ev?.data?.status ?? "")
      if (st === "busy" || st === "running") setEventRunning(true)
      else if (st === "idle") setEventRunning(false)
    })
    const stopIdle = ctx.data.on("session.idle", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") === props.sessionID) setEventRunning(false)
    })
    const stopDone = ctx.data.on("session.execution.succeeded", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") === props.sessionID) setEventRunning(false)
    })
    const stopInt = ctx.data.on("session.execution.interrupted", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") === props.sessionID) setEventRunning(false)
    })
    const stopFail = ctx.data.on("session.execution.failed", (ev: any) => {
      if (String(ev?.data?.sessionID ?? "") === props.sessionID) setEventRunning(false)
    })

    const t1 = setTimeout(() => {
      ensureBannerMounted()
      syncWorkingBanner()
    }, 40)
    const t2 = setTimeout(() => {
      ensureBannerMounted()
      syncWorkingBanner()
    }, 220)
    onCleanup(() => {
      stopStart()
      stopStatus()
      stopIdle()
      stopDone()
      stopInt()
      stopFail()
      clearTimeout(t1)
      clearTimeout(t2)
      detachBanner()
    })
  })

  createEffect(() => {
    const id = props.sessionID
    void ctx.data.session.status(id)
    void ctx.data.session.message.sync(id).catch(() => undefined)
    setEventRunning(ctx.data.session.status(id) === "running")
  })

  createEffect(() => {
    void props.sessionID
    void isRunning()
    void props.prefs.showWorkingBanner
    void props.prefs.language
    syncWorkingBanner()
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

  const more = async () => {
    const picked = await ctx.ui.dialog.select<string>({
      title: L("Session actions", "Acciones de sesión"),
      options: [
        { title: L("⚙ Extender Settings (width, language, [+], banner)", "⚙ Configuración de Extender (ancho, idioma, [+], banner)"), value: "extSettings" },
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

  return (
    <box ref={(el: Renderable) => (anchorEl = el)} flexDirection="column" width="100%" flexShrink={0}>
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
                  {cfg().auto
                    ? `AUTO ${cfg().autoTokenThreshold > 0 ? formatTokens(cfg().autoTokenThreshold) : `${cfg().autoPercentThreshold}%`}`
                    : "AUTO OFF"}
                </text>
              )}
            </Show>
          </box>

          <box flexDirection="row" flexWrap="wrap" gap={1} flexShrink={0} marginTop={0}>
            <ActionButton theme={ctx.theme} label={L("File", "Archivo")} variant="accent" compact onPress={openAttach} />
            <ActionButton theme={ctx.theme} label={`⚡${currentAgentLabel()}`} compact onPress={() => void switchAgent()} />
            <ActionButton theme={ctx.theme} label={`◆${currentModelShort()}`} compact onPress={() => void openModels()} />
            <Show when={variants().length > 0}>
              <ActionButton theme={ctx.theme} label={`◇${currentVariant() ?? "auto"}`} compact onPress={() => void switchVariant()} />
            </Show>
            <ActionButton theme={ctx.theme} label="Compact+" variant="primary" compact onPress={openCompact} />
            <ActionButton theme={ctx.theme} label="Plan" compact onPress={openPlan} />
            <ActionButton theme={ctx.theme} label="Prompts" compact onPress={openPrompts} />
            <ActionButton theme={ctx.theme} label="⚙" compact onPress={openExtSettings} />
            <ActionButton theme={ctx.theme} label="⋯" compact onPress={() => void more()} />
          </box>
        </box>
      </Show>
    </box>
  )
}
