import { Plugin } from "@opencode/plugin"
import { ExtenderRpc, type CompactionConfig, type CompactionMode, type CompactionStrategy, type HubItem, type OnlineAgentItem } from "../rpc.js"
import { installOnlineAgent, locateAgent, removeAgent, saveAgent, searchOnlineAgents } from "./agents.js"
import {
  COMPACTION_STORAGE_KEY,
  clonePrunableMessages,
  compactionPromptFor,
  normalizeCompaction,
  pruneCompactionMessages,
  pruneProactiveMessages,
  readSmallModelRef,
  resolveCompactionPolicy,
} from "./compaction.js"
import {
  browseDir,
  createProjectDir,
  createSkill,
  getPlan,
  jsonSafe,
  listDir,
  makeDir,
  readTextFile,
  removePath,
  removeSkillFile,
  renamePath,
  savePlan,
  saveSkillOverride,
  writeTextFile,
} from "./fs.js"
import { gitCommit, gitDiff, gitStatus, gitWorktree } from "./git.js"
import { hubInstallMcp, hubInstallSkill, hubRemoveMcp, hubResolveMcp, hubSearch } from "./hub.js"
import { listPrompts, mergeDefaultPrompts, removePrompt, savePrompt, searchOnlinePrompts } from "./prompts.js"

