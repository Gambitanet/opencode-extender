import type { Plugin } from "@opencode/plugin/tui"
import type { ExtenderClient, OnlinePromptItem, PromptTemplate } from "../rpc.js"
import { openEditor } from "./editor-dialog.js"
import { currentSessionID, errorMessage, sessionRoot } from "./util.js"

function extractAssistantText(messages: any[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m?.type !== "assistant" && m?.role !== "assistant") continue
    const parts = Array.isArray(m.parts) ? m.parts : Array.isArray(m.content) ? m.content : []
    const texts: string[] = []
    for (const part of parts) {
      if (part && typeof part === "object" && part.type === "text" && typeof part.text === "string") {
        texts.push(part.text)
      }
    }
    if (texts.length > 0) return texts.join("\n").trim()
    if (typeof m.text === "string" && m.text.trim()) return m.text.trim()
    if (typeof m.content === "string" && m.content.trim()) return m.content.trim()
  }
  return ""
}

function parseGeneratedPrompt(raw: string, fallbackIdea: string, fallbackCategory: string): { title: string; category: string; content: string } {
  const trimmed = raw.trim()
  const jsonMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i) ?? [null, trimmed]
  const candidate = (jsonMatch[1] ?? trimmed).trim()
  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>
      const title = typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : fallbackIdea.slice(0, 50)
      const category =
        typeof parsed.category === "string" && parsed.category.trim() ? parsed.category.trim() : fallbackCategory
      const content = typeof parsed.content === "string" && parsed.content.trim() ? parsed.content.trim() : trimmed
      return { title, category, content }
    } catch {
      // caer al texto plano
    }
  }
  return {
    title: fallbackIdea.slice(0, 55),
    category: fallbackCategory,
    content: trimmed || fallbackIdea,
  }
}

/** Genera un nuevo prompt profesional usando el modelo activo de OpenCode en una sesión temporal efímera. */
async function createPromptWithAI(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  currentSid: string | undefined,
): Promise<void> {
  const idea = await ctx.ui.dialog.prompt({
    title: "✨ Crear prompt con IA",
    description: "Describe qué tarea quieres automatizar y la IA redactará una plantilla profesional",
    placeholder: "Ej. Auditar queries SQL en Postgres, detectar N+1 y proponer índices…",
  })
  if (!idea || !idea.trim()) return

  const category = await ctx.ui.dialog.prompt({
    title: "✨ Categoría sugerida (opcional)",
    value: "IA",
    placeholder: "Código, Debug, Seguridad, Git, Datos, DevOps…",
  })
  if (category === undefined) return
  const cleanCategory = category.trim() || "IA"

  ctx.ui.toast.show({
    title: "✨ Generando prompt con IA…",
    message: "Redactando plantilla estructurada con tu modelo activo (puede tardar unos segundos)",
    variant: "info",
    duration: 12000,
  })

  let tempSessionID: string | undefined
  let stopIdle: (() => void) | undefined

  try {
    const dir = sessionRoot(ctx, currentSid)
    const created: any = await ctx.client.session.create(dir ? { location: { directory: dir } } : {})
    tempSessionID = String(created?.id ?? "")
    if (!tempSessionID) throw new Error("No se pudo crear sesión temporal para generar el prompt")

    // Reutilizamos el modelo activo actual si es posible
    const activeModel = ctx.ui.model.current()
    if (activeModel?.providerID && activeModel?.modelID) {
      await ctx.client.session
        .switchModel({ sessionID: tempSessionID, model: { providerID: activeModel.providerID, id: activeModel.modelID } })
        .catch(() => undefined)
    }

    const done = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 45_000)
      stopIdle = ctx.data.on("session.idle", (event: any) => {
        if (String(event?.data?.sessionID ?? "") === tempSessionID) {
          clearTimeout(timer)
          resolve()
        }
      })
    })

    const metaPrompt = [
      "Eres un experto en ingeniería de prompts para asistentes de programación.",
      "NO uses ninguna herramienta ni leas archivos. Responde ÚNICAMENTE con un objeto JSON válido con exactamente 3 claves: title, category, content.",
      "- title: título corto y claro en castellano (máx. 55 caracteres).",
      `- category: una palabra de categoría en castellano (sugerencia: ${cleanCategory}).`,
      "- content: prompt profesional, reutilizable, directo y accionable en castellano (entre 3 y 8 líneas) listo para enviar a un agente de código.",
      "",
      `Necesidad del usuario: ${idea.trim()}`,
    ].join("\n")

    await ctx.client.session.prompt({ sessionID: tempSessionID, text: metaPrompt })
    await done

    await ctx.data.session.message.sync(tempSessionID).catch(() => undefined)
    const msgs = ctx.data.session.message.list(tempSessionID) ?? []
    const rawText = extractAssistantText(msgs)
    if (!rawText) {
      throw new Error("El modelo no devolvió texto a tiempo")
    }

    const generated = parseGeneratedPrompt(rawText, idea.trim(), cleanCategory)
    const saved = await rpc.promptsSave(generated)

    ctx.ui.toast.show({
      title: "✨ Prompt generado y guardado ✓",
      message: saved.prompt.title,
      variant: "success",
      duration: 5000,
    })

    openEditor(ctx, {
      title: `✨ Prompt IA · ${saved.prompt.title}`,
      initial: saved.prompt.content,
      hint: "Revisa o ajusta el prompt generado · Ctrl+S guardar · Esc cerrar",
      onSave: async (content) => {
        if (!content.trim()) return false
        await rpc.promptsSave({
          id: saved.prompt.id,
          title: saved.prompt.title,
          category: saved.prompt.category,
          content: content.trim(),
        })
        return "Prompt IA actualizado ✓"
      },
    })
  } catch (error) {
    ctx.ui.toast.show({ title: "Crear prompt con IA", message: errorMessage(error), variant: "error", duration: 6000 })
  } finally {
    stopIdle?.()
    if (tempSessionID) {
      await ctx.client.session.remove({ sessionID: tempSessionID }).catch(() => undefined)
    }
  }
}

