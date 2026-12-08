import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

export interface BotStartPayload {
  appId: string
  accessToken: string
  totp?: string
  spotSymbol?: string
  instrumentMasterCsv?: string
  lots?: number
  lotSize?: number
  capital?: number
}

const root = process.cwd()
const localConfigPath = path.join(root, "algo_bot", "fyers-paper.example.json")
const runtimeConfigPath = path.join(root, "algo_bot", "fyers-paper.runtime.json")
const statePath = path.join(root, "algo_bot", "fyers-paper-state.json")

function pythonPath() {
  if (process.env.BOT_PYTHON) return process.env.BOT_PYTHON
  const bundled = path.join(
    process.env.USERPROFILE || "",
    ".cache",
    "codex-runtimes",
    "codex-primary-runtime",
    "dependencies",
    "python",
    "python.exe",
  )
  if (existsSync(bundled)) return bundled
  return process.platform === "win32" ? "python" : "python3"
}

function readStateFile() {
  if (!existsSync(statePath)) return null
  try {
    return JSON.parse(readFileSync(statePath, "utf-8")) as unknown
  } catch {
    return null
  }
}

class BotProcessManager {
  private child: ChildProcessWithoutNullStreams | null = null
  private logs: string[] = []
  private lastExit: { code: number | null; signal: NodeJS.Signals | null } | null = null

  status() {
    const state = readStateFile()
    return {
      running: Boolean(this.child && !this.child.killed && this.lastExit === null),
      pid: this.child?.pid ?? null,
      lastExit: this.lastExit,
      logs: this.logs.slice(-200),
      state,
    }
  }

  start(payload: BotStartPayload) {
    if (this.child && this.lastExit === null) {
      throw new Error("Bot is already running.")
    }
    if (!payload.appId?.trim() || !payload.accessToken?.trim()) {
      throw new Error("Fyers App ID and access token are required.")
    }

    const base = JSON.parse(readFileSync(localConfigPath, "utf-8")) as Record<string, any>
    base.lots = payload.lots ?? Number(base.lots ?? 1)
    base.lot_size = payload.lotSize ?? Number(base.lot_size ?? 30)
    base.capital = payload.capital ?? Number(base.capital ?? 200000)
    base.state_path = "algo_bot/fyers-paper-state.json"
    base.app_id = payload.appId.trim()
    base.access_token = payload.accessToken.trim()
    base.spot_symbol = payload.spotSymbol?.trim() || "NSE:NIFTYBANK-INDEX"
    base.option_selection = {
      ...(base.option_selection ?? {}),
      instrument_master_csv: payload.instrumentMasterCsv?.trim() ?? "",
    }
    writeFileSync(runtimeConfigPath, JSON.stringify(base, null, 2), "utf-8")

    this.logs = []
    this.lastExit = null
    this.child = spawn(pythonPath(), ["-m", "algo_bot.fyers_paper_bot", "--config", runtimeConfigPath], {
      cwd: root,
      env: process.env,
    })

    this.child.stdout.on("data", (chunk) => this.pushLog(String(chunk)))
    this.child.stderr.on("data", (chunk) => this.pushLog(String(chunk)))
    this.child.on("exit", (code, signal) => {
      this.lastExit = { code, signal }
      this.pushLog(`Bot process exited with code=${code ?? "null"} signal=${signal ?? "null"}`)
    })

    return this.status()
  }

  stop() {
    if (this.child && this.lastExit === null) {
      this.child.kill()
    }
    return this.status()
  }

  private pushLog(chunk: string) {
    for (const line of chunk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      this.logs.push(line)
    }
    this.logs = this.logs.slice(-200)
  }
}

export const botManager = new BotProcessManager()
