import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import type { OnlineAgentItem } from "../rpc.js"
import { configDir, expandHome, jsonSafe, pathExists, slugify } from "./fs.js"

const USER_AGENT = "opencode-jes-extender/1.0"
const CACHE_TTL_MS = 15 * 60_000

/**
 * ID literal seguro (conserva mayúsculas, guiones bajos y subcarpetas) para localizar
 * archivos .md existentes sin renombrarlos al editar. Devuelve undefined si no es seguro.
 */
function rawAgentRel(id: string): string | undefined {
  const cleaned = id.trim().replace(/\\/g, "/").replace(/\.md$/i, "")
  if (!cleaned) return undefined
  const parts = cleaned.split("/")
  for (const part of parts) {
    if (!part || part === "." || part === "..") return undefined
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)) return undefined
  }
  return parts.join("/")
}

/** Slug seguro para IDs nuevos con espacios, acentos u otros caracteres no válidos. */
function slugAgentRel(id: string): string {
  const parts = id
    .trim()
    .replace(/\.md$/i, "")
    .split("/")
    .map((part) => slugify(part))
    .filter(Boolean)
  if (parts.length === 0) throw new Error("Invalid agent ID")
  return parts.join("/")
}

function safeAgentRel(id: string): string {
  return rawAgentRel(id) ?? slugAgentRel(id)
}

/** Candidatos en orden: ID literal y slug heredado (para localizar/borrar archivos existentes). */
function agentRelCandidates(id: string): string[] {
  const out: string[] = []
  const raw = rawAgentRel(id)
  if (raw) out.push(raw)
  try {
    const slug = slugAgentRel(id)
    if (!out.includes(slug)) out.push(slug)
  } catch {
    // sin candidato por slug
  }
  return out
}

function agentBaseDir(scope: "global" | "project", root: string): string {
  if (scope === "project" && root) {
    return join(resolve(expandHome(root)), ".opencode", "agents")
  }
  return join(configDir(), "agents")
}

export async function locateAgent(input: {
  root: string
  id: string
}): Promise<{ exists: boolean; path?: string; scope?: "global" | "project"; content?: string }> {
  const rels = agentRelCandidates(input.id)
  const candidates: Array<{ scope: "project" | "global"; path: string }> = []
  for (const rel of rels) {
    if (input.root) {
      candidates.push({ scope: "project", path: join(agentBaseDir("project", input.root), `${rel}.md`) })
    }
    candidates.push({ scope: "global", path: join(agentBaseDir("global", input.root), `${rel}.md`) })
  }

  for (const candidate of candidates) {
    if (await pathExists(candidate.path)) {
      const content = await readFile(candidate.path, "utf8")
      return jsonSafe({ exists: true, path: candidate.path, scope: candidate.scope, content })
    }
  }
  return jsonSafe({ exists: false })
}

export async function saveAgent(input: {
  root: string
  scope: "global" | "project"
  id: string
  content: string
}): Promise<{ path: string; id: string }> {
  const rel = safeAgentRel(input.id)
  const base = resolve(agentBaseDir(input.scope, input.root))
  const target = resolve(base, `${rel}.md`)
  if (!target.startsWith(base + sep)) {
    throw new Error("Agent path outside agents directory")
  }
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, input.content, "utf8")
  return jsonSafe({ path: target, id: rel })
}

export async function removeAgent(input: {
  root: string
  id: string
  scope?: "global" | "project"
}): Promise<{ ok: boolean; message: string }> {
  const rels = agentRelCandidates(input.id)
  const scopes: Array<"project" | "global"> = input.scope ? [input.scope] : ["project", "global"]
  for (const rel of rels) {
    for (const scope of scopes) {
      if (scope === "project" && !input.root) continue
      const base = resolve(agentBaseDir(scope, input.root))
      const target = resolve(base, `${rel}.md`)
      if (!target.startsWith(base + sep)) continue
      if (await pathExists(target)) {
        await rm(target, { force: false })
        return jsonSafe({ ok: true, message: `Agent "${rel}" removed (${scope})` })
      }
    }
  }
  return jsonSafe({ ok: false, message: `Agent file "${input.id}.md" not found` })
}

// ============================================================================
// ONLINE AGENT SEARCH & INSTALL (VoltAgent + wshobson + GitHub, sin npx)
// ============================================================================

interface CachedAgentFile {
  source: "voltagent" | "wshobson"
  owner: string
  repo: string
  path: string
  slug: string
  title: string
  category: string
}

let cachedCuratedAgents: { expires: number; entries: CachedAgentFile[] } | null = null

async function fetchJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "application/json", "user-agent": USER_AGENT },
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

function titleFromSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