/** Busca plantillas de prompts en internet e importa o envía directamente. */
async function searchOnlinePromptsDialog(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  sid: string | undefined,
): Promise<void> {
  const query = await ctx.ui.dialog.prompt({
    title: "🌐 Buscar prompts en internet",
    description: "Busca en awesome-chatgpt-prompts (catálogo comunitario de prompts Dev y generales)",
    placeholder: "Ej. linux, python, security, sql, architect, reviewer… (vacío = top Dev)",
  })
  if (query === undefined) return

  ctx.ui.toast.show({ title: "Prompts online", message: "Consultando catálogo de prompts…", variant: "info" })
  let res: { items: OnlinePromptItem[]; warnings: string[] }
  try {
    res = await rpc.promptsSearchOnline({ query: query.trim(), limit: 40 })
  } catch (error) {
    ctx.ui.toast.show({ title: "Prompts online", message: errorMessage(error), variant: "error" })
    return
  }

  if (res.items.length === 0) {
    await ctx.ui.dialog.alert({
      title: "Sin resultados",
      message: res.warnings.join("\n") || `No se encontraron prompts online para "${query}".`,
    })
    return
  }

  const byId = new Map(res.items.map((item) => [item.id, item]))
  const picked = await ctx.ui.dialog.select<string>({
    title: `🌐 Prompts online (${res.items.length})`,
    placeholder: "Filtra resultados… ↑↓ mover · Enter importar · Ctrl+D ver texto",
    options: res.items.map((item) => ({
      title: item.title,
      value: item.id,
      description: item.content.replace(/\s+/g, " ").slice(0, 120),
      category: item.category.toUpperCase(),
    })),
    search: (q, opts) => {
      const needle = q.trim().toLowerCase()
      if (!needle) return opts
      return opts.filter(
        (opt) => opt.title.toLowerCase().includes(needle) || (opt.description ?? "").toLowerCase().includes(needle),
      )
    },
    actions: [
      {
        bind: "ctrl+d",
        title: "Ver completo",
        onTrigger: (id) => {
          const item = byId.get(id)
          if (item) {
            void ctx.ui.dialog.alert({ title: item.title, message: item.content })
          }
        },
      },
    ],
  })
  if (!picked) return
  const item = byId.get(picked)
  if (!item) return

  const action = await ctx.ui.dialog.select<"save" | "send" | "both">({
    title: `Prompt: ${item.title}`,
    options: [
      { title: "Guardar en mi biblioteca y editar", value: "save" },
      ...(sid ? [{ title: "Guardar y enviar ahora al chat", value: "both" as const }] : []),
      ...(sid ? [{ title: "Solo enviar al chat", value: "send" as const }] : []),
    ],
  })
  if (!action) return

  if (action === "save" || action === "both") {
    await rpc.promptsSave({ title: item.title, category: item.category, content: item.content })
    ctx.ui.toast.show({ title: "Prompt importado ✓", message: item.title, variant: "success" })
  }
  if ((action === "send" || action === "both") && sid) {
    await ctx.client.session.prompt({ sessionID: sid, text: item.content })
    ctx.ui.toast.show({ title: "Prompt enviado", message: item.title, variant: "success" })
  }
}

