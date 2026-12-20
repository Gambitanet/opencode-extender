import type { Plugin } from "@opencode/plugin/tui"
import { tr, type UiLanguagePref } from "./i18n.js"
import { errorMessage, filterSelectOptions, openSession } from "./util.js"

/** Devuelve el ancho actual del terminal en columnas con fallback seguro. */
export function getTerminalColumns(ctx: Plugin.Context): number {
  const rendererWidth = (ctx.renderer as any)?.width
  if (typeof rendererWidth === "number" && rendererWidth > 0) return rendererWidth
  return process.stdout.columns || 140
}

export function hasKeymapCommand(ctx: Plugin.Context, id: string): boolean {
  return ctx.keymap.commands().some((command) => command.id === id)
}

export function openNativeSettings(ctx: Plugin.Context, lang?: UiLanguagePref): void {
  if (hasKeymapCommand(ctx, "opencode.settings")) {
    ctx.keymap.dispatch("opencode.settings")
    return
  }
  ctx.ui.toast.show({
    message: tr(lang, "Press Ctrl+P and choose Open settings", "Ajustes: pulsa Ctrl+P y elige Open settings"),
    variant: "info",
  })
}

/** Abre el panel nativo de MCP (`/mcps`) si el binario expone el comando `mcp.list`. */
export function openNativeMcpPanel(ctx: Plugin.Context): boolean {
  if (!hasKeymapCommand(ctx, "mcp.list")) return false
  ctx.keymap.dispatch("mcp.list")
  return true
}

export async function openModelPicker(
  ctx: Plugin.Context,
  sessionID: string,
  root: string,
  lang?: UiLanguagePref,
): Promise<void> {
  if (hasKeymapCommand(ctx, "model.list")) {
    ctx.keymap.dispatch("model.list")
    return
  }
  const L = (en: string, es: string) => tr(lang, en, es)
  try {
    const location = { directory: root }
    await ctx.data.location.model.sync(location)
    const models = (ctx.data.location.model.list(location) ?? []).filter((model: any) => model.enabled !== false)
    const picked = await ctx.ui.dialog.select<{ id: string; providerID: string }>({
      title: L("Models", "Modelos"),
      options: models.map((model: any) => ({
        title: `${model.providerID}/${model.modelID}`,
        value: { id: model.modelID, providerID: model.providerID },
        description: model.name,
        category: model.providerID,
      })),
      search: (text, options) => filterSelectOptions(text, options),
    })
    if (!picked) return
    await ctx.client.session.switchModel({ sessionID, model: picked })
    ctx.ui.toast.show({ message: L("Model switched", "Modelo cambiado"), variant: "success" })
  } catch (error) {
    ctx.ui.toast.show({ title: L("Models", "Modelos"), message: errorMessage(error), variant: "error" })
  }
}

export async function createNewSession(ctx: Plugin.Context, directory: string, lang?: UiLanguagePref): Promise<void> {
  try {
    const created: any = await ctx.client.session.create(directory ? { location: { directory } } : {})
    if (created?.id) openSession(ctx, String(created.id))
  } catch (error) {
    ctx.ui.toast.show({
      title: tr(lang, "New session", "Nueva sesión"),
      message: errorMessage(error),
      variant: "error",
    })
  }
}

export function refreshLocationSkills(ctx: Plugin.Context, root: string): void {
  if (!root) return
  ctx.data.location.skill.invalidate({ directory: root })
  void ctx.data.location.skill.sync({ directory: root }).catch(() => undefined)
}

export function refreshLocationMcp(ctx: Plugin.Context, root: string): void {
  if (!root) return
  ctx.data.location.mcp.server.invalidate({ directory: root })
  void ctx.data.location.mcp.server.sync({ directory: root }).catch(() => undefined)
}
