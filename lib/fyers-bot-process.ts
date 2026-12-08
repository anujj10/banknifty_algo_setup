import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const root = process.cwd()
const configPath = path.join(root, "algo_bot", "fyers-live.local.json")
const runtimeConfigPath = path.join(root, "algo_bot", "fyers-live.runtime.json")
const statePath = path.join(root, "algo_bot", "fyers-live-state.json")

function pythonPath() {
  if (process.env.BOT_PYTHON) return process.env.BOT_PYTHON
  if (process.platform === "win32") {
    const installed = path.join(process.env.LOCALAPPDATA || "", "Programs", "Python", "Python311", "python.exe")
    if (existsSync(installed)) return installed
    return "python"
  }
  return "python3"
}

function readState() {
  if (!existsSync(statePath)) return null
  try { return JSON.parse(readFileSync(statePath, "utf8")) } catch { return null }
}

class FyersBotProcessManager {
  private child: ChildProcessWithoutNullStreams | null = null
  private logs: string[] = []
  private lastExit: { code: number | null; signal: NodeJS.Signals | null } | null = null

  status() {
    return {
      running: Boolean(this.child && !this.child.killed && this.lastExit === null),
      pid: this.child?.pid ?? null,
      lastExit: this.lastExit,
      logs: this.logs.slice(-200),
      state: readState(),
      configured: existsSync(configPath),
    }
  }

  start(settings: { mode?: "paper" | "live"; liveConfirmed?: boolean; lots?: number; lotSize?: number; capital?: number; maxTradesPerDay?: number; maxDailyLossInr?: number; timeframeSeconds?: number; pollSeconds?: number; strikeStep?: number; strategy?: Record<string, unknown> }) {
    if (this.child && this.lastExit === null) throw new Error("Fyers bot is already running.")
    if (!existsSync(configPath)) throw new Error("Missing algo_bot/fyers-live.local.json. Create it from the example and add your Fyers App ID and App Secret.")
    const mode = settings.mode ?? "paper"
    if (mode === "live" && !settings.liveConfirmed) throw new Error("Confirm live trading before starting live orders.")
    const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>
    config.dry_run = mode !== "live"
    config.live_trading_confirmed = mode === "live" && settings.liveConfirmed === true
    if (settings.lots !== undefined) config.lots = settings.lots
    if (settings.lotSize !== undefined) config.lot_size = settings.lotSize
    if (settings.capital !== undefined) config.capital = settings.capital
    if (settings.maxTradesPerDay !== undefined) config.max_trades_per_day = settings.maxTradesPerDay
    if (settings.maxDailyLossInr !== undefined) config.max_daily_loss_inr = settings.maxDailyLossInr
    if (settings.timeframeSeconds !== undefined) config.timeframe_seconds = settings.timeframeSeconds
    if (settings.pollSeconds !== undefined) config.poll_seconds = settings.pollSeconds
    if (settings.strikeStep !== undefined) config.option_selection = { ...(config.option_selection as Record<string, unknown> ?? {}), strike_step: settings.strikeStep }
    if (settings.strategy) config.strategy = settings.strategy
    writeFileSync(runtimeConfigPath, JSON.stringify(config, null, 2), "utf8")
    this.logs = []; this.lastExit = null
    this.child = spawn(pythonPath(), ["-m", "algo_bot.fyers_live_bot", "--config", runtimeConfigPath], { cwd: root, env: process.env })
    this.child.stdout.on("data", (chunk) => this.pushLog(String(chunk)))
    this.child.stderr.on("data", (chunk) => this.pushLog(String(chunk)))
    this.child.on("error", (error) => {
      this.lastExit = { code: null, signal: null }
      this.pushLog(`Could not start Fyers bot: ${error.message}`)
    })
    this.child.on("exit", (code, signal) => { this.lastExit = { code, signal }; this.pushLog(`Fyers bot exited: code=${code ?? "null"}, signal=${signal ?? "null"}`) })
    return this.status()
  }

  stop() {
    if (this.child && this.lastExit === null) this.child.kill()
    return this.status()
  }

  private pushLog(value: string) {
    this.logs.push(...value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
    this.logs = this.logs.slice(-200)
  }
}

export const fyersBotManager = new FyersBotProcessManager()