/** Popup de Biblioteca de Prompts rápidos: 18 plantillas, búsqueda local y online, creación con IA, edición y teclado completo. */
export async function openPromptsDialog(ctx: Plugin.Context, rpc: ExtenderClient, sessionID?: string): Promise<void> {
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
      placeholder: "Git, Debug, Calidad, Seguridad, Datos, Código…",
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
    placeholder: "Escribe para filtrar… ↑↓ mover · Enter enviar · Ctrl+G crear IA · Ctrl+O online",
    options: [
      {
        title: "✨ Crear nuevo prompt con IA…",
        value: "__ai__",
        description: "Describe lo que necesitas y el modelo activo redacta y guarda la plantilla",
        category: "ACCIONES",
      },
      {
        title: "🌐 Buscar prompts en internet…",
        value: "__online__",
        description: "Explora e importa prompts de awesome-chatgpt-prompts",
        category: "ACCIONES",
      },
      {
        title: "+ Crear prompt manual…",
        value: "__new__",
        description: "Redacta una nueva plantilla reutilizable en el editor",
        category: "ACCIONES",
      },
      {
        title: "↻ Añadir pack completo de 18 plantillas",
        value: "__merge__",
        description: "Incorpora las plantillas integradas que falten sin borrar las tuyas",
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
          opt.value === "__ai__" ||
          opt.value === "__online__" ||
          opt.value === "__new__" ||
          opt.title.toLowerCase().includes(needle) ||
          (opt.description ?? "").toLowerCase().includes(needle) ||
          (opt.category ?? "").toLowerCase().includes(needle),
      )
    },
    actions: [
      {
        bind: "ctrl+g",
        title: "✨ IA",
        selection: "none",
        onTrigger: () => {
          ctx.ui.dialog.clear()
          setTimeout(() => void createPromptWithAI(ctx, rpc, sid), 30)
        },
      },
      {
        bind: "ctrl+o",
        title: "🌐 Online",
        selection: "none",
        onTrigger: () => {
          ctx.ui.dialog.clear()
          setTimeout(() => void searchOnlinePromptsDialog(ctx, rpc, sid), 30)
        },
      },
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
  if (picked === "__ai__") {
    await createPromptWithAI(ctx, rpc, sid)
    return
  }
  if (picked === "__online__") {
    await searchOnlinePromptsDialog(ctx, rpc, sid)
    return
  }
  if (picked === "__new__") {
    await createOrEdit()
    return
  }
  if (picked === "__merge__") {
    const res = await rpc.promptsMergeDefaults()
    ctx.ui.toast.show({
      title: "Prompts",
      message: res.added > 0 ? `Añadidas ${res.added} plantillas nuevas (${res.prompts.length} total)` : "Ya tienes todas las plantillas integradas",
      variant: "success",
    })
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
