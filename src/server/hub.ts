import { constants } from "node:fs"
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type { HubItem } from "../rpc.js"
import { configDir, expandHome, jsonSafe, slugify } from "./fs.js"

const USER_AGENT = "opencode-tui-plus/1.0"

function clean(text: string, max = 200): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max)
}

async function fetchJson<T>(url: string, timeoutMs = 12000): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: "application/json",
      "user-agent": USER_AGENT,
    },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as T
}

async function fetchText(url: string, timeoutMs = 12000): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": USER_AGENT },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.text()
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Detecta el mejor runner disponible en el PC (bunx, npx o rutas comunes) para MCP locales. */
async function detectRunner(kind: "npm" | "pypi"): Promise<string[]> {
  const pathDirs = (process.env.PATH ?? "").split(":").filter(Boolean)
  const home = homedir()
  const extraDirs = [
    join(home, ".bun", "bin"),
    join(home, ".local", "bin"),
    "/home/gambita/.bun/bin",
    "/usr/local/bin",
    "/usr/bin",
  ]
  const dirs = [...new Set([...pathDirs, ...extraDirs])]
  const names = kind === "pypi" ? ["uvx"] : ["npx", "bunx"]

  for (const name of names) {
    for (const dir of dirs) {
      const candidate = join(dir, name)
      if (await isExecutable(candidate)) {
        const useAbs = !pathDirs.includes(dir)
        const bin = useAbs ? candidate : name
        return name === "npx" ? [bin, "-y"] : [bin]
      }
    }
  }
  return kind === "pypi" ? ["uvx"] : ["npx", "-y"]
}

async function searchSkillsSh(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() || "agent"
  const data = await fetchJson<{
    skills?: Array<{ id?: string; source: string; skillId: string; name: string; installs?: number }>
  }>(`https://skills.sh/api/search?q=${encodeURIComponent(q)}`)

  return (data.skills ?? []).slice(0, limit).map((skill, idx) => {
    const [owner = "", repo = ""] = String(skill.source ?? "").split("/")
    const installs = Number(skill.installs ?? 0)
    return {
      id: `skillssh:${skill.source}:${skill.skillId}:${idx}`,
      source: "skillssh" as const,
      kind: "skill" as const,
      title: skill.name || skill.skillId,
      description: `Skill de ${skill.source}${installs > 0 ? ` · ${installs.toLocaleString("es-ES")} instalaciones` : ""}`,
      url: `https://skills.sh/${skill.source}/${skill.skillId}`,
      ref: `${skill.source}/${skill.skillId}`,
      detail: `${skill.source} · ${skill.skillId}`,
      installs,
      compatible: Boolean(owner && repo && skill.skillId),
      skillMeta: owner && repo ? { owner, repo, skillId: skill.skillId } : undefined,
    }
  })
}

