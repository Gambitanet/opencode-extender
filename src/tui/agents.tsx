import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { ExtenderClient, OnlineAgentItem } from "../rpc.js"
import { ActionButton, EmptyState } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openEditor } from "./editor-dialog.js"
import { getActiveLanguagePref, tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { deferAction, errorMessage, filterSelectOptions, isDoubleClick, shortText } from "./util.js"

function buildAgentTemplate(input: {
  description: string
  mode: "primary" | "subagent" | "all"
  model?: string
  system?: string
}): string {
  const lines = [
    "---",
    `description: ${JSON.stringify(input.description.trim() || "Custom OpenCode agent")}`,
    `mode: ${input.mode}`,
    ...(input.model?.trim() ? [`model: ${input.model.trim()}`] : []),
    "---",
    "",
    input.system?.trim() || "You are a specialized coding assistant. Be concise, accurate, and verify changes before finishing.",
    "",
  ]
  return lines.join("\n")
}

/** Busca agentes comunitarios online (VoltAgent + wshobson) e instala en formato V2 oficial de OpenCode. */
export async function openOnlineAgentSearch(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  root: string,
  initialQuery = "",
  onInstalled?: () => void,
  directSearch = false,
  limit = 30,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)
  const query =
    directSearch || initialQuery.trim()
      ? initialQuery.trim()
      : await ctx.ui.dialog.prompt({
          title: L("🌐 Search Agents online", "🌐 Buscar Agentes en internet"),
          description: L(
            "Sources: VoltAgent awesome-claude-code-subagents (175+) · wshobson/agents (500+)",
            "Fuentes: VoltAgent awesome-claude-code-subagents (175+) · wshobson/agents (500+)",
          ),
          placeholder: L("e.g. reviewer, security, backend, react, sql, devops, python…", "Ej. reviewer, security, backend, react, sql, devops, python…"),
        })
  if (query === undefined) return
  const cleanQuery = query.trim()

  ctx.ui.toast.show({
    title: L("Agents online", "Agentes online"),
    message: cleanQuery
      ? L(`Searching agents "${cleanQuery}"…`, `Buscando agentes "${cleanQuery}"…`)
      : L("Loading curated agent catalogs…", "Cargando catálogos de agentes…"),
    variant: "info",
  })

  let result: { items: OnlineAgentItem[]; warnings: string[] }
  try {
    result = await rpc.agentSearchOnline({ query: cleanQuery, limit })
  } catch (error) {
    ctx.ui.toast.show({ title: L("Agents online", "Agentes online"), message: errorMessage(error), variant: "error" })
    return
  }

  if (result.items.length === 0) {
    await ctx.ui.dialog.alert({
      title: L("No agents found", "Sin agentes encontrados"),
      message: result.warnings.join("\n") || L(`No agents matched "${cleanQuery}".`, `No se encontraron agentes para "${cleanQuery}".`),
    })
    return
  }

  const byId = new Map(result.items.map((item) => [item.id, item]))
  const picked = await ctx.ui.dialog.select<string>({
    title: L(`🌐 Online Agents (${result.items.length})${cleanQuery ? ` · "${cleanQuery}"` : ""}`, `🌐 Agentes online (${result.items.length})${cleanQuery ? ` · "${cleanQuery}"` : ""}`),
    placeholder: L("Filter… ↑↓ move · Enter install · Ctrl+D details · Esc close", "Filtra… ↑↓ mover · Enter instalar · Ctrl+D detalles · Esc salir"),
    options: result.items.map((item) => ({
      title: `[${item.source}] ${item.title}`,
      value: item.id,
      description: item.description,
      category: item.category.toUpperCase(),
    })),
    search: (q, opts) => filterSelectOptions(q, opts),
    actions: [
      {
        bind: "ctrl+d",
        title: L("Details", "Detalles"),
        onTrigger: (id) => {
          const item = byId.get(id)
          if (item) {
            void ctx.ui.dialog.alert({
              title: item.title,
              message: `${item.description}\n\nID: ${item.slug}\nPath: ${item.path}\nWeb: ${item.url}`,
            })
          }
        },
      },
    ],
  })
  if (!picked) return
  const item = byId.get(picked)
  if (!item) return

  const scope = await ctx.ui.dialog.select<"global" | "project">({
    title: L(`Install agent "${item.title}"`, `Instalar agente "${item.title}"`),
    options: [
      { title: L("Global (~/.config/opencode/agents)", "Global (~/.config/opencode/agents)"), value: "global", description: L("Available in all projects", "Disponible en todos los proyectos") },
      ...(root ? [{ title: L("Project (.opencode/agents)", "Solo este proyecto (.opencode/agents)"), value: "project" as const, description: root }] : []),
    ],
    current: "global",
  })
  if (!scope) return

  ctx.ui.toast.show({ title: L("Installing agent", "Instalando agente"), message: item.title, variant: "info" })
  try {
    const res = await rpc.agentInstallOnline({ item, scope, root })
    if (res.ok) {
      if (root) {
        ctx.data.location.agent.invalidate({ directory: root })
        await ctx.data.location.agent.sync({ directory: root }).catch(() => undefined)
      }
      onInstalled?.()
      ctx.ui.toast.show({ title: L("Agent installed ✓", "Agente instalado ✓"), message: res.message, variant: "success", duration: 5000 })
    } else {
      ctx.ui.toast.show({ title: L("Install failed", "No se pudo instalar"), message: res.message, variant: "warning", duration: 6000 })
    }
  } catch (error) {
    ctx.ui.toast.show({ title: L("Install agent", "Instalar agente"), message: errorMessage(error), variant: "error" })
  }
}