async function loadCuratedAgents(): Promise<CachedAgentFile[]> {
  if (cachedCuratedAgents && Date.now() < cachedCuratedAgents.expires) {
    return cachedCuratedAgents.entries
  }

  const jobs: Array<Promise<CachedAgentFile[]>> = [
    fetchJson<{ tree?: Array<{ path: string; type: string }> }>(
      "https://api.github.com/repos/VoltAgent/awesome-claude-code-subagents/git/trees/HEAD?recursive=1",
      9000,
    ).then((tree) =>
      (tree.tree ?? [])
        .filter((n) => n.type === "blob" && /^categories\/[^/]+\/[^/]+\.md$/i.test(n.path) && !/readme\.md$/i.test(n.path))
        .map((n) => {
          const parts = n.path.split("/")
          const rawCat = (parts[1] ?? "general").replace(/^\d+-/, "")
          const slug = (parts[2] ?? "agent").replace(/\.md$/i, "")
          return {
            source: "voltagent" as const,
            owner: "VoltAgent",
            repo: "awesome-claude-code-subagents",
            path: n.path,
            slug,
            title: titleFromSlug(slug),
            category: titleFromSlug(rawCat),
          }
        }),
    ),
    fetchJson<{ tree?: Array<{ path: string; type: string }> }>(
      "https://api.github.com/repos/wshobson/agents/git/trees/HEAD?recursive=1",
      9000,
    ).then((tree) =>
      (tree.tree ?? [])
        .filter((n) => n.type === "blob" && /(^|\/)agents\/[^/]+\.md$/i.test(n.path) && !/readme\.md$/i.test(n.path))
        .map((n) => {
          const parts = n.path.split("/")
          const file = parts[parts.length - 1] ?? "agent.md"
          const slug = file.replace(/\.md$/i, "")
          const pluginName = parts.length >= 3 ? parts[parts.length - 3] : "agents"
          return {
            source: "wshobson" as const,
            owner: "wshobson",
            repo: "agents",
            path: n.path,
            slug,
            title: titleFromSlug(slug),
            category: titleFromSlug(pluginName),
          }
        }),
    ),
  ]

  const settled = await Promise.allSettled(jobs)
  const entries = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
  if (entries.length > 0) {
    cachedCuratedAgents = { expires: Date.now() + CACHE_TTL_MS, entries }
  }
  return entries
}

export async function searchOnlineAgents(
  query: string,
  limit = 30,
): Promise<{ items: OnlineAgentItem[]; warnings: string[] }> {
  const warnings: string[] = []
  let curated: CachedAgentFile[] = []
  try {
    curated = await loadCuratedAgents()
  } catch (error) {
    warnings.push(`curated-agents: ${error instanceof Error ? error.message : String(error)}`)
  }

  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9_-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)

  const scored = curated
    .map((entry) => {
      if (tokens.length === 0) return { entry, score: 1 }
      const hay = `${entry.slug} ${entry.title} ${entry.category} ${entry.path}`.toLowerCase()
      let score = 0
      for (const tok of tokens) {
        if (entry.slug.toLowerCase().includes(tok)) score += 6
        else if (entry.category.toLowerCase().includes(tok)) score += 4
        else if (hay.includes(tok)) score += 2
      }
      return { entry, score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)

  // Intercalar entre voltagent y wshobson para variedad
  const volt = scored.filter((r) => r.entry.source === "voltagent")
  const ws = scored.filter((r) => r.entry.source === "wshobson")
  const mixed: CachedAgentFile[] = []
  const seen = new Set<string>()
  const maxItems = Math.min(Math.max(limit || 30, 5), 50)
  for (let i = 0; mixed.length < maxItems && (i < volt.length || i < ws.length); i++) {
    for (const bucket of [volt, ws]) {
      const candidate = bucket[i]?.entry
      if (!candidate) continue
      const key = `${candidate.slug}:${candidate.source}`
      if (seen.has(key)) continue
      seen.add(key)
      mixed.push(candidate)
      if (mixed.length >= maxItems) break
    }
  }

  const items: OnlineAgentItem[] = mixed.map((entry, idx) => ({
    id: `${entry.source}:${entry.path}:${idx}`,
    source: entry.source,
    title: entry.title,
    slug: entry.slug,
    category: entry.category,
    description: `${entry.category} · ${entry.owner}/${entry.repo}`,
    owner: entry.owner,
    repo: entry.repo,
    path: entry.path,
    url: `https://github.com/${entry.owner}/${entry.repo}/blob/HEAD/${entry.path}`,
  }))

  return jsonSafe({ items, warnings })
}

/**
 * Normaliza un archivo Markdown de agente externo al formato oficial V2 de OpenCode
 * (conserva description + cuerpo del prompt y añade mode: all; elimina campos V1/Claude incompatibles).
 */
export function normalizeAgentMarkdownToV2(raw: string, fallbackDesc: string): string {
  const trimmed = raw.trim()
  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  let description = fallbackDesc.replace(/\r?\n/g, " ").trim()
  let body = trimmed

  if (fmMatch) {
    const fm = fmMatch[1] ?? ""
    body = (fmMatch[2] ?? "").trim()
    const descMatch = fm.match(/^description:\s*(.+)$/m)
    if (descMatch?.[1]) {
      description = descMatch[1].trim().replace(/^["']|["']$/g, "")
    }
  }

  return `---\ndescription: ${JSON.stringify(description)}\nmode: all\n---\n\n${body}\n`
}

export async function installOnlineAgent(input: {
  item: OnlineAgentItem
  scope: "global" | "project"
  root: string
}): Promise<{ ok: boolean; path?: string; id?: string; message: string }> {
  const { item, scope, root } = input
  const rawUrl = `https://raw.githubusercontent.com/${item.owner}/${item.repo}/HEAD/${item.path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`

  try {
    const rawMd = await fetchText(rawUrl, 15000)
    const normalized = normalizeAgentMarkdownToV2(rawMd, item.description || item.title)
    const saved = await saveAgent({
      root,
      scope,
      id: item.slug || item.title,
      content: normalized,
    })
    return jsonSafe({
      ok: true,
      path: saved.path,
      id: saved.id,
      message: `Agent "${saved.id}" installed at ${saved.path}`,
    })
  } catch (error) {
    return {
      ok: false,
      message: `Failed to install agent: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
