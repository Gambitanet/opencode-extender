import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton, type InputRenderable, type Renderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import type { Store } from "solid-js/store"
import type { ExtenderClient } from "../rpc.js"
import { ActionButton, Divider } from "./components.js"
import { FilesTab } from "./files.js"
import { GitTab } from "./git.js"
import { openOnlineMcpSearch, openOnlineSkillSearch } from "./hub-dialog.js"
import { McpTab } from "./mcp.js"
import { openPlanPopup } from "./plan.js"
import { RuntimeTab } from "./runtime.js"
import { SessionsTab } from "./sessions.js"
import { SkillsTab } from "./skills.js"
import { UI_TABS, palette, type SidebarNav, type TabID, type UiState } from "./ui.js"
import { currentSessionID, deferAction, errorMessage, sessionRoot } from "./util.js"

function computeSidebarWidth(termCols: number, configured?: unknown): number {
  const custom = typeof configured === "number" && Number.isFinite(configured) ? Math.round(configured) : 0
  if (custom >= 36 && custom <= 90) {
    return Math.min(custom, Math.max(38, Math.floor(termCols * 0.48)))
  }
  if (termCols >= 165) return 60
  if (termCols >= 145) return 56
  if (termCols >= 125) return 52
  if (termCols >= 108) return 46
  return 42
}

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
  const [query, setQuery] = createSignal("")
  const [navActive, setNavActive] = createSignal(false)
  const [navIndex, setNavIndex] = createSignal(0)
  const [itemCount, setItemCount] = createSignal(0)

  let rootBox: any
  let searchInput: InputRenderable | undefined
  let activateItem: (idx: number) => void = () => undefined
  let goBack: () => void = () => undefined

  const activeTab = (): TabID => {
    const stored = prefs.tab
    return UI_TABS.some((tab) => tab.id === stored) ? stored : "sessions"
  }
  const tabMeta = () => UI_TABS.find((tab) => tab.id === activeTab()) ?? UI_TABS[0]
  const activeSessionID = createMemo(() => currentSessionID(ctx) ?? props.sessionID)
  const root = createMemo(() => sessionRoot(ctx, activeSessionID()))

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
            () => {
              if (root()) {
                ctx.data.location.skill.invalidate({ directory: root() })
                void ctx.data.location.skill.sync({ directory: root() }).catch(() => undefined)
              }
            },
            true,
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
            () => {
              if (root()) {
                ctx.data.location.mcp.server.invalidate({ directory: root() })
                void ctx.data.location.mcp.server.sync({ directory: root() }).catch(() => undefined)
              }
            },
            true,
          ),
      )
      return
    }
    // En el resto de pestañas, pulsar Intro en el buscador pasa el foco a la lista navegable con teclado
    focusSidebarNav()
  }

  // --- Ampliar dinámicamente el ancho de la sidebar derecha ---
  onMount(() => {
    props.focusControl?.registerFocus(focusSidebarNav)
    props.focusControl?.registerSearch(focusSearch)

    let outerHost: any
    let innerPanel: any
    let origOuterWidth: any
    let origInnerWidth: any

    const applyWidth = () => {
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
      const cols =
        (typeof (ctx.renderer as any)?.width === "number" ? (ctx.renderer as any).width : 0) ||
        process.stdout.columns ||
        140
      const target = computeSidebarWidth(cols, ctx.options?.sidebarWidth)
      try {
        outerHost.width = target
        if (innerPanel) innerPanel.width = target
      } catch {
        // ignorar si el host no permite cambio de ancho
      }
    }

    const t1 = setTimeout(applyWidth, 30)
    const t2 = setTimeout(applyWidth, 250)
    const onResize = () => applyWidth()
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

  // --- Navegación completa de la sidebar por teclado (activa solo cuando la sidebar está enfocada) ---
  ctx.keymap.layer(() => ({
    mode: "global",
    priority: 40,
    enabled: () => navActive(),
    commands: [
      {
        id: "extender.sidebar.exit",
        title: "Volver al chat",
        group: "Extender",
        bind: "escape",
        run: blurSidebarNav,
      },
      {
        id: "extender.sidebar.up",
        title: "Elemento anterior",
        group: "Extender",
        bind: "up,k",
        run: () => setNavIndex((i) => Math.max(0, i - 1)),
      },
      {
        id: "extender.sidebar.down",
        title: "Elemento siguiente",
        group: "Extender",
        bind: "down,j",
        run: () => setNavIndex((i) => Math.min(Math.max(0, itemCount() - 1), i + 1)),
      },
      {
        id: "extender.sidebar.prev-tab",
        title: "Pestaña anterior",
        group: "Extender",
        bind: "left,h",
        run: () => cycleTab(-1),
      },
      {
        id: "extender.sidebar.next-tab",
        title: "Pestaña siguiente",
        group: "Extender",
        bind: "right,l",
        run: () => cycleTab(1),
      },
      {
        id: "extender.sidebar.activate",
        title: "Abrir elemento seleccionado",
        group: "Extender",
        bind: "return",
        run: () => {
          if (itemCount() > 0) activateItem(navIndex())
        },
      },
      {
        id: "extender.sidebar.back",
        title: "Subir carpeta",
        group: "Extender",
        bind: "backspace",
        run: () => goBack(),
      },
      {
        id: "extender.sidebar.search",
        title: "Enfocar buscador",
        group: "Extender",
        bind: "/",
        run: focusSearch,
      },
      {
        id: "extender.sidebar.online",
        title: "Buscar online (Skills/MCP)",
        group: "Extender",
        bind: "o",
        run: () => {
          if (activeTab() === "skills" || activeTab() === "mcp") {
            triggerOnlineFromSearch(query())
          }
        },
      },
      ...UI_TABS.map((tab, idx) => ({
        id: `extender.sidebar.jump.${tab.id}`,
        title: `Ir a ${tab.label}`,
        group: "Extender",
        bind: String(idx + 1),
        run: () => setTab(tab.id),
      })),
    ],
  }))

  const hasCommand = (id: string) => ctx.keymap.commands().some((command) => command.id === id)

  const openSettings = () => {
    if (hasCommand("opencode.settings")) {
      ctx.keymap.dispatch("opencode.settings")
      return
    }
    ctx.ui.toast.show({ message: "Ajustes: pulsa Ctrl+P y elige Open settings", variant: "info" })
  }

  const openModels = async () => {
    if (hasCommand("model.list")) {
      ctx.keymap.dispatch("model.list")
      return
    }
    try {
      const location = { directory: root() }
      await ctx.data.location.model.sync(location)
      const models = (ctx.data.location.model.list(location) ?? []).filter((model: any) => model.enabled !== false)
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
      await ctx.client.session.switchModel({ sessionID: activeSessionID(), model: picked })
      ctx.ui.toast.show({ message: "Modelo cambiado", variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Modelos", message: errorMessage(error), variant: "error" })
    }
  }

  const openPlan = (sessionID: string) => {
    void openPlanPopup(ctx, props.rpc, sessionID, sessionRoot(ctx, sessionID))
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
          <b>{navActive() ? "◆ Extender [⌨]" : "◆ Extender"}</b>
        </text>
        <box flexDirection="row" gap={1} flexShrink={0}>
          <ActionButton
            theme={ctx.theme}
            label={navActive() ? "Esc" : "⌨"}
            compact
            variant={navActive() ? "accent" : "ghost"}
            onPress={() => (navActive() ? blurSidebarNav() : focusSidebarNav())}
          />
          <ActionButton theme={ctx.theme} label="Ajustes" onPress={openSettings} />
          <ActionButton theme={ctx.theme} label="Modelos" onPress={() => void openModels()} />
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
          placeholder={tabMeta().placeholder}
          flexGrow={1}
          minWidth={0}
        />
        <Show when={query().length > 0}>
          <ActionButton theme={ctx.theme} label="✕" variant="ghost" compact onPress={() => setQuery("")} />
        </Show>
      </box>

      <box flexDirection="column" width="100%" flexShrink={0}>
        <box flexDirection="row" gap={0} height={1} flexShrink={0} justifyContent="space-between">
          <For each={UI_TABS}>
            {(tab) => {
              const isActive = () => activeTab() === tab.id
              return (
                <box
                  paddingLeft={1}
                  paddingRight={1}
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
                    {isActive() ? <b>{tab.short}</b> : tab.short}
                  </text>
                </box>
              )
            }}
          </For>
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
            nav={nav}
          />
        </Show>
        <Show when={activeTab() === "mcp"}>
          <McpTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} />
        </Show>
        <Show when={activeTab() === "skills"}>
          <SkillsTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} />
        </Show>
        <Show when={activeTab() === "files"}>
          <FilesTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} />
        </Show>
        <Show when={activeTab() === "git"}>
          <GitTab context={ctx} rpc={props.rpc} root={root()} query={query()} nav={nav} />
        </Show>
        <Show when={activeTab() === "runtime"}>
          <RuntimeTab context={ctx} sessionID={activeSessionID()} root={root()} query={query()} nav={nav} />
        </Show>
      </box>

      <Show when={navActive()}>
        <box paddingLeft={1} flexShrink={0}>
          <text fg={c.accent} wrapMode="none" truncate>
            ↑↓ mover · ↵ abrir · ←→ pestaña · / buscar · Esc chat
          </text>
        </box>
      </Show>
    </box>
  )
}