async function searchGitHubSkills(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() ? `${query.trim()} opencode skill` : "opencode agent skill"
  const data = await fetchJson<{
    items?: Array<{
      full_name: string
      name: string
      description?: string
      html_url: string
      stargazers_count?: number
    }>
  }>(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${Math.min(limit, 10)}&sort=stars`)

  return (data.items ?? []).map((repo, idx) => {
    const [owner = "", repoName = ""] = repo.full_name.split("/")
    return {
      id: `github-skill:${repo.full_name}:${idx}`,
      source: "github" as const,
      kind: "skill" as const,
      title: repo.name,
      description: clean(repo.description || "Repositorio de skills en GitHub"),
      url: repo.html_url,
      ref: repo.full_name,
      detail: `GitHub · ★ ${repo.stargazers_count ?? 0}`,
      installs: repo.stargazers_count ?? 0,
      compatible: Boolean(owner && repoName),
      skillMeta: { owner, repo: repoName, skillId: repo.name },
    }
  })
}

async function searchMcpRegistry(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim()
  const url = q
    ? `https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(q)}&limit=${limit}`
    : `https://registry.modelcontextprotocol.io/v0/servers?limit=${limit}`
  const data = await fetchJson<{
    servers?: Array<{
      server: {
        name: string
        description?: string
        websiteUrl?: string
        repository?: { url?: string }
        remotes?: Array<{ type?: string; url?: string; headers?: Array<{ name: string; isRequired?: boolean }> }>
        packages?: Array<{ name?: string; identifier?: string; registryType?: string }>
      }
    }>
  }>(url)

  const npmRunner = await detectRunner("npm")
  const pypiRunner = await detectRunner("pypi")
  const seen = new Set<string>()
  const out: HubItem[] = []

  for (let idx = 0; idx < (data.servers ?? []).length; idx++) {
    const server = data.servers![idx]?.server
    if (!server?.name) continue
    if (seen.has(server.name)) continue
    seen.add(server.name)

    const remote = (server.remotes ?? []).find(
      (entry) => entry.url && (entry.type === "streamable-http" || entry.type === "sse" || entry.type === "http"),
    )
    const requiredHeaders = (remote?.headers ?? []).filter((h) => h.isRequired).map((h) => h.name)
    const pkg = (server.packages ?? []).find((p) => p.identifier || p.name)
    const pkgName = pkg?.identifier ?? pkg?.name ?? ""
    const pkgType = (pkg?.registryType ?? "npm").toLowerCase()

    let mcpConfig: HubItem["mcpConfig"]
    let detail = ""
    let compatible = false
    if (remote?.url) {
      mcpConfig = {
        type: "remote",
        url: remote.url,
        ...(requiredHeaders.length ? { requiresHeaders: requiredHeaders } : {}),
      }
      detail = `remoto (${remote.type ?? "http"})${requiredHeaders.length ? ` · requiere ${requiredHeaders.join(", ")}` : ""}`
      compatible = true
    } else if (pkgName && (pkgType === "npm" || pkgType === "pypi")) {
      const runner = pkgType === "pypi" ? pypiRunner : npmRunner
      mcpConfig = { type: "local", command: [...runner, pkgName] }
      detail = `local (${pkgType}): ${pkgName}`
      compatible = true
    } else {
      detail = "revisar configuración manual"
    }

    out.push({
      id: `mcpregistry:${server.name}:${idx}`,
      source: "mcpregistry",
      kind: "mcp",
      title: server.name.split("/").pop() ?? server.name,
      description: clean(server.description || "Servidor MCP oficial"),
      url: server.repository?.url ?? server.websiteUrl ?? "https://registry.modelcontextprotocol.io/",
      ref: remote?.url ?? pkgName ?? server.name,
      detail,
      compatible,
      mcpConfig,
    })
  }
  return out
}

async function searchNpmMcp(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() ? `mcp-server ${query.trim()}` : "mcp-server"
  const data = await fetchJson<{
    objects?: Array<{
      downloads?: { monthly?: number }
      package: {
        name: string
        version: string
        description?: string
        links?: { npm?: string; repository?: string }
      }
    }>
  }>(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=${Math.min(limit, 12)}`)

  const runner = await detectRunner("npm")
  return (data.objects ?? [])
    .filter((entry) => /mcp/i.test(`${entry.package.name} ${entry.package.description ?? ""}`))
    .map((entry, idx) => {
      const p = entry.package
      return {
        id: `npm-mcp:${p.name}:${idx}`,
        source: "npm" as const,
        kind: "mcp" as const,
        title: p.name,
        description: clean(p.description || "Servidor MCP en npm"),
        url: p.links?.repository ?? p.links?.npm ?? `https://www.npmjs.com/package/${p.name}`,
        ref: p.name,
        detail: `local npm v${p.version}`,
        installs: entry.downloads?.monthly ?? 0,
        compatible: true,
        mcpConfig: { type: "local" as const, command: [...runner, p.name] },
      }
    })
}

