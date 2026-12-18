import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton, type InputRenderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal } from "solid-js"
import type { Store } from "solid-js/store"
import type { TuiPlusClient } from "../rpc.js"
import { ActionButton, Divider } from "./components.js"
import { FilesTab } from "./files.js"
import { GitTab } from "./git.js"
import { McpTab } from "./mcp.js"
import { openPlanPopup } from "./plan.js"
import { RuntimeTab } from "./runtime.js"
import { SessionsTab } from "./sessions.js"
import { SkillsTab } from "./skills.js"
import { UI_TABS, palette, type TabID, type UiState } from "./ui.js"
import { currentSessionID, errorMessage, sessionRoot } from "./util.js"

export function Sidebar(props: {
  context: Plugin.Context
  sessionID: string
  rpc: TuiPlusClient
  prefs: Store<UiState>
  updatePrefs: (mutation: (draft: UiState) => void) => Promise<void>
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const prefs = props.prefs
  const updatePrefs = (mutation: (draft: UiState) => void) => props.updatePrefs(mutation).catch(() => undefined)
  const [query, setQuery] = createSignal("")
  let searchInput: InputRenderable | undefined

  const activeTab = (): TabID => {
    const stored = prefs.tab
    return UI_TABS.some((tab) => tab.id === stored) ? stored : "sessions"
  }
  const tabMeta = () => UI_TABS.find((tab) => tab.id === activeTab()) ?? UI_TABS[0]
  const activeSessionID = createMemo(() => currentSessionID(ctx) ?? props.sessionID)
  const root = createMemo(() => sessionRoot(ctx, activeSessionID()))

  createEffect(() => {
    activeTab()
    setQuery("")
  })

  const setTab = (id: TabID) => {
    if (id === activeTab()) return
    void updatePrefs((draft) => {
      draft.tab = id
    }).catch(() => undefined)
    setQuery("")
  }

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
    <box flexDirection="column" width="100%" paddingLeft={1} paddingRight={1} paddingBottom={1} gap={1}>
      <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0}>
        <text fg={c.accent} wrapMode="none">
          <b>◆ TUI Plus</b>
        </text>
        <box flexDirection="row" gap={1} flexShrink={0}>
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
          searchInput?.focus()
        }}
      >
        <text fg={c.muted} wrapMode="none" flexShrink={0}>
          {"⌕ "}
        </text>
        <input
          ref={(el: InputRenderable) => (searchInput = el)}
          value={query()}
          onInput={(value: string) => setQuery(value)}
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
          />
        </Show>
        <Show when={activeTab() === "mcp"}>
          <McpTab context={ctx} rpc={props.rpc} root={root()} query={query()} />
        </Show>
        <Show when={activeTab() === "skills"}>
          <SkillsTab context={ctx} rpc={props.rpc} root={root()} query={query()} />
        </Show>
        <Show when={activeTab() === "files"}>
          <FilesTab context={ctx} rpc={props.rpc} root={root()} query={query()} />
        </Show>
        <Show when={activeTab() === "git"}>
          <GitTab context={ctx} rpc={props.rpc} root={root()} query={query()} />
        </Show>
        <Show when={activeTab() === "runtime"}>
          <RuntimeTab context={ctx} sessionID={activeSessionID()} root={root()} query={query()} />
        </Show>
      </box>
    </box>
  )
}
