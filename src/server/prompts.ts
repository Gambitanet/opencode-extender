import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { PromptTemplate } from "../rpc.js"
import { configDir, jsonSafe } from "./fs.js"

const PROMPTS_FILE = () => join(configDir(), "tui-plus-prompts.json")

const DEFAULT_PROMPTS: PromptTemplate[] = [
  {
    id: "p-review-git",
    title: "Revisar cambios Git",
    category: "Git",
    content: "Revisa los cambios actuales del repositorio (git status y git diff), señala posibles bugs, casos borde o mejoras de claridad y propone correcciones concretas.",
    updatedAt: 1,
  },
  {
    id: "p-write-tests",
    title: "Escribir tests completos",
    category: "Calidad",
    content: "Escribe tests unitarios e integración para los últimos cambios, cubriendo casos felices, errores y bordes, y ejecútalos para confirmar que pasan.",
    updatedAt: 2,
  },
  {
    id: "p-debug-root",
    title: "Diagnosticar causa raíz",
    category: "Debug",
    content: "Analiza el problema actual buscando la causa raíz real con evidencia en logs y código antes de tocar nada. Propón la solución mínima y limpia.",
    updatedAt: 3,
  },
  {
    id: "p-refactor-clean",
    title: "Refactorizar sin romper",
    category: "Código",
    content: "Refactoriza el código reciente para reducir duplicación y mejorar legibilidad manteniendo intacto el comportamiento. Verifica compilación y tests al terminar.",
    updatedAt: 4,
  },
  {
    id: "p-explain-arch",
    title: "Explicar arquitectura",
    category: "Docs",
    content: "Explícame de forma concisa la arquitectura actual de este proyecto: módulos principales, flujo de datos y puntos de entrada clave.",
    updatedAt: 5,
  },
]

async function readPromptsFile(): Promise<PromptTemplate[]> {
  try {
    const raw = await readFile(PROMPTS_FILE(), "utf8")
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
