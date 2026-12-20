import { constants } from "node:fs"
import { access, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import type { BrowseEntry, BrowseResult, FsEntry } from "../rpc.js"
import { slugify } from "../shared.js"

export { slugify } from "../shared.js"

export function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function stripJsonComments(raw: string): string {
  return raw.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) => (match.startsWith('"') ? match : ""))
}

export function parseJsonc<T = Record<string, any>>(raw: string): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return JSON.parse(stripJsonComments(raw)) as T
  }
}

export function expandHome(value: string): string {
  const trimmed = value.trim()
  if (trimmed === "~") return homedir()
  if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2))
  return trimmed
}

export function configDir(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode")
}

/** Resuelve `rel` dentro de `root` y rechaza cualquier ruta que escape de la raíz. */
export function resolveInside(root: string, rel: string): { root: string; target: string } {
  const base = resolve(expandHome(root || "."))
  const target = resolve(base, (rel || "").replace(/^[/\\]+/, ""))
  if (target !== base && !target.startsWith(base + sep)) {
    throw new Error("Path outside project root")
  }
  return { root: base, target }
}

function toRelative(root: string, target: string): string {
  const rel = relative(root, target)
  if (!rel) return ""
  return sep === "\\" ? rel.split(sep).join("/") : rel
}

export async function listDir(root: string, rel: string): Promise<{ entries: FsEntry[] }> {
  const { root: base, target } = resolveInside(root, rel || "")
  const dirents = await readdir(target, { withFileTypes: true })
  const entries: FsEntry[] = []
  for (const dirent of dirents) {
    if (dirent.name === ".git") continue
    const child = join(target, dirent.name)
    let type: "file" | "directory" = dirent.isDirectory() ? "directory" : "file"
    let size: number | undefined
    try {
      const info = await stat(child)
      type = info.isDirectory() ? "directory" : "file"
      if (type === "file") size = info.size
    } catch {
      // enlaces rotos o sin permiso
    }
    const entry: FsEntry = { name: dirent.name, path: toRelative(base, child), type }
    if (size !== undefined) entry.size = size
    entries.push(entry)
  }
  entries.sort((left, right) => {
    if (left.type !== right.type) return left.type === "directory" ? -1 : 1
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" })
  })
  return jsonSafe({ entries })
}

/** Explorador de archivos libre para el popup navegador (+) de adjuntar archivos al chat. */
export async function browseDir(directory: string, showHidden = false): Promise<BrowseResult> {
  const home = homedir()
  const target = resolve(expandHome(directory || home))
  const info = await stat(target)
  const dir = info.isDirectory() ? target : dirname(target)
  const dirents = await readdir(dir, { withFileTypes: true })
  const entries: BrowseEntry[] = []

  for (const dirent of dirents) {
    const hidden = dirent.name.startsWith(".")
    if (hidden && !showHidden) continue
    const full = join(dir, dirent.name)
    let type: "file" | "directory" = dirent.isDirectory() ? "directory" : "file"
    let size = 0
    try {
      const st = await stat(full)
      type = st.isDirectory() ? "directory" : "file"
      size = type === "file" ? st.size : 0
    } catch {
      continue
    }
    entries.push({ name: dirent.name, path: full, type, size, hidden })
  }

  entries.sort((left, right) => {
    if (left.type !== right.type) return left.type === "directory" ? -1 : 1
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" })
  })

  const parentDir = dirname(dir)
  return jsonSafe({
    directory: dir,
    parent: parentDir !== dir ? parentDir : null,
    home,
    entries,
  })
}

export async function readTextFile(root: string, rel: string): Promise<{ content: string; binary?: boolean; size: number }> {
  const { target } = resolveInside(root, rel)
  const info = await stat(target)
  if (!info.isFile()) throw new Error("Not a file")
  const size = info.size
  if (size > 1_500_000) return { content: "", binary: true, size }
  const buffer = await readFile(target)
  if (buffer.includes(0)) return { content: "", binary: true, size }
  return { content: buffer.toString("utf8"), size }
}

export async function writeTextFile(root: string, rel: string, content: string): Promise<{ path: string }> {
  const { target } = resolveInside(root, rel)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, "utf8")
  return { path: rel }
}

export async function makeDir(root: string, rel: string): Promise<{ path: string }> {
  const { target } = resolveInside(root, rel)
  await mkdir(target, { recursive: true })
  return { path: rel }
}

export async function renamePath(root: string, from: string, to: string): Promise<{ path: string }> {
  const source = resolveInside(root, from)
  const destination = resolveInside(root, to)
  if (source.target === source.root) throw new Error("Cannot rename the project root")
  await mkdir(dirname(destination.target), { recursive: true })
  await rename(source.target, destination.target)
  return { path: to }
}

export async function removePath(root: string, rel: string): Promise<{ ok: boolean }> {
  const { root: base, target } = resolveInside(root, rel)
  if (target === base) throw new Error("Cannot delete the project root")
  await rm(target, { recursive: true, force: false })
  return { ok: true }
}

export async function createProjectDir(directory: string): Promise<{ directory: string }> {
  const target = resolve(expandHome(directory))
  if (!isAbsolute(target)) throw new Error("Path must be absolute")
  await mkdir(target, { recursive: true })
  return { directory: target }
}

