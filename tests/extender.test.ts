import { describe, expect, test } from "bun:test"
import { normalizeAgentMarkdownToV2 } from "../src/server/agents.js"
import { compactionPromptFor, normalizeCompaction, pruneCompactionMessages } from "../src/server/compaction.js"
import { parseJsonc, stripJsonComments } from "../src/server/fs.js"
import { DEFAULT_PROMPTS } from "../src/server/prompts.js"
import { resolveLocale, tr } from "../src/tui/i18n.js"
import { UI_TABS, resolveSidebarWidth } from "../src/tui/ui.js"
import { filterSelectOptions, matchesSearch } from "../src/tui/util.js"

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

  test("UI_TABS includes Agent and Files and fits in one row", () => {
    const shorts = UI_TABS.map((t) => t.short)
    expect(shorts).toEqual(["Ses", "Agent", "MCP", "Skill", "Files", "Git", "Run"])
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
