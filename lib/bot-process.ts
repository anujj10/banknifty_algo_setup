import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

export interface BotStartPayload {
  dryRun: boolean
  consumerKey?: string
  mobileNumber?: string
  ucc?: string
  mpin?: string
  totp: string
  indexToken?: string
  scripMasterCsv?: string
  lots?: number
  lotSize?: number
  capital?: number
}

const root = process.cwd()
const localConfigPath = path.join(root, "algo_bot", "config.local.json")
const runtimeConfigPath = path.join(root, "algo_bot", "runtime.ui.json")
const statePath = path.join(root, "algo_bot", "state.json")
const kotakEnvPath = path.join(root, "algo_bot", "kotak.env")
const placeholderIndexToken = "BANKNIFTY_INDEX_TOKEN_FROM_SCRIP_MASTER"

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

function readDotEnv(filePath: string) {
  const out: Record<string, string> = {}
  if (!existsSync(filePath)) return out
  for (const line of readFileSync(filePath, "utf-8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue
    const [key, ...rest] = trimmed.split("=")
    out[key.trim()] = rest.join("=").trim().replace(/^['"]|['"]$/g, "")
  }
  return out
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
    const stableCreds = readDotEnv(kotakEnvPath)
    const consumerKey = payload.consumerKey || stableCreds.KOTAK_CONSUMER_KEY
    const mobileNumber = payload.mobileNumber || stableCreds.KOTAK_MOBILE_NUMBER
    const ucc = payload.ucc || stableCreds.KOTAK_UCC
    const mpin = payload.mpin || stableCreds.KOTAK_MPIN
    if (!consumerKey || !mobileNumber || !ucc || !mpin) {
      throw new Error("Missing stable Kotak credentials. Add them to algo_bot/kotak.env on the droplet.")
    }

    const base = JSON.parse(readFileSync(localConfigPath, "utf-8")) as Record<string, any>
    base.dry_run = payload.dryRun
    base.prompt_credentials = false
    base.lots = payload.lots ?? Number(base.lots ?? 1)
    base.lot_size = payload.lotSize ?? Number(base.lot_size ?? 35)
    base.capital = payload.capital ?? Number(base.capital ?? 200000)
    base.state_path = "algo_bot/state.json"
    const configuredIndexToken = String(base.index_subscription?.instrument_token ?? "").trim()
    const indexToken = payload.indexToken?.trim() || process.env.BANKNIFTY_INDEX_TOKEN?.trim() || configuredIndexToken
    if (!indexToken || indexToken === placeholderIndexToken) {
      throw new Error("indexToken is required. Enter the Bank Nifty index token or set BANKNIFTY_INDEX_TOKEN on the droplet.")
    }
    if (indexToken) {
      base.index_subscription = {
        ...(base.index_subscription ?? {}),
        instrument_token: indexToken,
        exchange_segment: "nse_cm",
      }
    }
    base.option_selection = {
      ...(base.option_selection ?? {}),
      enabled: true,
      target_delta: 0.5,
      scrip_master_csv: payload.scripMasterCsv?.trim() ?? "",
      allow_atm_fallback: true,
    }
    writeFileSync(runtimeConfigPath, JSON.stringify(base, null, 2), "utf-8")

    this.logs = []
    this.lastExit = null
    this.child = spawn(pythonPath(), ["-m", "algo_bot.bot", "--config", runtimeConfigPath], {
      cwd: root,
      env: {
        ...process.env,
        KOTAK_CONSUMER_KEY: consumerKey,
        KOTAK_MOBILE_NUMBER: mobileNumber,
        KOTAK_UCC: ucc,
        KOTAK_MPIN: mpin,
        KOTAK_TOTP: payload.totp,
      },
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