export function AgentsTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  sessionID: string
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
    ctx.data.location.agent.invalidate(location())
    void ctx.data.location.agent.sync(location()).catch(() => undefined)
  }

  onMount(sync)
  createEffect(() => {
    void props.root
    sync()
  })

  const currentAgentId = createMemo(() => ctx.data.session.get(props.sessionID)?.agent)

  const agents = createMemo(() => {
    const list = (ctx.data.location.agent.list(location()) ?? []).filter((a: any) => !a.hidden)
    const needle = props.query.trim().toLowerCase()
    return list.filter((a: any) => {
      if (!needle) return true
      return `${a.id ?? ""} ${a.name ?? ""} ${a.description ?? ""} ${a.mode ?? ""}`.toLowerCase().includes(needle)
    })
  })

  const canSwitchTo = (agent: any) => agent?.mode !== "subagent"

  const switchToAgent = async (agent: any) => {
    if (!props.sessionID) {
      ctx.ui.toast.show({ message: L("Open a session to switch agents", "Abre una sesión para cambiar de agente"), variant: "warning" })
      return
    }
    if (!canSwitchTo(agent)) {
      ctx.ui.toast.show({
        message: L(`"${agent.name}" is a subagent (edit mode to "all" or "primary" to use as main agent)`, `"${agent.name}" es subagente (cambia mode a "all" o "primary" para usarlo como principal)`),
        variant: "info",
      })
      return
    }
    try {
      await ctx.client.session.switchAgent({ sessionID: props.sessionID, agent: String(agent.id) })
      ctx.data.session.invalidate(props.sessionID)
      ctx.ui.toast.show({ message: `${L("Agent", "Agente")}: ${agent.name ?? agent.id}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Agent", "Agente"), message: errorMessage(error), variant: "error" })
    }
  }

  const editAgent = async (agent: any) => {
    const id = String(agent.id ?? "")
    if (!id) return
    try {
      const located = await props.rpc.agentLocate({ root: props.root, id })
      if (located.exists && located.path && located.content !== undefined) {
        const scope = located.scope ?? "global"
        openEditor(ctx, {
          title: `Agent (${scope}) · ${id}`,
          initial: located.content,
          hint: `${located.path} · Ctrl+S ${L("save", "guardar")} · Esc ${L("close", "cerrar")}`,
          onSave: async (content) => {
            await props.rpc.agentSave({ root: props.root, scope, id, content })
            sync()
            return L("Agent saved ✓", "Agente guardado ✓")
          },
        })
        return
      }

      // Agente integrado o definido en JSON: abrir override editable en .md V2
      const scope = await ctx.ui.dialog.select<"global" | "project">({
        title: L(`Edit "${agent.name ?? id}" as Markdown override`, `Editar "${agent.name ?? id}" como archivo Markdown`),
        options: [
          { title: L("Global (~/.config/opencode/agents)", "Global (~/.config/opencode/agents)"), value: "global" },
          ...(props.root ? [{ title: L("Project (.opencode/agents)", "Proyecto (.opencode/agents)"), value: "project" as const, description: props.root }] : []),
        ],
        current: "global",
      })
      if (!scope) return

      const modelRef = agent.model?.providerID && agent.model?.id ? `${agent.model.providerID}/${agent.model.id}` : undefined
      const initial = buildAgentTemplate({
        description: String(agent.description ?? agent.name ?? id),
        mode: agent.mode === "subagent" || agent.mode === "all" ? agent.mode : "primary",
        model: modelRef,
        system: typeof agent.system === "string" ? agent.system : undefined,
      })

      openEditor(ctx, {
        title: `Agent (${scope}) · ${id}`,
        initial,
        hint: L("Ctrl+S saves V2 agent .md · Esc close", "Ctrl+S guarda agente V2 .md · Esc cerrar"),
        onSave: async (content) => {
          await props.rpc.agentSave({ root: props.root, scope, id, content })
          sync()
          return L("Agent saved ✓", "Agente guardado ✓")
        },
      })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Agent", "Agente"), message: errorMessage(error), variant: "error" })
    }
  }

  const createAgent = async (duplicateFrom?: any) => {
    const id = await ctx.ui.dialog.prompt({
      title: duplicateFrom ? L("Duplicate agent · new ID", "Duplicar agente · nuevo ID") : L("New agent · name / ID", "Nuevo agente · nombre / ID"),
      value: duplicateFrom ? `${String(duplicateFrom.id ?? "agent")}-custom` : "",
      placeholder: "reviewer, architect, sql-expert…",
    })
    if (!id || !id.trim()) return

    const description = await ctx.ui.dialog.prompt({
      title: L("Agent description", "Descripción del agente"),
      value: duplicateFrom ? String(duplicateFrom.description ?? "") : "",
      placeholder: L("What this agent specializes in", "En qué se especializa este agente"),
    })
    if (description === undefined) return

    const mode = await ctx.ui.dialog.select<"primary" | "subagent" | "all">({
      title: L("Agent mode", "Modo del agente"),
      current: duplicateFrom?.mode === "subagent" ? "subagent" : duplicateFrom?.mode === "primary" ? "primary" : "all",
      options: [
        { title: L("all — Primary agent AND subagent (Recommended)", "all — Agente principal Y subagente (Recomendado)"), value: "all" },
        { title: L("primary — Main session agent only", "primary — Solo agente principal de sesión"), value: "primary" },
        { title: L("subagent — Child subagent tool only", "subagent — Solo subagente hijo"), value: "subagent" },
      ],
    })
    if (!mode) return

    const scope = await ctx.ui.dialog.select<"global" | "project">({
      title: L("Agent location", "Ubicación del agente"),
      current: "global",
      options: [
        { title: L("Global (~/.config/opencode/agents)", "Global (~/.config/opencode/agents)"), value: "global" },
        ...(props.root ? [{ title: L("Project (.opencode/agents)", "Proyecto (.opencode/agents)"), value: "project" as const, description: props.root }] : []),
      ],
    })
    if (!scope) return

    let initialSystem = typeof duplicateFrom?.system === "string" ? duplicateFrom.system : undefined
    if (duplicateFrom?.id && !initialSystem) {
      const loc = await props.rpc.agentLocate({ root: props.root, id: String(duplicateFrom.id) }).catch(() => undefined)
      if (loc?.exists && loc.content) {
        const bodyMatch = loc.content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/)
        initialSystem = bodyMatch?.[1]?.trim() || loc.content
      }
    }

    const content = buildAgentTemplate({
      description: description.trim() || id.trim(),
      mode,
      system: initialSystem,
    })

    try {
      const saved = await props.rpc.agentSave({ root: props.root, scope, id: id.trim(), content })
      sync()
      ctx.ui.toast.show({ title: L("Agent created ✓", "Agente creado ✓"), message: saved.path, variant: "success" })
      openEditor(ctx, {
        title: `Agent (${scope}) · ${saved.id}`,
        initial: content,
        hint: `${saved.path} · Ctrl+S ${L("save", "guardar")} · Esc ${L("close", "cerrar")}`,
        onSave: async (edited) => {
          await props.rpc.agentSave({ root: props.root, scope, id: saved.id, content: edited })
          sync()
          return L("Agent saved ✓", "Agente guardado ✓")
        },
      })
    } catch (error) {
      ctx.ui.toast.show({ title: L("New agent", "Nuevo agente"), message: errorMessage(error), variant: "error" })
    }
  }

  const removeCustomAgent = async (agent: any) => {
    const id = String(agent.id ?? "")
    const loc = await props.rpc
      .agentLocate({ root: props.root, id })
      .catch((): { exists: boolean; path?: string; scope?: "global" | "project" } => ({ exists: false }))
    if (!loc.exists) {
      ctx.ui.toast.show({
        message: L("Built-in agents cannot be deleted (no local .md file)", "Los agentes integrados no tienen archivo .md local para borrar"),
        variant: "info",
      })
      return
    }
    const ok = await ctx.ui.dialog.confirm({
      title: L("Delete agent", "Eliminar agente"),
      message: L(`Delete custom agent "${id}"?\n${loc.path ?? ""}`, `¿Eliminar el agente personalizado "${id}"?\n${loc.path ?? ""}`),
      label: { confirm: L("Delete", "Eliminar"), cancel: L("Cancel", "Cancelar") },
    })
    if (!ok) return
    try {
      const res = await props.rpc.agentRemove({ root: props.root, id, scope: loc.scope })
      sync()
      ctx.ui.toast.show({ message: res.message, variant: res.ok ? "info" : "warning" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Delete agent", "Eliminar agente"), message: errorMessage(error), variant: "error" })
    }
  }

  const actionsFor = (agent: any): MenuEntry[] => [
    ...(canSwitchTo(agent)
      ? [{ label: L("⚡ Use in current session", "⚡ Usar en esta sesión"), run: () => void switchToAgent(agent) }]
      : []),
    { label: L("✎ Edit agent (.md)", "✎ Editar agente (.md)"), run: () => void editAgent(agent) },
    { label: L("⧉ Duplicate as new agent…", "⧉ Duplicar como nuevo agente…"), run: () => void createAgent(agent) },
    { label: L("✕ Delete custom .md…", "✕ Eliminar .md personalizado…"), danger: true, run: () => void removeCustomAgent(agent) },
  ]

  createEffect(() => {
    const list = agents()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (!target) return
      if (canSwitchTo(target)) void switchToAgent(target)
      else void editAgent(target)
    })
  })

  const modeBadge = (mode: unknown) => {
    if (mode === "subagent") return "sub"
    if (mode === "all") return "all"
    return "pri"
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
        <ActionButton
          theme={ctx.theme}
          label={L("🌐 Online", "🌐 Online")}
          variant="primary"
          onPress={() => void openOnlineAgentSearch(ctx, props.rpc, props.root, props.query, sync, false, props.hubLimit, props.language)}
        />
        <ActionButton theme={ctx.theme} label={L("+ New", "+ Nuevo")} onPress={() => void createAgent()} />
        <ActionButton theme={ctx.theme} label="↻" compact onPress={sync} />
      </box>

      <Show when={props.query.trim().length > 0}>
        <ActionButton
          theme={ctx.theme}
          label={L(`🌐 Search "${props.query.trim()}" online`, `🌐 Buscar "${props.query.trim()}" en internet`)}
          variant="accent"
          onPress={() => void openOnlineAgentSearch(ctx, props.rpc, props.root, props.query, sync, true, props.hubLimit, props.language)}
        />
      </Show>

      <Show when={agents().length === 0}>
        <EmptyState
          theme={ctx.theme}
          message={
            props.query.trim()
              ? L(`No local agents for "${props.query}". Press Enter in search or "🌐 Online".`, `Sin agentes locales para "${props.query}". Pulsa Intro en el buscador o "🌐 Online".`)
              : L("No agents loaded. Press 🌐 Online or + New.", "No hay agentes cargados. Pulsa 🌐 Online o + Nuevo.")
          }
        />
      </Show>

      <box flexDirection="column" width="100%" gap={1}>
        <For each={agents()}>
          {(agent: any, idx) => {
            const isActive = () => currentAgentId() === agent.id
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
            return (
              <box
                flexDirection="column"
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={navSel() ? c.bgActive : isActive() ? c.bgHigh : undefined}
                onMouseDown={(event) => {
                  if (event.button === MouseButton.RIGHT) {
                    event.preventDefault()
                    event.stopPropagation()
                    setMenu({ title: String(agent.name ?? agent.id ?? "Agent"), x: event.x, y: event.y, items: actionsFor(agent) })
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
                  if (isDoubleClick(`agent:${agent.id}`)) {
                    deferAction(() => void editAgent(agent))
                    return
                  }
                  if (canSwitchTo(agent)) void switchToAgent(agent)
                  else deferAction(() => void editAgent(agent))
                }}
              >
                <box flexDirection="row" alignItems="center" height={1} gap={1}>
                  <text fg={isActive() ? c.success : canSwitchTo(agent) ? c.accent : c.muted} wrapMode="none" flexShrink={0}>
                    {isActive() ? "●" : canSwitchTo(agent) ? "⚡" : "◇"}
                  </text>
                  <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                    <b>{String(agent.name ?? agent.id)}</b>
                  </text>
                  <text fg={c.muted} wrapMode="none" flexShrink={0}>
                    {modeBadge(agent.mode)}
                  </text>
                  <ActionButton theme={ctx.theme} label="✎" compact variant="ghost" onPress={() => void editAgent(agent)} />
                </box>
                <Show when={agent.description}>
                  <text fg={c.muted} wrapMode="none" truncate>
                    {`  ${shortText(agent.description, "")}`}
                  </text>
                </Show>
              </box>
            )
          }}
        </For>
      </box>

      <Show when={agents().length > 0}>
        <box paddingLeft={1}>
          <text fg={c.faint} wrapMode="none" truncate>
            {L("click: switch · ✎/dbl-click: edit · right-click: menu", "clic: cambiar · ✎/doble clic: editar · clic der.: menú")}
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
