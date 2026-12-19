import type { Plugin } from "@opencode/plugin/tui"
import type { ExtenderClient, OnlinePromptItem, PromptTemplate } from "../rpc.js"
import { openEditor } from "./editor-dialog.js"
import { getActiveLanguagePref, t, tr, type UiLanguagePref } from "./i18n.js"
import { currentSessionID, errorMessage, filterSelectOptions, sessionRoot } from "./util.js"

const PINNED_PROMPT_ACTIONS = new Set<unknown>(["__ai__", "__online__", "__new__"])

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
      // fall through to plain text
    }
  }
  return {
    title: fallbackIdea.slice(0, 55),
    category: fallbackCategory,
    content: trimmed || fallbackIdea,
  }
}

/** Generates a reusable English prompt using the active OpenCode model in an ephemeral session. */
async function createPromptWithAI(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  currentSid: string | undefined,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)

  const idea = await ctx.ui.dialog.prompt({
    title: L("✨ Create prompt with AI", "✨ Crear prompt con IA"),
    description: L(
      "Describe what you need and the active model will craft a reusable English prompt",
      "Describe qué necesitas y tu modelo activo redactará una plantilla profesional en inglés",
    ),
    placeholder: L(
      "e.g. Audit PostgreSQL slow queries, detect N+1 issues, and suggest composite indexes…",
      "Ej. Auditar queries SQL en Postgres, detectar N+1 y proponer índices…",
    ),
  })
  if (!idea || !idea.trim()) return

  const category = await ctx.ui.dialog.prompt({
    title: L("✨ Suggested category (optional)", "✨ Categoría sugerida (opcional)"),
    value: "AI",
    placeholder: L("Code, Debug, Security, Git, Data, DevOps…", "Código, Debug, Seguridad, Git, Datos, DevOps…"),
  })
  if (category === undefined) return
  const cleanCategory = category.trim() || "AI"

  ctx.ui.toast.show({
    title: L("✨ Generating English prompt…", "✨ Generando prompt con IA…"),
    message: L("Drafting structured template with your active model…", "Redactando plantilla en inglés con tu modelo activo…"),
    variant: "info",
    duration: 12000,
  })

  let tempSessionID: string | undefined
  let stopIdle: (() => void) | undefined

  try {
    const dir = sessionRoot(ctx, currentSid)
    const created: any = await ctx.client.session.create(dir ? { location: { directory: dir } } : {})
    tempSessionID = String(created?.id ?? "")
    if (!tempSessionID) throw new Error(L("Could not create temporary session", "No se pudo crear sesión temporal"))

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

    // Always generate the prompt itself in crisp English for maximum LLM performance
    const metaPrompt = [
      "You are an expert prompt engineer for AI coding agents.",
      "Do NOT call any tools or read any files. Reply ONLY with a valid JSON object containing exactly 3 string keys: title, category, content.",
      "- title: concise English title (max 55 characters).",
      `- category: one-word English category (suggestion: ${cleanCategory}).`,
      "- content: reusable, direct, high-signal English prompt (3 to 8 lines) ready to send to a coding agent.",
      "",
      `User request: ${idea.trim()}`,
    ].join("\n")

    await ctx.client.session.prompt({ sessionID: tempSessionID, text: metaPrompt })
    await done

    await ctx.data.session.message.sync(tempSessionID).catch(() => undefined)
    const msgs = ctx.data.session.message.list(tempSessionID) ?? []
    const rawText = extractAssistantText(msgs)
    if (!rawText) {
      throw new Error(L("Model did not return text in time", "El modelo no devolvió texto a tiempo"))
    }

    const generated = parseGeneratedPrompt(rawText, idea.trim(), cleanCategory)
    const saved = await rpc.promptsSave(generated)

    ctx.ui.toast.show({
      title: L("✨ AI prompt saved ✓", "✨ Prompt generado y guardado ✓"),
      message: saved.prompt.title,
      variant: "success",
      duration: 5000,
    })

    openEditor(ctx, {
      title: `✨ AI Prompt · ${saved.prompt.title}`,
      initial: saved.prompt.content,
      hint: L("Review or refine generated prompt · Ctrl+S save · Esc close", "Revisa o ajusta el prompt generado · Ctrl+S guardar · Esc cerrar"),
      onSave: async (content) => {
        if (!content.trim()) return false
        await rpc.promptsSave({
          id: saved.prompt.id,
          title: saved.prompt.title,
          category: saved.prompt.category,
          content: content.trim(),
        })
        return L("AI prompt updated ✓", "Prompt IA actualizado ✓")
      },
    })
  } catch (error) {
    ctx.ui.toast.show({
      title: L("Create prompt with AI", "Crear prompt con IA"),
      message: errorMessage(error),
      variant: "error",
      duration: 6000,
    })
  } finally {
    stopIdle?.()
    if (tempSessionID) {
      await ctx.client.session.remove({ sessionID: tempSessionID }).catch(() => undefined)
    }
  }
}

