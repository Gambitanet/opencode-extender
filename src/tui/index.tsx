import { Plugin } from "@opencode/plugin/tui"
import { resolveCompactionPolicy } from "../compaction-policy.js"
import { extenderClient } from "../rpc.js"
import { createNewSession, getTerminalColumns, openModelPicker, openNativeSettings } from "./actions.js"
import { openOnlineAgentSearch } from "./agents.js"
import { openCompactionMenu } from "./compaction.js"
import { ContextBar } from "./context-bar.js"
import { openFilePicker } from "./file-picker.js"
import { openOnlineMcpSearch, openOnlineSkillSearch } from "./hub-dialog.js"
import { setActiveLanguagePref, tr } from "./i18n.js"
import { openPlanPopup } from "./plan.js"
import { PromptAttachButton } from "./prompt-attach.js"
import { openPromptsDialog } from "./prompts.js"
import { openExtenderSettings } from "./settings.js"
import { Sidebar } from "./sidebar.js"
import { TabMenuHost } from "./tab-menu.js"
import { DEFAULT_UI_STATE, UI_STORE_KEY, UI_TABS, resolveSidebarWidth, tabLabel, type UiState } from "./ui.js"
import { compactionModeLabel, currentSessionID, formatTokens, sessionRoot } from "./util.js"

