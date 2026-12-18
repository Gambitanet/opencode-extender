const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
})

const text = { type: "string" as const }
const number = { type: "number" as const }
const bool = { type: "boolean" as const }
const anyObj = { type: "object" as const, additionalProperties: true }

export type CompactionStrategy = "economy" | "balanced" | "prune" | "micro"

export interface CompactionConfig {
  strategy: CompactionStrategy
  auto: boolean
  autoTokenThreshold: number
  autoPercentThreshold: number
  pruneBeforeCompact: boolean
  useSmallModel: boolean
  keepRecentTurns: number
}

export interface FsEntry {
  name: string
  path: string
  type: "file" | "directory"
  size?: number
}

export interface BrowseEntry {
  name: string
  path: string
  type: "file" | "directory"
  size: number
  hidden: boolean
}

export interface BrowseResult {
  directory: string
  parent: string | null
  home: string
  entries: BrowseEntry[]
}

export interface PlanResult {
  exists: boolean
  content: string
  path: string
}

export type HubSource = "skillssh" | "clawhub" | "official" | "mcpregistry" | "awesome" | "npm" | "github"

export interface HubItem {
  id: string
  source: HubSource
  kind: "skill" | "mcp"
  title: string
  description: string
  url: string
  ref: string
  detail?: string
  installs?: number
  compatible: boolean
  mcpConfig?:
    | { type: "remote"; url: string; requiresHeaders?: string[] }
    | { type: "local"; command: string[] }
  mcpRepo?: {
    owner: string
    repo: string
  }
  skillMeta?: {
    owner?: string
    repo?: string
    skillId: string
    path?: string
    clawhubSlug?: string
  }
}

export interface HubSearchResult {
  items: HubItem[]
  warnings: string[]
  sources: string[]
}

export interface PromptTemplate {
  id: string
  title: string
  category: string
  content: string
  updatedAt: number
}

export interface OnlinePromptItem {
  id: string
  title: string
  category: string
  content: string
  source: string
  url: string
}

export interface GitFileEntry {
  path: string
  status: string
  staged: boolean
  unstaged: boolean
  untracked: boolean
}

export interface GitStatusResult {
  isRepo: boolean
  branch: string
  ahead: number
  behind: number
  files: GitFileEntry[]
}

