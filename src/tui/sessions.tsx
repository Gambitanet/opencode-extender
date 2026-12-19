import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal } from "solid-js"
import type { ExtenderClient } from "../rpc.js"
import { ActionButton, EmptyState } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openFilePicker } from "./file-picker.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { baseName, deferAction, errorMessage, isDoubleClick, openSession, shortText } from "./util.js"

interface SessionGroup {
  key: string
  label: string
  path: string
  sessions: any[]
}

export function SessionsTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  activeSessionID: string
  root: string
  query: string
  onOpenPlan: (sessionID: string) => void
  nav?: SidebarNav
  language?: UiLanguagePref
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(props.language, en, es)
  const [collapsed, setCollapsed] = createSignal<string[]>([])
  const [menu, setMenu] = createSignal<{ title: string; x: number; y: number; items: MenuEntry[] }>()

  const openTabsSet = createMemo(() => {
    const ids = new Set<string>()
    for (const tab of ctx.ui.tabs.list()) ids.add(tab.sessionID)
    return ids
  })

  const groups = createMemo<SessionGroup[]>(() => {
    const query = props.query.trim().toLowerCase()
    const projects = ctx.data.project.list() ?? []
    const projectByID = new Map<string, any>()
    for (const project of projects) projectByID.set(String(project.id), project)

    const sessions = (ctx.data.session.list() ?? []).filter((session: any) => !session.parentID)
    const grouped = new Map<string, SessionGroup>()

    // Incluir también proyectos conocidos aunque temporalmente tengan 0 sesiones
    for (const project of projects) {
      const directory = String(project.canonical ?? "")
      const key = String(project.id ?? directory)
      if (!key) continue
      const label = shortText(project.name, baseName(directory) || L("Project", "Proyecto"))
      if (query && !`${label} ${directory}`.toLowerCase().includes(query)) continue
      grouped.set(key, { key, label, path: directory, sessions: [] })
    }

    for (const session of sessions) {
      const project = projectByID.get(String(session.projectID))
      const directory = session.location?.directory ?? project?.canonical ?? ""
      const key = String(session.projectID ?? directory)
      const label = shortText(project?.name, baseName(directory) || L("Project", "Proyecto"))
      const title = shortText(session.title, L("Untitled", "Sin título"))
      const haystack = `${title} ${label} ${directory}`.toLowerCase()
      if (query && !haystack.includes(query)) continue
      let group = grouped.get(key)
      if (!group) {
        group = { key, label, path: directory, sessions: [] }
        grouped.set(key, group)
      }
      group.sessions.push(session)
    }

    const list = [...grouped.values()].filter((g) => g.sessions.length > 0 || !query)
    for (const group of list) {
      group.sessions.sort((left, right) => (right.time?.updated ?? 0) - (left.time?.updated ?? 0))
    }
    list.sort((left, right) => {
      const maxTime = (g: SessionGroup) =>
        g.sessions.length > 0 ? Math.max(...g.sessions.map((s: any) => s.time?.updated ?? 0)) : 0
      const byTime = maxTime(right) - maxTime(left)
      return byTime !== 0 ? byTime : left.label.localeCompare(right.label)
    })
    return list
  })

  const isCollapsed = (key: string) => collapsed().includes(key) && !props.query.trim()

  const flatSessions = createMemo(() => {
    const out: any[] = []
    for (const group of groups()) {
      if (!isCollapsed(group.key)) {
        for (const s of group.sessions) out.push(s)
      }
    }
    return out
  })

  createEffect(() => {
    const list = flatSessions()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (target?.id) openSession(ctx, String(target.id))
    })
  })

  const navSelectedID = () => {
    if (!props.nav?.active()) return undefined
    const target = flatSessions()[props.nav.index()]
    return target?.id ? String(target.id) : undefined
  }

  const toggleGroup = (key: string) => {
    if (props.query.trim()) return
    setCollapsed((list) => (list.includes(key) ? list.filter((item) => item !== key) : [...list, key]))
  }

  const createSessionIn = async (directory: string) => {
    try {
      const created: any = await ctx.client.session.create(directory ? { location: { directory } } : {})
      if (created?.id) openSession(ctx, String(created.id))
      else ctx.ui.toast.show({ message: L("Server did not return the created session", "El servidor no devolvió la sesión creada"), variant: "warning" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("New session", "Nueva sesión"), message: errorMessage(error), variant: "error" })
    }
  }

  const createNewProject = async () => {
    const mode = await ctx.ui.dialog.select<"browse" | "type">({
      title: L("New project", "Nuevo proyecto"),
      options: [
        {
          title: L("📁 Pick an existing folder with the visual browser", "📁 Elegir carpeta existente con navegador visual"),
          value: "browse",
          description: L("Browse your folders without typing paths", "Navega por tus carpetas sin escribir rutas"),
        },
        {
          title: L("✎ Type a path (creates the folder if missing)", "✎ Escribir ruta (crea la carpeta si no existe)"),
          value: "type",
          description: L("Ideal to create a new project from scratch", "Ideal para crear un proyecto nuevo desde cero"),
        },
      ],
    })
    if (!mode) return

    const openDir = async (directory: string) => {
      try {
        const created = await props.rpc.projectCreate({ directory })
        ctx.data.project.invalidate()
        await ctx.data.project.sync().catch(() => undefined)
        const session: any = await ctx.client.session.create({ location: { directory: created.directory } })
        if (session?.id) openSession(ctx, String(session.id))
        ctx.ui.toast.show({ title: L("Project opened", "Proyecto abierto"), message: created.directory, variant: "success" })
      } catch (error) {
        ctx.ui.toast.show({ title: L("New project", "Nuevo proyecto"), message: errorMessage(error), variant: "error" })
      }
    }

    if (mode === "browse") {
      openFilePicker(ctx, props.rpc, {
        initialDir: props.root || "~",
        mode: "directory",
        onPickDir: (pickedDir) => void openDir(pickedDir),
        language: props.language,
      })
      return
    }

    const directory = await ctx.ui.dialog.prompt({
      title: L("New project · folder path", "Nuevo proyecto · ruta de carpeta"),
      placeholder: "~/Projects/my-project",
      description: L("The folder is created if it does not exist and a session is opened in it.", "Se crea la carpeta si no existe y se abre una sesión en ella."),
    })
    if (!directory || !directory.trim()) return
    await openDir(directory.trim())
  }

  const sessionActions = (session: any, groupPath: string): MenuEntry[] => {
    const id = String(session.id)
    const inTab = openTabsSet().has(id)
    const items: MenuEntry[] = [
      { label: L("Open in tab", "Abrir en pestaña"), run: () => openSession(ctx, id) },
      { label: L("View / edit plan", "Ver / editar plan"), run: () => props.onOpenPlan(id) },
      {
        label: L("Rename session…", "Renombrar sesión…"),
        run: () => {
          void (async () => {
            const current = shortText(session.title, "")
            const title = await ctx.ui.dialog.prompt({
              title: L("Rename session", "Renombrar sesión"),
              value: current,
              placeholder: L("Title", "Título"),
            })
            if (!title || !title.trim()) return
            try {
              await ctx.client.session.update({ sessionID: id, title: title.trim() })
              ctx.data.session.invalidate(id)
            } catch (error) {
              ctx.ui.toast.show({ title: L("Rename", "Renombrar"), message: errorMessage(error), variant: "error" })
            }
          })()
        },
      },
      {
        label: L("New session in this project", "Nueva sesión en este proyecto"),
        run: () => void createSessionIn(groupPath),
      },
    ]
    if (inTab && ctx.ui.tabs.enabled()) {
      items.push({
        label: L("Close tab", "Cerrar pestaña"),
        run: () => {
          ctx.ui.tabs.close(id)
        },
      })
    }
    items.push({
      label: L("Delete session…", "Eliminar sesión…"),
      danger: true,
      run: () => {
        void (async () => {
          const ok = await ctx.ui.dialog.confirm({
            title: L("Delete session", "Eliminar sesión"),
            message: L(
              `Delete session "${shortText(session.title, id)}"?`,
              `¿Eliminar la sesión "${shortText(session.title, id)}"?`,
            ),
            label: { confirm: L("Delete", "Eliminar"), cancel: L("Cancel", "Cancelar") },
          })
          if (!ok) return
          try {
            ctx.ui.tabs.close(id)
            await ctx.client.session.remove({ sessionID: id })
            ctx.data.session.invalidate(id)
            ctx.ui.toast.show({ message: L("Session deleted", "Sesión eliminada"), variant: "info" })
          } catch (error) {
            ctx.ui.toast.show({ title: L("Delete session", "Eliminar sesión"), message: errorMessage(error), variant: "error" })
          }
        })()
      },
    })
    return items
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0}>
        <ActionButton theme={ctx.theme} label={L("+ Session", "+ Sesión")} variant="primary" onPress={() => void createSessionIn(props.root)} />
        <ActionButton theme={ctx.theme} label={L("+ Project", "+ Proyecto")} onPress={() => void createNewProject()} />
      </box>

      <Show when={groups().length === 0}>
        <EmptyState
          theme={ctx.theme}
          message={props.query.trim() ? L("No matching sessions.", "Sin sesiones que coincidan.") : L("No sessions yet.", "No hay sesiones todavía.")}
        />
      </Show>

      <For each={groups()}>
        {(group) => (
          <box flexDirection="column" width="100%">
            <box
              flexDirection="row"
              height={1}
              paddingLeft={1}
              paddingRight={1}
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
                toggleGroup(group.key)
              }}
            >
              <text fg={c.accent} wrapMode="none" flexShrink={0}>
                {isCollapsed(group.key) ? "▸ " : "▾ "}
              </text>
              <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                <b>{group.label}</b>
              </text>
              <text fg={c.muted} wrapMode="none" flexShrink={0}>
                {` ${group.sessions.length}`}
              </text>
            </box>

            <Show when={!isCollapsed(group.key)}>
              <box flexDirection="column" width="100%" paddingTop={0}>
                <For each={group.sessions}>
                  {(session) => {
                    const id = String(session.id)
                    const active = () =>
                      props.activeSessionID === id || ctx.ui.tabs.list().some((tab) => tab.sessionID === id && tab.active)
                    const navSel = () => navSelectedID() === id
                    const inTab = () => openTabsSet().has(id)
                    const busy = () => ctx.data.session.status(id) === "running"
                    return (
                      <box
                        flexDirection="row"
                        height={1}
                        paddingLeft={2}
                        paddingRight={1}
                        backgroundColor={navSel() ? c.bgActive : active() ? c.bgHigh : undefined}
                        onMouseDown={(event) => {
                          if (event.button === MouseButton.RIGHT) {
                            event.preventDefault()
                            event.stopPropagation()
                            setMenu({
                              title: shortText(session.title, L("Session", "Sesión")),
                              x: event.x,
                              y: event.y,
                              items: sessionActions(session, group.path),
                            })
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
                          if (isDoubleClick(`session:${id}`)) {
                            deferAction(() => props.onOpenPlan(id))
                            return
                          }
                          openSession(ctx, id)
                        }}
                      >
                        <text fg={busy() ? c.success : active() ? c.accent : c.muted} wrapMode="none" flexShrink={0}>
                          {busy() ? "● " : inTab() ? "◆ " : "○ "}
                        </text>
                        <text fg={active() ? c.text : c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                          {shortText(session.title, L("Untitled", "Sin título"))}
                        </text>
                      </box>
                    )
                  }}
                </For>
              </box>
            </Show>
          </box>
        )}
      </For>

      <Show when={groups().length > 0}>
        <box paddingLeft={1} paddingTop={0}>
          <text fg={c.faint} wrapMode="none" truncate>
            {L("◆ in tab · double-click: plan · right-click: menu", "◆ en pestaña · doble clic: plan · clic der.: menú")}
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
