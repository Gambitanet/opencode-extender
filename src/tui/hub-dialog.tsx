import type { Plugin } from "@opencode/plugin/tui"
import type { ExtenderClient, HubItem, HubSearchResult } from "../rpc.js"
import { getActiveLanguagePref, tr, type UiLanguagePref } from "./i18n.js"
import { errorMessage, filterSelectOptions } from "./util.js"

/** Busca Skills en internet (skills.sh, ClawHub, repos oficiales, GitHub y npm) e instala sin npx. */
export async function openOnlineSkillSearch(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  root: string,
  initialQuery = "",
  onInstalled?: () => void,
  directSearch = false,
  limit = 25,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)
  const query =
    directSearch || initialQuery.trim()
      ? initialQuery.trim()
      : await ctx.ui.dialog.prompt({
          title: L("🌐 Search Skills online", "🌐 Buscar Skills en internet"),
          description: L(
            "Sources: skills.sh · ClawHub · Anthropic/OpenAI/Vercel/Superpowers · GitHub · npm",
            "Fuentes: skills.sh · ClawHub · Anthropic/OpenAI/Vercel/Superpowers · GitHub · npm",
          ),
          placeholder: L("e.g. react, git, android, docker, pentest, python…", "Ej. react, git, android, docker, pentest, python…"),
        })
  if (query === undefined) return
  const cleanQuery = query.trim() || "agent"

  ctx.ui.toast.show({
    title: L("Skills online", "Skills online"),
    message: L(`Searching "${cleanQuery}" across 5 sources…`, `Buscando "${cleanQuery}" en 5 fuentes…`),
    variant: "info",
  })

  let result: HubSearchResult
  try {
    result = await rpc.hubSearch({ kind: "skill", query: cleanQuery, limit })
  } catch (error) {
    ctx.ui.toast.show({
      title: L("Search error", "Error de búsqueda"),
      message: errorMessage(error),
      variant: "error",
    })
    return
  }

  if (result.items.length === 0) {
    await ctx.ui.dialog.alert({
      title: L("No Skill results", "Sin resultados de Skills"),
      message:
        result.warnings.join("\n") ||
        L(`No skills found for "${cleanQuery}".`, `No se encontraron skills para "${cleanQuery}".`),
    })
    return
  }

  const byId = new Map(result.items.map((item) => [item.id, item]))
  const srcLabel = result.sources.length ? ` · ${result.sources.join(", ")}` : ""
  const picked = await ctx.ui.dialog.select<string>({
    title: `🌐 Skills (${result.items.length}) · "${cleanQuery}"${srcLabel}`,
    placeholder: L(
      "Filter results… ↑↓ move · Enter install · Ctrl+D details · Esc exit",
      "Filtra resultados… ↑↓ mover · Enter instalar · Ctrl+D detalles · Esc salir",
    ),
    options: result.items.map((item) => ({
      title: `[${item.source}] ${item.title}`,
      value: item.id,
      description: `${item.description}${item.detail ? ` · ${item.detail}` : ""}`,
      category: item.source.toUpperCase(),
    })),
    search: (text, opts) => filterSelectOptions(text, opts),
    actions: [
      {
        bind: "ctrl+d",
        title: L("Details", "Detalles"),
        onTrigger: (id) => {
          const item = byId.get(id)
          if (item) {
            void ctx.ui.dialog.alert({
              title: item.title,
              message: `${item.description}\n\n${L("Source", "Fuente")}: ${item.source}\nRef: ${item.ref}\nWeb: ${item.url}`,
            })
          }
        },
      },
    ],
  })
  if (!picked) return

  const item = byId.get(picked)
  if (!item) return

  const scope = await ctx.ui.dialog.select<"global" | "project">({
    title: L(`Install skill "${item.title}"`, `Instalar skill "${item.title}"`),
    options: [
      {
        title: L("Global (~/.config/opencode/skills)", "Global (~/.config/opencode/skills)"),
        value: "global",
        description: L("Available in all projects", "Disponible en todos los proyectos"),
      },
      ...(root
        ? [
            {
              title: L("This project only (.opencode/skills)", "Solo este proyecto (.opencode/skills)"),
              value: "project" as const,
              description: root,
            },
          ]
        : []),
    ],
    current: "global",
  })
  if (!scope) return

  ctx.ui.toast.show({
    title: L("Installing skill", "Instalando skill"),
    message: L(`Downloading ${item.title}…`, `Descargando ${item.title}…`),
    variant: "info",
  })
  try {
    const installed = await rpc.hubInstallSkill({ item, scope, root })
    if (installed.ok) {
      if (root) {
        ctx.data.location.skill.invalidate({ directory: root })
        await ctx.data.location.skill.sync({ directory: root }).catch(() => undefined)
      }
      onInstalled?.()
      ctx.ui.toast.show({
        title: L("Skill installed ✓", "Skill instalada ✓"),
        message: installed.message,
        variant: "success",
        duration: 5000,
      })
    } else {
      ctx.ui.toast.show({
        title: L("Install failed", "No se pudo instalar"),
        message: installed.message,
        variant: "warning",
        duration: 6000,
      })
    }
  } catch (error) {
    ctx.ui.toast.show({
      title: L("Install skill", "Instalar skill"),
      message: errorMessage(error),
      variant: "error",
    })
  }
}

