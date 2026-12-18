import { constants } from "node:fs"
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type { HubItem, HubSearchResult } from "../rpc.js"
import { configDir, expandHome, jsonSafe, slugify } from "./fs.js"

const USER_AGENT = "opencode-extender/1.0"
const CACHE_TTL_MS = 15 * 60_000

function clean(text: string, max = 200): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max)
}

function stripMarkdown(text: string): string {
  return clean(
    text
      .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~]/g, "")
      .replace(/^[\s\-–—:|]+/, ""),
  )
}

async function fetchJson<T>(url: string, timeoutMs = 10000): Promise<T> {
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

/** Detecta el mejor runner disponible en el equipo (npx, bunx, uvx o rutas comunes) para MCP locales. */
async function detectRunner(kind: "npm" | "pypi"): Promise<string[]> {
  const pathDirs = (process.env.PATH ?? "").split(":").filter(Boolean)
  const home = homedir()
  const extraDirs = [
    join(home, ".bun", "bin"),
    join(home, ".local", "bin"),
    join(home, ".cargo", "bin"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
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

function parseGitHubRepoUrl(url?: string): { owner: string; repo: string } | undefined {
  if (!url) return undefined
  const m = url.match(/github\.com[/:]([^/\s#?]+)\/([^/\s#?.]+?)(?:\.git)?(?:[/?#]|$)/i)
  if (!m) return undefined
  return { owner: m[1], repo: m[2] }
}

function matchScore(haystack: string, tokens: string[]): number {
  if (tokens.length === 0) return 1
  const lower = haystack.toLowerCase()
  let score = 0
  for (const tok of tokens) {
    if (lower === tok) score += 10
    else if (lower.includes(`/${tok}`) || lower.includes(`-${tok}`) || lower.includes(`${tok}-`)) score += 5
    else if (lower.includes(tok)) score += 3
  }
  return score
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9@._-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
}

// ============================================================================
// CACHÉS EN MEMORIA PARA CATÁLOGOS GRANDES
// ============================================================================

interface CuratedSkillEntry {
  owner: string
  repo: string
  label: string
  skillId: string
  folder: string
}

let curatedSkillsCache: { expires: number; entries: CuratedSkillEntry[] } | null = null

const CURATED_SKILL_REPOS: Array<{ owner: string; repo: string; label: string }> = [
  { owner: "anthropics", repo: "skills", label: "Anthropic" },
  { owner: "openai", repo: "skills", label: "OpenAI" },
  { owner: "vercel-labs", repo: "agent-skills", label: "Vercel" },
  { owner: "obra", repo: "superpowers", label: "Superpowers" },
  { owner: "ComposioHQ", repo: "awesome-claude-skills", label: "Composio" },
]

async function loadCuratedSkills(): Promise<CuratedSkillEntry[]> {
  if (curatedSkillsCache && Date.now() < curatedSkillsCache.expires) {
    return curatedSkillsCache.entries
  }
  const results = await Promise.allSettled(
    CURATED_SKILL_REPOS.map(async (source) => {
      const tree = await fetchJson<{ tree?: Array<{ path: string; type: string }> }>(
        `https://api.github.com/repos/${source.owner}/${source.repo}/git/trees/HEAD?recursive=1`,
        8000,
      )
      const list: CuratedSkillEntry[] = []
      for (const node of tree.tree ?? []) {
        if (node.type !== "blob" || !/(^|\/)SKILL\.md$/i.test(node.path)) continue
        const slash = node.path.lastIndexOf("/")
        const folder = slash < 0 ? "" : node.path.slice(0, slash)
        const skillId = folder ? folder.split("/").pop() || source.repo : source.repo
        list.push({
          owner: source.owner,
          repo: source.repo,
          label: source.label,
          skillId,
          folder,
        })
      }
      return list
    }),
  )
  const entries = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
  if (entries.length > 0) {
    curatedSkillsCache = { expires: Date.now() + CACHE_TTL_MS, entries }
  }
  return entries
}

interface AwesomeMcpEntry {
  name: string
  owner: string
  repo: string
  url: string
  description: string
}

let awesomeMcpCache: { expires: number; entries: AwesomeMcpEntry[] } | null = null

async function loadAwesomeMcp(): Promise<AwesomeMcpEntry[]> {
  if (awesomeMcpCache && Date.now() < awesomeMcpCache.expires) {
    return awesomeMcpCache.entries
  }
  const md = await fetchText("https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md", 12000)
  const entries: AwesomeMcpEntry[] = []
  const seen = new Set<string>()
  for (const line of md.split("\n")) {
    if (!line.startsWith("- [")) continue
    const match = line.match(/^- \[([^\]]+)\]\((https:\/\/github\.com\/([^/\s)]+)\/([^/\s)#?]+)[^)]*)\)\s*(.*)$/)
    if (!match) continue
    const [, rawName, url, owner, rawRepo, rest] = match
    const repo = rawRepo.replace(/\.git$/i, "")
    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    const description = stripMarkdown(rest) || `Servidor MCP ${owner}/${repo}`
    entries.push({
      name: clean(rawName, 60),
      owner,
      repo,
      url,
      description,
    })
  }
  if (entries.length > 0) {
    awesomeMcpCache = { expires: Date.now() + CACHE_TTL_MS * 2, entries }
  }
  return entries
}

interface OfficialMcpEntry {
  name: string
  pkgName: string
  kind: "npm" | "pypi"
  description: string
  url: string
}

const OFFICIAL_MCP_CATALOG: OfficialMcpEntry[] = [
  {
    name: "filesystem",
    pkgName: "@modelcontextprotocol/server-filesystem",
    kind: "npm",
    description: "Operaciones seguras de lectura/escritura sobre el sistema de archivos local",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem",
  },
  {
    name: "git",
    pkgName: "mcp-server-git",
    kind: "pypi",
    description: "Herramientas oficiales para leer, buscar y manipular repositorios Git",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/git",
  },
  {
    name: "fetch",
    pkgName: "mcp-server-fetch",
    kind: "pypi",
    description: "Descarga y conversión de contenido web a Markdown para LLMs",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch",
  },
  {
    name: "memory",
    pkgName: "@modelcontextprotocol/server-memory",
    kind: "npm",
    description: "Memoria persistente basada en grafo de conocimiento",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/memory",
  },
  {
    name: "sequential-thinking",
    pkgName: "@modelcontextprotocol/server-sequential-thinking",
    kind: "npm",
    description: "Resolución dinámica y estructurada de problemas paso a paso",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking",
  },
  {
    name: "time",
    pkgName: "mcp-server-time",
    kind: "pypi",
    description: "Consulta y conversión de fecha, hora y zonas horarias IANA",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/time",
  },
  {
    name: "everything",
    pkgName: "@modelcontextprotocol/server-everything",
    kind: "npm",
    description: "Servidor de referencia oficial con recursos, prompts y herramientas de prueba",
    url: "https://github.com/modelcontextprotocol/servers/tree/main/src/everything",
  },
  {
    name: "playwright",
    pkgName: "@playwright/mcp",
    kind: "npm",
    description: "Automatización de navegador web oficial con Playwright",
    url: "https://github.com/microsoft/playwright-mcp",
  },
  {
    name: "context7",
    pkgName: "@upstash/context7-mcp",
    kind: "npm",
    description: "Documentación actualizada de librerías y frameworks en tiempo real",
    url: "https://github.com/upstash/context7",
  },
  {
    name: "puppeteer",
    pkgName: "@modelcontextprotocol/server-puppeteer",
    kind: "npm",
    description: "Automatización web y capturas con Puppeteer",
    url: "https://github.com/modelcontextprotocol/servers-archived",
  },
  {
    name: "postgres",
    pkgName: "@modelcontextprotocol/server-postgres",
    kind: "npm",
    description: "Acceso de solo lectura e inspección de esquemas PostgreSQL",
    url: "https://github.com/modelcontextprotocol/servers-archived",
  },
  {
    name: "sqlite",
    pkgName: "mcp-server-sqlite",
    kind: "pypi",
    description: "Consultas e inspección de bases de datos SQLite",
    url: "https://github.com/modelcontextprotocol/servers-archived",
  },
]

// ============================================================================
// FUENTES DE SKILLS (5 fuentes en paralelo)
// ============================================================================

async function searchSkillsSh(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() || "agent"
  const data = await fetchJson<{
    skills?: Array<{ id?: string; source: string; skillId: string; name: string; installs?: number }>
  }>(`https://skills.sh/api/search?q=${encodeURIComponent(q)}`, 9000)

  return (data.skills ?? []).slice(0, limit).map((skill, idx) => {
    const [owner = "", repo = ""] = String(skill.source ?? "").split("/")
    const installs = Number(skill.installs ?? 0)
    return {
      id: `skillssh:${skill.source}:${skill.skillId}:${idx}`,
      source: "skillssh" as const,
      kind: "skill" as const,
      title: skill.name || skill.skillId,
      description: `Skill de ${skill.source}${installs > 0 ? ` · ${installs.toLocaleString("es-ES")} inst.` : ""}`,
      url: `https://skills.sh/${skill.source}/${skill.skillId}`,
      ref: `${skill.source}/${skill.skillId}`,
      detail: `${skill.source} · ${skill.skillId}`,
      installs,
      compatible: Boolean(owner && repo && skill.skillId),
      skillMeta: owner && repo ? { owner, repo, skillId: skill.skillId } : undefined,
    }
  })
}

async function searchClawHubSkills(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() || "coding"
  const data = await fetchJson<{
    results?: Array<{
      slug?: string
      displayName?: string
      summary?: string
      downloads?: number
      ownerHandle?: string
      canonicalUrl?: string
      categories?: string[]
      install?: { reference?: string; sourceUrl?: string | null }
      links?: { canonical?: string; source?: string | null }
    }>
  }>(`https://clawhub.ai/api/v1/search?q=${encodeURIComponent(q)}&limit=${Math.min(limit, 15)}`, 9000)

  return (data.results ?? [])
    .filter((entry) => Boolean(entry.slug || entry.install?.reference))
    .slice(0, limit)
    .map((entry, idx) => {
      const slug = String(entry.slug || entry.install?.reference?.split("/").pop() || "").trim()
      const downloads = Number(entry.downloads ?? 0)
      const gh = parseGitHubRepoUrl(entry.links?.source ?? entry.install?.sourceUrl ?? undefined)
      const canonical = entry.canonicalUrl || entry.links?.canonical || `/skills/${slug}`
      return {
        id: `clawhub:${slug}:${idx}`,
        source: "clawhub" as const,
        kind: "skill" as const,
        title: entry.displayName || slug,
        description: clean(entry.summary || `Skill de ClawHub (${entry.ownerHandle || "community"})`),
        url: canonical.startsWith("http") ? canonical : `https://clawhub.ai${canonical}`,
        ref: entry.install?.reference || slug,
        detail: `${entry.ownerHandle || "clawhub"}${downloads > 0 ? ` · ${downloads.toLocaleString("es-ES")} dl` : ""}`,
        installs: downloads,
        compatible: Boolean(slug),
        skillMeta: {
          ...(gh ? { owner: gh.owner, repo: gh.repo } : {}),
          skillId: slug,
          clawhubSlug: slug,
        },
      }
    })
}

async function searchOfficialSkills(query: string, limit: number): Promise<HubItem[]> {
  const entries = await loadCuratedSkills()
  const tokens = tokenize(query)
  const ranked = entries
    .map((entry) => ({
      entry,
      score:
        tokens.length === 0
          ? 1
          : matchScore(`${entry.skillId} ${entry.folder} ${entry.label} ${entry.owner}/${entry.repo}`, tokens),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

  return ranked.map(({ entry }, idx) => ({
    id: `official-skill:${entry.owner}/${entry.repo}:${entry.folder}:${idx}`,
    source: "official" as const,
    kind: "skill" as const,
    title: entry.skillId,
    description: `Skill oficial de ${entry.label} (${entry.owner}/${entry.repo})`,
    url: `https://github.com/${entry.owner}/${entry.repo}/tree/HEAD/${entry.folder}`,
    ref: `${entry.owner}/${entry.repo}/${entry.folder || entry.skillId}`,
    detail: `${entry.label} · ${entry.folder || "raíz"}`,
    compatible: true,
    skillMeta: {
      owner: entry.owner,
      repo: entry.repo,
      skillId: entry.skillId,
      path: entry.folder,
    },
  }))
}

async function searchGitHubSkills(query: string, limit: number): Promise<HubItem[]> {
  const raw = query.trim()
  const q = raw ? `${raw} topic:agent-skills` : "topic:agent-skills"
  let data = await fetchJson<{
    items?: Array<{
      full_name: string
      name: string
      description?: string
      html_url: string
      stargazers_count?: number
    }>
  }>(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${Math.min(limit, 10)}&sort=stars`, 9000)

  if ((data.items?.length ?? 0) < 3 && raw) {
    const fallback = await fetchJson<{
      items?: Array<{
        full_name: string
        name: string
        description?: string
        html_url: string
        stargazers_count?: number
      }>
    }>(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(`${raw} opencode skill OR claude skill`)}&per_page=${Math.min(limit, 8)}&sort=stars`,
      9000,
    ).catch(() => ({ items: [] }))
    data = { items: [...(data.items ?? []), ...(fallback.items ?? [])] }
  }

  return (data.items ?? []).slice(0, limit).map((repo, idx) => {
    const [owner = "", repoName = ""] = repo.full_name.split("/")
    return {
      id: `github-skill:${repo.full_name}:${idx}`,
      source: "github" as const,
      kind: "skill" as const,
      title: repo.name,
      description: clean(repo.description || "Repositorio de skills en GitHub"),
      url: repo.html_url,
      ref: repo.full_name,
      detail: `GitHub · ★ ${(repo.stargazers_count ?? 0).toLocaleString("es-ES")}`,
      installs: repo.stargazers_count ?? 0,
      compatible: Boolean(owner && repoName),
      skillMeta: { owner, repo: repoName, skillId: repo.name },
    }
  })
}

async function searchNpmSkills(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() ? `${query.trim()} agent skill` : "opencode skill"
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
  }>(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=${Math.min(limit, 10)}`, 8000)

  const out: HubItem[] = []
  for (let idx = 0; idx < (data.objects ?? []).length; idx++) {
    const entry = data.objects![idx]
    const p = entry.package
    const gh = parseGitHubRepoUrl(p.links?.repository)
    if (!gh) continue
    if (!/skill/i.test(`${p.name} ${p.description ?? ""}`)) continue
    out.push({
      id: `npm-skill:${p.name}:${idx}`,
      source: "npm",
      kind: "skill",
      title: p.name,
      description: clean(p.description || "Paquete de skill en npm"),
      url: p.links?.repository ?? p.links?.npm ?? `https://www.npmjs.com/package/${p.name}`,
      ref: `${gh.owner}/${gh.repo}`,
      detail: `npm v${p.version} · ${gh.owner}/${gh.repo}`,
      installs: entry.downloads?.monthly ?? 0,
      compatible: true,
      skillMeta: { owner: gh.owner, repo: gh.repo, skillId: p.name.split("/").pop() || gh.repo },
    })
  }
  return out
}

// ============================================================================
// FUENTES DE MCP (5 fuentes en paralelo)
// ============================================================================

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
  }>(url, 10000)

  const npmRunner = await detectRunner("npm")
  const pypiRunner = await detectRunner("pypi")
  const seen = new Set<string>()
  const out: HubItem[] = []

  for (let idx = 0; idx < (data.servers ?? []).length; idx++) {
    const server = data.servers![idx]?.server
    if (!server?.name || seen.has(server.name)) continue
    seen.add(server.name)

    const remote = (server.remotes ?? []).find(
      (entry) => entry.url && (entry.type === "streamable-http" || entry.type === "sse" || entry.type === "http"),
    )
    const requiredHeaders = (remote?.headers ?? []).filter((h) => h.isRequired).map((h) => h.name)
    const pkg = (server.packages ?? []).find((p) => p.identifier || p.name)
    const pkgName = pkg?.identifier ?? pkg?.name ?? ""
    const pkgType = (pkg?.registryType ?? "npm").toLowerCase()
    const gh = parseGitHubRepoUrl(server.repository?.url ?? server.websiteUrl)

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
    } else if (gh) {
      detail = `GitHub: ${gh.owner}/${gh.repo} (autodetectar al instalar)`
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
      ...(gh ? { mcpRepo: gh } : {}),
    })
  }
  return out
}

async function searchOfficialMcp(query: string, limit: number): Promise<HubItem[]> {
  const tokens = tokenize(query)
  const npmRunner = await detectRunner("npm")
  const pypiRunner = await detectRunner("pypi")
  const ranked = OFFICIAL_MCP_CATALOG.map((entry) => ({
    entry,
    score:
      tokens.length === 0 ? 1 : matchScore(`${entry.name} ${entry.pkgName} ${entry.description}`, tokens),
  }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

  return ranked.map(({ entry }, idx) => ({
    id: `official-mcp:${entry.name}:${idx}`,
    source: "official",
    kind: "mcp",
    title: entry.name,
    description: entry.description,
    url: entry.url,
    ref: entry.pkgName,
    detail: `oficial (${entry.kind}): ${entry.pkgName}`,
    compatible: true,
    mcpConfig: {
      type: "local",
      command: [...(entry.kind === "pypi" ? pypiRunner : npmRunner), entry.pkgName],
    },
  }))
}

async function searchNpmMcp(query: string, limit: number): Promise<HubItem[]> {
  const raw = query.trim()
  const queries = raw ? [`mcp-server ${raw}`, `mcp ${raw}`] : ["mcp-server", "@modelcontextprotocol"]
  const settled = await Promise.allSettled(
    queries.map((q) =>
      fetchJson<{
        objects?: Array<{
          downloads?: { monthly?: number }
          package: {
            name: string
            version: string
            description?: string
            links?: { npm?: string; repository?: string }
          }
        }>
      }>(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=${Math.min(limit, 12)}`, 9000),
    ),
  )

  const runner = await detectRunner("npm")
  const seen = new Set<string>()
  const out: HubItem[] = []
  for (const res of settled) {
    if (res.status !== "fulfilled") continue
    for (const entry of res.value.objects ?? []) {
      const p = entry.package
      if (!p?.name || seen.has(p.name)) continue
      if (!/mcp/i.test(`${p.name} ${p.description ?? ""}`)) continue
      seen.add(p.name)
      out.push({
        id: `npm-mcp:${p.name}:${out.length}`,
        source: "npm",
        kind: "mcp",
        title: p.name,
        description: clean(p.description || "Servidor MCP en npm"),
        url: p.links?.repository ?? p.links?.npm ?? `https://www.npmjs.com/package/${p.name}`,
        ref: p.name,
        detail: `local npm v${p.version}`,
        installs: entry.downloads?.monthly ?? 0,
        compatible: true,
        mcpConfig: { type: "local", command: [...runner, p.name] },
      })
      if (out.length >= limit) break
    }
  }
  return out
}

async function searchGitHubMcp(query: string, limit: number): Promise<HubItem[]> {
  const q = query.trim() ? `${query.trim()} topic:mcp-server` : "topic:mcp-server"
  const data = await fetchJson<{
    items?: Array<{
      full_name: string
      name: string
      description?: string
      html_url: string
      stargazers_count?: number
    }>
  }>(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${Math.min(limit, 12)}&sort=stars`, 9000)

  return (data.items ?? []).slice(0, limit).map((repo, idx) => {
    const [owner = "", repoName = ""] = repo.full_name.split("/")
    return {
      id: `github-mcp:${repo.full_name}:${idx}`,
      source: "github",
      kind: "mcp",
      title: repo.name,
      description: clean(repo.description || "Servidor MCP en GitHub"),
      url: repo.html_url,
      ref: repo.full_name,
      detail: `GitHub ★ ${(repo.stargazers_count ?? 0).toLocaleString("es-ES")} · autodetecta al instalar`,
      installs: repo.stargazers_count ?? 0,
      compatible: Boolean(owner && repoName),
      mcpRepo: owner && repoName ? { owner, repo: repoName } : undefined,
    }
  })
}

async function searchAwesomeMcp(query: string, limit: number): Promise<HubItem[]> {
  const entries = await loadAwesomeMcp()
  const tokens = tokenize(query)
  const ranked = entries
    .map((entry) => ({
      entry,
      score:
        tokens.length === 0
          ? 1
          : matchScore(`${entry.name} ${entry.owner}/${entry.repo}`, tokens) * 2 +
            matchScore(entry.description, tokens),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

  return ranked.map(({ entry }, idx) => ({
    id: `awesome-mcp:${entry.owner}/${entry.repo}:${idx}`,
    source: "awesome",
    kind: "mcp",
    title: entry.name.includes("/") ? entry.name.split("/").pop() || entry.name : entry.name,
    description: entry.description,
    url: entry.url,
    ref: `${entry.owner}/${entry.repo}`,
    detail: `Awesome MCP · ${entry.owner}/${entry.repo}`,
    compatible: true,
    mcpRepo: { owner: entry.owner, repo: entry.repo },
  }))
}

/** Intercala resultados de todas las fuentes (round-robin) para maximizar variedad sin perder relevancia. */
function interleaveBySource(buckets: HubItem[][], maxItems: number): HubItem[] {
  const out: HubItem[] = []
  const dedupe = new Set<string>()
  const cursors = buckets.map(() => 0)
  let progressed = true

  while (out.length < maxItems && progressed) {
    progressed = false
    for (let b = 0; b < buckets.length && out.length < maxItems; b++) {
      const list = buckets[b]
      while (cursors[b] < list.length) {
        const item = list[cursors[b]++]
        const key = `${item.kind}:${item.title.toLowerCase()}:${item.ref.toLowerCase()}`
        if (dedupe.has(key)) continue
        dedupe.add(key)
        out.push(item)
        progressed = true
        break
      }
    }
  }
  return out
}

export async function hubSearch(kind: "skill" | "mcp", query: string, limit = 25): Promise<HubSearchResult> {
  const clamped = Math.min(Math.max(limit || 25, 5), 50)
  const perSource = Math.min(Math.max(Math.ceil(clamped / 2), 8), 15)

  const jobs =
    kind === "skill"
      ? [
          { name: "skills.sh", run: () => searchSkillsSh(query, perSource) },
          { name: "clawhub", run: () => searchClawHubSkills(query, perSource) },
          { name: "official", run: () => searchOfficialSkills(query, perSource) },
          { name: "github", run: () => searchGitHubSkills(query, Math.min(perSource, 10)) },
          { name: "npm", run: () => searchNpmSkills(query, Math.min(perSource, 8)) },
        ]
      : [
          { name: "mcpregistry", run: () => searchMcpRegistry(query, perSource) },
          { name: "official", run: () => searchOfficialMcp(query, perSource) },
          { name: "npm", run: () => searchNpmMcp(query, perSource) },
          { name: "github", run: () => searchGitHubMcp(query, Math.min(perSource, 10)) },
          { name: "awesome", run: () => searchAwesomeMcp(query, perSource) },
        ]

  const settled = await Promise.allSettled(jobs.map((job) => job.run()))
  const buckets: HubItem[][] = []
  const warnings: string[] = []
  const sources: string[] = []

  settled.forEach((result, idx) => {
    if (result.status === "fulfilled") {
      if (result.value.length > 0) {
        sources.push(jobs[idx].name)
        buckets.push(result.value)
      }
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
      warnings.push(`${jobs[idx].name}: ${reason}`)
    }
  })

  const items = interleaveBySource(buckets, Math.min(clamped * 2, 50))
  return jsonSafe({ items, warnings, sources })
}

// ============================================================================
// INSTALACIÓN DE SKILLS (GitHub + repos curados + ClawHub sin npx)
// ============================================================================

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

async function findSkillFolderInRepo(owner: string, repo: string, skillId: string, hintedPath?: string): Promise<string | null> {
  const candidates = [
    ...(hintedPath !== undefined ? [hintedPath] : []),
    `skills/${skillId}`,
    skillId,
    `.claude/skills/${skillId}`,
    `.opencode/skills/${skillId}`,
    `.agents/skills/${skillId}`,
    `plugins/${skillId}`,
    "",
  ]
  const tried = new Set<string>()
  for (const candidate of candidates) {
    if (tried.has(candidate)) continue
    tried.add(candidate)
    const entries = await listGitHubDir(owner, repo, candidate)
    if (entries?.some((entry) => entry.type === "file" && entry.name.toLowerCase() === "skill.md")) {
      return candidate
    }
  }
  try {
    const tree = await fetchJson<{ tree?: Array<{ path: string; type: string }> }>(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`,
      12000,
    )
    const files = (tree.tree ?? []).filter((node) => node.type === "blob" && /(^|\/)SKILL\.md$/i.test(node.path))
    const lower = skillId.toLowerCase()
    const exact = files.find(
      (node) => node.path.toLowerCase().includes(`/${lower}/skill.md`) || node.path.toLowerCase() === `${lower}/skill.md`,
    )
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

async function installClawHubSkill(slug: string, title: string, targetDir: string): Promise<{ ok: boolean; path?: string; message: string }> {
  const detail = await fetchJson<{
    skill?: { slug?: string; displayName?: string; summary?: string; description?: string }
  }>(`https://clawhub.ai/api/v1/skills/${encodeURIComponent(slug)}`, 12000)

  const sk = detail.skill
  if (!sk) {
    return { ok: false, message: `ClawHub no devolvió detalles para "${slug}"` }
  }
  const body = String(sk.description || "").trim()
  const hasFrontmatter = body.startsWith("---")
  const skillMd = hasFrontmatter
    ? `${body}\n`
    : `---\nname: ${slug}\ndescription: ${JSON.stringify(clean(sk.summary || title, 180))}\n---\n\n# ${sk.displayName || title}\n\n${body || sk.summary || ""}\n`

  await mkdir(targetDir, { recursive: true })
  const dest = join(targetDir, "SKILL.md")
  await writeFile(dest, skillMd, "utf8")
  return jsonSafe({
    ok: true,
    path: dest,
    message: `Skill "${slug}" descargada desde ClawHub en ${targetDir}`,
  })
}

/** Instala una skill descargando directamente desde GitHub o ClawHub (sin depender de npx ni git). */
export async function hubInstallSkill(input: {
  item: HubItem
  scope: "global" | "project"
  root: string
}): Promise<{ ok: boolean; path?: string; message: string }> {
  const meta = input.item.skillMeta
  const slug = slugify(meta?.skillId || input.item.title) || "skill"
  const base =
    input.scope === "project" && input.root
      ? join(resolve(expandHome(input.root)), ".opencode", "skills")
      : join(configDir(), "skills")
  const targetDir = join(base, slug)

  try {
    if (meta?.owner && meta?.repo) {
      const folder = await findSkillFolderInRepo(meta.owner, meta.repo, meta.skillId, meta.path)
      if (folder !== null) {
        const budget = { files: 30, bytes: 2_000_000 }
        await downloadGitHubDirRecursive(meta.owner, meta.repo, folder, targetDir, budget)
        return jsonSafe({
          ok: true,
          path: join(targetDir, "SKILL.md"),
          message: `Skill "${slug}" instalada en ${targetDir}`,
        })
      }
    }

    if (meta?.clawhubSlug) {
      return await installClawHubSkill(meta.clawhubSlug, input.item.title, targetDir)
    }

    return {
      ok: false,
      message: `No se encontró SKILL.md instalable para ${input.item.title}. Revisa ${input.item.url}`,
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Error instalando skill: ${msg}` }
  }
}

// ============================================================================
// AUTODETECCIÓN E INSTALACIÓN DE MCP DESDE REGISTRO, NPM O REPO GITHUB
// ============================================================================

async function tryFetchRaw(owner: string, repo: string, file: string): Promise<string | null> {
  try {
    return await fetchText(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${file}`, 7000)
  } catch {
    return null
  }
}

/** Inspecciona server.json, package.json y pyproject.toml de un repo GitHub para autodetectar su configuración MCP. */
export async function hubResolveMcp(item: HubItem): Promise<{
  ok: boolean
  mcpConfig?: HubItem["mcpConfig"]
  detail?: string
  message?: string
}> {
  if (item.mcpConfig) {
    return jsonSafe({ ok: true, mcpConfig: item.mcpConfig, detail: item.detail })
  }
  const repo = item.mcpRepo ?? parseGitHubRepoUrl(item.url)
  if (!repo) {
    return { ok: false, message: `Sin configuración automática disponible. Revisa ${item.url}` }
  }

  const [serverJsonRaw, pkgJsonRaw, pyprojectRaw] = await Promise.all([
    tryFetchRaw(repo.owner, repo.repo, "server.json"),
    tryFetchRaw(repo.owner, repo.repo, "package.json"),
    tryFetchRaw(repo.owner, repo.repo, "pyproject.toml"),
  ])

  const npmRunner = await detectRunner("npm")
  const pypiRunner = await detectRunner("pypi")

  // 1. server.json (estándar oficial MCP Registry)
  if (serverJsonRaw) {
    try {
      const sj = JSON.parse(serverJsonRaw) as any
      const remote = (sj.remotes ?? []).find((r: any) => r?.url)
      if (remote?.url) {
        const reqHeaders = (remote.headers ?? []).filter((h: any) => h?.isRequired).map((h: any) => String(h.name))
        return jsonSafe({
          ok: true,
          mcpConfig: {
            type: "remote" as const,
            url: String(remote.url),
            ...(reqHeaders.length ? { requiresHeaders: reqHeaders } : {}),
          },
          detail: `remoto detectado en server.json`,
        })
      }
      const pkg = (sj.packages ?? []).find((p: any) => p?.identifier || p?.name)
      const id = String(pkg?.identifier ?? pkg?.name ?? "").trim()
      const kind = String(pkg?.registryType ?? "npm").toLowerCase()
      if (id && (kind === "npm" || kind === "pypi")) {
        return jsonSafe({
          ok: true,
          mcpConfig: { type: "local" as const, command: [...(kind === "pypi" ? pypiRunner : npmRunner), id] },
          detail: `local (${kind}) detectado en server.json: ${id}`,
        })
      }
    } catch {
      // ignorar JSON inválido
    }
  }

  // 2. package.json (Node/TypeScript MCP publicado en npm)
  if (pkgJsonRaw) {
    try {
      const pkg = JSON.parse(pkgJsonRaw) as { name?: string; private?: boolean; bin?: unknown }
      const name = typeof pkg.name === "string" ? pkg.name.trim() : ""
      if (name && (!pkg.private || pkg.bin)) {
        return jsonSafe({
          ok: true,
          mcpConfig: { type: "local" as const, command: [...npmRunner, name] },
          detail: `local (npm) autodetectado: ${name}`,
        })
      }
    } catch {
      // ignorar
    }
  }

  // 3. pyproject.toml (Python MCP vía uvx)
  if (pyprojectRaw) {
    const projectSection = pyprojectRaw.match(/\[project\][\s\S]*?(?=\n\[|$)/)?.[0] ?? pyprojectRaw
    const nameMatch = projectSection.match(/^\s*name\s*=\s*["']([^"']+)["']/m)
    if (nameMatch?.[1]) {
      const pkgName = nameMatch[1].trim()
      return jsonSafe({
        ok: true,
        mcpConfig: { type: "local" as const, command: [...pypiRunner, pkgName] },
        detail: `local (pypi/uvx) autodetectado: ${pkgName}`,
      })
    }
  }

  return {
    ok: false,
    message: `El repo ${repo.owner}/${repo.repo} requiere configuración manual (sin server.json/npm/pypi estándar). Web: ${item.url}`,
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
    await copyFile(configPath, `${configPath}.bak-extender`).catch(() => undefined)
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
