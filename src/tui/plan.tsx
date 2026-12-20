import type { Plugin } from "@opencode/plugin/tui"
import type { TuiPlusClient } from "../rpc.js"
import { openEditor } from "./editor-dialog.js"
import { t } from "./i18n.js"
import { shortText } from "./util.js"

/** Busca el último texto generado por el agente `plan` en los mensajes de la sesión. */
async function planFromMessages(ctx: Plugin.Context, sessionID: string): Promise<string> {
  try {
    await ctx.data.session.message.sync(sessionID)
  } catch {
    return ""
  }
  const messages = ctx.data.session.message.list(sessionID) ?? []
  for (let i = messages.length - 1; i >= 0; i--) {
    const entry = messages[i] as any
    if (entry.type !== "assistant" || entry.agent !== "plan") continue
    const content = Array.isArray(entry.content) ? entry.content : []
    const text = content
      .filter((part: any) => part?.type === "text" && typeof part.text === "string")
      .map((part: any) => part.text)
      .join("\n\n")
      .trim()
    if (text) return text
  }
  return ""
}

function showEditor(
  ctx: Plugin.Context,
  rpc: TuiPlusClient,
  options: {
    root: string
    scope: "session" | "project"
    sessionID?: string
    title: string
    initial: string
    exists: boolean
  },
): void {
  openEditor(ctx, {
    title: `Plan · ${options.title}`,
    initial: options.initial,
    hint: options.exists
      ? t("Ctrl+S save · Esc close", "Ctrl+S guardar · Esc cerrar")
      : t(
          "No saved plan: write or edit and press Ctrl+S",
          "Sin plan guardado: escribe o edita y pulsa Ctrl+S",
        ),
    onSave: async (value) => {
      await rpc.savePlan({
        root: options.root,
        sessionID: options.sessionID ?? "",
        content: value,
        scope: options.scope,
      })
      return t("Plan saved ✓", "Plan guardado ✓")
    },
  })
}

export async function openPlanPopup(
  ctx: Plugin.Context,
  rpc: TuiPlusClient,
  sessionID: string,
  root: string,
): Promise<void> {
  const title = shortText(ctx.data.session.get(sessionID)?.title, t("Session", "Sesión"))
  let content = ""
  let exists = false
  try {
    const plan = await rpc.getPlan({ root, sessionID, scope: "session" })
    content = plan.content
    exists = plan.exists
  } catch {
    // fallback a mensajes
  }
  if (!exists) {
    const derived = await planFromMessages(ctx, sessionID)
    if (derived) content = derived
  }
  showEditor(ctx, rpc, {
    root,
    scope: "session",
    sessionID,
    title,
    initial: content,
    exists,
  })
}

export async function openProjectPlanPopup(
  ctx: Plugin.Context,
  rpc: TuiPlusClient,
  root: string,
  projectName?: string,
): Promise<void> {
  if (!root) {
    ctx.ui.toast.show({
      title: t("Project plan", "Plan del proyecto"),
      message: t("This project has no folder associated", "Este proyecto no tiene carpeta asociada"),
      variant: "warning",
    })
    return
  }
  const title = shortText(projectName, t("Project", "Proyecto"))
  let content = ""
  let exists = false
  try {
    const plan = await rpc.getPlan({ root, scope: "project" })
    content = plan.content
    exists = plan.exists
  } catch {
    // sin plan guardado
  }
  showEditor(ctx, rpc, {
    root,
    scope: "project",
    title: `${t("Project", "Proyecto")} · ${title}`,
    initial: content,
    exists,
  })
}