/** Contrato RPC unificado de opencode-extender (disco, navegador global, hub online multi-fuente, compactación, prompts y git). */
export const ExtenderRpc = {
  id: "extender",
  methods: {
    // --- Proyecto y archivos ---
    projectCreate: { input: object({ directory: text }, ["directory"]), output: anyObj },
    listDir: { input: object({ root: text, path: text }), output: anyObj },
    browseDir: { input: object({ directory: text, showHidden: bool }), output: anyObj },
    readFile: { input: object({ root: text, path: text }, ["root", "path"]), output: anyObj },
    writeFile: {
      input: object({ root: text, path: text, content: text }, ["root", "path", "content"]),
      output: anyObj,
    },
    makeDir: { input: object({ root: text, path: text }, ["root", "path"]), output: anyObj },
    renamePath: { input: object({ root: text, from: text, to: text }, ["root", "from", "to"]), output: anyObj },
    removePath: { input: object({ root: text, path: text }, ["root", "path"]), output: anyObj },
    getPlan: { input: object({ root: text, sessionID: text }, ["sessionID"]), output: anyObj },
    savePlan: {
      input: object({ root: text, sessionID: text, content: text }, ["sessionID", "content"]),
      output: anyObj,
    },
    createSkill: {
      input: object(
        { root: text, scope: { type: "string", enum: ["global", "project"] }, name: text, description: text },
        ["scope", "name"],
      ),
      output: anyObj,
    },

    // --- Búsqueda e instalación online multi-fuente (Skills y MCP) ---
    hubSearch: {
      input: object(
        {
          kind: { type: "string", enum: ["skill", "mcp"] },
          query: text,
          limit: number,
        },
        ["kind", "query"],
      ),
      output: anyObj,
    },
    hubInstallSkill: {
      input: object(
        {
          item: anyObj,
          scope: { type: "string", enum: ["global", "project"] },
          root: text,
        },
        ["item", "scope"],
      ),
      output: anyObj,
    },
    hubResolveMcp: {
      input: object({ item: anyObj }, ["item"]),
      output: anyObj,
    },
    hubInstallMcp: {
      input: object(
        {
          name: text,
          config: anyObj,
          scope: { type: "string", enum: ["global", "project"] },
          root: text,
        },
        ["name", "config", "scope"],
      ),
      output: anyObj,
    },
    hubRemoveMcp: {
      input: object({ name: text, scope: { type: "string", enum: ["global", "project"] }, root: text }, ["name"]),
      output: anyObj,
    },

    // --- Compactar Plus ---
    compactionGet: { input: object({}), output: anyObj },
    compactionSet: {
      input: object({
        strategy: { type: "string", enum: ["economy", "balanced", "prune", "micro"] },
        auto: bool,
        autoTokenThreshold: number,
        autoPercentThreshold: number,
        pruneBeforeCompact: bool,
        useSmallModel: bool,
        keepRecentTurns: number,
      }),
      output: anyObj,
    },
    compactionPrepare: {
      input: object(
        {
          sessionID: text,
          strategy: { type: "string", enum: ["economy", "balanced", "prune", "micro"] },
        },
        ["sessionID", "strategy"],
      ),
      output: anyObj,
    },

    // --- Biblioteca de Prompts ---
    promptsList: { input: object({}), output: anyObj },
    promptsSave: {
      input: object({ id: text, title: text, category: text, content: text }, ["title", "content"]),
      output: anyObj,
    },
    promptsRemove: { input: object({ id: text }, ["id"]), output: anyObj },
    promptsMergeDefaults: { input: object({}), output: anyObj },
    promptsSearchOnline: { input: object({ query: text, limit: number }, ["query"]), output: anyObj },

    // --- Git ---
    gitStatus: { input: object({ root: text }, ["root"]), output: anyObj },
    gitDiff: { input: object({ root: text, file: text, staged: bool }, ["root"]), output: anyObj },
    gitCommit: { input: object({ root: text, message: text, addAll: bool }, ["root", "message"]), output: anyObj },
    gitWorktree: { input: object({ root: text, name: text }, ["root", "name"]), output: anyObj },
  },
  events: {},
}

export interface ExtenderClient {
  projectCreate(input: { directory: string }): Promise<{ directory: string }>
  listDir(input: { root: string; path: string }): Promise<{ entries: FsEntry[] }>
  browseDir(input: { directory: string; showHidden?: boolean }): Promise<BrowseResult>
  readFile(input: { root: string; path: string }): Promise<{ content: string; binary?: boolean; size: number }>
  writeFile(input: { root: string; path: string; content: string }): Promise<{ path: string }>
  makeDir(input: { root: string; path: string }): Promise<{ path: string }>
  renamePath(input: { root: string; from: string; to: string }): Promise<{ path: string }>
  removePath(input: { root: string; path: string }): Promise<{ ok: boolean }>
  getPlan(input: { root: string; sessionID: string }): Promise<PlanResult>
  savePlan(input: { root: string; sessionID: string; content: string }): Promise<{ path: string }>
  createSkill(input: {
    root: string
    scope: "global" | "project"
    name: string
    description?: string
  }): Promise<{ path: string }>

  hubSearch(input: { kind: "skill" | "mcp"; query: string; limit?: number }): Promise<HubSearchResult>
  hubInstallSkill(input: {
    item: HubItem
    scope: "global" | "project"
    root: string
  }): Promise<{ ok: boolean; path?: string; message: string }>
  hubResolveMcp(input: { item: HubItem }): Promise<{
    ok: boolean
    mcpConfig?: HubItem["mcpConfig"]
    detail?: string
    message?: string
  }>
  hubInstallMcp(input: {
    name: string
    config: Record<string, unknown>
    scope: "global" | "project"
    root: string
  }): Promise<{ ok: boolean; name: string; message: string }>
  hubRemoveMcp(input: { name: string; scope?: "global" | "project"; root?: string }): Promise<{ ok: boolean; message: string }>

  compactionGet(): Promise<CompactionConfig>
  compactionSet(input: Partial<CompactionConfig>): Promise<CompactionConfig>
  compactionPrepare(input: { sessionID: string; strategy: CompactionStrategy }): Promise<{ ok: boolean }>