export async function hubSearch(
  kind: "skill" | "mcp",
  query: string,
  limit = 15,
): Promise<{ items: HubItem[]; warnings: string[] }> {
  const clamped = Math.min(Math.max(limit || 15, 1), 30)
  const jobs =
    kind === "skill"
      ? [
          { name: "skills.sh", run: () => searchSkillsSh(query, clamped) },
          { name: "github", run: () => searchGitHubSkills(query, Math.min(clamped, 8)) },
        ]
      : [
          { name: "mcp-registry", run: () => searchMcpRegistry(query, clamped) },
          { name: "npm", run: () => searchNpmMcp(query, Math.min(clamped, 10)) },
        ]

  const settled = await Promise.allSettled(jobs.map((job) => job.run()))
  const items: HubItem[] = []
  const warnings: string[] = []
  const dedupe = new Set<string>()

  settled.forEach((result, idx) => {
    if (result.status === "fulfilled") {
      for (const item of result.value) {
        const key = `${item.kind}:${item.title.toLowerCase()}:${item.ref.toLowerCase()}`
        if (dedupe.has(key)) continue
        dedupe.add(key)
        items.push(item)
      }
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
      warnings.push(`${jobs[idx].name}: ${reason}`)
    }
  })

  return jsonSafe({ items: items.slice(0, clamped * 2), warnings })
}

interface GitHubContentItem {
  type: "file" | "dir"
  name: string
  path: string
  download_url?: string | null
  size?: number
}

async function listGitHubDir(owner: string, repo: string, path: string): Promise<GitHubContentItem[] | null> {
  const cleanPath = path.replace(/^\/+|\/+$/g, "")
  const url = cleanPath
    ? `https://api.github.com/repos/${owner}/${repo}/contents/${cleanPath.split("/").map(encodeURIComponent).join("/")}`
    : `https://api.github.com/repos/${owner}/${repo}/contents`
  try {
    const data = await fetchJson<GitHubContentItem | GitHubContentItem[]>(url, 12000)
    return Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

async function findSkillFolderInRepo(owner: string, repo: string, skillId: string): Promise<string | null> {
  const candidates = [
    `skills/${skillId}`,
    skillId,
    `.claude/skills/${skillId}`,
    `.opencode/skills/${skillId}`,
    `.agents/skills/${skillId}`,
    `plugins/${skillId}`,
    "",
  ]
  for (const candidate of candidates) {
    const entries = await listGitHubDir(owner, repo, candidate)
    if (entries?.some((entry) => entry.type === "file" && entry.name.toLowerCase() === "skill.md")) {
      return candidate
    }
  }
  // Fallback: consultar el árbol git recursivo
  try {
    const tree = await fetchJson<{ tree?: Array<{ path: string; type: string }> }>(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`,
      12000,
    )
    const files = (tree.tree ?? []).filter((node) => node.type === "blob" && /(^|\/)SKILL\.md$/i.test(node.path))
    const lower = skillId.toLowerCase()
    const exact = files.find((node) => node.path.toLowerCase().includes(`/${lower}/skill.md`) || node.path.toLowerCase() === `${lower}/skill.md`)
    const picked = exact ?? files[0]
    if (picked) {
      const idx = picked.path.lastIndexOf("/")
      return idx < 0 ? "" : picked.path.slice(0, idx)
    }
  } catch {
    // sin árbol disponible
  }
  return null
}

async function downloadGitHubDirRecursive(
  owner: string,
  repo: string,
  remoteDir: string,
  localDir: string,
  budget: { files: number; bytes: number },
): Promise<void> {
  const entries = await listGitHubDir(owner, repo, remoteDir)
  if (!entries) return
  await mkdir(localDir, { recursive: true })
  for (const entry of entries) {
    if (budget.files <= 0 || budget.bytes <= 0) break
    if (entry.type === "dir") {
      if (entry.name === ".git" || entry.name === "node_modules") continue
      await downloadGitHubDirRecursive(owner, repo, entry.path, join(localDir, entry.name), budget)
    } else if (entry.type === "file" && entry.download_url) {
      if ((entry.size ?? 0) > 512_000) continue
      const content = await fetchText(entry.download_url, 15000)
      budget.files -= 1
      budget.bytes -= Buffer.byteLength(content, "utf8")
      await writeFile(join(localDir, entry.name), content, "utf8")
    }
  }
}

/** Instala una skill descargando directamente desde GitHub (sin depender de npx ni git). */
export async function hubInstallSkill(input: {
  item: HubItem
  scope: "global" | "project"
  root: string
}): Promise<{ ok: boolean; path?: string; message: string }> {
  const meta = input.item.skillMeta
  if (!meta?.owner || !meta?.repo) {
    return { ok: false, message: `No se pudo identificar el repositorio de ${input.item.title}. Web: ${input.item.url}` }
  }
  const slug = slugify(meta.skillId || input.item.title) || "skill"
  const base =
    input.scope === "project" && input.root
      ? join(resolve(expandHome(input.root)), ".opencode", "skills")
      : join(configDir(), "skills")
  const targetDir = join(base, slug)

  try {
    const folder = await findSkillFolderInRepo(meta.owner, meta.repo, meta.skillId)
    if (folder === null) {
      return {
        ok: false,
        message: `No se encontró SKILL.md en ${meta.owner}/${meta.repo}. Revisa ${input.item.url}`,
      }
    }
    const budget = { files: 30, bytes: 2_000_000 }
    await downloadGitHubDirRecursive(meta.owner, meta.repo, folder, targetDir, budget)
    return jsonSafe({
      ok: true,
      path: join(targetDir, "SKILL.md"),
      message: `Skill "${slug}" instalada en ${targetDir}`,
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Error instalando skill: ${msg}` }
  }
}

function stripJsonComments(raw: string): string {
  return raw.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) => (match.startsWith('"') ? match : ""))
}

