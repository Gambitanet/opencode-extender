import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import type { ExtenderClient, FsEntry } from "../rpc.js"
import { ActionButton, EmptyState } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openEditor } from "./editor-dialog.js"
import { palette, type SidebarNav } from "./ui.js"
import {
  currentSessionID,
  deferAction,
  errorMessage,
  fileIcon,
  isDoubleClick,
  joinPath,
  openSession,
  pathToFileUri,
} from "./util.js"

interface FileRow {
  entry: FsEntry
  depth: number
}

export function FilesTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  root: string
  query: string
  nav?: SidebarNav
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const [entries, setEntries] = createSignal<Record<string, FsEntry[]>>({})
  const [expanded, setExpanded] = createSignal<string[]>([])
  const [selected, setSelected] = createSignal<string>()
  const [failure, setFailure] = createSignal<string>()
  const [menu, setMenu] = createSignal<{ title: string; x: number; y: number; items: MenuEntry[] }>()
  let loadToken = 0

  const loadDir = async (path: string) => {
    if (!props.root) return
    const token = loadToken
    try {
      const result = await props.rpc.listDir({ root: props.root, path })
      if (token !== loadToken) return
      setEntries((current) => ({ ...current, [path]: result.entries }))
      setFailure(undefined)
    } catch (error) {
      if (token !== loadToken) return
      setFailure(errorMessage(error))
    }
  }

  const reset = () => {
    loadToken++
    setEntries({})
    setExpanded([])
    setSelected(undefined)
    setFailure(undefined)
    if (props.root) void loadDir("")
  }

  createEffect(() => {
    void props.root
    reset()
  })

  onCleanup(() => {
    loadToken++
  })

  const toggleDir = (path: string) => {
    if (expanded().includes(path)) {
      setExpanded((list) => list.filter((item) => item !== path))
      return
    }
    setExpanded((list) => [...list, path])
    if (!entries()[path]) void loadDir(path)
  }

  const rows = createMemo<FileRow[]>(() => {
    const query = props.query.trim().toLowerCase()
    const map = entries()
    const open = expanded()
    const output: FileRow[] = []
    const hiddenDir = /^(node_modules|\.[a-z0-9_-]+)$/i
    const walk = (path: string, depth: number) => {
      const list = map[path] ?? []
      for (const entry of list) {
        if (entry.type === "directory" && hiddenDir.test(entry.name) && depth > 0 && !query) continue
        const isOpen = open.includes(entry.path)
        if (query) {
          if (entry.type === "directory") {
            if (isOpen) walk(entry.path, depth + 1)
            continue
          }
          if (!entry.path.toLowerCase().includes(query) && !entry.name.toLowerCase().includes(query)) continue
        }
        output.push({ entry, depth })
        if (entry.type === "directory" && isOpen) walk(entry.path, depth + 1)
      }
    }
    walk("", 0)
    return output
  })

  createEffect(() => {
    const list = rows()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]?.entry
      if (!target) return
      setSelected(target.path)
      if (target.type === "directory") toggleDir(target.path)
      else void openFile(target)
    })
    props.nav?.registerBack(() => {
      const current = list[props.nav?.index() ?? 0]?.entry
      if (!current) return
      const dir = current.type === "directory" && expanded().includes(current.path) ? current.path : parentOf(current.path)
      if (dir && expanded().includes(dir)) {
        setExpanded((exp) => exp.filter((p) => p !== dir))
      }
    })
  })

  const openFile = async (entry: FsEntry) => {
    if (entry.type !== "file") return
    try {
      const file = await props.rpc.readFile({ root: props.root, path: entry.path })
      if (file.binary) {
        ctx.ui.toast.show({ title: "Archivo", message: "Binario o demasiado grande para el editor interno", variant: "warning" })
        return
      }
      openEditor(ctx, {
        title: entry.name,
        initial: file.content,
        onSave: async (content) => {
          await props.rpc.writeFile({ root: props.root, path: entry.path, content })
          await loadDir(parentOf(entry.path))
          return "Archivo guardado ✓"
        },
      })
    } catch (error) {
      ctx.ui.toast.show({ title: "Archivo", message: errorMessage(error), variant: "error" })
    }
  }

  const sendEntryToChat = async (entry: FsEntry) => {
    const sid = currentSessionID(ctx)
    if (!sid) {
      ctx.ui.toast.show({ message: "Abre una sesión para adjuntar", variant: "warning" })
      return
    }
    const note = await ctx.ui.dialog.prompt({
      title: `Enviar "${entry.name}" al chat`,
      placeholder: "Pregunta o instrucción opcional (Enter envía)",
    })
    if (note === undefined) return
    const abs = joinPath(props.root, entry.path)
    const uri = pathToFileUri(abs)
    try {
      await ctx.client.session.prompt({
        sessionID: sid,
        text: note.trim() || `Revisa el archivo ${entry.path}`,
        files: [{ uri, name: entry.name, source: { type: "uri", uri } }],
      })
      ctx.ui.toast.show({ title: "Enviado al chat", message: entry.name, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Adjuntar", message: errorMessage(error), variant: "error" })
    }
  }

  const parentOf = (path: string) => {
    const index = path.lastIndexOf("/")
    return index < 0 ? "" : path.slice(0, index)
  }

  const dirOf = (entry: FsEntry) => (entry.type === "directory" ? entry.path : parentOf(entry.path))

  const sessionInEntry = async (entry: FsEntry) => {
    const relDir = dirOf(entry)
    const directory = joinPath(props.root, relDir)
    try {
      const created: any = await ctx.client.session.create({
        location: { directory },
        title: entry.type === "directory" ? entry.name : `Archivo: ${entry.name}`,
      })
      if (created?.id) openSession(ctx, String(created.id))
    } catch (error) {
      ctx.ui.toast.show({ title: "Nueva sesión", message: errorMessage(error), variant: "error" })
    }
  }

  const newFile = async (dir: string) => {
    const name = await ctx.ui.dialog.prompt({ title: "Nuevo archivo", placeholder: "notas.md" })
    if (!name || !name.trim()) return
    const path = dir ? `${dir}/${name.trim()}` : name.trim()
    try {
      await props.rpc.writeFile({ root: props.root, path, content: "" })
      await loadDir(dir)
      if (dir && !expanded().includes(dir)) setExpanded((list) => [...list, dir])
      ctx.ui.toast.show({ message: `Creado ${path}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Nuevo archivo", message: errorMessage(error), variant: "error" })
    }
  }

  const newFolder = async (dir: string) => {
    const name = await ctx.ui.dialog.prompt({ title: "Nueva carpeta", placeholder: "docs" })
    if (!name || !name.trim()) return
    const path = dir ? `${dir}/${name.trim()}` : name.trim()
    try {
      await props.rpc.makeDir({ root: props.root, path })
      await loadDir(dir)
      if (dir && !expanded().includes(dir)) setExpanded((list) => [...list, dir])
      ctx.ui.toast.show({ message: `Creada ${path}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Nueva carpeta", message: errorMessage(error), variant: "error" })
    }
  }

  const rename = async (entry: FsEntry) => {
    const dir = parentOf(entry.path)
    const name = await ctx.ui.dialog.prompt({ title: "Renombrar", value: entry.name })
    if (!name || !name.trim() || name.trim() === entry.name) return
    const to = dir ? `${dir}/${name.trim()}` : name.trim()
    try {
      await props.rpc.renamePath({ root: props.root, from: entry.path, to })
      await loadDir(dir)
      ctx.ui.toast.show({ message: `Renombrado a ${to}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Renombrar", message: errorMessage(error), variant: "error" })
    }
  }

  const remove = async (entry: FsEntry) => {
    const ok = await ctx.ui.dialog.confirm({
      title: "Eliminar",
      message: `¿Eliminar ${entry.type === "directory" ? "la carpeta" : "el archivo"} ${entry.path}?`,
      label: { confirm: "Eliminar", cancel: "Cancelar" },
    })
    if (!ok) return
    try {
      await props.rpc.removePath({ root: props.root, path: entry.path })
      await loadDir(parentOf(entry.path))
      ctx.ui.toast.show({ message: `Eliminado ${entry.path}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Eliminar", message: errorMessage(error), variant: "error" })
    }
  }

  const actionsFor = (entry: FsEntry): MenuEntry[] => {
    const dir = dirOf(entry)
    const items: MenuEntry[] = []
    if (entry.type === "file") {
      items.push({ label: "Abrir en editor interno", run: () => void openFile(entry) })
    }
    items.push(
      { label: "＋ Enviar al chat", run: () => void sendEntryToChat(entry) },
      {
        label: entry.type === "directory" ? "Nueva sesión en esta carpeta" : "Nueva sesión en su carpeta",
        run: () => void sessionInEntry(entry),
      },
      { label: "Nuevo archivo…", run: () => void newFile(dir) },
      { label: "Nueva carpeta…", run: () => void newFolder(dir) },
      { label: "Renombrar…", run: () => void rename(entry) },
      { label: "Eliminar…", danger: true, run: () => void remove(entry) },
    )
    return items
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0}>
        <ActionButton theme={ctx.theme} label="+ Archivo" onPress={() => void newFile("")} />
        <ActionButton theme={ctx.theme} label="+ Carpeta" onPress={() => void newFolder("")} />
        <ActionButton theme={ctx.theme} label="↻" onPress={reset} />
      </box>

      <Show when={!props.root}>
        <EmptyState theme={ctx.theme} message="Abre una sesión para explorar los archivos del proyecto." />
      </Show>
      <Show when={props.root && failure()}>
        <box paddingLeft={1} paddingRight={1}>
          <text fg={c.error} wrapMode="word">
            {failure()}
          </text>
        </box>
      </Show>
      <Show when={props.root && !entries()[""] && !failure()}>
        <EmptyState theme={ctx.theme} message="Cargando archivos…" />
      </Show>

      <box flexDirection="column" width="100%">
        <For each={rows()}>
          {(row, idx) => {
            const entry = () => row.entry
            const isOpen = () => expanded().includes(row.entry.path)
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
            return (
              <box
                flexDirection="row"
                height={1}
                paddingLeft={1 + row.depth}
                paddingRight={1}
                backgroundColor={navSel() ? c.bgActive : selected() === row.entry.path ? c.bgHigh : undefined}
                onMouseDown={(event) => {
                  if (event.button === MouseButton.RIGHT) {
                    event.preventDefault()
                    event.stopPropagation()
                    setSelected(row.entry.path)
                    setMenu({
                      title: row.entry.name,
                      x: event.x,
                      y: event.y,
                      items: actionsFor(row.entry),
                    })
                    return
                  }
                  if (event.button !== MouseButton.LEFT) return
                  event.preventDefault()
                  event.stopPropagation()
                  setSelected(row.entry.path)
                }}
                onMouseUp={(event) => {
                  if (event.button !== MouseButton.LEFT) return
                  event.preventDefault()
                  event.stopPropagation()
                  if (row.entry.type === "directory") {
                    toggleDir(row.entry.path)
                    return
                  }
                  if (isDoubleClick(`file:${row.entry.path}`)) {
                    deferAction(() => void openFile(row.entry))
                  }
                }}
              >
                <text fg={entry().type === "directory" ? c.accent : c.muted} wrapMode="none" flexShrink={0}>
                  {entry().type === "directory" ? (isOpen() ? "▾ " : "▸ ") : `${fileIcon(entry().name, "file")} `}
                </text>
                <text
                  fg={entry().type === "directory" ? c.text : c.muted}
                  wrapMode="none"
                  truncate
                  flexGrow={1}
                  minWidth={0}
                >
                  {entry().name}
                </text>
              </box>
            )
          }}
        </For>
      </box>

      <Show when={rows().length > 0}>
        <box paddingLeft={1}>
          <text fg={c.faint} wrapMode="none" truncate>
            doble clic: editar · clic der.: opciones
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