export default Plugin.define({
  id: "extender",
  async setup(ctx) {
    const storedCompaction = await ctx.storage.get(COMPACTION_STORAGE_KEY).catch(() => undefined)
    let compaction: CompactionConfig = normalizeCompaction({
      ...(ctx.options?.compaction && typeof ctx.options.compaction === "object" ? ctx.options.compaction : {}),
      ...(storedCompaction && typeof storedCompaction === "object" ? storedCompaction : {}),
    })

    // Estrategia y opciones puntuales elegidas para la próxima compactación de una sesión concreta.
    type PreparedCompaction = {
      strategy: CompactionStrategy
      pruneBeforeCompact?: boolean
      keepRecentTurns?: number
    }
    const preparedBySession = new Map<string, PreparedCompaction>()

    const modelInfoFor = async (ref?: { providerID?: string; id?: string; modelID?: string }) => {
      const providerID = ref?.providerID ? String(ref.providerID) : ""
      const modelID = String(ref?.modelID ?? ref?.id ?? "")
      if (!providerID || !modelID) return undefined
      try {
        const listed = await ctx.model.list()
        return (listed?.data ?? []).find(
          (model: any) => String(model.providerID ?? model.provider?.id ?? "") === providerID && String(model.id ?? model.modelID ?? "") === modelID,
        ) as any
      } catch {
        return undefined
      }
    }

    const policyFor = async (ref?: { providerID?: string; id?: string; modelID?: string }) =>
      resolveCompactionPolicy(compaction, await modelInfoFor(ref))

    const rpcRegistration = await ctx.rpc.register(ExtenderRpc as any, {
      // --- Proyecto y archivos ---
      projectCreate: async (input: { directory: string }) => createProjectDir(String(input.directory ?? "")),
      listDir: async (input: { root: string; path?: string }) => listDir(String(input.root ?? ""), String(input.path ?? "")),
      browseDir: async (input: { directory: string; showHidden?: boolean }) =>
        browseDir(String(input.directory ?? ""), Boolean(input.showHidden)),
      readFile: async (input: { root: string; path: string }) => readTextFile(String(input.root ?? ""), String(input.path ?? "")),
      writeFile: async (input: { root: string; path: string; content: string }) =>
        writeTextFile(String(input.root ?? ""), String(input.path ?? ""), String(input.content ?? "")),
      makeDir: async (input: { root: string; path: string }) => makeDir(String(input.root ?? ""), String(input.path ?? "")),
      renamePath: async (input: { root: string; from: string; to: string }) =>
        renamePath(String(input.root ?? ""), String(input.from ?? ""), String(input.to ?? "")),
      removePath: async (input: { root: string; path: string }) => removePath(String(input.root ?? ""), String(input.path ?? "")),
      getPlan: async (input: { root?: string; sessionID?: string; scope?: "session" | "project" }) =>
        getPlan(
          String(input.root ?? ""),
          String(input.sessionID ?? ""),
          input.scope === "project" ? "project" : "session",
        ),
      savePlan: async (input: {
        root?: string
        sessionID?: string
        content: string
        scope?: "session" | "project"
      }) =>
        savePlan(
          String(input.root ?? ""),
          String(input.sessionID ?? ""),
          String(input.content ?? ""),
          input.scope === "project" ? "project" : "session",
        ),
      createSkill: async (input: { root?: string; scope: "global" | "project"; name: string; description?: string }) =>
        createSkill({
          root: String(input.root ?? ""),
          scope: input.scope === "project" ? "project" : "global",
          name: String(input.name ?? ""),
          description: typeof input.description === "string" ? input.description : "",
        }),
      saveSkillOverride: async (input: {
        root?: string
        scope: "global" | "project"
        name: string
        content: string
        mustNotExist?: boolean
      }) =>
        saveSkillOverride({
          root: String(input.root ?? ""),
          scope: input.scope === "project" ? "project" : "global",
          name: String(input.name ?? ""),
          content: String(input.content ?? ""),
          mustNotExist: Boolean(input.mustNotExist),
        }),
      removeSkill: async (input: { root?: string; path: string }) =>
        removeSkillFile({ root: String(input.root ?? ""), path: String(input.path ?? "") }),

      // --- Agentes V2 ---
      agentLocate: async (input: { root?: string; id: string }) =>
        locateAgent({ root: String(input.root ?? ""), id: String(input.id ?? "") }),
      agentSave: async (input: { root?: string; scope: "global" | "project"; id: string; content: string }) =>
        saveAgent({
          root: String(input.root ?? ""),
          scope: input.scope === "project" ? "project" : "global",
          id: String(input.id ?? ""),
          content: String(input.content ?? ""),
        }),
      agentRemove: async (input: { root?: string; id: string; scope?: "global" | "project" }) =>
        removeAgent({
          root: String(input.root ?? ""),
          id: String(input.id ?? ""),
          scope: input.scope === "project" || input.scope === "global" ? input.scope : undefined,
        }),
      agentSearchOnline: async (input: { query: string; limit?: number }) =>
        searchOnlineAgents(String(input.query ?? ""), Number(input.limit ?? 30)),
      agentInstallOnline: async (input: { item: OnlineAgentItem; scope: "global" | "project"; root?: string }) =>
        installOnlineAgent({
          item: input.item,
          scope: input.scope === "project" ? "project" : "global",
          root: String(input.root ?? ""),
        }),

      // --- Hub online multi-fuente (Skills y MCP) ---
      hubSearch: async (input: { kind: "skill" | "mcp"; query: string; limit?: number }) =>
        hubSearch(input.kind === "mcp" ? "mcp" : "skill", String(input.query ?? ""), Number(input.limit ?? 25)),
      hubInstallSkill: async (input: { item: HubItem; scope: "global" | "project"; root?: string }) =>
        hubInstallSkill({
          item: input.item,
          scope: input.scope === "project" ? "project" : "global",
          root: String(input.root ?? ""),
        }),
      hubResolveMcp: async (input: { item: HubItem }) => hubResolveMcp(input.item),
      hubInstallMcp: async (input: {
        name: string
        config: Record<string, unknown>
        scope: "global" | "project"
        root?: string
      }) =>
        hubInstallMcp({
          name: String(input.name ?? ""),
          config: input.config ?? {},
          scope: input.scope === "project" ? "project" : "global",
          root: String(input.root ?? ""),
        }),
      hubRemoveMcp: async (input: { name: string; scope?: "global" | "project"; root?: string }) =>
        hubRemoveMcp({
          name: String(input.name ?? ""),
          scope: input.scope === "project" ? "project" : "global",
          root: String(input.root ?? ""),
        }),

      // --- Compactar Plus ---
      compactionGet: async () => jsonSafe(compaction),
      compactionSet: async (input: Partial<CompactionConfig>) => {
        compaction = normalizeCompaction({ ...compaction, ...input })
        await ctx.storage.set(COMPACTION_STORAGE_KEY, compaction as never).catch(() => undefined)
        return jsonSafe(compaction)
      },
      compactionPrepare: async (input: {
        sessionID: string
        strategy: CompactionStrategy
        pruneBeforeCompact?: boolean
        keepRecentTurns?: number
      }) => {
        if (input.sessionID) {
          preparedBySession.set(String(input.sessionID), {
            strategy: input.strategy,
            pruneBeforeCompact: typeof input.pruneBeforeCompact === "boolean" ? input.pruneBeforeCompact : undefined,
            keepRecentTurns: typeof input.keepRecentTurns === "number" ? input.keepRecentTurns : undefined,
          })
        }
        return { ok: true }
      },

      // --- Biblioteca de Prompts ---
      promptsList: async () => listPrompts(),
      promptsSave: async (input: { id?: string; title: string; category?: string; content: string }) =>
        savePrompt({
          id: typeof input.id === "string" ? input.id : undefined,
          title: String(input.title ?? ""),
          category: typeof input.category === "string" ? input.category : "General",
          content: String(input.content ?? ""),
        }),
      promptsRemove: async (input: { id: string }) => removePrompt(String(input.id ?? "")),
      promptsMergeDefaults: async () => mergeDefaultPrompts(),
      promptsSearchOnline: async (input: { query: string; limit?: number }) =>
        searchOnlinePrompts(String(input.query ?? ""), Number(input.limit ?? 30)),

      // --- Git ---
      gitStatus: async (input: { root: string }) => gitStatus(String(input.root ?? "")),
      gitDiff: async (input: { root: string; file?: string; staged?: boolean }) =>
        gitDiff(String(input.root ?? ""), typeof input.file === "string" ? input.file : undefined, Boolean(input.staged)),
      gitCommit: async (input: { root: string; message: string; addAll?: boolean }) =>
        gitCommit(String(input.root ?? ""), String(input.message ?? ""), input.addAll !== false),
      gitWorktree: async (input: { root: string; name: string }) =>
        gitWorktree(String(input.root ?? ""), String(input.name ?? "")),
    })

    // Hook Compactar Plus: pre-poda salidas pesadas antiguas e inyecta la estrategia de compresión óptima.
    const compactionHook = await ctx.session.hook("compaction", async (input) => {
      const sid = String(input.sessionID)
      const prepared = preparedBySession.get(sid)
      preparedBySession.delete(sid)
      const policy = await policyFor(input.model)
      const strategy = prepared?.strategy ?? policy.strategy
      const keep = prepared?.keepRecentTurns ?? policy.keepRecentTurns
      const doPrune = prepared?.pruneBeforeCompact ?? policy.pruneBeforeCompact

      if (doPrune || strategy === "prune" || strategy === "economy" || strategy === "micro") {
        const messages = clonePrunableMessages(input.messages as unknown as Array<Record<string, any>>)
        pruneCompactionMessages(messages, keep)
        input.messages = messages as unknown as typeof input.messages
      }

      input.system.push({
        type: "text",
        text: compactionPromptFor(strategy, keep),
      })
    })

    // Hook opcional: usa small_model (si es del mismo proveedor) para ahorrar en la llamada de compactación.
    const modelResolveHook = await ctx.session.hook("experimental.model.resolve", async (input) => {
      if (input.kind !== "compaction") return
      const policy = await policyFor(input.model)
      if (!policy.useSmallModel) return
      const small = await readSmallModelRef()
      if (!small) return
      if (small.providerID === input.model.providerID && small.modelID !== input.model.id) {
        input.model = { ...input.model, id: small.modelID as typeof input.model.id }
      }
    })

    // Hook de poda proactiva: recorta salidas largas solo para la petición saliente, sin tocar el historial.
    const contextHook = await ctx.session.hook("context", async (input) => {
      const policy = await policyFor(input.model)
      const level = policy.pruneLevel
      if (!policy.proactivePrune || level === "off") return
      const system = (input as any).system as Array<{ text?: string }> | undefined
      if (
        Array.isArray(system) &&
        system.some((part) => typeof part?.text === "string" && part.text.startsWith("[Compact+ ·"))
      ) {
        return
      }
      const messages = clonePrunableMessages(input.messages as unknown as Array<Record<string, any>>)
      pruneProactiveMessages(messages, level)
      input.messages = messages as unknown as typeof input.messages
    })

    return async () => {
      await contextHook.dispose().catch(() => undefined)
      await modelResolveHook.dispose().catch(() => undefined)
      await compactionHook.dispose().catch(() => undefined)
      await rpcRegistration?.dispose().catch(() => undefined)
    }
  },
})

export type { CompactionConfig, CompactionMode, CompactionStrategy }
