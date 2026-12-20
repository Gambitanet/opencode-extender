/**
 * Helpers puros compartidos entre servidor y TUI (sin dependencias de Node ni de OpenTUI).
 */

/** Límite por archivo al adjuntar desde el navegador [+] (20 MB). */
export const MAX_ATTACH_BYTES = 20 * 1024 * 1024

export function isAttachSizeAllowed(size: number): boolean {
  return Number.isFinite(size) && size >= 0 && size <= MAX_ATTACH_BYTES
}

/** Texto (en inglés, para el modelo) que acompaña a los archivos adjuntos cuando el usuario no escribe nada. */
export function buildAttachmentPromptText(names: string[]): string {
  if (names.length === 0) return ""
  if (names.length === 1) return `Attached file: ${names[0]}`
  return `Attached ${names.length} files: ${names.join(", ")}`
}

/** Slug estable para ids de skills, MCP y worktrees (ASCII, minúsculas, guiones). */
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

function yamlString(value: string): string {
  // JSON.stringify produce un escalar YAML de doble comilla válido y escapa comillas, saltos y ":"
  return JSON.stringify(value.replace(/\r?\n/g, " ").trim())
}

/**
 * Garantiza que el frontmatter de un `SKILL.md` tenga `name: "<slug>"` (p. ej. al duplicar una skill).
 * Si el contenido no empieza por frontmatter, lo añade con name + description opcional.
 */
export function applySkillFrontmatterName(content: string, name: string, fallbackDescription?: string): string {
  const slug = slugify(name) || "skill"
  const normalized = content.replace(/\r\n/g, "\n")
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (fmMatch) {
    const lines = fmMatch[1].split("\n")
    const out: string[] = []
    let replaced = false
    for (const line of lines) {
      if (/^\s*name\s*:/.test(line)) {
        if (!replaced) {
          out.push(`name: ${yamlString(slug)}`)
          replaced = true
        }
        continue
      }
      out.push(line)
    }
    if (!replaced) out.unshift(`name: ${yamlString(slug)}`)
    const body = fmMatch[2]
    return `---\n${out.join("\n")}\n---\n${body}`
  }
  const desc = yamlString(fallbackDescription?.trim() || `Skill ${slug}`)
  const body = normalized.trim()
  return `---\nname: ${yamlString(slug)}\ndescription: ${desc}\n---\n\n${body || `# ${slug}\n`}\n`
}

/** Nombre de carpeta seguro para un proyecto nuevo (evita separadores y caracteres problemáticos). */
export function projectFolderName(name: string): string {
  return name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "") || "proyecto"
}

/** Ruta por defecto para un proyecto nuevo a partir de su nombre: ~/Project/<nombre limpio>. */
export function defaultProjectDirectory(name: string): string {
  return `~/Project/${projectFolderName(name)}`
}

/**
 * Divide una ruta absoluta local (POSIX o Windows) en `root` + `name` para usar con
 * `rpc.readFile/writeFile` sin depender de `node:path` en el bundle de la TUI.
 */
export function splitAbsolutePath(filePath: string): { root: string; name: string } {
  const trimmed = filePath.replace(/[/\\]+$/, "")
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"))
  if (idx < 0) return { root: ".", name: trimmed }
  const root = trimmed.slice(0, idx)
  const name = trimmed.slice(idx + 1)
  const rootDir = root || "/"
  return { root: /^[A-Za-z]:$/.test(rootDir) ? `${rootDir}/` : rootDir, name }
}
