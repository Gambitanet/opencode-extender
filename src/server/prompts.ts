import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { OnlinePromptItem, PromptTemplate } from "../rpc.js"
import { configDir, jsonSafe } from "./fs.js"

const PROMPTS_FILE = () => join(configDir(), "extender-prompts.json")
const LEGACY_PROMPTS_FILE = () => join(configDir(), "tui-plus-prompts.json")
const ONLINE_CACHE_TTL_MS = 30 * 60_000

/** Built-in prompt templates written in English for optimal LLM quality and token efficiency. */
export const DEFAULT_PROMPTS: PromptTemplate[] = [
  {
    id: "p-review-git",
    title: "Review Git changes (PR review)",
    category: "Git",
    content:
      "Review the current repository changes (`git status` and `git diff`). Identify real bugs, regressions, edge cases, security risks, and clarity improvements ordered by severity, and propose concrete patches.",
    updatedAt: 1,
  },
  {
    id: "p-commit-msg",
    title: "Write Conventional Commit message",
    category: "Git",
    content:
      "Inspect the staged and unstaged changes in the repository and draft a concise Conventional Commits message (subject <=72 chars plus brief bullet points explaining why the change was made).",
    updatedAt: 2,
  },
  {
    id: "p-write-tests",
    title: "Write comprehensive tests and run them",
    category: "Quality",
    content:
      "Write unit and integration tests for the latest changes covering happy paths, invalid inputs, error handling, and boundary conditions. Run the test suite and ensure all tests pass reliably.",
    updatedAt: 3,
  },
  {
    id: "p-debug-root",
    title: "Root-cause debugging with evidence",
    category: "Debug",
    content:
      "Investigate the current issue to find the actual root cause using direct evidence from logs, stack traces, and source code before making edits. Explain why it happens and apply the minimal clean fix.",
    updatedAt: 4,
  },
  {
    id: "p-refactor-clean",
    title: "Refactor safely without behavior changes",
    category: "Code",
    content:
      "Refactor the recent code to remove duplication, simplify control flow, and improve readability while keeping external behavior identical. Run typechecks, linting, and tests afterwards.",
    updatedAt: 5,
  },
  {
    id: "p-explain-arch",
    title: "Explain project architecture",
    category: "Docs",
    content:
      "Give a concise architectural overview of this codebase: core modules, data flow, key dependencies, and primary entry points with exact file paths.",
    updatedAt: 6,
  },
  {
    id: "p-security-audit",
    title: "Quick security audit (OWASP)",
    category: "Security",
    content:
      "Audit the modified files or target module for real security vulnerabilities (injection, SSRF, path traversal, broken auth/authz, leaked secrets, XSS, race conditions). Filter out false positives and propose concrete remediations.",
    updatedAt: 7,
  },
  {
    id: "p-perf-profile",
    title: "Find bottlenecks and optimize performance",
    category: "Performance",
    content:
      "Analyze the target code for measurable bottlenecks (N+1 queries, blocking I/O, excessive allocations, unnecessary re-renders, redundant network/disk calls). Propose prioritized optimizations with impact vs complexity tradeoffs.",
    updatedAt: 8,
  },
  {
    id: "p-sql-optimize",
    title: "Optimize SQL query and indexes",
    category: "Data",
    content:
      "Review the SQL queries and schema involved: identify full table scans, inefficient joins, or missing composite indexes, and provide the optimized query along with the recommended index migration.",
    updatedAt: 9,
  },
  {
    id: "p-api-contract",
    title: "Design clean API contract (REST / RPC)",
    category: "Backend",
    content:
      "Design a consistent, well-typed API contract for this feature: endpoints/methods, input and output schemas, error codes, pagination, idempotency, and input validation rules.",
    updatedAt: 10,
  },
  {
    id: "p-ui-polish",
    title: "Polish UI, states, and accessibility",
    category: "Frontend",
    content:
      "Review the current screen or component to improve visual hierarchy, spacing, empty/loading/error states, keyboard navigation, and accessibility without adding clutter or breaking the existing style.",
    updatedAt: 11,
  },
  {
    id: "p-plan-feature",
    title: "Create step-by-step feature plan",
    category: "Architecture",
    content:
      "Before editing code, produce a concise engineering plan for this feature: requirements, exact files to modify, design tradeoffs, edge cases, and a step-by-step verification checklist.",
    updatedAt: 12,
  },
  {
    id: "p-fix-types",
    title: "Fix all type and linter errors",
    category: "Quality",
    content:
      "Run the project's typechecker and linter, group diagnostics by root cause, and fix them cleanly (avoiding `any` or unsafe suppressions) until all checks pass with zero errors.",
    updatedAt: 13,
  },
  {
    id: "p-readme-docs",
    title: "Update README and developer docs",
    category: "Docs",
    content:
      "Update the project documentation (README and developer guide) to accurately match the current codebase: installation, commands, configuration options, architecture, and reproducible examples.",
    updatedAt: 14,
  },
  {
    id: "p-docker-ci",
    title: "Review Dockerfile and CI/CD pipeline",
    category: "DevOps",
    content:
      "Review Dockerfiles and CI/CD workflows for inefficient layers, poor build caching, unnecessary root privileges, unsafe secret handling, or slow steps, and propose ready-to-apply improvements.",
    updatedAt: 15,
  },
  {
    id: "p-migrate-deps",
    title: "Safe library upgrade / migration plan",
    category: "Architecture",
    content:
      "Assess the breaking changes required to upgrade or migrate the specified dependency across this codebase: list every affected call site with file path and line, then apply the migration incrementally and verify.",
    updatedAt: 16,
  },
  {
    id: "p-bug-repro",
    title: "Write failing repro test before fixing bug",
    category: "Debug",
    content:
      "First write a minimal automated test that reproduces the reported bug and confirm it fails for the expected reason. Then implement the minimal fix and verify the new test and full suite pass.",
    updatedAt: 17,
  },
  {
    id: "p-summarize-diff",
    title: "Generate GitHub release notes from commits",
    category: "Git",
    content:
      "Inspect commits since the last tag (or recent changes) and draft crisp GitHub release notes grouped into New Features, Improvements, and Bug Fixes.",
    updatedAt: 18,
  },
]

