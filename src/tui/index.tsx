import { Plugin } from "@opencode/plugin/tui"
import { extenderClient } from "../rpc.js"
import { openCompactionMenu } from "./compaction.js"
import { ContextBar } from "./context-bar.js"
import { openFilePicker } from "./file-picker.js"
import { openOnlineMcpSearch, openOnlineSkillSearch } from "./hub-dialog.js"
import { openPlanPopup } from "./plan.js"
import { PromptAttachButton } from "./prompt-attach.js"
import { openPromptsDialog } from "./prompts.js"
import { Sidebar } from "./sidebar.js"
import { UI_STORE_KEY, UI_TABS, type UiState } from "./ui.js"
import { currentSessionID, errorMessage, formatTokens, openSession, sessionRoot } from "./util.js"

export default Plugin.define({
  id: "extender.tui",
  setup(context) {
    const rpc = extenderClient(context.client)
    const [ui, updateUi] = context.storage.store<UiState>(UI_STORE_KEY, { initial: { tab: "sessions" } })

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

    const newSession = async () => {
      try {
        const id = currentSessionID(context)
        const directory = sessionRoot(context, id)
        const created: any = await context.client.session.create(directory ? { location: { directory } } : {})
        if (created?.id) openSession(context, String(created.id))
      } catch (error) {
        context.ui.toast.show({ title: "Nueva sesión", message: errorMessage(error), variant: "error" })
      }
    }

    const openAttach = () => {
      const id = currentSessionID(context)
      if (!id) {
        context.ui.toast.show({ message: "Abre una sesión para adjuntar archivos", variant: "warning" })
        return
      }
      openFilePicker(context, rpc, {
        sessionID: id,
        initialDir: sessionRoot(context, id) || "~",
        mode: "attach",
      })
    }

    // --- Auto-compactación inteligente (Compactar+ modo Auto) ---
    const lastAutoCompact = new Map<string, number>()
    const stopIdleListener = context.data.on("session.idle", (event: any) => {
      const sessionID = String(event?.data?.sessionID ?? "")
      if (!sessionID) return
      const now = Date.now()
      if (now - (lastAutoCompact.get(sessionID) ?? 0) < 90_000) return

      void (async () => {
        try {
          const cfg = await rpc.compactionGet()
          if (!cfg.auto) return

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

          const hitTokens = cfg.autoTokenThreshold > 0 && used >= cfg.autoTokenThreshold
          const hitPct = limit > 0 && pct >= cfg.autoPercentThreshold
          if (!hitTokens && !hitPct) return

          lastAutoCompact.set(sessionID, Date.now())
          await rpc.compactionPrepare({ sessionID, strategy: cfg.strategy })
          await context.client.session.compact({ sessionID })
          context.ui.toast.show({
            title: "Compactar+ AUTO",
            message: `${formatTokens(used)} tokens (${pct}%) → compactando (${cfg.strategy})`,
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
          id: "extender.attach",
          title: "Extender: adjuntar archivo al chat (+)",
          group: "Extender",
          bind: "alt+a",
          palette: true,
          slash: { name: "attach", aliases: ["archivo", "subir"] },
          enabled: () => !!currentSessionID(context),
          run: openAttach,
        },
        {
          id: "extender.prompts",
          title: "Extender: biblioteca de prompts rápidos (con IA y online)",
          group: "Extender",
          bind: "alt+p",
          palette: true,
          slash: { name: "prompts", aliases: ["plantillas"] },
          run: () => void openPromptsDialog(context, rpc),
        },
        {
          id: "extender.compact-plus",
          title: "Extender: Compactar+ (ahorro de tokens y modo Auto)",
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
          title: "Extender: enfocar sidebar para navegar con teclado",
          group: "Extender",
          bind: "alt+s",
          palette: true,
          run: () => focusSidebarFn(),
        },
        {
          id: "extender.sidebar.search-focus",
          title: "Extender: enfocar buscador de la sidebar",
          group: "Extender",
          bind: "alt+/",
          palette: true,
          run: () => focusSearchFn(),
        },
        {
          id: "extender.hub-skills",
          title: "Extender: buscar e instalar Skills en internet",
          group: "Extender",
          palette: true,
          slash: { name: "hub-skills", arguments: true },
          run: (input?: string) =>
            void openOnlineSkillSearch(context, rpc, sessionRoot(context, currentSessionID(context)), input ?? "", undefined, Boolean(input?.trim())),
        },
        {
          id: "extender.hub-mcp",
          title: "Extender: buscar e instalar MCP en internet",
          group: "Extender",
          palette: true,
          slash: { name: "hub-mcp", arguments: true },
          run: (input?: string) =>
            void openOnlineMcpSearch(context, rpc, sessionRoot(context, currentSessionID(context)), input ?? "", undefined, Boolean(input?.trim())),
        },
        {
          id: "extender.plan",
          title: "Extender: ver plan de la sesión",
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
          title: "Extender: nueva sesión en el proyecto actual",
          group: "Extender",
          palette: true,
          run: () => void newSession(),
        },
        {
          id: "extender.settings",
          title: "Extender: ajustes",
          group: "Extender",
          palette: true,
          run: () => {
            if (context.keymap.commands().some((command) => command.id === "opencode.settings")) {
              context.keymap.dispatch("opencode.settings")
            } else {
              context.ui.toast.show({ message: "Usa Ctrl+P → Open settings", variant: "info" })
            }
          },
        },
        {
          id: "extender.models",
          title: "Extender: modelos",
          group: "Extender",
          palette: true,
          run: () => {
            if (context.keymap.commands().some((command) => command.id === "model.list")) {
              context.keymap.dispatch("model.list")
            } else {
              context.ui.toast.show({ message: "Usa Ctrl+P → List models", variant: "info" })
            }
          },
        },
        ...UI_TABS.map((tab, index) => ({
          id: `extender.tab.${tab.id}`,
          title: `Extender: pestaña ${tab.label}`,
          group: "Extender",
          bind: `alt+${index + 1}`,
          palette: true as const,
          run: () => showTab(tab.id, true),
        })),
      ],
    }))

    // 1. Sidebar amplia y navegable con teclado (Ses / MCP / Skills / Files / Git / Run).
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

    // 2. Barra HUD de contexto, coste, caché y controles rápidos encima del composer.
    const stopContextBar = context.ui.slot({
      append: "session.composer.top",
      render: (input) => <ContextBar context={context} rpc={rpc} sessionID={input.sessionID} />,
    })

    // 3. Botón [+] montado DENTRO del propio cuadro donde se introduce el texto del chat.
    const stopAttach = context.ui.slot({
      prepend: "prompt.footer",
      render: (input) => <PromptAttachButton context={context} rpc={rpc} sessionID={input.sessionID} />,
    })

    return () => {
      stopIdleListener()
      stopSidebar()
      stopContextBar()
      stopAttach()
    }
  },
})