/** Busca servidores MCP en internet (Registro Oficial MCP, Oficiales, npm, GitHub y Awesome MCP +5k) e instala en 1 clic. */
export async function openOnlineMcpSearch(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  root: string,
  initialQuery = "",
  onInstalled?: () => void,
  directSearch = false,
  limit = 25,
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)
  const query =
    directSearch || initialQuery.trim()
      ? initialQuery.trim()
      : await ctx.ui.dialog.prompt({
          title: L("🌐 Search MCP servers online", "🌐 Buscar servidores MCP en internet"),
          description: L(
            "Sources: Official MCP Registry · Reference MCP · npm · GitHub · Awesome MCP (5,000+)",
            "Fuentes: Registro Oficial MCP · Oficiales · npm · GitHub · Awesome MCP (+5.000)",
          ),
          placeholder: L("e.g. github, postgres, notion, stripe, slack, browser, docker…", "Ej. github, postgres, notion, stripe, slack, browser, docker…"),
        })
  if (query === undefined) return
  const cleanQuery = query.trim()

  ctx.ui.toast.show({
    title: L("MCP online", "MCP online"),
    message: cleanQuery
      ? L(`Searching MCP "${cleanQuery}" across 5 sources…`, `Buscando MCP "${cleanQuery}" en 5 fuentes…`)
      : L("Loading MCP servers from 5 sources…", "Cargando servidores MCP desde 5 fuentes…"),
    variant: "info",
  })

  let result: HubSearchResult
  try {
    result = await rpc.hubSearch({ kind: "mcp", query: cleanQuery, limit })
  } catch (error) {
    ctx.ui.toast.show({
      title: L("MCP search error", "Error de búsqueda MCP"),
      message: errorMessage(error),
      variant: "error",
    })
    return
  }

  if (result.items.length === 0) {
    await ctx.ui.dialog.alert({
      title: L("No MCP results", "Sin resultados MCP"),
      message:
        result.warnings.join("\n") ||
        L(`No MCP servers found for "${cleanQuery}".`, `No se encontraron servidores MCP para "${cleanQuery}".`),
    })
    return
  }

  const byId = new Map(result.items.map((item) => [item.id, item]))
  const srcLabel = result.sources.length ? ` · ${result.sources.join(", ")}` : ""
  const picked = await ctx.ui.dialog.select<string>({
    title: `🌐 MCP (${result.items.length})${cleanQuery ? ` · "${cleanQuery}"` : ""}${srcLabel}`,
    placeholder: L(
      "Filter results… ↑↓ move · Enter install · Ctrl+D details · Esc exit",
      "Filtra resultados… ↑↓ mover · Enter instalar · Ctrl+D detalles · Esc salir",
    ),
    options: result.items.map((item) => ({
      title: `${item.compatible ? "+" : "!"} [${item.source}] ${item.title}`,
      value: item.id,
      description: `${item.description}${item.detail ? ` · ${item.detail}` : ""}`,
      category:
        item.mcpConfig?.type === "remote"
          ? L("REMOTE", "REMOTO")
          : item.mcpConfig?.type === "local"
            ? L("LOCAL", "LOCAL")
            : item.mcpRepo
              ? L("GITHUB / AUTO", "GITHUB / AUTO")
              : L("MANUAL", "MANUAL"),
    })),
    search: (text, opts) => filterSelectOptions(text, opts),
    actions: [
      {
        bind: "ctrl+d",
        title: L("Details", "Detalles"),
        onTrigger: (id) => {
          const item = byId.get(id)
          if (item) {
            void ctx.ui.dialog.alert({
              title: item.title,
              message: `${item.description}\n\n${L("Source", "Fuente")}: ${item.source}\n${L("Type", "Tipo")}: ${item.detail ?? "-"}\nRef: ${item.ref}\nWeb: ${item.url}`,
            })
          }
        },
      },
    ],
  })
  if (!picked) return

  const item = byId.get(picked)
  if (!item) return

  // Si viene de GitHub o Awesome MCP, resolvemos automáticamente server.json / package.json / pyproject.toml
  let resolvedConfig: HubItem["mcpConfig"] = item.mcpConfig
  if (!resolvedConfig && item.mcpRepo) {
    ctx.ui.toast.show({
      title: "MCP",
      message: L(
        `Inspecting ${item.mcpRepo.owner}/${item.mcpRepo.repo}…`,
        `Inspeccionando ${item.mcpRepo.owner}/${item.mcpRepo.repo}…`,
      ),
      variant: "info",
    })
    const resolved = await rpc
      .hubResolveMcp({ item })
      .catch((): { ok: boolean; mcpConfig?: HubItem["mcpConfig"]; message?: string } => ({
        ok: false,
        message: L("Could not inspect the repository", "No se pudo inspeccionar el repositorio"),
      }))
    if (resolved.ok && resolved.mcpConfig) {
      resolvedConfig = resolved.mcpConfig
    } else {
      const manual = await ctx.ui.dialog.confirm({
        title: L("Manual configuration", "Configuración manual"),
        message: L(
          `${resolved.message ?? "No standard npm/pypi package or remote endpoint found."}\n\nEnter the URL or command manually now?`,
          `${resolved.message ?? "No se encontró un paquete npm/pypi o endpoint remoto estándar."}\n\n¿Quieres introducir la URL o comando manualmente ahora?`,
        ),
        label: { confirm: L("Configure manually", "Configurar manual"), cancel: L("Cancel", "Cancelar") },
      })
      if (manual) {
        await openManualMcpDialog(ctx, rpc, root, onInstalled, item.title, lang)
      }
      return
    }
  }

  if (!resolvedConfig) {
    await ctx.ui.dialog.alert({
      title: L("Manual configuration required", "Configuración manual requerida"),
      message: L(
        `${item.title} does not publish a remote URL or standard npm/pypi package.\nCheck the docs at:\n${item.url}`,
        `${item.title} no publica URL remota ni paquete npm/pypi estándar.\nRevisa la documentación en:\n${item.url}`,
      ),
    })
    return
  }

  const scope = await ctx.ui.dialog.select<"global" | "project">({
    title: L(`Install MCP "${item.title}"`, `Instalar MCP "${item.title}"`),
    options: [
      {
        title: L("Global (~/.config/opencode/opencode.json)", "Global (~/.config/opencode/opencode.json)"),
        value: "global",
        description: L("Available in all sessions", "Disponible en todas tus sesiones"),
      },
      ...(root
        ? [
            {
              title: L("This project only (opencode.json)", "Solo este proyecto (opencode.json)"),
              value: "project" as const,
              description: root,
            },
          ]
        : []),
    ],
    current: "global",
  })
  if (!scope) return

  const mcpConfig: Record<string, unknown> =
    resolvedConfig.type === "remote"
      ? { type: "remote", url: resolvedConfig.url }
      : { type: "local", command: resolvedConfig.command }

  try {
    const saved = await rpc.hubInstallMcp({
      name: item.title,
      config: mcpConfig,
      scope,
      root,
    })
    if (!saved.ok) {
      ctx.ui.toast.show({ title: "MCP", message: saved.message, variant: "error" })
      return
    }
    if (root) {
      await ctx.client.experimental.mcp
        .add({ server: saved.name, location: { directory: root }, config: mcpConfig as any })
        .catch(() => undefined)
      ctx.data.location.mcp.server.invalidate({ directory: root })
      await ctx.data.location.mcp.server.sync({ directory: root }).catch(() => undefined)
    }
    onInstalled?.()
    ctx.ui.toast.show({
      title: L("MCP installed ✓", "MCP instalado ✓"),
      message: `${saved.message}${
        resolvedConfig.type === "remote" && resolvedConfig.requiresHeaders?.length
          ? L(
              ` (requires ${resolvedConfig.requiresHeaders.join(", ")})`,
              ` (requiere ${resolvedConfig.requiresHeaders.join(", ")})`,
            )
          : ""
      }`,
      variant: "success",
      duration: 6000,
    })
  } catch (error) {
    ctx.ui.toast.show({
      title: L("Install MCP", "Instalar MCP"),
      message: errorMessage(error),
      variant: "error",
    })
  }
}