/** Searches online prompt templates and imports or sends them to the active session. */
async function searchOnlinePromptsDialog(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  sid: string | undefined,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)

  const query = await ctx.ui.dialog.prompt({
    title: L("🌐 Search prompts online", "🌐 Buscar prompts en internet"),
    description: L(
      "Searches awesome-chatgpt-prompts (community Dev & general English prompt catalog)",
      "Busca en awesome-chatgpt-prompts (catálogo comunitario de prompts Dev y generales en inglés)",
    ),
    placeholder: L("e.g. linux, python, security, sql, architect, reviewer…", "Ej. linux, python, security, sql, architect, reviewer…"),
  })
  if (query === undefined) return

  ctx.ui.toast.show({
    title: L("Online prompts", "Prompts online"),
    message: L("Fetching prompt catalog…", "Consultando catálogo de prompts…"),
    variant: "info",
  })
  let res: { items: OnlinePromptItem[]; warnings: string[] }
  try {
    res = await rpc.promptsSearchOnline({ query: query.trim(), limit: 40 })
  } catch (error) {
    ctx.ui.toast.show({ title: L("Online prompts", "Prompts online"), message: errorMessage(error), variant: "error" })
    return
  }

  if (res.items.length === 0) {
    await ctx.ui.dialog.alert({
      title: L("No results", "Sin resultados"),
      message: res.warnings.join("\n") || L(`No online prompts found for "${query}".`, `No se encontraron prompts online para "${query}".`),
    })
    return
  }

  const byId = new Map(res.items.map((item) => [item.id, item]))
  const picked = await ctx.ui.dialog.select<string>({
    title: L(`🌐 Online prompts (${res.items.length})`, `🌐 Prompts online (${res.items.length})`),
    placeholder: L("Filter results… ↑↓ move · Enter import · Ctrl+D preview", "Filtra resultados… ↑↓ mover · Enter importar · Ctrl+D ver texto"),
    options: res.items.map((item) => ({
      title: item.title,
      value: item.id,
      description: item.content.replace(/\s+/g, " ").slice(0, 120),
      category: item.category.toUpperCase(),
    })),
    search: (q, opts) => filterSelectOptions(q, opts),
    actions: [
      {
        bind: "ctrl+d",
        title: L("Preview", "Ver completo"),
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
      { title: L("Save to my library", "Guardar en mi biblioteca"), value: "save" },
      ...(sid ? [{ title: L("Save and send to chat now", "Guardar y enviar ahora al chat"), value: "both" as const }] : []),
      ...(sid ? [{ title: L("Send to chat only", "Solo enviar al chat"), value: "send" as const }] : []),
    ],
  })
  if (!action) return

  if (action === "save" || action === "both") {
    await rpc.promptsSave({ title: item.title, category: item.category, content: item.content })
    ctx.ui.toast.show({ title: L("Prompt imported ✓", "Prompt importado ✓"), message: item.title, variant: "success" })
  }
  if ((action === "send" || action === "both") && sid) {
    await ctx.client.session.prompt({ sessionID: sid, text: item.content })
    ctx.ui.toast.show({ title: L("Prompt sent", "Prompt enviado"), message: item.title, variant: "success" })
  }
}

