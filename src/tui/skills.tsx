import type { Plugin } from "@opencode/plugin/tui"
import { MouseButton } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js"
import type { ExtenderClient } from "../rpc.js"
import { applySkillFrontmatterName, splitAbsolutePath } from "../shared.js"
import { ActionButton, EmptyState } from "./components.js"
import { ContextMenu, type MenuEntry } from "./context-menu.js"
import { openEditor } from "./editor-dialog.js"
import { openOnlineSkillSearch } from "./hub-dialog.js"
import { tr, type UiLanguagePref } from "./i18n.js"
import { palette, type SidebarNav } from "./ui.js"
import { deferAction, errorMessage, isDoubleClick, shortText } from "./util.js"

function isLocalSkillPath(path: string): boolean {
  return path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path)
}

function readAbsolute(rpc: ExtenderClient, path: string) {
  const { root, name } = splitAbsolutePath(path)
  return rpc.readFile({ root, path: name })
}

function writeAbsolute(rpc: ExtenderClient, path: string, content: string) {
  const { root, name } = splitAbsolutePath(path)
  return rpc.writeFile({ root, path: name, content })
}

function buildBuiltinSkillMarkdown(skill: any): string {
  const id = String(skill.id ?? skill.name ?? "skill")
  const desc = String(skill.description ?? "").replace(/\r?\n/g, " ").trim()
  const rawContent = String(skill.content ?? "").trim()
  if (rawContent.startsWith("---")) return `${rawContent}\n`
  return `---\nname: ${JSON.stringify(id)}\ndescription: ${JSON.stringify(desc || id)}\n---\n\n${rawContent || `# ${skill.name ?? id}\n\n${desc}`}\n`
}