async function readPromptsFile(): Promise<PromptTemplate[]> {
  try {
    let raw: string
    try {
      raw = await readFile(PROMPTS_FILE(), "utf8")
    } catch {
      raw = await readFile(LEGACY_PROMPTS_FILE(), "utf8")
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...DEFAULT_PROMPTS]
    return parsed
      .filter((item) => item && typeof item === "object" && typeof item.title === "string" && typeof item.content === "string")
      .map((item, idx) => ({
        id: typeof item.id === "string" && item.id ? item.id : `p-${idx + 1}`,
        title: String(item.title).trim(),
        category: typeof item.category === "string" && item.category.trim() ? item.category.trim() : "General",
        content: String(item.content),
        updatedAt: Number.isFinite(item.updatedAt) ? Number(item.updatedAt) : Date.now(),
      }))
  } catch {
    return [...DEFAULT_PROMPTS]
  }
}

async function writePromptsFile(list: PromptTemplate[]): Promise<void> {
  const file = PROMPTS_FILE()
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(list, null, 2)}\n`, "utf8")
}

export async function listPrompts(): Promise<{ prompts: PromptTemplate[] }> {
  const prompts = await readPromptsFile()
  return jsonSafe({ prompts })
}

export async function mergeDefaultPrompts(): Promise<{ added: number; prompts: PromptTemplate[] }> {
  const current = await readPromptsFile()
  const byId = new Map(current.map((p, idx) => [p.id, idx]))
  const existingTitles = new Set(current.map((p) => p.title.toLowerCase()))
  let added = 0
  for (const tpl of DEFAULT_PROMPTS) {
    const existingIdx = byId.get(tpl.id)
    if (existingIdx !== undefined) {
      // Refresh built-in template text to latest English version
      current[existingIdx] = { ...tpl, updatedAt: Date.now() }
      added++
      continue
    }
    if (existingTitles.has(tpl.title.toLowerCase())) continue
    current.push({ ...tpl, updatedAt: Date.now() })
    added++
  }
  if (added > 0) await writePromptsFile(current)
  return jsonSafe({ added, prompts: current })
}

export async function savePrompt(input: {
  id?: string
  title: string
  category?: string
  content: string
}): Promise<{ prompt: PromptTemplate; prompts: PromptTemplate[] }> {
  const title = input.title.trim()
  const content = input.content.trim()
  if (!title) throw new Error("Title cannot be empty")
  if (!content) throw new Error("Prompt content cannot be empty")

  const prompts = await readPromptsFile()
  const now = Date.now()
  const category = (input.category ?? "").trim() || "General"
  const existingIdx = input.id ? prompts.findIndex((p) => p.id === input.id) : -1

  let saved: PromptTemplate
  if (existingIdx >= 0) {
    saved = { ...prompts[existingIdx], title, category, content, updatedAt: now }
    prompts[existingIdx] = saved
  } else {
    saved = {
      id: `p-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      category,
      content,
      updatedAt: now,
    }
    prompts.unshift(saved)
  }

  await writePromptsFile(prompts)
  return jsonSafe({ prompt: saved, prompts })
}

