import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { locateAgent, normalizeAgentMarkdownToV2, removeAgent, saveAgent } from "../src/server/agents.js"
import {
  clonePrunableMessages,
  compactionPromptFor,
  normalizeCompaction,
  pruneCompactionMessages,
  pruneProactiveMessages,
} from "../src/server/compaction.js"
import { resolveCompactionPolicy } from "../src/compaction-policy.js"
import {
  createSkill,
  parseJsonc,
  pathExists,
  readTextFile,
  removeSkillFile,
  saveSkillOverride,
  slugify,
  stripJsonComments,
  writeTextFile,
} from "../src/server/fs.js"
import { DEFAULT_PROMPTS } from "../src/server/prompts.js"
import {
  MAX_ATTACH_BYTES,
  applySkillFrontmatterName,
  buildAttachmentPromptText,
  defaultProjectDirectory,
  isAttachSizeAllowed,
  projectFolderName,
  splitAbsolutePath,
} from "../src/shared.js"
import { resolveLocale, setActiveLanguagePref, t, tr } from "../src/tui/i18n.js"
import {
  closedTabList,
  popClosedTab,
  pushClosedTab,
  removeClosedTab,
  resetClosedTabHistory,
  selectTabsToClose,
  trackOpenTabs,
} from "../src/tui/tabs.js"
import { closeTabs, closeTabsByMode, reopenClosedTab } from "../src/tui/tab-actions.js"
import { UI_TABS, resolveSidebarWidth, resolveTabWindow, tabCellWidth, tabShort } from "../src/tui/ui.js"
import { errorMessage, filterSelectOptions, matchesSearch, pathToFileUri } from "../src/tui/util.js"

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

