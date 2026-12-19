import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { ExtenderClient, GitFileEntry, GitStatusResult } from "../rpc.js"
import { ActionButton, EmptyState } from "./components.js"
import { openDiffViewer } from "./diff-dialog.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { deferAction, errorMessage, openSession } from "./util.js"

export function GitTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  root: string
  query: string
  nav?: SidebarNav
  language?: UiLanguagePref
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(props.language, en, es)
  const [status, setStatus] = createSignal<GitStatusResult>()
  const [loading, setLoading] = createSignal(false)
  const [failure, setFailure] = createSignal<string>()

  const refresh = async () => {
    if (!props.root) return
    setLoading(true)
    setFailure(undefined)
    try {
      const res = await props.rpc.gitStatus({ root: props.root })
      setStatus(res)
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => void refresh())
  createEffect(() => {
    void props.root
    void refresh()
  })

  const files = createMemo(() => {
    const list = status()?.files ?? []
    const needle = props.query.trim().toLowerCase()
    if (!needle) return list
    return list.filter((entry) => entry.path.toLowerCase().includes(needle))
  })

  createEffect(() => {
    const list = files()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (target) void viewFileDiff(target)
    })
  })

  const viewFileDiff = async (entry: GitFileEntry) => {
    try {
      const res = await props.rpc.gitDiff({ root: props.root, file: entry.path, staged: entry.staged && !entry.unstaged })
      openDiffViewer(ctx, entry.path, res.patch)
    } catch (error) {
      ctx.ui.toast.show({ title: "Git diff", message: errorMessage(error), variant: "error" })
    }
  }

  const viewAllDiff = async () => {
    const hasNativeDiff = ctx.keymap.commands().some((cmd) => cmd.id === "session.diff" || cmd.id === "diff.open")
    if (hasNativeDiff) {
      const id = ctx.keymap.commands().find((cmd) => cmd.id === "session.diff" || cmd.id === "diff.open")?.id
      if (id) {
        ctx.keymap.dispatch(id)
        return
      }
    }
    try {
      const res = await props.rpc.gitDiff({ root: props.root })
      openDiffViewer(ctx, `${status()?.branch || "HEAD"} (${L("working tree", "árbol de trabajo")})`, res.patch)
    } catch (error) {
      ctx.ui.toast.show({ title: "Git diff", message: errorMessage(error), variant: "error" })
    }
  }

  const quickCommit = async () => {
    const message = await ctx.ui.dialog.prompt({
      title: L("Quick Git commit (git add -A && commit)", "Git commit rápido (git add -A && commit)"),
      placeholder: L("feat: describe the changes", "feat: describir los cambios"),
    })
    if (!message || !message.trim()) return
    try {
      await props.rpc.gitCommit({ root: props.root, message: message.trim(), addAll: true })
      await refresh()
      ctx.ui.toast.show({ title: L("Commit created ✓", "Commit creado ✓"), message: message.trim(), variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Git commit", message: errorMessage(error), variant: "error" })
    }
  }

  const createWorktree = async () => {
    const name = await ctx.ui.dialog.prompt({
      title: L("New Git Worktree", "Nuevo Git Worktree"),
      description: L(
        "Creates an isolated worktree and opens a new session in it",
        "Crea un worktree aislado y abre una nueva sesión en él",
      ),
      placeholder: "fix-login",
    })
    if (!name || !name.trim()) return
    try {
      const wt = await props.rpc.gitWorktree({ root: props.root, name: name.trim() })
      const created: any = await ctx.client.session.create({ location: { directory: wt.directory }, title: `WT: ${name.trim()}` })
      if (created?.id) openSession(ctx, String(created.id))
      ctx.ui.toast.show({ title: L("Worktree created", "Worktree creado"), message: `${wt.branch} → ${wt.directory}`, variant: "success" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Worktree", message: errorMessage(error), variant: "error" })
    }
  }

  const badgeColor = (entry: GitFileEntry) => {
    if (entry.untracked || entry.status === "A") return c.success
    if (entry.status === "D") return c.error
    if (entry.staged) return c.info
    return c.warning
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
        <ActionButton theme={ctx.theme} label="↻" onPress={() => void refresh()} />
        <ActionButton theme={ctx.theme} label="Diff" variant="primary" disabled={!status()?.isRepo} onPress={() => void viewAllDiff()} />
        <ActionButton theme={ctx.theme} label="Commit" disabled={!status()?.isRepo || files().length === 0} onPress={() => void quickCommit()} />
        <ActionButton theme={ctx.theme} label="+WT" disabled={!status()?.isRepo} onPress={() => void createWorktree()} />
      </box>

      <Show when={loading() && !status()}>
        <EmptyState theme={ctx.theme} message={L("Checking Git status…", "Comprobando estado Git…")} />
      </Show>

      <Show when={failure()}>
        <box paddingLeft={1} paddingRight={1}>
          <text fg={c.error} wrapMode="word">
            {failure()}
          </text>
        </box>
      </Show>

      <Show when={status() && !status()!.isRepo}>
        <EmptyState
          theme={ctx.theme}
          message={L(
            "This session's folder is not a Git repository.",
            "La carpeta de esta sesión no es un repositorio Git.",
          )}
        />
      </Show>

      <Show when={status()?.isRepo}>
        <box flexDirection="row" justifyContent="space-between" paddingLeft={1} paddingRight={1} height={1} backgroundColor={c.bgHigh}>
          <text fg={c.accent} wrapMode="none" truncate flexGrow={1} minWidth={0}>
            <b>{`⎇ ${status()!.branch}`}</b>
          </text>
          <text fg={c.muted} wrapMode="none" flexShrink={0}>
            {`${status()!.ahead ? ` ↑${status()!.ahead}` : ""}${status()!.behind ? ` ↓${status()!.behind}` : ""} · ${status()!.files.length}`}
          </text>
        </box>

        <Show when={files().length === 0}>
          <EmptyState
            theme={ctx.theme}
            message={props.query.trim() ? L("No matching files.", "Sin archivos coincidentes.") : L("Working tree clean ✓", "Árbol de trabajo limpio ✓")}
          />
        </Show>

        <box flexDirection="column" width="100%">
          <For each={files()}>
            {(entry, idx) => {
              const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
              return (
                <box
                  flexDirection="row"
                  height={1}
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={navSel() ? c.bgActive : undefined}
                  onMouseDown={(event) => {
                    if (event.button !== MouseButton.LEFT) return
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  onMouseUp={(event) => {
                    if (event.button !== MouseButton.LEFT) return
                    event.preventDefault()
                    event.stopPropagation()
                    deferAction(() => void viewFileDiff(entry))
                  }}
                >
                  <text fg={badgeColor(entry)} wrapMode="none" flexShrink={0}>
                    {`${entry.status} `}
                  </text>
                  <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                    {entry.path}
                  </text>
                  <Show when={entry.staged}>
                    <text fg={c.info} wrapMode="none" flexShrink={0}>
                      {" staged"}
                    </text>
                  </Show>
                </box>
              )
            }}
          </For>
        </box>

        <Show when={files().length > 0}>
          <box paddingLeft={1}>
            <text fg={c.faint} wrapMode="none" truncate>
              {L("click: view diff in popup", "clic: ver diff en popup")}
            </text>
          </box>
        </Show>
      </Show>
    </box>
  )
}
