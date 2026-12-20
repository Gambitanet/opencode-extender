import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton, type InputRenderable, type Renderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import type { Store } from "solid-js/store"
import type { ExtenderClient } from "../rpc.js"
import {
  getTerminalColumns,
  openModelPicker,
  openNativeSettings,
  refreshLocationMcp,
  refreshLocationSkills,
} from "./actions.js"
import { AgentsTab, openOnlineAgentSearch } from "./agents.js"
import { ActionButton, Divider } from "./components.js"
import { FilesTab } from "./files.js"
import { GitTab } from "./git.js"
import { openOnlineMcpSearch, openOnlineSkillSearch } from "./hub-dialog.js"
import { setActiveLanguagePref, tr } from "./i18n.js"
import { McpTab } from "./mcp.js"
import { openPlanPopup, openProjectPlanPopup } from "./plan.js"
import { RuntimeTab } from "./runtime.js"
import { SessionsTab } from "./sessions.js"
import { openExtenderSettings } from "./settings.js"
import { SkillsTab } from "./skills.js"
import {
  DEFAULT_UI_STATE,
  UI_TABS,
  palette,
  resolveSidebarWidth,
  resolveTabWindow,
  tabLabel,
  tabPlaceholder,
  tabShort,
  type SidebarNav,
  type TabID,
  type UiState,
} from "./ui.js"
import { trackOpenTabs } from "./tabs.js"
import { currentSessionID, deferAction, sessionRoot } from "./util.js"

