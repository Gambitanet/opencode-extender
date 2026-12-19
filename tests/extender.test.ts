import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { locateAgent, normalizeAgentMarkdownToV2, removeAgent, saveAgent } from "../src/server/agents.js"
import { compactionPromptFor, normalizeCompaction, pruneCompactionMessages } from "../src/server/compaction.js"
import {
  createSkill,
  parseJsonc,
  pathExists,
  removeSkillFile,
  saveSkillOverride,
  slugify,
  stripJsonComments,
} from "../src/server/fs.js"
import { DEFAULT_PROMPTS } from "../src/server/prompts.js"
import {
  MAX_ATTACH_BYTES,
  applySkillFrontmatterName,
  buildAttachmentPromptText,
  isAttachSizeAllowed,
  splitAbsolutePath,
} from "../src/shared.js"
import { resolveLocale, setActiveLanguagePref, t, tr } from "../src/tui/i18n.js"
import { UI_TABS, resolveSidebarWidth, resolveTabWindow, tabCellWidth, tabShort } from "../src/tui/ui.js"
import { filterSelectOptions, matchesSearch, pathToFileUri } from "../src/tui/util.js"

async function withTempConfig(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "extender-test-"))
  const previous = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = dir
  try {
    await fn(dir)
  } finally {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = previous
    await rm(dir, { recursive: true, force: true })
  }
}

describe("sidebar width & UI tabs", () => {
  test("resolveSidebarWidth adapts automatically to terminal columns", () => {
    expect(resolveSidebarWidth(100, "auto")).toBe(42)
    expect(resolveSidebarWidth(115, "auto")).toBe(46)
    expect(resolveSidebarWidth(135, "auto")).toBe(52)
    expect(resolveSidebarWidth(155, "auto")).toBe(56)
    expect(resolveSidebarWidth(180, "auto")).toBe(60)
  })

  test("resolveSidebarWidth clamps custom width safely", () => {
    expect(resolveSidebarWidth(160, 64)).toBe(64)
    expect(resolveSidebarWidth(160, 20)).toBe(36)
    expect(resolveSidebarWidth(100, 80)).toBe(55)
  })

  test("UI_TABS uses Session/Sesión and fits in one row on default width", () => {
    expect(UI_TABS.map((t) => t.shortEn)).toEqual(["Session", "Agent", "MCP", "Skill", "Files", "Git", "Run"])
    expect(UI_TABS.map((t) => t.shortEs)).toEqual(["Sesión", "Agent", "MCP", "Skill", "Files", "Git", "Run"])
    expect(tabShort(UI_TABS[0], "en")).toBe("Session")
    expect(tabShort(UI_TABS[0], "es")).toBe("Sesión")
    expect(resolveTabWindow(UI_TABS, 40, "sessions", "en").overflow).toBe(false)
  })

  test("resolveTabWindow scrolls horizontally and keeps active tab visible when narrow", () => {
    const first = resolveTabWindow(UI_TABS, 34, "sessions", "en")
    expect(first.overflow).toBe(true)
    expect(first.hasRight).toBe(true)
    expect(first.visible[0].id).toBe("sessions")
    const usedFirst =
      first.visible.reduce((sum, tab) => sum + tabCellWidth(tab, tab.id === "sessions", "en"), 0) +
      Math.max(0, first.visible.length - 1)
    expect(usedFirst).toBeLessThanOrEqual(34 - 2)

    const last = resolveTabWindow(UI_TABS, 34, "runtime", "es")
    expect(last.overflow).toBe(true)
    expect(last.hasLeft).toBe(true)
    expect(last.visible.some((tab) => tab.id === "runtime")).toBe(true)
    const usedLast =
      last.visible.reduce((sum, tab) => sum + tabCellWidth(tab, tab.id === "runtime", "es"), 0) +
      Math.max(0, last.visible.length - 1)
    expect(usedLast).toBeLessThanOrEqual(34 - 2)

    expect(resolveTabWindow(UI_TABS, 38, "sessions", "es").overflow).toBe(false)
    expect(resolveTabWindow(UI_TABS, 38, "sessions", "en").overflow).toBe(true)
  })

  test("normalizeAgentMarkdownToV2 produces clean V2 frontmatter without legacy fields", () => {
    const raw = `---\nname: sql-pro\ndescription: SQL tuning expert\ntools: Read, Bash\n---\n\n# SQL Pro\nOptimize queries.`
    const out = normalizeAgentMarkdownToV2(raw, "Fallback")
    expect(out).toContain('description: "SQL tuning expert"')
    expect(out).toContain("mode: all")
    expect(out).not.toContain("tools:")
    expect(out).toContain("# SQL Pro")
  })
})