  promptsList(): Promise<{ prompts: PromptTemplate[] }>
  promptsSave(input: { id?: string; title: string; category?: string; content: string }): Promise<{ prompt: PromptTemplate; prompts: PromptTemplate[] }>
  promptsRemove(input: { id: string }): Promise<{ prompts: PromptTemplate[] }>
  promptsMergeDefaults(): Promise<{ added: number; prompts: PromptTemplate[] }>
  promptsSearchOnline(input: { query: string; limit?: number }): Promise<{ items: OnlinePromptItem[]; warnings: string[] }>

  gitStatus(input: { root: string }): Promise<GitStatusResult>
  gitDiff(input: { root: string; file?: string; staged?: boolean }): Promise<{ patch: string }>
  gitCommit(input: { root: string; message: string; addAll?: boolean }): Promise<{ ok: boolean; output: string }>
  gitWorktree(input: { root: string; name: string }): Promise<{ directory: string; branch: string }>
}

/** Alias de compatibilidad por si algún import interno usa el nombre anterior. */
export type TuiPlusClient = ExtenderClient

/** Cliente tipado sobre {@link ExtenderRpc}. */
export function extenderClient(client: any): ExtenderClient {
  const rpc = client.rpc(ExtenderRpc) as Record<string, (value: unknown) => Promise<any>>
  const call = (method: string, input: object) => rpc[method].call(rpc, input)
  return {
    projectCreate: (input) => call("projectCreate", input),
    listDir: (input) => call("listDir", { root: input.root ?? "", path: input.path ?? "" }),
    browseDir: (input) => call("browseDir", { directory: input.directory ?? "", showHidden: !!input.showHidden }),
    readFile: (input) => call("readFile", input),
    writeFile: (input) => call("writeFile", input),
    makeDir: (input) => call("makeDir", input),
    renamePath: (input) => call("renamePath", input),
    removePath: (input) => call("removePath", input),
    getPlan: (input) => call("getPlan", { root: input.root ?? "", sessionID: input.sessionID }),
    savePlan: (input) => call("savePlan", { root: input.root ?? "", sessionID: input.sessionID, content: input.content }),
    createSkill: (input) =>
      call("createSkill", {
        root: input.root ?? "",
        scope: input.scope,
        name: input.name,
        description: input.description ?? "",
      }),
    hubSearch: (input) => call("hubSearch", { kind: input.kind, query: input.query, limit: input.limit ?? 25 }),
    hubInstallSkill: (input) => call("hubInstallSkill", { item: input.item, scope: input.scope, root: input.root ?? "" }),
    hubResolveMcp: (input) => call("hubResolveMcp", { item: input.item }),
    hubInstallMcp: (input) =>
      call("hubInstallMcp", { name: input.name, config: input.config, scope: input.scope, root: input.root ?? "" }),
    hubRemoveMcp: (input) =>
      call("hubRemoveMcp", { name: input.name, scope: input.scope ?? "global", root: input.root ?? "" }),
    compactionGet: () => call("compactionGet", {}),
    compactionSet: (input) => call("compactionSet", input),
    compactionPrepare: (input) => call("compactionPrepare", input),
    promptsList: () => call("promptsList", {}),
    promptsSave: (input) =>
      call("promptsSave", {
        ...(input.id ? { id: input.id } : {}),
        title: input.title,
        category: input.category ?? "General",
        content: input.content,
      }),
    promptsRemove: (input) => call("promptsRemove", input),
    promptsMergeDefaults: () => call("promptsMergeDefaults", {}),
    promptsSearchOnline: (input) => call("promptsSearchOnline", { query: input.query ?? "", limit: input.limit ?? 30 }),
    gitStatus: (input) => call("gitStatus", input),
    gitDiff: (input) =>
      call("gitDiff", {
        root: input.root,
        ...(input.file !== undefined ? { file: input.file } : {}),
        ...(input.staged !== undefined ? { staged: input.staged } : {}),
      }),
    gitCommit: (input) => call("gitCommit", { root: input.root, message: input.message, addAll: input.addAll !== false }),
    gitWorktree: (input) => call("gitWorktree", input),
  }
}
