import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { OnlinePromptItem, PromptTemplate } from "../rpc.js"
import { configDir, jsonSafe } from "./fs.js"

const PROMPTS_FILE = () => join(configDir(), "extender-prompts.json")
const LEGACY_PROMPTS_FILE = () => join(configDir(), "tui-plus-prompts.json")
const ONLINE_CACHE_TTL_MS = 30 * 60_000

export const DEFAULT_PROMPTS: PromptTemplate[] = [
  {
    id: "p-review-git",
    title: "Revisar cambios Git (PR review)",
    category: "Git",
    content:
      "Revisa los cambios actuales del repositorio (git status y git diff). Señala bugs reales, regresiones, casos borde, riesgos de seguridad y mejoras de claridad, ordenados por prioridad, y propone parches concretos.",
    updatedAt: 1,
  },
  {
    id: "p-commit-msg",
    title: "Generar commit convencional limpio",
    category: "Git",
    content:
      "Analiza los cambios staged y unstaged del repositorio y redacta un mensaje de commit en formato Conventional Commits claro y preciso (título ≤72 caracteres + viñetas breves con el porqué del cambio).",
    updatedAt: 2,
  },
  {
    id: "p-write-tests",
    title: "Escribir tests completos y ejecutarlos",
    category: "Calidad",
    content:
      "Escribe tests unitarios y de integración para los últimos cambios, cubriendo caminos felices, entradas inválidas, errores y casos borde. Ejecútalos y asegúrate de que todos pasan sin flakiness.",
    updatedAt: 3,
  },
  {
    id: "p-debug-root",
    title: "Diagnosticar causa raíz con evidencia",
    category: "Debug",
    content:
      "Investiga el problema actual buscando la causa raíz real con evidencia directa en logs, trazas y código fuente antes de modificar nada. Explica exactamente por qué ocurre y aplica la corrección mínima y limpia.",
    updatedAt: 4,
  },
  {
    id: "p-refactor-clean",
    title: "Refactorizar sin romper comportamiento",
    category: "Código",
    content:
      "Refactoriza el código reciente para eliminar duplicación, simplificar flujos complejos y mejorar legibilidad manteniendo intacto el comportamiento externo. Verifica compilación, tipos y tests al terminar.",
    updatedAt: 5,
  },
  {
    id: "p-explain-arch",
    title: "Explicar arquitectura del proyecto",
    category: "Docs",
    content:
      "Explícame de forma concisa la arquitectura actual de este proyecto: módulos principales, flujo de datos, dependencias críticas y puntos de entrada clave con rutas exactas de archivos.",
    updatedAt: 6,
  },
  {
    id: "p-security-audit",
    title: "Auditoría rápida de seguridad (OWASP)",
    category: "Seguridad",
    content:
      "Audita los archivos modificados o el módulo indicado buscando vulnerabilidades reales (inyecciones, SSRF, path traversal, auth/autorización rota, secretos expuestos, XSS, race conditions). Descarta falsos positivos y propone mitigaciones concretas.",
    updatedAt: 7,
  },
  {
    id: "p-perf-profile",
    title: "Detectar cuellos de botella y optimizar",
    category: "Rendimiento",
    content:
      "Analiza el código objetivo en busca de cuellos de botella reales (N+1, bloqueos síncronos, asignaciones excesivas, re-renders innecesarios, E/S redundante). Propón optimizaciones medibles y compara impacto vs complejidad.",
    updatedAt: 8,
  },
  {
    id: "p-sql-optimize",
    title: "Optimizar consulta SQL e índices",
    category: "Datos",
    content:
      "Revisa las consultas SQL y el esquema implicado: identifica scans completos, joins ineficientes o falta de índices compuestos, y sugiere la consulta optimizada junto con la migración de índices recomendada.",
    updatedAt: 9,
  },
  {
    id: "p-api-contract",
    title: "Diseñar contrato API (REST / RPC)",
    category: "Backend",
    content:
      "Diseña un contrato de API limpio y consistente para la funcionalidad actual: endpoints/métodos, esquemas de entrada y salida tipados, códigos de error, paginación, idempotencia y validación.",
    updatedAt: 10,
  },
  {
    id: "p-ui-polish",
    title: "Pulir interfaz, estados y accesibilidad",
    category: "Frontend",
    content:
      "Revisa la pantalla o componente actual para mejorar jerarquía visual, espaciado, estados vacíos/carga/error, navegación por teclado y accesibilidad sin añadir ruido visual ni romper el diseño existente.",
    updatedAt: 11,
  },
  {
    id: "p-plan-feature",
    title: "Planificar feature paso a paso",
    category: "Arquitectura",
    content:
      "Antes de escribir código, elabora un plan técnico conciso para implementar la nueva funcionalidad: requisitos, archivos a tocar, riesgos, decisiones de diseño y plan de verificación paso a paso.",
    updatedAt: 12,
  },
  {
    id: "p-fix-types",
    title: "Corregir errores de tipos y linter",
    category: "Calidad",
    content:
      "Ejecuta el comprobador de tipos y linter del proyecto, agrupa los errores por causa raíz y corrígelos de forma estricta (evitando `any` o supresiones innecesarias) hasta dejar la verificación limpia.",
    updatedAt: 13,
  },
  {
    id: "p-readme-docs",
    title: "Redactar o actualizar README y docs",
    category: "Docs",
    content:
      "Actualiza la documentación (README / guía de desarrollo) para reflejar con exactitud el estado real del código: instalación, comandos, configuración, arquitectura y ejemplos reproducibles.",
    updatedAt: 14,
  },
  {
    id: "p-docker-ci",
    title: "Revisar Dockerfile y CI/CD",
    category: "DevOps",
    content:
      "Revisa los archivos de Docker y pipelines CI/CD buscando capas ineficientes, caché mal aprovechada, permisos excesivos (root), secretos mal gestionados o pasos lentos, y propone mejoras listas para aplicar.",
    updatedAt: 15,
  },
  {
    id: "p-migrate-deps",
    title: "Plan de migración segura de librería",
    category: "Arquitectura",
    content:
      "Evalúa los breaking changes necesarios para actualizar o migrar la dependencia indicada en este código: lista todos los usos afectados con ruta/línea y aplica la migración de forma incremental y verificable.",
    updatedAt: 16,
  },
  {
    id: "p-bug-repro",
    title: "Crear test de reproducción antes del fix",
    category: "Debug",
    content:
      "Primero escribe un test mínimo que reproduzca el bug reportado y comprueba que falla por la razón esperada. Después aplica el arreglo mínimo y verifica que el test pasa junto con el resto de la suite.",
    updatedAt: 17,
  },
  {
    id: "p-summarize-diff",
    title: "Resumir trabajo para release notes",
    category: "Git",
    content:
      "Inspecciona los commits recientes desde el último tag (o los últimos cambios) y genera unas release notes claras divididas en Novedades, Mejoras y Correcciones, listas para publicar en GitHub.",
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
  const existingIds = new Set(current.map((p) => p.id))
  const existingTitles = new Set(current.map((p) => p.title.toLowerCase()))
  let added = 0
  for (const tpl of DEFAULT_PROMPTS) {
    if (existingIds.has(tpl.id) || existingTitles.has(tpl.title.toLowerCase())) continue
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
  if (!title) throw new Error("El título no puede estar vacío")
  if (!content) throw new Error("El contenido del prompt no puede estar vacío")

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
// BÚSQUEDA ONLINE DE PROMPTS (awesome-chatgpt-prompts + catálogo de ingeniería)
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
