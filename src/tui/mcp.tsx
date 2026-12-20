import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { ExtenderClient } from "../rpc.js"
import { openNativeMcpPanel } from "./actions.js"
import { ActionButton, EmptyState } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openManualMcpDialog, openOnlineMcpSearch } from "./hub-dialog.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { errorMessage } from "./util.js"

const STATUS_ICON: Record<string, string> = {
  connected: "●",
  pending: "◐",
  disabled: "○",
  failed: "✕",
  needs_auth: "⚑",
}

function statusOf(server: any): string {
  const value = server?.status
  if (typeof value === "string") return value
  if (value && typeof value === "object" && typeof value.status === "string") return value.status
  return "unknown"
}

function errorOf(server: any): string {
  const value = server?.status
  if (value && typeof value === "object" && typeof value.error === "string") return value.error
  return typeof server?.error === "string" ? server.error : ""
}

function statusLabel(raw: string): string {
  if (raw === "connected") return "ok"
  if (raw === "needs_auth") return "auth"
  if (raw === "failed") return "error"
  if (raw === "disabled") return "off"
  return raw
}

export function McpTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  root: string
  query: string
  nav?: SidebarNav
  language?: UiLanguagePref
  hubLimit?: number
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(props.language, en, es)
  const location = createMemo(() => ({ directory: props.root }))
  const [menu, setMenu] = createSignal<{ title: string; x: number; y: number; items: MenuEntry[] }>()

  const sync = () => {
    if (!props.root) return
    void ctx.data.location.mcp.server.sync(location()).catch(() => undefined)
  }

  onMount(sync)
  createEffect(() => {
    void props.root
    sync()
  })

  const servers = createMemo(() => {
    const list = ctx.data.location.mcp.server.list(location()) ?? []
    const query = props.query.trim().toLowerCase()
    return list.filter((server: any) => {
      if (!query) return true
      const text = `${server.name ?? ""} ${server.title ?? ""} ${statusOf(server)}`
      return text.toLowerCase().includes(query)
    })
  })

  const activateServer = (server: any) => {
    const st = statusOf(server)
    if (st === "failed" || st === "needs_auth") {
      openMcpsPanel(server)
      return
    }
    void toggle(server)
  }

  createEffect(() => {
    const list = servers()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (target) activateServer(target)
    })
  })

  const toggle = async (server: any) => {
    const name = String(server.name)
    const status = statusOf(server)
    try {
      if (status === "connected" || status === "pending") {
        await ctx.client.experimental.mcp.disconnect({ server: name, location: location() })
        ctx.ui.toast.show({ message: L(`MCP ${name} disconnected`, `MCP ${name} desconectado`), variant: "info" })
      } else {
        await ctx.client.experimental.mcp.connect({ server: name, location: location() })
        ctx.ui.toast.show({ message: L(`MCP ${name} connected`, `MCP ${name} conectado`), variant: "success" })
      }
      ctx.data.location.mcp.server.invalidate(location())
      sync()
    } catch (error) {
      ctx.ui.toast.show({ title: "MCP", message: errorMessage(error), variant: "error" })
    }
  }

  const removeServer = async (server: any) => {
    const name = String(server.name)
    const ok = await ctx.ui.dialog.confirm({
      title: L("Delete MCP", "Eliminar MCP"),
      message: L(
        `Remove MCP server "${name}" from opencode.json?`,
        `¿Quitar el servidor MCP "${name}" de opencode.json?`,
      ),
      label: { confirm: L("Delete", "Eliminar"), cancel: L("Cancel", "Cancelar") },
    })
    if (!ok) return
    try {
      const res = await props.rpc.hubRemoveMcp({ name, scope: "global", root: props.root })
      await ctx.client.experimental.mcp.remove({ server: name, location: location() }).catch(() => undefined)
      ctx.data.location.mcp.server.invalidate(location())
      sync()
      ctx.ui.toast.show({ message: res.message, variant: res.ok ? "info" : "warning" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Delete MCP", "Eliminar MCP"), message: errorMessage(error), variant: "error" })
    }
  }

  const iconColor = (status: string) => {
    if (status === "connected") return c.success
    if (status === "failed") return c.error
    if (status === "needs_auth" || status === "pending") return c.warning
    return c.muted
  }

  const openMcpsPanel = (server: any) => {
    if (openNativeMcpPanel(ctx)) return
    const name = String(server.name ?? "MCP")
    const detail = errorOf(server)
    void ctx.ui.dialog.alert({
      title: L(`MCP ${name} · error`, `MCP ${name} · error`),
      message:
        `${detail || L("The MCP server could not connect.", "No se pudo conectar el servidor MCP.")}\n\n` +
        L(
          "Run /mcps in the prompt to open the MCP panel and review it.",
          "Ejecuta /mcps en el prompt para abrir el panel de MCP y revisarlo.",
        ),
    })
  }

  const actionsFor = (server: any): MenuEntry[] => {
    const st = statusOf(server)
    return [
      ...(st === "failed" || st === "needs_auth"
        ? [{ label: L("Open /mcps panel", "Abrir panel /mcps"), run: () => openMcpsPanel(server) }]
        : []),
      { label: st === "connected" ? L("Disconnect", "Desconectar") : L("Connect", "Conectar"), run: () => void toggle(server) },
      { label: L("Remove from config…", "Eliminar de configuración…"), danger: true, run: () => void removeServer(server) },
    ]
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
        <ActionButton
          theme={ctx.theme}
          label={L("🌐 Search MCP", "🌐 Buscar MCP")}
          variant="primary"
          onPress={() =>
            void openOnlineMcpSearch(
              ctx,
              props.rpc,
              props.root,
              props.query,
              sync,
              false,
              props.hubLimit,
              props.language,
            )
          }
        />
        <ActionButton
          theme={ctx.theme}
          label={L("+ Manual", "+ Manual")}
          onPress={() => void openManualMcpDialog(ctx, props.rpc, props.root, sync, "", props.language)}
        />
        <ActionButton theme={ctx.theme} label="↻" onPress={sync} />
      </box>

      <Show when={props.query.trim().length > 0}>
        <ActionButton
          theme={ctx.theme}
          label={L(`🌐 Search "${props.query.trim()}" online`, `🌐 Buscar "${props.query.trim()}" en internet`)}
          variant="accent"
          onPress={() =>
            void openOnlineMcpSearch(
              ctx,
              props.rpc,
              props.root,
              props.query,
              sync,
              true,
              props.hubLimit,
              props.language,
            )
          }
        />
      </Show>

      <Show when={servers().length === 0}>
        <EmptyState
          theme={ctx.theme}
          message={
            props.query.trim()
              ? L(
                  `No local MCP servers for "${props.query.trim()}". Press Enter in search or "🌐 Search MCP".`,
                  `Sin MCP locales para "${props.query.trim()}". Pulsa Intro en el buscador o "🌐 Buscar MCP".`,
                )
              : L(
                  "No MCP servers. Press 🌐 Search MCP to add one from the internet.",
                  "No hay servidores MCP. Pulsa 🌐 Buscar MCP para añadir desde internet.",
                )
          }
        />
      </Show>

      <box flexDirection="column" width="100%">
        <For each={servers()}>
          {(server: any, idx) => {
            const status = () => statusOf(server)
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
            return (
              <box
                flexDirection="row"
                height={1}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={navSel() ? c.bgActive : undefined}
                onMouseDown={(event) => {
                  if (event.button === MouseButton.RIGHT) {
                    event.preventDefault()
                    event.stopPropagation()
                    setMenu({ title: String(server.name ?? "MCP"), x: event.x, y: event.y, items: actionsFor(server) })
                    return
                  }
                  if (event.button !== MouseButton.LEFT) return
                  event.preventDefault()
                  event.stopPropagation()
                }}
                onMouseUp={(event) => {
                  if (event.button !== MouseButton.LEFT) return
                  event.preventDefault()
                  event.stopPropagation()
                  activateServer(server)
                }}
              >
                <text fg={iconColor(status())} wrapMode="none" flexShrink={0}>
                  {`${STATUS_ICON[status()] ?? "○"} `}
                </text>
                <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                  {String(server.name ?? "")}
                </text>
                <text fg={iconColor(status())} wrapMode="none" flexShrink={0}>
                  {` ${statusLabel(status())}`}
                </text>
              </box>
            )
          }}
        </For>
      </box>

      <Show when={servers().length > 0}>
        <box paddingLeft={1}>
          <text fg={c.faint} wrapMode="none" truncate>
            {L("click: connect/open error · right-click: options", "clic: conectar/abrir error · clic der.: opciones")}
          </text>
        </box>
      </Show>

      <Show when={menu()}>
        {(value) => (
          <ContextMenu
            context={ctx}
            title={value().title}
            x={value().x}
            y={value().y}
            items={value().items}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </box>
  )
}