describe("session tab management", () => {
  const tabs = [
    { sessionID: "a", title: "A" },
    { sessionID: "b", title: "B" },
    { sessionID: "c", title: "C" },
    { sessionID: "d", title: "D" },
  ]

  test("selectTabsToClose implements Firefox-like close ranges", () => {
    expect(selectTabsToClose(tabs, "c", "others")).toEqual(["a", "b", "d"])
    expect(selectTabsToClose(tabs, "c", "left")).toEqual(["a", "b"])
    expect(selectTabsToClose(tabs, "c", "right")).toEqual(["d"])
    expect(selectTabsToClose(tabs, "a", "left")).toEqual([])
    expect(selectTabsToClose(tabs, "d", "right")).toEqual([])
    expect(selectTabsToClose(tabs, "c", "all")).toEqual(["a", "b", "c", "d"])
    expect(selectTabsToClose(tabs, "missing", "others")).toEqual([])
  })

  test("trackOpenTabs records closures and popClosedTab returns the latest", () => {
    resetClosedTabHistory()
    trackOpenTabs(tabs)
    trackOpenTabs(tabs.slice(0, 3))
    trackOpenTabs(tabs.slice(0, 1))
    expect(closedTabList().map((tab) => tab.sessionID)).toEqual(["d", "b", "c"])
    expect(popClosedTab()?.sessionID).toBe("c")
    expect(closedTabList().map((tab) => tab.sessionID)).toEqual(["d", "b"])
    resetClosedTabHistory()
  })

  test("removeClosedTab forgets deleted sessions", () => {
    resetClosedTabHistory()
    trackOpenTabs(tabs)
    trackOpenTabs(tabs.slice(0, 2))
    removeClosedTab("c")
    removeClosedTab("missing")
    expect(closedTabList().map((tab) => tab.sessionID)).toEqual(["d"])
    resetClosedTabHistory()
  })

  const createTabContext = () => {
    const closed: string[] = []
    const focused: string[] = []
    const toasts: Array<{ message: string }> = []
    const current = tabs.map((tab) => ({ ...tab }))
    const ctx: any = {
      ui: {
        tabs: {
          enabled: () => true,
          list: () => current,
          close: (id: string) => {
            const index = current.findIndex((tab) => tab.sessionID === id)
            if (index < 0) return false
            current.splice(index, 1)
            closed.push(id)
            return true
          },
          focus: (id: string) => {
            focused.push(id)
            return current.some((tab) => tab.sessionID === id)
          },
        },
        toast: { show: (toast: { message: string }) => toasts.push(toast) },
        router: { navigate: () => undefined },
      },
      data: { session: { list: () => current.map((tab) => ({ id: tab.sessionID, title: tab.title })) } },
    }
    return { ctx, closed, focused, toasts }
  }

  test("closeTabsByMode closes Firefox-like ranges and reports multi-close", () => {
    const { ctx, closed, toasts } = createTabContext()
    closeTabsByMode(ctx, "c", "others", "es")
    expect(closed).toEqual(["a", "b", "d"])
    expect(toasts.map((toast) => toast.message)).toEqual(["3 pestañas cerradas"])

    const single = createTabContext()
    closeTabs(single.ctx, ["b"], "en")
    expect(single.closed).toEqual(["b"])
    expect(single.toasts).toHaveLength(0)
  })

  test("reopenClosedTab restores the latest live session and reports empty history", () => {
    resetClosedTabHistory()
    const empty = createTabContext()
    reopenClosedTab(empty.ctx, "es")
    expect(empty.focused).toEqual([])
    expect(empty.toasts.map((toast) => toast.message)).toEqual(["No hay pestañas cerradas recientes que reabrir"])

    pushClosedTab({ sessionID: "gone", title: "Gone" })
    pushClosedTab({ sessionID: "c", title: "C" })
    const restored = createTabContext()
    reopenClosedTab(restored.ctx, "en")
    expect(restored.focused).toEqual(["c"])
    expect(restored.toasts).toHaveLength(0)
    expect(closedTabList().map((tab) => tab.sessionID)).toEqual(["gone"])
    resetClosedTabHistory()
  })

  test("projectFolderName/defaultProjectDirectory sanitize names and build ~/Project/<name>", () => {
    expect(projectFolderName("  Mi Proyecto  ")).toBe("Mi Proyecto")
    expect(projectFolderName("a/b:c")).toBe("a-b-c")
    expect(projectFolderName("..")).toBe("proyecto")
    expect(defaultProjectDirectory("  Mi Proyecto  ")).toBe("~/Project/Mi Proyecto")
    expect(defaultProjectDirectory("a/b:c")).toBe("~/Project/a-b-c")
    expect(defaultProjectDirectory("..")).toBe("~/Project/proyecto")
  })

  test("errorMessage handles RPC plain objects and nested causes", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom")
    expect(errorMessage({ type: "RPCError", message: "Ruta fuera del proyecto", data: {} })).toBe("Ruta fuera del proyecto")
    expect(errorMessage({ data: { message: "Nested failure" } })).toBe("Nested failure")
    expect(errorMessage(new Error("outer", { cause: new Error("inner") }))).toContain("inner")
    expect(errorMessage(null)).toBe("")
    expect(errorMessage({ code: 500 })).not.toBe("[object Object]")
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

describe("compaction policy & proactive pruning", () => {
  const base = () => normalizeCompaction({})
  const model = (overrides: Record<string, any> = {}) => ({
    limit: { context: 200_000, output: 8_192 },
    cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
    ...overrides,
  })

  test("resolveCompactionPolicy picks profiles by model window and price", () => {
    const balanced = resolveCompactionPolicy(base(), model())
    expect(balanced.mode).toBe("auto")
    expect(balanced.profile).toBe("balanced")
    expect(balanced.strategy).toBe("economy")
    expect(balanced.thresholdTokens).toBe(128_531)
    expect(balanced.thresholdPercent).toBe(64)
    expect(balanced.proactivePrune).toBe(true)
    expect(balanced.pruneLevel).toBe("light")
    expect(balanced.auto).toBe(true)
    expect(balanced.minTokens).toBe(20_000)

    const free = resolveCompactionPolicy(base(), model({ cost: [] }))
    expect(free.profile).toBe("performance")
    expect(free.proactivePrune).toBe(false)
    expect(free.pruneLevel).toBe("off")
    expect(free.thresholdTokens).toBe(174_435)

    const expensive = resolveCompactionPolicy(base(), model({ cost: [{ input: 15, output: 30 }] }))
    expect(expensive.profile).toBe("economy")
    expect(expensive.strategy).toBe("micro")
    expect(expensive.pruneLevel).toBe("aggressive")
    expect(expensive.thresholdTokens).toBe(91_808)
    expect(expensive.proactivePrune).toBe(true)

    const tiered = resolveCompactionPolicy(
      base(),
      model({ cost: [{ input: 1, output: 2 }, { tier: { type: "context", size: 100_000 }, input: 2, output: 4 }] }),
    )
    expect(tiered.thresholdTokens).toBe(91_808)
    expect(tiered.priceTierLimit).toBe(100_000)
  })

  test("prune/custom/manual modes and normalizeCompaction respect new fields", () => {
    const prune = resolveCompactionPolicy({ ...base(), mode: "prune" }, model())
    expect(prune.profile).toBe("prune")
    expect(prune.auto).toBe(false)
    expect(prune.thresholdTokens).toBe(0)
    expect(prune.thresholdPercent).toBe(0)
    expect(prune.proactivePrune).toBe(true)
    expect(prune.pruneLevel).toBe("aggressive")

    const custom = resolveCompactionPolicy(
      { ...base(), mode: "custom", proactivePrune: false, useSmallModel: false },
      model(),
    )
    expect(custom.profile).toBe("custom")
    expect(custom.usePercentThreshold).toBe(true)
    expect(custom.thresholdTokens).toBe(150_000)
    expect(custom.proactivePrune).toBe(false)
    expect(custom.pruneLevel).toBe("off")
    expect(custom.useSmallModel).toBe(false)

    const manual = resolveCompactionPolicy({ ...base(), mode: "manual" }, model())
    expect(manual.profile).toBe("manual")
    expect(manual.auto).toBe(false)
    expect(manual.usePercentThreshold).toBe(true)
    expect(manual.proactivePrune).toBe(false)

    const normalized = normalizeCompaction({ mode: "bogus", proactivePrune: false, keepRecentTurns: 99 })
    expect(normalized.mode).toBe("auto")
    expect(normalized.proactivePrune).toBe(false)
    expect(normalized.keepRecentTurns).toBe(12)
  })

  test("pruneProactiveMessages trims only old outputs and keeps history intact", () => {
    const original = [
      { role: "tool", content: "x".repeat(5_000) },
      { role: "user", content: "recent enough" },
      { role: "assistant", content: "a" },
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
    ]
    const cloned = clonePrunableMessages(original)
    const saved = pruneProactiveMessages(cloned, "aggressive")
    expect(saved).toBeGreaterThan(3_000)
    expect(cloned[0].content.length).toBeLessThan(1_400)
    expect(cloned[0].content).toContain("pruned")
    expect(cloned[1].content).toBe("recent enough")
    expect(original[0].content.length).toBe(5_000)
    expect(original[1].content).toBe("recent enough")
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

      // Guardado real desde el editor de skills (split absoluto → root + nombre de archivo).
      const parts = splitAbsolutePath(created.path)
      const updated = '---\nname: "my-skill"\n---\n\nEditada desde el editor\n'
      await writeTextFile(parts.root, parts.name, updated)
      const roundTrip = await readTextFile(parts.root, parts.name)
      expect(roundTrip.content).toBe(updated)
      expect(roundTrip.binary).toBeUndefined()
      expect(await readFile(created.path, "utf8")).toBe(updated)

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