describe("i18n locale resolution", () => {
  test("resolveLocale honors explicit en and es preferences", () => {
    expect(resolveLocale("en")).toBe("en")
    expect(resolveLocale("es")).toBe("es")
    expect(tr("en", "Settings", "Ajustes")).toBe("Settings")
    expect(tr("es", "Settings", "Ajustes")).toBe("Ajustes")
  })
})

describe("built-in prompts & compaction (English)", () => {
  test("provides 18 English built-in prompt templates", () => {
    expect(DEFAULT_PROMPTS.length).toBe(18)
    for (const p of DEFAULT_PROMPTS) {
      expect(p.id.startsWith("p-")).toBe(true)
      expect(p.title.length).toBeGreaterThan(5)
      expect(p.content.length).toBeGreaterThan(40)
    }
  })

  test("compaction normalizes values and prunes old heavy tool outputs", () => {
    const cfg = normalizeCompaction({ strategy: "economy", autoTokenThreshold: 150000, autoPercentThreshold: 999 })
    expect(cfg.autoPercentThreshold).toBe(95)
    expect(compactionPromptFor("economy", 4)).toContain("Maximum savings")

    const messages = [
      { role: "tool", content: "x".repeat(5000) },
      { role: "user", content: "keep recent" },
    ]
    const saved = pruneCompactionMessages(messages, 1)
    expect(saved).toBeGreaterThan(2000)
    expect(messages[0].content.length).toBeLessThan(2200)
    expect(messages[1].content).toBe("keep recent")
    expect(messages[0].content).toContain("pruned")
    expect(messages[0].content).not.toMatch(/podad|Compactar/)
  })
})

describe("JSONC & search helpers", () => {
  test("parseJsonc strips single-line and block comments while keeping URLs in strings", () => {
    const raw = `{\n  // comment\n  "url": "https://example.com/a//b",\n  /* block */\n  "ok": true\n}`
    expect(stripJsonComments(raw)).not.toContain("/* block */")
    expect(parseJsonc<{ url: string; ok: boolean }>(raw)).toEqual({
      url: "https://example.com/a//b",
      ok: true,
    })
  })

  test("matchesSearch & filterSelectOptions filter case-insensitively and preserve pinned options", () => {
    expect(matchesSearch("git", "Review Git changes")).toBe(true)
    expect(matchesSearch("rust", "Review Git changes")).toBe(false)
    const opts = [
      { title: "Create with AI", value: "__ai__", category: "ACTIONS" },
      { title: "Review Git changes", value: "p-git", category: "GIT" },
      { title: "Optimize SQL", value: "p-sql", category: "DATA" },
    ]
    const filtered = filterSelectOptions("sql", opts, new Set(["__ai__"]))
    expect(filtered.map((o) => o.value)).toEqual(["__ai__", "p-sql"])
  })
})