export default Plugin.define({
  id: "extender.tui",
  setup(context) {
    const rpc = extenderClient(context.client)
    const configuredWidth =
      typeof context.options?.sidebarWidth === "number" && Number.isFinite(context.options.sidebarWidth)
        ? Math.round(context.options.sidebarWidth)
        : DEFAULT_UI_STATE.sidebarWidth

    const [ui, updateUi] = context.storage.store<UiState>(UI_STORE_KEY, {
      initial: {
        ...DEFAULT_UI_STATE,
        sidebarWidth: configuredWidth,
      },
    })

    if (ui.defaultTab && ui.defaultTab !== "last" && ui.tab !== ui.defaultTab) {
      void updateUi((draft) => {
        draft.tab = ui.defaultTab as UiState["tab"]
      }).catch(() => undefined)
    }

    setActiveLanguagePref(ui.language)
    const L = (en: string, es: string) => tr(ui.language, en, es)

    let focusSidebarFn: () => void = () => undefined
    let focusSearchFn: () => void = () => undefined
    const focusControl = {
      registerFocus: (fn: () => void) => {
        focusSidebarFn = fn
      },
      registerSearch: (fn: () => void) => {
        focusSearchFn = fn
      },
    }

    const showTab = (tab: UiState["tab"], focus = false) => {
      void updateUi((draft) => {
        draft.tab = tab
      }).catch(() => undefined)
      if (focus) setTimeout(() => focusSidebarFn(), 20)
    }

    const adjustSidebarWidth = (delta: number) => {
      const current = resolveSidebarWidth(getTerminalColumns(context), ui.sidebarWidth, context.options?.sidebarWidth)
      const next = Math.min(90, Math.max(36, current + delta))
      void updateUi((draft) => {
        draft.sidebarWidth = next
      }).catch(() => undefined)
      context.ui.toast.show({
        message: L(`Sidebar width: ${next} cols`, `Ancho sidebar: ${next} cols`),
        variant: "info",
        duration: 1800,
      })
    }

    const openAttach = () => {
      const id = currentSessionID(context)
      if (!id) {
        context.ui.toast.show({
          message: L("Open a session to attach files", "Abre una sesión para adjuntar archivos"),
          variant: "warning",
        })
        return
      }
      openFilePicker(context, rpc, {
        sessionID: id,
        initialDir: sessionRoot(context, id) || "~",
        mode: "attach",
        initialShowHidden: Boolean(ui.showHiddenFiles),
        language: ui.language,
      })
    }

    // --- Auto-compactación inteligente (Compact+ modo Auto) ---
    const lastAutoCompact = new Map<string, number>()
    const stopIdleListener = context.data.on("session.idle", (event: any) => {
      const sessionID = String(event?.data?.sessionID ?? "")
      if (!sessionID) return
      const now = Date.now()

      void (async () => {
        try {
          const cfg = await rpc.compactionGet()

          const messages = context.data.session.message.list(sessionID) ?? []
          let tokens: any
          for (let i = messages.length - 1; i >= 0; i--) {
            const m = messages[i] as any
            if (m.type === "assistant" && m.tokens) {
              tokens = m.tokens
              break
            }
          }
          if (!tokens) return

          const used =
            Number(tokens.input ?? 0) +
            Number(tokens.cache?.read ?? 0) +
            Number(tokens.cache?.write ?? 0) +
            Number(tokens.output ?? 0)
          if (used <= 0) return

          const dir = sessionRoot(context, sessionID)
          const models = dir ? (context.data.location.model.list({ directory: dir }) ?? []) : []
          const session = context.data.session.get(sessionID) as any
          const modelMeta = session?.model
            ? models.find(
                (m: any) =>
                  m.providerID === session.model.providerID &&
                  (m.modelID === session.model.id || m.modelID === session.model.modelID),
              )
            : undefined
          const limit = Number((modelMeta as any)?.limit?.context ?? 0)
          const pct = limit > 0 ? Math.round((used / limit) * 100) : 0

          const policy = resolveCompactionPolicy(cfg, modelMeta as any)
          if (!policy.auto) return
          if (policy.minTokens > 0 && used < policy.minTokens) return
          if (now - (lastAutoCompact.get(sessionID) ?? 0) < policy.cooldownMs) return

          const hit = policy.usePercentThreshold
            ? (policy.thresholdTokens > 0 && used >= policy.thresholdTokens) ||
              (limit > 0 && pct >= policy.thresholdPercent)
            : used >= policy.thresholdTokens
          if (!hit) return

          lastAutoCompact.set(sessionID, Date.now())
          await rpc.compactionPrepare({
            sessionID,
            strategy: policy.strategy,
            pruneBeforeCompact: policy.pruneBeforeCompact,
            keepRecentTurns: policy.keepRecentTurns,
          })
          await context.client.session.compact({ sessionID })
          const modeName =
            policy.profile === "custom" ? policy.strategy : compactionModeLabel(policy.profile)
          const cap = policy.thresholdTokens > 0 ? ` (${formatTokens(policy.thresholdTokens)})` : ""
          context.ui.toast.show({
            title: "Compact+ AUTO",
            message: `${formatTokens(used)} tokens (${pct}%) → ${modeName}${cap}`,
            variant: "info",
            duration: 5000,
          })
        } catch {
          // silencioso si la sesión se cerró o el servidor no responde
        }
      })()
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 5,
      commands: [
        {
          id: "extender.config",
          title: L("Extender: settings (sidebar width, language, HUD, [+])", "Extender: configuración (ancho sidebar, idioma, HUD, [+])"),
          group: "Extender",
          bind: "alt+e",
          palette: true,
          slash: { name: "extender-settings", aliases: ["ext-config", "sidebar-width"] },
          run: () => void openExtenderSettings(context, rpc, ui, updateUi, currentSessionID(context)),
        },
        {
          id: "extender.sidebar.wider",
          title: L("Extender: widen sidebar (+4 cols)", "Extender: ensanchar sidebar (+4 cols)"),
          group: "Extender",
          bind: "alt+w",
          palette: true,
          run: () => adjustSidebarWidth(4),
        },
        {
          id: "extender.sidebar.narrower",
          title: L("Extender: narrow sidebar (-4 cols)", "Extender: estrechar sidebar (-4 cols)"),
          group: "Extender",
          bind: "alt+n",
          palette: true,
          run: () => adjustSidebarWidth(-4),
        },
        {
          id: "extender.attach",
          title: L("Extender: attach file to chat (+)", "Extender: adjuntar archivo al chat (+)"),
          group: "Extender",
          bind: "alt+a",
          palette: true,
          slash: { name: "attach", aliases: ["archivo", "subir"] },
          enabled: () => !!currentSessionID(context),
          run: openAttach,
        },
        {
          id: "extender.prompts",
          title: L("Extender: quick prompts library (English + AI + online)", "Extender: biblioteca de prompts (inglés + IA + online)"),
          group: "Extender",
          bind: "alt+p",
          palette: true,
          slash: { name: "prompts", aliases: ["plantillas"] },
          run: () => void openPromptsDialog(context, rpc, currentSessionID(context), ui.language),
        },
        {
          id: "extender.compact-plus",
          title: L("Extender: Compact+ (token savings & Auto mode)", "Extender: Compactar+ (ahorro de tokens y modo Auto)"),
          group: "Extender",
          bind: "alt+c",
          palette: true,
          slash: { name: "compact-plus" },
          enabled: () => !!currentSessionID(context),
          run: () => {
            const id = currentSessionID(context)
            if (id) void openCompactionMenu(context, rpc, id)
          },
        },
        {
          id: "extender.sidebar.focus",
          title: L("Extender: focus sidebar for keyboard navigation", "Extender: enfocar sidebar para navegar con teclado"),
          group: "Extender",
          bind: "alt+s",
          palette: true,
          run: () => focusSidebarFn(),
        },
        {
          id: "extender.sidebar.search-focus",
          title: L("Extender: focus sidebar search", "Extender: enfocar buscador de la sidebar"),
          group: "Extender",
          bind: "alt+f",
          palette: true,
          run: () => focusSearchFn(),
        },
        {
          id: "extender.hub-agents",
          title: L("Jes Extender: search & install Agents online", "Jes Extender: buscar e instalar Agentes en internet"),
          group: "Extender",
          palette: true,
          slash: { name: "hub-agents", arguments: true },
          run: (input?: string) =>
            void openOnlineAgentSearch(
              context,
              rpc,
              sessionRoot(context, currentSessionID(context)),
              input ?? "",
              undefined,
              Boolean(input?.trim()),
              ui.hubLimit ?? DEFAULT_UI_STATE.hubLimit,
              ui.language,
            ),
        },
        {
          id: "extender.hub-skills",
          title: L("Extender: search & install Skills online", "Extender: buscar e instalar Skills en internet"),
          group: "Extender",
          palette: true,
          slash: { name: "hub-skills", arguments: true },
          run: (input?: string) =>
            void openOnlineSkillSearch(
              context,
              rpc,
              sessionRoot(context, currentSessionID(context)),
              input ?? "",
              undefined,
              Boolean(input?.trim()),
              ui.hubLimit ?? DEFAULT_UI_STATE.hubLimit,
              ui.language,
            ),
        },
        {
          id: "extender.hub-mcp",
          title: L("Extender: search & install MCP servers online", "Extender: buscar e instalar MCP en internet"),
          group: "Extender",
          palette: true,
          slash: { name: "hub-mcp", arguments: true },
          run: (input?: string) =>
            void openOnlineMcpSearch(
              context,
              rpc,
              sessionRoot(context, currentSessionID(context)),
              input ?? "",
              undefined,
              Boolean(input?.trim()),
              ui.hubLimit ?? DEFAULT_UI_STATE.hubLimit,
              ui.language,
            ),
        },
        {
          id: "extender.plan",
          title: L("Extender: view session plan", "Extender: ver plan de la sesión"),
          group: "Extender",
          palette: true,
          slash: { name: "plan-view" },
          enabled: () => !!currentSessionID(context),
          run: () => {
            const id = currentSessionID(context)
            if (id) void openPlanPopup(context, rpc, id, sessionRoot(context, id))
          },
        },
        {
          id: "extender.new-session",
          title: L("Extender: new session in current project", "Extender: nueva sesión en el proyecto actual"),
          group: "Extender",
          palette: true,
          run: () => void createNewSession(context, sessionRoot(context, currentSessionID(context)), ui.language),
        },
        {
          id: "extender.settings",
          title: L("Extender: OpenCode settings", "Extender: ajustes de OpenCode"),
          group: "Extender",
          palette: true,
          run: () => openNativeSettings(context, ui.language),
        },
        {
          id: "extender.models",
          title: L("Extender: switch model", "Extender: modelos"),
          group: "Extender",
          palette: true,
          run: () => {
            const id = currentSessionID(context)
            if (id) void openModelPicker(context, id, sessionRoot(context, id), ui.language)
          },
        },
        ...UI_TABS.map((tab, index) => ({
          id: `extender.tab.${tab.id}`,
          title: `Extender: ${tabLabel(tab, ui.language)}`,
          group: "Extender",
          bind: `alt+${index + 1}`,
          palette: true as const,
          run: () => showTab(tab.id, true),
        })),
      ],
    }))

    // 1. Sidebar configurable, amplia y navegable con teclado (Session/Sesión / Agent / MCP / Skill / Files / Git / Run).
    const stopSidebar = context.ui.slot({
      replace: "sidebar.content",
      render: (input) => (
        <Sidebar
          context={context}
          sessionID={input.sessionID}
          rpc={rpc}
          prefs={ui}
          updatePrefs={updateUi}
          focusControl={focusControl}
        />
      ),
    })

    // 2. Barra HUD configurable de contexto, coste, caché y controles rápidos encima del composer.
    const stopContextBar = context.ui.slot({
      append: "session.composer.top",
      render: (input) => (
        <ContextBar context={context} rpc={rpc} sessionID={input.sessionID} prefs={ui} updatePrefs={updateUi} />
      ),
    })

    // 3. Botón [+] configurable (dentro del cuadro de texto, footer u oculto) + control de métricas del footer.
    const stopAttach = context.ui.slot({
      prepend: "prompt.footer",
      render: (input) => <PromptAttachButton context={context} rpc={rpc} prefs={ui} sessionID={input.sessionID} />,
    })

    // 4. Host global del menú contextual estilo Firefox de las pestañas nativas (visible en cualquier layout).
    const stopTabMenu = context.ui.slot({
      append: "app",
      render: () => <TabMenuHost context={context} prefs={ui} />,
    })

    return () => {
      stopIdleListener()
      stopSidebar()
      stopContextBar()
      stopAttach()
      stopTabMenu()
    }
  },
})