/** Permite añadir manualmente un MCP por URL remota o comando local. */
export async function openManualMcpDialog(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  root: string,
  onInstalled?: () => void,
  defaultName = "",
  lang?: UiLanguagePref,
): Promise<void> {
  const L = (en: string, es: string) => tr(lang ?? getActiveLanguagePref(), en, es)
  const name = await ctx.ui.dialog.prompt({
    title: L("New manual MCP · name", "Nuevo MCP manual · nombre"),
    value: defaultName,
    placeholder: "my-mcp-server",
  })
  if (!name || !name.trim()) return

  const kind = await ctx.ui.dialog.select<"remote" | "local">({
    title: L("MCP server type", "Tipo de servidor MCP"),
    options: [
      { title: L("Remote (HTTP / SSE / Streamable HTTP)", "Remoto (HTTP / SSE / Streamable HTTP)"), value: "remote" },
      { title: L("Local (command: bunx / npx / uvx / node)", "Local (comando: bunx / npx / uvx / node)"), value: "local" },
    ],
  })
  if (!kind) return

  let config: Record<string, unknown>
  if (kind === "remote") {
    const url = await ctx.ui.dialog.prompt({
      title: L("MCP server URL", "URL del servidor MCP"),
      placeholder: "https://mcp.example.com/mcp",
    })
    if (!url || !url.trim()) return
    config = { type: "remote", url: url.trim() }
  } else {
    const cmd = await ctx.ui.dialog.prompt({
      title: L("Full command (space-separated)", "Comando completo (separado por espacios)"),
      placeholder: "bunx @modelcontextprotocol/server-filesystem /path",
    })
    if (!cmd || !cmd.trim()) return
    config = { type: "local", command: cmd.trim().split(/\s+/) }
  }

  try {
    const saved = await rpc.hubInstallMcp({ name: name.trim(), config, scope: "global", root })
    if (saved.ok && root) {
      await ctx.client.experimental.mcp
        .add({ server: saved.name, location: { directory: root }, config: config as any })
        .catch(() => undefined)
      ctx.data.location.mcp.server.invalidate({ directory: root })
      await ctx.data.location.mcp.server.sync({ directory: root }).catch(() => undefined)
    }
    onInstalled?.()
    ctx.ui.toast.show({
      title: saved.ok ? L("MCP added ✓", "MCP añadido ✓") : L("MCP error", "Error MCP"),
      message: saved.message,
      variant: saved.ok ? "success" : "error",
    })
  } catch (error) {
    ctx.ui.toast.show({
      title: L("Manual MCP", "MCP manual"),
      message: errorMessage(error),
      variant: "error",
    })
  }
}