export async function removePrompt(id: string): Promise<{ prompts: PromptTemplate[] }> {
  const prompts = (await readPromptsFile()).filter((p) => p.id !== id)
  await writePromptsFile(prompts)
  return jsonSafe({ prompts })
}

// ============================================================================
// ONLINE PROMPT SEARCH (awesome-chatgpt-prompts)
// ============================================================================

let onlinePromptsCache: { expires: number; items: OnlinePromptItem[] } | null = null

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ",") {
      row.push(field)
      field = ""
    } else if (ch === "\n") {
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else if (ch !== "\r") {
      field += ch
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

async function loadAwesomePrompts(): Promise<OnlinePromptItem[]> {
  if (onlinePromptsCache && Date.now() < onlinePromptsCache.expires) {
    return onlinePromptsCache.items
  }
  const res = await fetch("https://raw.githubusercontent.com/f/awesome-chatgpt-prompts/main/prompts.csv", {
    signal: AbortSignal.timeout(10000),
    headers: { "user-agent": "opencode-extender/1.0" },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const csv = await res.text()
  const rows = parseCsvRows(csv)
  const items: OnlinePromptItem[] = []
  for (let i = 1; i < rows.length; i++) {
    const [act = "", prompt = "", forDevs = ""] = rows[i]
    const title = act.trim()
    const content = prompt.trim()
    if (!title || !content) continue
    const isDev = forDevs.trim().toUpperCase() === "TRUE"
    items.push({
      id: `awesome-prompt:${i}`,
      title,
      category: isDev ? "Dev" : "General",
      content,
      source: "awesome-prompts",
      url: "https://github.com/f/awesome-chatgpt-prompts",
    })
  }
  if (items.length > 0) {
    onlinePromptsCache = { expires: Date.now() + ONLINE_CACHE_TTL_MS, items }
  }
  return items
}

export async function searchOnlinePrompts(query: string, limit = 30): Promise<{ items: OnlinePromptItem[]; warnings: string[] }> {
  const warnings: string[] = []
  let items: OnlinePromptItem[] = []
  try {
    items = await loadAwesomePrompts()
  } catch (error) {
    warnings.push(`awesome-prompts: ${error instanceof Error ? error.message : String(error)}`)
  }

  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9áéíóúñ_-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)

  const scored = items
    .map((item) => {
      if (tokens.length === 0) return { item, score: item.category === "Dev" ? 5 : 1 }
      const hayTitle = item.title.toLowerCase()
      const hayBody = item.content.toLowerCase()
      let score = 0
      for (const t of tokens) {
        if (hayTitle.includes(t)) score += 6
        else if (hayBody.includes(t)) score += 2
      }
      if (score > 0 && item.category === "Dev") score += 2
      return { item, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(Math.max(limit || 30, 5), 60))
    .map((entry) => entry.item)

  return jsonSafe({ items: scored, warnings })
}