describe("shared helpers (attachments, skills, paths)", () => {
  test("enforces the 20 MB per-file attachment limit", () => {
    expect(isAttachSizeAllowed(0)).toBe(true)
    expect(isAttachSizeAllowed(MAX_ATTACH_BYTES)).toBe(true)
    expect(isAttachSizeAllowed(MAX_ATTACH_BYTES + 1)).toBe(false)
    expect(isAttachSizeAllowed(-1)).toBe(false)
    expect(isAttachSizeAllowed(Number.NaN)).toBe(false)
  })

  test("auto attachment prompt is always English", () => {
    expect(buildAttachmentPromptText([])).toBe("")
    expect(buildAttachmentPromptText(["report.pdf"])).toBe("Attached file: report.pdf")
    expect(buildAttachmentPromptText(["a.png", "b.txt"])).toBe("Attached 2 files: a.png, b.txt")
    expect(buildAttachmentPromptText(["a.png"])).not.toContain("Adjunto")
  })

  test("applySkillFrontmatterName rewrites existing name and escapes new frontmatter", () => {
    const raw = `---\nname: old-skill\ndescription: "Old desc"\nmode: all\n---\n\n# Body\nKeep me.`
    const renamed = applySkillFrontmatterName(raw, "My New Skill")
    expect(renamed).toContain('name: "my-new-skill"')
    expect(renamed).toContain('description: "Old desc"')
    expect(renamed).toContain("mode: all")
    expect(renamed).toContain("Keep me.")

    const noFm = applySkillFrontmatterName("# Bare skill\nDo things.", "Bare Skill", 'Say "hi": now')
    expect(noFm).toMatch(/^---\nname: "bare-skill"\ndescription: "Say \\"hi\\": now"\n---\n/)
    expect(noFm).toContain("# Bare skill")
  })

  test("slugify normalizes accents and separators", () => {
    expect(slugify("  Árbol de Decisión!! ")).toBe("arbol-de-decision")
    expect(slugify("already-good_id")).toBe("already-good-id")
  })

  test("splitAbsolutePath handles POSIX and Windows paths", () => {
    expect(splitAbsolutePath("/home/user/skills/demo/SKILL.md")).toEqual({
      root: "/home/user/skills/demo",
      name: "SKILL.md",
    })
    expect(splitAbsolutePath("/SKILL.md")).toEqual({ root: "/", name: "SKILL.md" })
    expect(splitAbsolutePath("C:\\Users\\me\\agents\\my_agent.md")).toEqual({
      root: "C:\\Users\\me\\agents",
      name: "my_agent.md",
    })
    expect(splitAbsolutePath("C:/Users/me/agents/a.md")).toEqual({ root: "C:/Users/me/agents", name: "a.md" })
    expect(splitAbsolutePath("C:\\SKILL.md")).toEqual({ root: "C:/", name: "SKILL.md" })
  })

  test("pathToFileUri encodes spaces and keeps Windows drive colons intact", () => {
    expect(pathToFileUri("/home/a b/c.pdf")).toBe("file:///home/a%20b/c.pdf")
    expect(pathToFileUri("C:\\Users\\A B\\file.txt")).toBe("file:///C:/Users/A%20B/file.txt")
    expect(pathToFileUri("C:/Users/me/file.txt")).toBe("file:///C:/Users/me/file.txt")
  })
})

