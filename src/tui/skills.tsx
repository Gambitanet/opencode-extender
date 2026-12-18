import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, onMount } from "solid-js"
import type { ExtenderClient } from "../rpc.js"
import { ActionButton, EmptyState } from "./components.js"
import { openEditor } from "./editor-dialog.js"
import { openOnlineSkillSearch } from "./hub-dialog.js"
import { palette, type SidebarNav } from "./ui.js"
import { deferAction, errorMessage, isDoubleClick, shortText } from "./util.js"

export function SkillsTab(props: {
  context: Plugin.Context
  rpc: ExtenderClient
  root: string
  query: string
  nav?: SidebarNav
}) {
  const ctx = props.context
  const c = palette(ctx.theme)
  const location = createMemo(() => ({ directory: props.root }))

  const sync = () => {
    if (!props.root) return
    void ctx.data.location.skill.sync(location()).catch(() => undefined)
  }

  onMount(sync)
  createEffect(() => {
    void props.root
    sync()
  })

  const skills = createMemo(() => {
    const list = ctx.data.location.skill.list(location()) ?? []
    const query = props.query.trim().toLowerCase()
    return list.filter((skill: any) => {
      if (!query) return true
      return `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(query)
    })
  })

  createEffect(() => {
    const list = skills()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (target) void openSkill(target)
    })
  })

  const openSkill = async (skill: any) => {
    const absolute = String(skill.path ?? "")
    if (!absolute) {
      ctx.ui.toast.show({ message: "Esta skill es integrada y no tiene SKILL.md local editable", variant: "info" })
      return
    }
    try {
      const file = await props.rpc.readFile({ root: "/", path: absolute.replace(/^\/+/, "") })
      if (file.binary) {
        ctx.ui.toast.show({ message: "Archivo binario o demasiado grande", variant: "warning" })
        return
      }
      openEditor(ctx, {
        title: `Skill · ${skill.name}`,
        initial: file.content,
        onSave: async (content) => {
          await props.rpc.writeFile({ root: "/", path: absolute.replace(/^\/+/, ""), content })
          return "Skill guardada ✓"
        },
      })
    } catch (error) {
      ctx.ui.toast.show({ title: "Skill", message: errorMessage(error), variant: "error" })
    }
  }

  const createSkill = async () => {
    const name = await ctx.ui.dialog.prompt({
      title: "Nueva skill · nombre",
      placeholder: "mi-skill",
    })
    if (!name || !name.trim()) return
    const description = await ctx.ui.dialog.prompt({
      title: "Nueva skill · descripción",
      placeholder: "Para qué sirve y cuándo usarla",
    })
    if (description === undefined) return
    const scope = await ctx.ui.dialog.select({
      title: "Nueva skill · ámbito",
      options: [
        { title: "Global (todas las sesiones)", value: "global" },
        { title: "Proyecto (solo esta carpeta)", value: "project", description: props.root },
      ],
      current: "global",
    })
    if (!scope) return
    try {
      const created = await props.rpc.createSkill({
        root: props.root,
        scope: scope as "global" | "project",
        name: name.trim(),
        description: (description ?? "").trim(),
      })
      ctx.data.location.skill.invalidate(location())
      sync()
      ctx.ui.toast.show({
        title: "Skill creada",
        message: created.path,
        variant: "success",
        duration: 5000,
      })
    } catch (error) {
      ctx.ui.toast.show({ title: "Skill", message: errorMessage(error), variant: "error" })
    }
  }

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
        <ActionButton
          theme={ctx.theme}
          label="🌐 Buscar online"
          variant="primary"
          onPress={() => void openOnlineSkillSearch(ctx, props.rpc, props.root, props.query, sync)}
        />
        <ActionButton theme={ctx.theme} label="+ Nueva" onPress={() => void createSkill()} />
      </box>

      <Show when={props.query.trim().length > 0}>
        <ActionButton
          theme={ctx.theme}
          label={`🌐 Buscar "${props.query.trim()}" en internet`}
          variant="accent"
          onPress={() => void openOnlineSkillSearch(ctx, props.rpc, props.root, props.query, sync, true)}
        />
      </Show>

      <Show when={skills().length === 0}>
        <EmptyState
          theme={ctx.theme}
          message={
            props.query.trim()
              ? `Sin skills locales para "${props.query}". Pulsa Intro en el buscador o "🌐 Buscar online".`
              : "No hay skills cargadas. Pulsa 🌐 Buscar online o + Nueva."
          }
        />
      </Show>

      <box flexDirection="column" width="100%" gap={1}>
        <For each={skills()}>
          {(skill: any, idx) => {
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
            return (
              <box
                flexDirection="column"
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
                if (isDoubleClick(`skill:${skill.id ?? skill.name}`)) {
                  deferAction(() => void openSkill(skill))
                }
              }}
            >
              <text fg={c.text} wrapMode="none" truncate>
                <b>{`◇ ${skill.name}`}</b>
              </text>
                <Show when={skill.description}>
                  <text fg={c.muted} wrapMode="none" truncate>
                    {`  ${shortText(skill.description, "")}`}
                  </text>
                </Show>
              </box>
            )
          }}
        </For>
      </box>

      <Show when={skills().length > 0}>
        <box paddingLeft={1}>
          <text fg={c.faint} wrapMode="none" truncate>
            doble clic: editar SKILL.md
          </text>
        </box>
      </Show>
    </box>
  )
}