async function editOpencodeConfig(
  scope: "global" | "project",
  root: string,
  mutate: (config: Record<string, any>) => string,
): Promise<{ path: string; message: string }> {
  const configPath =
    scope === "project" && root ? join(resolve(expandHome(root)), "opencode.json") : join(configDir(), "opencode.json")
  let raw = ""
  let existed = false
  try {
    raw = await readFile(configPath, "utf8")
    existed = true
  } catch {
    raw = JSON.stringify({ $schema: "https://opencode.ai/config.json" }, null, 2)
  }

  let parsed: Record<string, any>
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = JSON.parse(stripJsonComments(raw))
  }

  const message = mutate(parsed)
  await mkdir(dirname(configPath), { recursive: true })
  if (existed) {
    await copyFile(configPath, `${configPath}.bak-tuiplus`).catch(() => undefined)
  }
  await writeFile(configPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8")
  return { path: configPath, message }
}

/** Guarda un servidor MCP en opencode.json (global o proyecto). */
export async function hubInstallMcp(input: {
  name: string
  config: Record<string, unknown>
  scope: "global" | "project"
  root: string
}): Promise<{ ok: boolean; name: string; message: string }> {
  const baseName = slugify(input.name) || "mcp-server"
  let finalName = baseName
  try {
    const result = await editOpencodeConfig(input.scope, input.root, (cfg) => {
      cfg.mcp ??= {}
      cfg.mcp.servers ??= {}
      let candidate = baseName
      let idx = 2
      while (cfg.mcp.servers[candidate]) candidate = `${baseName}-${idx++}`
      finalName = candidate
      cfg.mcp.servers[candidate] = jsonSafe(input.config)
      return `MCP "${candidate}" guardado en configuración (${input.scope}).`
    })
    return jsonSafe({ ok: true, name: finalName, message: result.message })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { ok: false, name: finalName, message: `Error guardando MCP: ${msg}` }
  }
}

export async function hubRemoveMcp(input: {
  name: string
  scope: "global" | "project"
  root: string
}): Promise<{ ok: boolean; message: string }> {
  const target = input.name.trim()
  if (!target) return { ok: false, message: "Nombre de MCP vacío" }
  try {
    let removed = false
    await editOpencodeConfig(input.scope, input.root, (cfg) => {
      if (cfg.mcp?.servers && Object.prototype.hasOwnProperty.call(cfg.mcp.servers, target)) {
        delete cfg.mcp.servers[target]
        removed = true
        return `MCP "${target}" eliminado.`
      }
      return `MCP "${target}" no estaba en este archivo.`
    })
    return { ok: removed, message: removed ? `MCP "${target}" eliminado de opencode.json` : `MCP "${target}" no encontrado en ${input.scope}` }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Error eliminando MCP: ${msg}` }
  }
}
