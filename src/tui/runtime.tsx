import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import { ActionButton } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openDiffViewer } from "./diff-dialog.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { deferAction, errorMessage, formatCost, openSession, shortText } from "./util.js"

/** Pestaña Run: monitor de Subagentes, Shells y Jobs en segundo plano. */
export function RuntimeTab(props: {
  context: Plugin.Context
  sessionID: string
  root: string
  query: string
  nav?: SidebarNav
  language?: UiLanguagePref
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const L = (en: string, es: string) => tr(props.language, en, es)
  const location = createMemo(() => ({ directory: props.root }))
  const [menu, setMenu] = createSignal<{ title: string; x: number; y: number; items: MenuEntry[] }>()

  const sync = () => {
    if (props.root) void ctx.data.shell.sync(location()).catch(() => undefined)
  }

  onMount(sync)
  createEffect(() => {
    void props.root
    void props.sessionID
    sync()
  })

  const subagents = createMemo(() => {
    if (!props.sessionID) return []
    const rootId = ctx.data.session.root(props.sessionID) || props.sessionID
    const family = ctx.data.session.family(rootId) ?? []
    const needle = props.query.trim().toLowerCase()
    return family
      .filter((id) => id !== rootId)
      .map((id) => ctx.data.session.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .filter((s) => !needle || `${s.title ?? ""} ${s.id}`.toLowerCase().includes(needle))
  })

  const shells = createMemo(() => {
    const list = ctx.data.shell.list(location()) ?? []
    const needle = props.query.trim().toLowerCase()
    return list.filter((sh) => !needle || `${sh.command} ${sh.status}`.toLowerCase().includes(needle))
  })

  const jobs = createMemo(() => {
    if (!props.sessionID) return []
    const list = ctx.data.job.list(props.sessionID) ?? []
    const needle = props.query.trim().toLowerCase()
    return list.filter((job: any) => !needle || JSON.stringify(job).toLowerCase().includes(needle))
  })

  createEffect(() => {
    const subs = subagents()
    const shs = shells()
    props.nav?.setCount(subs.length + shs.length)
    props.nav?.registerActivate((idx) => {
      if (idx < subs.length) {
        const sub = subs[idx]
        if (sub?.id) openSession(ctx, sub.id)
        return
      }
      const sh = shs[idx - subs.length]
      if (sh) void viewShellOutput(sh)
    })
  })

  const viewShellOutput = async (shell: any) => {
    try {
      const res = await ctx.client.shell.output({ id: shell.id, location: location(), limit: 65536 })
      const text = res?.data?.output || L("(No output yet)", "(Sin salida todavía)")
      openDiffViewer(ctx, `Shell · ${shell.command.slice(0, 48)}`, text)
    } catch (error) {
      ctx.ui.toast.show({ title: "Shell", message: errorMessage(error), variant: "error" })
    }
  }

  const removeShell = async (shell: any) => {
    try {
      await ctx.client.shell.remove({ id: shell.id, location: location() })
      ctx.data.shell.invalidate(location())
      sync()
      ctx.ui.toast.show({ message: L("Shell removed", "Shell eliminada"), variant: "info" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Shell", message: errorMessage(error), variant: "error" })
    }
  }

  const interruptSubagent = async (sessionID: string) => {
    try {
      await ctx.client.session.interrupt({ sessionID })
      ctx.ui.toast.show({ message: L("Subagent interrupted", "Subagente interrumpido"), variant: "info" })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Subagent", "Subagente"), message: errorMessage(error), variant: "error" })
    }
  }

  const cancelJob = async (job: any) => {
    try {
      await ctx.client.experimental.job.cancel({ id: String(job.id ?? job.jobID ?? "") } as any)
      ctx.ui.toast.show({ message: L("Job cancelled", "Job cancelado"), variant: "info" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Job", message: errorMessage(error), variant: "error" })
    }
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" justifyContent="space-between" alignItems="center" height={1} flexShrink={0}>
        <text fg={c.muted} wrapMode="none">
          {L(`Agents: ${subagents().length} · Shells: ${shells().length}`, `Agentes: ${subagents().length} · Shells: ${shells().length}`)}
        </text>
        <ActionButton theme={ctx.theme} label={L("↻ Sync", "↻ Sincronizar")} onPress={sync} />
      </box>

      <box flexDirection="column" width="100%">
        <box paddingLeft={1} paddingRight={1} height={1} backgroundColor={c.bgHigh}>
          <text fg={c.text} wrapMode="none">
            <b>{L(`Subagents (${subagents().length})`, `Subagentes (${subagents().length})`)}</b>
          </text>
        </box>
        <Show when={subagents().length === 0}>
          <box paddingLeft={1} paddingTop={0}>
            <text fg={c.muted} wrapMode="none">
              {L("No subagents in this session.", "Ningún subagente en esta sesión.")}
            </text>
          </box>
        </Show>
        <For each={subagents()}>
          {(sub, idx) => {
            const busy = () => ctx.data.session.status(sub.id) === "running"
            const cost = () => ctx.data.session.cost(sub.id)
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
                    setMenu({
                      title: shortText(sub.title, L("Subagent", "Subagente")),
                      x: event.x,
                      y: event.y,
                      items: [
                        { label: L("Open subagent session", "Abrir sesión del subagente"), run: () => openSession(ctx, sub.id) },
                        ...(busy() ? [{ label: L("Interrupt", "Interrumpir"), danger: true, run: () => void interruptSubagent(sub.id) }] : []),
                      ],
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
                  openSession(ctx, sub.id)
                }}
              >
                <text fg={busy() ? c.success : c.muted} wrapMode="none" flexShrink={0}>
                  {busy() ? "● " : "○ "}
                </text>
                <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                  {shortText(sub.title, sub.id)}
                </text>
                <Show when={cost() > 0}>
                  <text fg={c.muted} wrapMode="none" flexShrink={0}>
                    {` ${formatCost(cost())}`}
                  </text>
                </Show>
              </box>
            )
          }}
        </For>
      </box>

      <box flexDirection="column" width="100%">
        <box paddingLeft={1} paddingRight={1} height={1} backgroundColor={c.bgHigh}>
          <text fg={c.text} wrapMode="none">
            <b>{`Shells (${shells().length})`}</b>
          </text>
        </box>
        <Show when={shells().length === 0}>
          <box paddingLeft={1}>
            <text fg={c.muted} wrapMode="none">
              {L("No background shells.", "Ninguna shell en segundo plano.")}
            </text>
          </box>
        </Show>
        <For each={shells()}>
          {(sh, idx) => {
            const running = () => sh.status === "running"
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === subagents().length + idx())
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
                    setMenu({
                      title: sh.command.slice(0, 24),
                      x: event.x,
                      y: event.y,
                      items: [
                        { label: L("View output", "Ver salida"), run: () => void viewShellOutput(sh) },
                        {
                          label: running() ? L("Stop / remove", "Detener / eliminar") : L("Remove record", "Eliminar registro"),
                          danger: true,
                          run: () => void removeShell(sh),
                        },
                      ],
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
                  deferAction(() => void viewShellOutput(sh))
                }}
              >
                <text fg={running() ? c.success : sh.status === "exited" ? c.muted : c.error} wrapMode="none" flexShrink={0}>
                  {running() ? "● " : "○ "}
                </text>
                <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                  {sh.command}
                </text>
                <text fg={c.muted} wrapMode="none" flexShrink={0}>
                  {` ${sh.status}`}
                </text>
              </box>
            )
          }}
        </For>
      </box>

      <Show when={jobs().length > 0}>
        <box flexDirection="column" width="100%">
          <box paddingLeft={1} paddingRight={1} height={1} backgroundColor={c.bgHigh}>
            <text fg={c.text} wrapMode="none">
              <b>{L(`Active jobs (${jobs().length})`, `Jobs activos (${jobs().length})`)}</b>
            </text>
          </box>
          <For each={jobs()}>
            {(job: any) => (
              <box
                flexDirection="row"
                height={1}
                paddingLeft={1}
                paddingRight={1}
                onMouseDown={(event) => {
                  if (event.button !== MouseButton.RIGHT) return
                  event.preventDefault()
                  event.stopPropagation()
                  setMenu({
                    title: String(job.type ?? "Job"),
                    x: event.x,
                    y: event.y,
                    items: [{ label: L("Cancel job", "Cancelar job"), danger: true, run: () => void cancelJob(job) }],
                  })
                }}
              >
                <text fg={c.warning} wrapMode="none" flexShrink={0}>
                  {"◐ "}
                </text>
                <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                  {String(job.description ?? job.command ?? job.type ?? "job")}
                </text>
              </box>
            )}
          </For>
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