export function Sidebar(props: {
  context: Plugin.Context
  sessionID: string
  rpc: ExtenderClient
  prefs: Store<UiState>
  updatePrefs: (mutation: (draft: UiState) => void) => Promise<void>
  focusControl?: {
    registerFocus: (fn: () => void) => void
    registerSearch: (fn: () => void) => void
  }
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const prefs = props.prefs
  const updatePrefs = (mutation: (draft: UiState) => void) => props.updatePrefs(mutation).catch(() => undefined)
  setActiveLanguagePref(prefs.language)
  createEffect(() => setActiveLanguagePref(prefs.language))
  const L = (en: string, es: string) => tr(prefs.language, en, es)

  const [query, setQuery] = createSignal("")
  const [navActive, setNavActive] = createSignal(false)
  const [navIndex, setNavIndex] = createSignal(0)
  const [itemCount, setItemCount] = createSignal(0)
  const [terminalCols, setTerminalCols] = createSignal(getTerminalColumns(ctx))

  let rootBox: any
  let searchInput: InputRenderable | undefined
  let outerHost: any
  let innerPanel: any
  let origOuterWidth: any
  let origInnerWidth: any
  let activateItem: (idx: number) => void = () => undefined
  let goBack: () => void = () => undefined

  const activeTab = (): TabID => {
    const stored = prefs.tab
    return UI_TABS.some((tab) => tab.id === stored) ? stored : "sessions"
  }
  const tabMeta = () => UI_TABS.find((tab) => tab.id === activeTab()) ?? UI_TABS[0]
  const sidebarInnerCols = createMemo(() =>
    Math.max(1, resolveSidebarWidth(terminalCols(), prefs.sidebarWidth, ctx.options?.sidebarWidth) - 2),
  )
  const tabLayout = createMemo(() =>
    resolveTabWindow(UI_TABS, sidebarInnerCols(), activeTab(), prefs.language),
  )
  const activeSessionID = createMemo(() => currentSessionID(ctx) ?? props.sessionID)
  const root = createMemo(() => sessionRoot(ctx, activeSessionID()))

  // Mantiene el historial de pestañas cerradas (incluidas las cerradas desde la barra nativa).
  createEffect(() => {
    if (!ctx.ui.tabs.enabled()) return
    trackOpenTabs(ctx.ui.tabs.list())
  })
  const hubLimit = () => prefs.hubLimit ?? DEFAULT_UI_STATE.hubLimit

  const applySidebarWidth = () => {
    const cols = getTerminalColumns(ctx)
    setTerminalCols((prev) => (prev === cols ? prev : cols))
    if (!rootBox) return
    if (!outerHost) {
      let cur: any = rootBox
      while (cur?.parent) {
        const siblings = typeof cur.parent.getChildren === "function" ? cur.parent.getChildren() : []
        if (siblings.some((s: any) => s?.id === "session-pane") && cur.id !== "session-pane") {
          outerHost = cur
          const kids = typeof cur.getChildren === "function" ? cur.getChildren() : []
          innerPanel = kids[0]
          origOuterWidth = outerHost.width
          origInnerWidth = innerPanel?.width
          break
        }
        cur = cur.parent
      }
    }
    if (!outerHost) return
    const target = resolveSidebarWidth(cols, prefs.sidebarWidth, ctx.options?.sidebarWidth)
    try {
      outerHost.width = target
      if (innerPanel) innerPanel.width = target
    } catch {
      // ignorar si el host no permite cambio de ancho
    }
  }

  const nav: SidebarNav = {
    active: navActive,
    index: navIndex,
    setIndex: (idx) => {
      const total = itemCount()
      setNavIndex(total <= 0 ? 0 : Math.min(Math.max(idx, 0), total - 1))
    },
    setCount: (count) => {
      setItemCount(count)
      setNavIndex((prev) => (count <= 0 ? 0 : Math.min(Math.max(prev, 0), count - 1)))
    },
    registerActivate: (fn) => {
      activateItem = fn
    },
    registerBack: (fn) => {
      goBack = fn
    },
  }

  createEffect(() => {
    activeTab()
    setQuery("")
    setNavIndex(0)
    activateItem = () => undefined
    goBack = () => undefined
  })

  // Aplicar al instante cualquier cambio de ancho desde Extender Settings o Alt+[ / Alt+]
  createEffect(() => {
    void prefs.sidebarWidth
    applySidebarWidth()
  })

  const setTab = (id: TabID) => {
    if (id === activeTab()) return
    void updatePrefs((draft) => {
      draft.tab = id
    }).catch(() => undefined)
    setQuery("")
    setNavIndex(0)
  }

  const cycleTab = (delta: number) => {
    const idx = UI_TABS.findIndex((t) => t.id === activeTab())
    const next = (idx + delta + UI_TABS.length) % UI_TABS.length
    setTab(UI_TABS[next].id)
  }

  const focusSidebarNav = () => {
    setNavActive(true)
    try {
      searchInput?.blur()
    } catch {
      // ignorar
    }
    try {
      rootBox?.focus?.()
    } catch {
      // ignorar
    }
  }

  const blurSidebarNav = () => {
    setNavActive(false)
    try {
      rootBox?.blur?.()
    } catch {
      // ignorar
    }
  }

  const focusSearch = () => {
    setNavActive(false)
    try {
      searchInput?.focus()
    } catch {
      // ignorar
    }
  }

  const triggerOnlineFromSearch = (submittedValue?: string) => {
    const q = (typeof submittedValue === "string" ? submittedValue : query()).trim()
    const tab = activeTab()
    if (tab === "agents") {
      try {
        searchInput?.blur()
      } catch {
        // ignorar
      }
      deferAction(
        () =>
          void openOnlineAgentSearch(
            ctx,
            props.rpc,
            root(),
            q,
            () => {
              if (root()) {
                ctx.data.location.agent.invalidate({ directory: root() })
                void ctx.data.location.agent.sync({ directory: root() }).catch(() => undefined)
              }
            },
            true,
            hubLimit(),
            prefs.language,
          ),
      )
      return
    }
    if (tab === "skills") {
      try {
        searchInput?.blur()
      } catch {
        // ignorar
      }
      deferAction(
        () =>
          void openOnlineSkillSearch(
            ctx,
            props.rpc,
            root(),
            q,
            () => refreshLocationSkills(ctx, root()),
            true,
            hubLimit(),
            prefs.language,
          ),
      )
      return
    }
    if (tab === "mcp") {
      try {
        searchInput?.blur()
      } catch {
        // ignorar
      }
      deferAction(
        () =>
          void openOnlineMcpSearch(
            ctx,
            props.rpc,
            root(),
            q,
            () => refreshLocationMcp(ctx, root()),
            true,
            hubLimit(),
            prefs.language,
          ),
      )
      return
    }
    focusSidebarNav()
  }

  onMount(() => {
    props.focusControl?.registerFocus(focusSidebarNav)
    props.focusControl?.registerSearch(focusSearch)

    const t1 = setTimeout(applySidebarWidth, 30)
    const t2 = setTimeout(applySidebarWidth, 250)
    const onResize = () => applySidebarWidth()
    process.stdout.on("resize", onResize)

    onCleanup(() => {
      clearTimeout(t1)
      clearTimeout(t2)
      process.stdout.off("resize", onResize)
      try {
        if (outerHost && origOuterWidth !== undefined) outerHost.width = origOuterWidth
        if (innerPanel && origInnerWidth !== undefined) innerPanel.width = origInnerWidth
      } catch {
        // ignorar
      }
    })
  })

  // Navegación completa de la sidebar por teclado (activa solo cuando la sidebar está enfocada)
  ctx.keymap.layer(() => ({
    mode: "global",
    priority: 40,
    enabled: () => navActive(),
    commands: [
      {
        id: "extender.sidebar.exit",
        title: L("Back to chat", "Volver al chat"),
        group: "Extender",
        bind: "escape",
        run: blurSidebarNav,
      },
      {
        id: "extender.sidebar.up",
        title: L("Previous item", "Elemento anterior"),
        group: "Extender",
        bind: "up,k",
        run: () => setNavIndex((i) => Math.max(0, i - 1)),
      },
      {
        id: "extender.sidebar.down",
        title: L("Next item", "Elemento siguiente"),
        group: "Extender",
        bind: "down,j",
        run: () => setNavIndex((i) => Math.min(Math.max(0, itemCount() - 1), i + 1)),
      },
      {
        id: "extender.sidebar.prev-tab",
        title: L("Previous tab", "Pestaña anterior"),
        group: "Extender",
        bind: "left,h",
        run: () => cycleTab(-1),
      },
      {
        id: "extender.sidebar.next-tab",
        title: L("Next tab", "Pestaña siguiente"),
        group: "Extender",
        bind: "right,l",
        run: () => cycleTab(1),
      },
      {
        id: "extender.sidebar.activate",
        title: L("Open selected item", "Abrir elemento seleccionado"),
        group: "Extender",
        bind: "return",
        run: () => {
          if (itemCount() > 0) activateItem(navIndex())
        },
      },
      {
        id: "extender.sidebar.back",
        title: L("Collapse / parent dir", "Subir carpeta"),
        group: "Extender",
        bind: "backspace",
        run: () => goBack(),
      },
      {
        id: "extender.sidebar.search",
        title: L("Focus search", "Enfocar buscador"),
        group: "Extender",
        bind: "/",
        run: focusSearch,
      },
      {
        id: "extender.sidebar.online",
        title: L("Search online (Agents/Skills/MCP)", "Buscar online (Agentes/Skills/MCP)"),
        group: "Extender",
        bind: "o",
        run: () => {
          if (activeTab() === "agents" || activeTab() === "skills" || activeTab() === "mcp") {
            triggerOnlineFromSearch(query())
          }
        },
      },
      ...UI_TABS.map((tab, idx) => ({
        id: `extender.sidebar.jump.${tab.id}`,
        title: `Tab ${tabLabel(tab, prefs.language)}`,
        group: "Extender",
        bind: String(idx + 1),
        run: () => setTab(tab.id),
      })),
    ],
  }))

  const openExtSettings = () => {
    void openExtenderSettings(ctx, props.rpc, prefs, updatePrefs, activeSessionID())
  }

  const openPlan = (sessionID: string) => {
    void openPlanPopup(ctx, props.rpc, sessionID, sessionRoot(ctx, sessionID))
  }

  const openProjectPlan = (directory: string, label: string) => {
    void openProjectPlanPopup(ctx, props.rpc, directory, label)
  }

  return (
    <box
      ref={(el: Renderable) => (rootBox = el)}
      focusable
      flexDirection="column"
      width="100%"
      paddingLeft={1}
      paddingRight={1}
      paddingBottom={1}
      gap={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0}>
        <text fg={c.accent} wrapMode="none">
          <b>{navActive() ? "◆ Jes Extender [⌨]" : "◆ Jes Extender"}</b>
        </text>
        <box flexDirection="row" gap={1} flexShrink={0}>
          <ActionButton
            theme={ctx.theme}
            label={navActive() ? "Esc" : "⌨"}
            compact
            variant={navActive() ? "accent" : "ghost"}
            onPress={() => (navActive() ? blurSidebarNav() : focusSidebarNav())}
          />
          <ActionButton theme={ctx.theme} label="⚙" compact variant="primary" onPress={openExtSettings} />
          <ActionButton theme={ctx.theme} label={L("Settings", "Ajustes")} onPress={() => openNativeSettings(ctx, prefs.language)} />
          <ActionButton
            theme={ctx.theme}
            label={L("Models", "Modelos")}
            onPress={() => void openModelPicker(ctx, activeSessionID(), root(), prefs.language)}
          />
        </box>
      </box>

      <box
        flexDirection="row"
        alignItems="center"
        height={1}
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={c.bgHigh}
        onMouseUp={(event) => {
          if (event.button !== MouseButton.LEFT) return
          event.preventDefault()
          event.stopPropagation()
          focusSearch()
        }}
      >
        <text fg={c.muted} wrapMode="none" flexShrink={0}>
          {"⌕ "}
        </text>
        <input
          ref={(el: InputRenderable) => (searchInput = el)}
          value={query()}
          onInput={(value: string) => setQuery(value)}
          onSubmit={(value: unknown) => triggerOnlineFromSearch(typeof value === "string" ? value : query())}
          placeholder={tabPlaceholder(tabMeta(), prefs.language)}
          flexGrow={1}
          minWidth={0}
        />
        <Show when={query().length > 0}>
          <ActionButton theme={ctx.theme} label="✕" variant="ghost" compact onPress={() => setQuery("")} />
        </Show>
      </box>

      <box flexDirection="column" width="100%" flexShrink={0}>
        <box flexDirection="row" alignItems="center" height={1} flexShrink={0} width="100%">
          <Show when={tabLayout().overflow}>
            <box
              width={1}
              height={1}
              flexShrink={0}
              backgroundColor={c.bgHigh}
              onMouseDown={(event) => {
                if (event.button !== MouseButton.LEFT) return
                event.preventDefault()
                event.stopPropagation()
              }}
              onMouseUp={(event) => {
                if (event.button !== MouseButton.LEFT) return
                event.preventDefault()
                event.stopPropagation()
                cycleTab(-1)
              }}
            >
              <text fg={c.accent} wrapMode="none">
                ‹
              </text>
            </box>
          </Show>
          <box
            flexDirection="row"
            alignItems="center"
            flexGrow={1}
            minWidth={0}
            height={1}
            gap={1}
            justifyContent={tabLayout().overflow ? "flex-start" : "space-between"}
            overflow="hidden"
          >
            <For each={tabLayout().visible}>
              {(tab) => {
                const isActive = () => activeTab() === tab.id
                const short = () => tabShort(tab, prefs.language)
                return (
                  <box
                    paddingLeft={0}
                    paddingRight={0}
                    height={1}
                    flexShrink={0}
                    backgroundColor={isActive() ? c.bgActive : undefined}
                    onMouseDown={(event) => {
                      if (event.button !== MouseButton.LEFT) return
                      event.preventDefault()
                      event.stopPropagation()
                    }}
                    onMouseUp={(event) => {
                      if (event.button !== MouseButton.LEFT) return
                      event.preventDefault()
                      event.stopPropagation()
                      setTab(tab.id)
                    }}
                  >
                    <text fg={isActive() ? c.text : c.muted} wrapMode="none">
                      {isActive() ? <b>{` ${short()} `}</b> : short()}
                    </text>
                  </box>
                )
              }}
            </For>
          </box>
          <Show when={tabLayout().overflow}>
            <box
              width={1}
              height={1}
              flexShrink={0}
              backgroundColor={c.bgHigh}
              onMouseDown={(event) => {
                if (event.button !== MouseButton.LEFT) return
                event.preventDefault()
                event.stopPropagation()
              }}
              onMouseUp={(event) => {
                if (event.button !== MouseButton.LEFT) return
                event.preventDefault()
                event.stopPropagation()
                cycleTab(1)
              }}
            >
              <text fg={c.accent} wrapMode="none">
                ›
              </text>
            </box>
          </Show>
        </box>
        <Divider theme={ctx.theme} />
      </box>

      <box flexDirection="column" width="100%">
        <Show when={activeTab() === "sessions"}>
          <SessionsTab
            context={ctx}
            rpc={props.rpc}
            activeSessionID={activeSessionID()}
            root={root()}
            query={query()}
            onOpenPlan={openPlan}
            onOpenProjectPlan={openProjectPlan}
            nav={nav}
            language={prefs.language}
          />
        </Show>
        <Show when={activeTab() === "agents"}>
          <AgentsTab
            context={ctx}
            rpc={props.rpc}
            sessionID={activeSessionID()}
            root={root()}
            query={query()}
            nav={nav}
            language={prefs.language}
            hubLimit={hubLimit()}
          />
        </Show>
        <Show when={activeTab() === "mcp"}>
          <McpTab
            context={ctx}
            rpc={props.rpc}
            root={root()}
            query={query()}
            nav={nav}
            language={prefs.language}
            hubLimit={hubLimit()}
          />
        </Show>
        <Show when={activeTab() === "skills"}>
          <SkillsTab
            context={ctx}
            rpc={props.rpc}
            root={root()}
            query={query()}
            nav={nav}
            language={prefs.language}
            hubLimit={hubLimit()}
          />
        </Show>
        <Show when={activeTab() === "files"}>
          <FilesTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} language={prefs.language} />
        </Show>
        <Show when={activeTab() === "git"}>
          <GitTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} language={prefs.language} />
        </Show>
        <Show when={activeTab() === "runtime"}>
          <RuntimeTab
            context={ctx}
            sessionID={activeSessionID()}
            root={root()}
            query={query()}
            nav={nav}
            language={prefs.language}
          />
        </Show>
      </box>

      <Show when={navActive() || Boolean(prefs.showKeyboardHints)}>
        <box paddingLeft={1} flexShrink={0}>
          <text fg={navActive() ? c.accent : c.faint} wrapMode="none" truncate>
            {navActive()
              ? L("↑↓ move · ↵ open · ←→ tab · / search · Esc chat", "↑↓ mover · ↵ abrir · ←→ pestaña · / buscar · Esc chat")
              : L("Alt+S keys · Alt+E settings · Alt+W/N width", "Alt+S teclado · Alt+E config · Alt+W/N ancho")}
          </text>
        </box>
      </Show>
    </box>
  )
}
