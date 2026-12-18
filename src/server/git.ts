import { execFile } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"
import type { GitFileEntry, GitStatusResult } from "../rpc.js"
import { expandHome, jsonSafe, slugify } from "./fs.js"

const exec = promisify(execFile)

async function runGit(cwd: string, args: string[], timeout = 12000): Promise<string> {
  const { stdout } = await exec("git", args, {
    cwd,
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  })
  return stdout
}

export async function gitStatus(root: string): Promise<GitStatusResult> {
  const cwd = resolve(expandHome(root || "."))
  try {
    await runGit(cwd, ["rev-parse", "--is-inside-work-tree"])
  } catch {
    return { isRepo: false, branch: "", ahead: 0, behind: 0, files: [] }
  }

  let branch = "HEAD"
  let ahead = 0
  let behind = 0
  const files: GitFileEntry[] = []

  const output = await runGit(cwd, ["status", "--porcelain=v1", "-b"])
  const lines = output.split(/\r?\n/)
  for (const line of lines) {
    if (!line) continue
    if (line.startsWith("## ")) {
      const head = line.slice(3).trim()
      const branchPart = head.split("...")[0] ?? head
      branch = branchPart.replace(/^No commits yet on /, "").trim() || "HEAD"
      const aheadMatch = head.match(/ahead (\d+)/)
      const behindMatch = head.match(/behind (\d+)/)
      if (aheadMatch) ahead = Number(aheadMatch[1])
      if (behindMatch) behind = Number(behindMatch[1])
      continue
    }
    if (line.length < 4) continue
    const x = line[0]
    const y = line[1]
    const rawPath = line.slice(3).trim()
    const path = rawPath.includes(" -> ") ? (rawPath.split(" -> ").pop() ?? rawPath) : rawPath
    const untracked = x === "?" && y === "?"
    const staged = !untracked && x !== " "
    const unstaged = !untracked && y !== " "
    const status = untracked ? "?" : (x !== " " ? x : y)
    files.push({ path, status, staged, unstaged, untracked })
  }

  return jsonSafe({ isRepo: true, branch, ahead, behind, files })
}

export async function gitDiff(root: string, file?: string, staged?: boolean): Promise<{ patch: string }> {
  const cwd = resolve(expandHome(root || "."))
  const args = ["diff", "--no-color"]
  if (staged) args.push("--staged")
  if (file) args.push("--", file)

  let patch = ""
  try {
    patch = await runGit(cwd, args)
  } catch {
    patch = ""
  }

  // Si está vacío y se pidió un archivo concreto, puede estar staged o ser untracked
  if (!patch.trim() && file && !staged) {
    try {
      patch = await runGit(cwd, ["diff", "--no-color", "--staged", "--", file])
    } catch {
      patch = ""
    }
  }
  if (!patch.trim() && file) {
    try {
      patch = await runGit(cwd, ["diff", "--no-color", "--no-index", "/dev/null", file]).catch((err: any) =>
        typeof err?.stdout === "string" ? err.stdout : "",
      )
    } catch {
      patch = ""
    }
  }

  return jsonSafe({ patch: patch.slice(0, 200_000) })
}

export async function gitCommit(root: string, message: string, addAll = true): Promise<{ ok: boolean; output: string }> {
  const cwd = resolve(expandHome(root || "."))
  const cleanMsg = message.trim()
  if (!cleanMsg) throw new Error("El mensaje de commit no puede estar vacío")
  if (addAll) {
    await runGit(cwd, ["add", "-A"])
  }
  const output = await runGit(cwd, ["commit", "-m", cleanMsg])
  return jsonSafe({ ok: true, output: output.trim() })
}

export async function gitWorktree(root: string, name: string): Promise<{ directory: string; branch: string }> {
  const cwd = resolve(expandHome(root || "."))
  const slug = slugify(name)
  if (!slug) throw new Error("Nombre de worktree inválido")
  const parent = dirname(cwd)
  const repoName = cwd.split("/").pop() || "repo"
  const targetDir = join(parent, `${repoName}-${slug}`)
  const branch = `wt/${slug}`
  await runGit(cwd, ["worktree", "add", "-b", branch, targetDir])
  return jsonSafe({ directory: targetDir, branch })
}
