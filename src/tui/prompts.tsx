import type { Plugin } from "@opencode/plugin/tui"
import type { PromptTemplate, TuiPlusClient } from "../rpc.js"
import { openEditor } from "./editor-dialog.js"
import { currentSessionID, errorMessage } from "./util.js"

/** Popup de Biblioteca de Prompts rápidos: buscar, enviar al chat, crear, editar y borrar. */
export async function openPromptsDialog(ctx: Plugin.Context, rpc: TuiPlusClient, sessionID?: string): Promise<void> {
  const sid = sessionID ?? currentSessionID(ctx)
  let prompts: PromptTemplate[] = []
  try {
    const res = await rpc.promptsList()
    prompts = res.prompts
  } catch (error) {
    ctx.ui.toast.show({ title: "Prompts", message: errorMessage(error), variant: "error" })
    return
  }

  const createOrEdit = async (existing?: PromptTemplate) => {
    const title = await ctx.ui.dialog.prompt({
      title: existing ? "Editar prompt · título" : "Nuevo prompt · título",
      value: existing?.title ?? "",
      placeholder: "Ej. Revisar PR / Escribir tests",
    })
    if (!title || !title.trim()) return
    const category = await ctx.ui.dialog.prompt({
      title: "Categoría del prompt",
      value: existing?.category ?? "General",
      placeholder: "Git, Debug, Calidad, Código…",
    })
    if (category === undefined) return

    openEditor(ctx, {
      title: `Prompt · ${title.trim()}`,
      initial: existing?.content ?? "",
      hint: "Escribe la plantilla del prompt · Ctrl+S guardar · Esc cerrar",
      onSave: async (content) => {
        if (!content.trim()) return false
        await rpc.promptsSave({
          id: existing?.id,
          title: title.trim(),
          category: category.trim() || "General",
          content: content.trim(),
        })
        ctx.ui.toast.show({ message: `Prompt "${title.trim()}" guardado`, variant: "success" })
        return "Guardado ✓"
      },
    })
  }

  const byId = new Map(prompts.map((p) => [p.id, p]))
  const picked = await ctx.ui.dialog.select<string>({
    title: `⚡ Prompts rápidos (${prompts.length})`,
    placeholder: "Buscar plantilla… (Enter envía al chat)",
    options: [
      {
        title: "＋ Crear nuevo prompt…",
        value: "__new__",
        description: "Guarda una nueva plantilla reutilizable",
        category: "ACCIONES",
      },
      ...prompts.map((p) => ({
        title: p.title,
        value: p.id,
        description: p.content.replace(/\s+/g, " ").slice(0, 120),
        category: p.category.toUpperCase(),
      })),
    ],
    search: (q, options) => {
      const needle = q.trim().toLowerCase()
      if (!needle) return options
      return options.filter(
        (opt) =>
          opt.value === "__new__" ||
          opt.title.toLowerCase().includes(needle) ||
          (opt.description ?? "").toLowerCase().includes(needle) ||
          (opt.category ?? "").toLowerCase().includes(needle),
      )
    },
    actions: [
      {
        bind: "ctrl+e",
        title: "Editar",
        onTrigger: (id) => {
          const item = byId.get(id)
          if (item) {
            ctx.ui.dialog.clear()
            setTimeout(() => void createOrEdit(item), 30)
          }
        },
      },
      {
        bind: "ctrl+d",
        title: "Eliminar",
        side: "right",
        onTrigger: (id) => {
          const item = byId.get(id)
          if (!item) return
          void (async () => {
            const ok = await ctx.ui.dialog.confirm({
              title: "Eliminar prompt",
              message: `¿Eliminar la plantilla "${item.title}"?`,
              label: { confirm: "Eliminar", cancel: "Cancelar" },
            })
            if (!ok) return
            await rpc.promptsRemove({ id: item.id })
            ctx.ui.toast.show({ message: `Prompt "${item.title}" eliminado`, variant: "info" })
          })()
        },
      },
    ],
  })

  if (!picked) return
  if (picked === "__new__") {
    await createOrEdit()
    return
  }

  const chosen = byId.get(picked)
  if (!chosen) return
  if (!sid) {
    ctx.ui.toast.show({ message: "Abre una sesión para enviar un prompt", variant: "warning" })
    return
  }
  try {
    await ctx.client.session.prompt({ sessionID: sid, text: chosen.content })
    ctx.ui.toast.show({ title: "Prompt enviado", message: chosen.title, variant: "success" })
  } catch (error) {
    ctx.ui.toast.show({ title: "Prompts", message: errorMessage(error), variant: "error" })
  }
}