export function SkillsTab(props: {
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
    ctx.data.location.skill.invalidate(location())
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
      return `${skill.id ?? ""} ${skill.name ?? ""} ${skill.description ?? ""}`.toLowerCase().includes(query)
    })
  })

  const editSkill = async (skill: any) => {
    const rawPath = String(skill.path ?? "")
    const local = isLocalSkillPath(rawPath)

    if (local) {
      try {
        const file = await readAbsolute(props.rpc, rawPath)
        if (file.binary) {
          ctx.ui.toast.show({
            message: L("Binary or too large for internal editor", "Archivo binario o demasiado grande"),
            variant: "warning",
          })
          return
        }
        openEditor(ctx, {
          title: `Skill · ${skill.name ?? skill.id}`,
          initial: file.content,
          hint: `${rawPath} · Ctrl+S ${L("save", "guardar")} · Esc ${L("close", "cerrar")}`,
          onSave: async (content) => {
            await writeAbsolute(props.rpc, rawPath, content)
            sync()
            return L("Skill saved ✓", "Skill guardada ✓")
          },
        })
      } catch (error) {
        ctx.ui.toast.show({ title: "Skill", message: errorMessage(error), variant: "error" })
      }
      return
    }

    // Skill integrada (skill://...): permite crear/editar un override local en 1 paso
    const scope = await ctx.ui.dialog.select<"global" | "project">({
      title: L(`Edit built-in skill "${skill.name}" as local copy`, `Editar skill integrada "${skill.name}" como copia local`),
      options: [
        {
          title: L("Global (~/.config/opencode/skills)", "Global (~/.config/opencode/skills)"),
          value: "global",
          description: L("Overrides this skill for all sessions", "Sobrescribe/personaliza esta skill en todas tus sesiones"),
        },
        ...(props.root
          ? [{ title: L("Project (.opencode/skills)", "Proyecto (.opencode/skills)"), value: "project" as const, description: props.root }]
          : []),
      ],
      current: "global",
    })
    if (!scope) return

    const id = String(skill.id ?? skill.name ?? "skill")
    const description = String(skill.description ?? "")
    const initial = applySkillFrontmatterName(buildBuiltinSkillMarkdown(skill), id, description)
    openEditor(ctx, {
      title: `Skill (${scope}) · ${id}`,
      initial,
      hint: L("Ctrl+S saves local SKILL.md · Esc close", "Ctrl+S guarda SKILL.md local · Esc cerrar"),
      onSave: async (content) => {
        // El nombre del frontmatter debe coincidir con el slug del directorio para que OpenCode cargue el override.
        const normalized = applySkillFrontmatterName(content, id, description)
        const res = await props.rpc.saveSkillOverride({ root: props.root, scope, name: id, content: normalized })
        sync()
        ctx.ui.toast.show({ title: L("Skill saved", "Skill guardada"), message: res.path, variant: "success" })
        return L("Saved ✓", "Guardada ✓")
      },
    })
  }

  const duplicateSkill = async (skill: any) => {
    const newName = await ctx.ui.dialog.prompt({
      title: L("Duplicate skill · new name", "Duplicar skill · nuevo nombre"),
      value: `${String(skill.id ?? skill.name ?? "skill")}-custom`,
    })
    if (!newName || !newName.trim()) return
    let initial = buildBuiltinSkillMarkdown(skill)
    const rawPath = String(skill.path ?? "")
    if (isLocalSkillPath(rawPath)) {
      const file = await readAbsolute(props.rpc, rawPath).catch(() => undefined)
      if (file && !file.binary) initial = file.content
    }
    const targetName = newName.trim()
    // Mantiene el frontmatter coherente con el nombre de la copia (name: "<slug>")
    const renamed = applySkillFrontmatterName(initial, targetName, String(skill.description ?? ""))
    let res: { path: string }
    try {
      res = await props.rpc.saveSkillOverride({
        root: props.root,
        scope: "global",
        name: targetName,
        content: renamed,
        mustNotExist: true,
      })
    } catch (error) {
      ctx.ui.toast.show({ title: L("Duplicate skill", "Duplicar skill"), message: errorMessage(error), variant: "warning" })
      return
    }
    sync()
    openEditor(ctx, {
      title: `Skill · ${targetName}`,
      initial: renamed,
      hint: `${res.path} · Ctrl+S ${L("save", "guardar")} · Esc ${L("close", "cerrar")}`,
      onSave: async (content) => {
        await writeAbsolute(props.rpc, res.path, content)
        sync()
        return L("Skill saved ✓", "Skill guardada ✓")
      },
    })
  }

  const removeSkill = async (skill: any) => {
    const rawPath = String(skill.path ?? "")
    if (!isLocalSkillPath(rawPath)) {
      ctx.ui.toast.show({ message: L("Built-in skills cannot be deleted", "Las skills integradas no se pueden borrar"), variant: "info" })
      return
    }
    const ok = await ctx.ui.dialog.confirm({
      title: L("Delete skill", "Eliminar skill"),
      message: L(`Delete local skill "${skill.name}"?\n${rawPath}`, `¿Eliminar la skill local "${skill.name}"?\n${rawPath}`),
      label: { confirm: L("Delete", "Eliminar"), cancel: L("Cancel", "Cancelar") },
    })
    if (!ok) return
    try {
      await props.rpc.removeSkill({ root: props.root, path: rawPath })
      sync()
      ctx.ui.toast.show({ message: L(`Skill "${skill.name}" deleted`, `Skill "${skill.name}" eliminada`), variant: "info" })
    } catch (error) {
      ctx.ui.toast.show({ title: "Skill", message: errorMessage(error), variant: "error" })
    }
  }

  const createSkill = async () => {
    const name = await ctx.ui.dialog.prompt({
      title: L("New skill · name", "Nueva skill · nombre"),
      placeholder: "my-skill",
    })
    if (!name || !name.trim()) return
    const description = await ctx.ui.dialog.prompt({
      title: L("New skill · description", "Nueva skill · descripción"),
      placeholder: L("What it does and when to load it", "Para qué sirve y cuándo usarla"),
    })
    if (description === undefined) return
    const scope = await ctx.ui.dialog.select<"global" | "project">({
      title: L("New skill · scope", "Nueva skill · ámbito"),
      options: [
        { title: L("Global (all sessions)", "Global (todas las sesiones)"), value: "global" },
        ...(props.root ? [{ title: L("Project (this folder)", "Proyecto (solo esta carpeta)"), value: "project" as const, description: props.root }] : []),
      ],
      current: "global",
    })
    if (!scope) return
    try {
      const created = await props.rpc.createSkill({
        root: props.root,
        scope,
        name: name.trim(),
        description: (description ?? "").trim(),
      })
      sync()
      ctx.ui.toast.show({
        title: L("Skill created", "Skill creada"),
        message: created.path,
        variant: "success",
      })
      const file = await readAbsolute(props.rpc, created.path).catch(() => undefined)
      if (file && !file.binary) {
        openEditor(ctx, {
          title: `Skill · ${name.trim()}`,
          initial: file.content,
          onSave: async (content) => {
            await writeAbsolute(props.rpc, created.path, content)
            sync()
            return L("Skill saved ✓", "Skill guardada ✓")
          },
        })
      }
    } catch (error) {
      ctx.ui.toast.show({ title: "Skill", message: errorMessage(error), variant: "error" })
    }
  }

  const actionsFor = (skill: any): MenuEntry[] => {
    const local = isLocalSkillPath(String(skill.path ?? ""))
    return [
      { label: local ? L("✎ Edit SKILL.md", "✎ Editar SKILL.md") : L("✎ Edit as local override…", "✎ Editar copia local…"), run: () => void editSkill(skill) },
      { label: L("⧉ Duplicate as new skill…", "⧉ Duplicar como nueva skill…"), run: () => void duplicateSkill(skill) },
      ...(local ? [{ label: L("✕ Delete skill…", "✕ Eliminar skill…"), danger: true, run: () => void removeSkill(skill) }] : []),
    ]
  }

  createEffect(() => {
    const list = skills()
    props.nav?.setCount(list.length)
    props.nav?.registerActivate((idx) => {
      const target = list[idx]
      if (target) void editSkill(target)
    })
  })

  return (
    <box flexDirection="column" width="100%" gap={1}>
      <box flexDirection="row" gap={1} height={1} flexShrink={0} flexWrap="wrap">
        <ActionButton
          theme={ctx.theme}
          label={L("🌐 Online", "🌐 Online")}
          variant="primary"
          onPress={() => void openOnlineSkillSearch(ctx, props.rpc, props.root, props.query, sync, false, props.hubLimit, props.language)}
        />
        <ActionButton theme={ctx.theme} label={L("+ New", "+ Nueva")} onPress={() => void createSkill()} />
        <ActionButton theme={ctx.theme} label="↻" compact onPress={sync} />
      </box>

      <Show when={props.query.trim().length > 0}>
        <ActionButton
          theme={ctx.theme}
          label={L(`🌐 Search "${props.query.trim()}" online`, `🌐 Buscar "${props.query.trim()}" en internet`)}
          variant="accent"
          onPress={() => void openOnlineSkillSearch(ctx, props.rpc, props.root, props.query, sync, true, props.hubLimit, props.language)}
        />
      </Show>

      <Show when={skills().length === 0}>
        <EmptyState
          theme={ctx.theme}
          message={
            props.query.trim()
              ? L(`No local skills for "${props.query}". Press Enter in search or "🌐 Online".`, `Sin skills locales para "${props.query}". Pulsa Intro en el buscador o "🌐 Online".`)
              : L("No skills loaded. Press 🌐 Online or + New.", "No hay skills cargadas. Pulsa 🌐 Online o + Nueva.")
          }
        />
      </Show>

      <box flexDirection="column" width="100%" gap={1}>
        <For each={skills()}>
          {(skill: any, idx) => {
            const navSel = () => Boolean(props.nav?.active() && props.nav.index() === idx())
            const local = () => isLocalSkillPath(String(skill.path ?? ""))
            return (
              <box
                flexDirection="column"
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={navSel() ? c.bgActive : undefined}
                onMouseDown={(event) => {
                  if (event.button === MouseButton.RIGHT) {
                    event.preventDefault()
                    event.stopPropagation()
                    setMenu({ title: String(skill.name ?? skill.id ?? "Skill"), x: event.x, y: event.y, items: actionsFor(skill) })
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
                  if (isDoubleClick(`skill:${skill.id ?? skill.name}`)) {
                    deferAction(() => void editSkill(skill))
                  }
                }}
              >
                <box flexDirection="row" justifyContent="space-between" height={1} gap={1}>
                  <text fg={c.text} wrapMode="none" truncate flexGrow={1} minWidth={0}>
                    <b>{`${local() ? "◇" : "◈"} ${skill.name ?? skill.id}`}</b>
                  </text>
                  <ActionButton
                    theme={ctx.theme}
                    label="✎"
                    compact
                    variant="ghost"
                    onPress={() => void editSkill(skill)}
                  />
                </box>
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
            {L("✎ / dbl-click: edit SKILL.md · right-click: menu", "✎ / doble clic: editar SKILL.md · clic der.: menú")}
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