describe("agent markdown ID preservation & safety", () => {
  test("save/locate/remove keep underscores and uppercase in existing IDs", async () => {
    const root = await mkdtemp(join(tmpdir(), "extender-agents-"))
    try {
      const saved = await saveAgent({
        root,
        scope: "project",
        id: "My_Agent",
        content: "---\ndescription: Test\nmode: all\n---\nBody",
      })
      const expected = join(root, ".opencode", "agents", "My_Agent.md")
      expect(saved.path).toBe(expected)
      expect(saved.id).toBe("My_Agent")
      expect((await pathExists(expected))).toBe(true)

      const located = await locateAgent({ root, id: "My_Agent" })
      expect(located.exists).toBe(true)
      expect(located.path).toBe(expected)
      expect(located.content).toContain("Body")

      const removed = await removeAgent({ root, id: "My_Agent" })
      expect(removed.ok).toBe(true)
      expect(await pathExists(expected)).toBe(false)
      expect((await locateAgent({ root, id: "My_Agent" })).exists).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("locate/remove also find legacy slugged agent files", async () => {
    const root = await mkdtemp(join(tmpdir(), "extender-agents-legacy-"))
    try {
      const agentsDir = join(root, ".opencode", "agents")
      await mkdir(agentsDir, { recursive: true })
      const legacy = join(agentsDir, "my-agent.md")
      await writeFile(legacy, "---\ndescription: Legacy\nmode: all\n---\nBody", "utf8")
      const located = await locateAgent({ root, id: "My_Agent" })
      expect(located.exists).toBe(true)
      expect(located.path).toBe(legacy)
      const removed = await removeAgent({ root, id: "My_Agent" })
      expect(removed.ok).toBe(true)
      expect(await pathExists(legacy)).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("unsafe path traversal IDs are slugged inside the agents directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "extender-agents-safe-"))
    try {
      const saved = await saveAgent({
        root,
        scope: "project",
        id: "../../evil/My Agent",
        content: "---\ndescription: Safe\nmode: all\n---\nBody",
      })
      const base = join(root, ".opencode", "agents")
      expect(saved.path.startsWith(base + sep)).toBe(true)
      expect(saved.path).toBe(join(base, "evil", "my-agent.md"))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe("skill file operations (global config)", () => {
  test("createSkill escapes YAML frontmatter and rejects duplicates", async () => {
    await withTempConfig(async (configHome) => {
      const created = await createSkill({
        root: "",
        scope: "global",
        name: "My Skill",
        description: 'Say "hi": now\nnext line',
      })
      expect(created.path).toBe(join(configHome, "opencode", "skills", "my-skill", "SKILL.md"))
      const content = await readFile(created.path, "utf8")
      expect(content).toContain('name: "my-skill"')
      expect(content).toContain('description: "Say \\"hi\\": now next line"')
      const fmLines = content.split("---\n")[1].trim().split("\n")
      expect(fmLines).toHaveLength(2)
      await expect(
        createSkill({ root: "", scope: "global", name: "My Skill", description: "dup" }),
      ).rejects.toThrow(/already exists/)
    })
  })

  test("saveSkillOverride honors mustNotExist and removeSkillFile only deletes SKILL.md skills", async () => {
    await withTempConfig(async (configHome) => {
      const saved = await saveSkillOverride({
        root: "",
        scope: "global",
        name: "Demo",
        content: '---\nname: "demo"\n---\nHi',
      })
      await expect(
        saveSkillOverride({ root: "", scope: "global", name: "Demo", content: "x", mustNotExist: true }),
      ).rejects.toThrow(/already exists/)
      await expect(
        saveSkillOverride({ root: "", scope: "global", name: "Demo", content: '---\nname: "demo"\n---\nBye' }),
      ).resolves.toEqual({ path: saved.path })

      const otherDir = join(configHome, "opencode", "skills", "other")
      await mkdir(otherDir, { recursive: true })
      await writeFile(join(otherDir, "notes.md"), "keep", "utf8")
      await expect(removeSkillFile({ root: "", path: join(otherDir, "notes.md") })).rejects.toThrow(
        /Only SKILL.md/,
      )

      const outside = join(configHome, "elsewhere", "SKILL.md")
      await mkdir(join(configHome, "elsewhere"), { recursive: true })
      await writeFile(outside, "keep", "utf8")
      await expect(removeSkillFile({ root: "", path: outside })).rejects.toThrow(/Only skills inside/)

      await expect(removeSkillFile({ root: "", path: saved.path })).resolves.toEqual({ ok: true })
      expect(await pathExists(join(configHome, "opencode", "skills", "demo"))).toBe(false)
      expect(await pathExists(join(otherDir, "notes.md"))).toBe(true)
    })
  })
})

describe("i18n active language setters", () => {
  test("t() follows the active UI language and resets to auto", () => {
    const prev = resolveLocale("auto")
    try {
      setActiveLanguagePref("es")
      expect(t("Settings", "Ajustes")).toBe("Ajustes")
      setActiveLanguagePref("en")
      expect(t("Settings", "Ajustes")).toBe("Settings")
    } finally {
      setActiveLanguagePref("auto")
    }
    expect(resolveLocale("auto")).toBe(prev)
  })
})