function safeSessionID(sessionID: string): string {
  const cleaned = sessionID.replace(/[^a-zA-Z0-9_-]/g, "_")
  if (!cleaned) throw new Error("Invalid session")
  return cleaned
}

export type PlanScope = "session" | "project"

function projectPlansDir(root: string): string {
  return join(resolve(expandHome(root || ".")), ".opencode", "plans")
}

function projectPlanPath(root: string, sessionID: string): string {
  return join(projectPlansDir(root), `${safeSessionID(sessionID)}.md`)
}

function projectWidePlanPath(root: string): string {
  return join(resolve(expandHome(root || ".")), ".opencode", "plan.md")
}

function globalPlanPath(sessionID: string): string {
  return join(homedir(), ".opencode", "plan", `${safeSessionID(sessionID)}.md`)
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK)
    return true
  } catch {
    return false
  }
}

export async function getPlan(
  root: string,
  sessionID: string,
  scope: PlanScope = "session",
): Promise<{ exists: boolean; content: string; path: string }> {
  if (scope === "project") {
    if (!root) return { exists: false, content: "", path: "" }
    const target = projectWidePlanPath(root)
    if (await pathExists(target)) {
      return { exists: true, content: await readFile(target, "utf8"), path: target }
    }
    return { exists: false, content: "", path: target }
  }
  const id = safeSessionID(sessionID)
  const candidates: string[] = []
  if (root) candidates.push(projectPlanPath(root, id))
  candidates.push(globalPlanPath(id))
  for (const candidate of candidates) {
    if (await pathExists(candidate)) {
      const content = await readFile(candidate, "utf8")
      return { exists: true, content, path: candidate }
    }
  }
  return { exists: false, content: "", path: candidates[0] ?? globalPlanPath(id) }
}

export async function savePlan(
  root: string,
  sessionID: string,
  content: string,
  scope: PlanScope = "session",
): Promise<{ path: string }> {
  if (scope === "project") {
    if (!root) throw new Error("Project plan requires a project folder")
    const target = projectWidePlanPath(root)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, "utf8")
    return { path: target }
  }
  const id = safeSessionID(sessionID)
  const target = root ? projectPlanPath(root, id) : globalPlanPath(id)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, "utf8")
  return { path: target }
}

export async function createSkill(input: {
  root: string
  scope: "global" | "project"
  name: string
  description?: string
}): Promise<{ path: string }> {
  const slug = slugify(input.name)
  if (!slug) throw new Error("Invalid skill name")
  const title = input.name.trim() || slug
  const description = (input.description ?? "").trim() || `Skill ${title}`
  const base =
    input.scope === "project"
      ? join(resolve(expandHome(input.root || ".")), ".opencode", "skills")
      : join(configDir(), "skills")
  const dir = join(base, slug)
  const target = join(dir, "SKILL.md")
  if (await pathExists(target)) throw new Error(`Skill "${slug}" already exists`)
  await mkdir(dir, { recursive: true })
  const body = [
    "---",
    `name: ${JSON.stringify(slug)}`,
    `description: ${JSON.stringify(description.replace(/\r?\n/g, " "))}`,
    "---",
    "",
    `# ${title}`,
    "",
    description,
    "",
  ].join("\n")
  await writeFile(target, body, "utf8")
  return { path: target }
}

/** Crea o sobreescribe una skill local (útil para editar/clonar skills integradas skill://). */
export async function saveSkillOverride(input: {
  root: string
  scope: "global" | "project"
  name: string
  content: string
  mustNotExist?: boolean
}): Promise<{ path: string }> {
  const slug = slugify(input.name)
  if (!slug) throw new Error("Invalid skill name")
  const base =
    input.scope === "project" && input.root
      ? join(resolve(expandHome(input.root)), ".opencode", "skills")
      : join(configDir(), "skills")
  const dir = join(base, slug)
  const target = join(dir, "SKILL.md")
  if (input.mustNotExist && (await pathExists(target))) {
    throw new Error(`Skill "${slug}" already exists`)
  }
  await mkdir(dir, { recursive: true })
  await writeFile(target, input.content, "utf8")
  return { path: target }
}

/** Elimina de forma segura una skill local (solo dentro de carpetas skills de OpenCode). */
export async function removeSkillFile(input: { root: string; path: string }): Promise<{ ok: boolean }> {
  const target = resolve(expandHome(input.path))
  const fileName = target.split(sep).pop() ?? ""
  if (fileName.toLowerCase() !== "skill.md") {
    throw new Error("Only SKILL.md files inside OpenCode skills folders can be removed")
  }
  const allowedBases = [
    resolve(join(configDir(), "skills")),
    resolve(join(homedir(), ".opencode", "skills")),
    ...(input.root ? [resolve(join(resolve(expandHome(input.root)), ".opencode", "skills"))] : []),
  ]
  const skillDir = dirname(target)
  const inside = allowedBases.some((base) => skillDir !== base && skillDir.startsWith(base + sep))
  if (!inside) {
    throw new Error("Only skills inside OpenCode skills folders can be removed")
  }
  await rm(skillDir, { recursive: true, force: false })
  return { ok: true }
}