/** Quick Prompts popup: 18 English templates, local & online search, AI generator, and full keyboard nav. */
export async function openPromptsDialog(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  sessionID?: string,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)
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
      title: existing ? L("Edit prompt · title", "Editar prompt · título") : L("New prompt · title", "Nuevo prompt · título"),
      value: existing?.title ?? "",
      placeholder: L("e.g. Review PR / Write tests", "Ej. Revisar PR / Escribir tests"),
    })
    if (!title || !title.trim()) return
    const category = await ctx.ui.dialog.prompt({
      title: L("Prompt category", "Categoría del prompt"),
      value: existing?.category ?? "General",
      placeholder: L("Git, Debug, Quality, Security, Data, Code…", "Git, Debug, Calidad, Seguridad, Datos, Código…"),
    })
    if (category === undefined) return

    openEditor(ctx, {
      title: `Prompt · ${title.trim()}`,
      initial: existing?.content ?? "",
      hint: L("Write prompt template (English recommended) · Ctrl+S save · Esc close", "Escribe la plantilla del prompt · Ctrl+S guardar · Esc cerrar"),
      onSave: async (content) => {
        if (!content.trim()) return false
        await rpc.promptsSave({
          id: existing?.id,
          title: title.trim(),
          category: category.trim() || "General",
          content: content.trim(),
        })
        ctx.ui.toast.show({ message: L(`Saved "${title.trim()}"`, `Prompt "${title.trim()}" guardado`), variant: "success" })
        return L("Saved ✓", "Guardado ✓")
      },
    })
  }

  const byId = new Map(prompts.map((p) => [p.id, p]))
  const picked = await ctx.ui.dialog.select<string>({
    title: L(`⚡ Quick Prompts (${prompts.length})`, `⚡ Prompts rápidos (${prompts.length})`),
    placeholder: L(
      "Type to search… ↑↓ move · Enter send · Ctrl+G AI prompt · Ctrl+O online",
      "Escribe para filtrar… ↑↓ mover · Enter enviar · Ctrl+G crear IA · Ctrl+O online",
    ),
    options: [
      {
        title: L("✨ Create new prompt with AI…", "✨ Crear nuevo prompt con IA…"),
        value: "__ai__",
        description: L(
          "Describe what you need and the active model writes & saves an English prompt",
          "Describe lo que necesitas y el modelo activo redacta y guarda el prompt en inglés",
        ),
        category: L("ACTIONS", "ACCIONES"),
      },
      {
        title: L("🌐 Search prompts online…", "🌐 Buscar prompts en internet…"),
        value: "__online__",
        description: L("Browse and import from awesome-chatgpt-prompts", "Explora e importa prompts de awesome-chatgpt-prompts"),
        category: L("ACTIONS", "ACCIONES"),
      },
      {
        title: L("+ Create manual prompt…", "+ Crear prompt manual…"),
        value: "__new__",
        description: L("Write a custom reusable template in the editor", "Redacta una nueva plantilla reutilizable en el editor"),
        category: L("ACTIONS", "ACCIONES"),
      },
      {
        title: L("↻ Sync built-in English pack (18 templates)", "↻ Actualizar pack integrado en inglés (18 plantillas)"),
        value: "__merge__",
        description: L("Adds or refreshes all 18 English templates without deleting custom ones", "Añade o actualiza las 18 plantillas en inglés sin borrar las tuyas"),
        category: L("ACTIONS", "ACCIONES"),
      },
      ...prompts.map((p) => ({
        title: p.title,
        value: p.id,
        description: p.content.replace(/\s+/g, " ").slice(0, 120),
        category: p.category.toUpperCase(),
      })),
    ],
    search: (q, options) => filterSelectOptions(q, options, PINNED_PROMPT_ACTIONS),
    actions: [
      {
        bind: "ctrl+g",
        title: L("✨ AI", "✨ IA"),
        selection: "none",
        onTrigger: () => {
          ctx.ui.dialog.clear()
          setTimeout(() => void createPromptWithAI(ctx, rpc, sid, lang), 30)
        },
      },
      {
        bind: "ctrl+o",
        title: L("🌐 Online", "🌐 Online"),
        selection: "none",
        onTrigger: () => {
          ctx.ui.dialog.clear()
          setTimeout(() => void searchOnlinePromptsDialog(ctx, rpc, sid, lang), 30)
        },
      },
      {
        bind: "ctrl+e",
        title: L("Edit", "Editar"),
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
        title: L("Delete", "Eliminar"),
        side: "right",
        onTrigger: (id) => {
          const item = byId.get(id)
          if (!item) return
          void (async () => {
            const ok = await ctx.ui.dialog.confirm({
              title: L("Delete prompt", "Eliminar prompt"),
              message: L(`Delete template "${item.title}"?`, `¿Eliminar la plantilla "${item.title}"?`),
              label: { confirm: L("Delete", "Eliminar"), cancel: L("Cancel", "Cancelar") },
            })
            if (!ok) return
            await rpc.promptsRemove({ id: item.id })
            ctx.ui.toast.show({ message: L(`Deleted "${item.title}"`, `Prompt "${item.title}" eliminado`), variant: "info" })
          })()
        },
      },
    ],
  })

  if (!picked) return
  if (picked === "__ai__") {
    await createPromptWithAI(ctx, rpc, sid, lang)
    return
  }
  if (picked === "__online__") {
    await searchOnlinePromptsDialog(ctx, rpc, sid, lang)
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
      message: L(`Synced ${res.added} built-in English templates (${res.prompts.length} total)`, `Actualizadas ${res.added} plantillas en inglés (${res.prompts.length} total)`),
      variant: "success",
    })
    return
  }

  const chosen = byId.get(picked)
  if (!chosen) return
  if (!sid) {
    ctx.ui.toast.show({ message: L("Open a session to send a prompt", "Abre una sesión para enviar un prompt"), variant: "warning" })
    return
  }
  try {
    await ctx.client.session.prompt({ sessionID: sid, text: chosen.content })
    ctx.ui.toast.show({ title: L("Prompt sent", "Prompt enviado"), message: chosen.title, variant: "success" })
  } catch (error) {
    ctx.ui.toast.show({ title: "Prompts", message: errorMessage(error), variant: "error" })
  }
}
