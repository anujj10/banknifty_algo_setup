import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { NextResponse } from "next/server"
import { fyersBotManager } from "@/lib/fyers-bot-process"

export const dynamic = "force-dynamic"

type Row = Record<string, unknown>

function asNumber(value: unknown): number | null {
  const number = Number(String(value ?? "").replace(/,/g, ""))
  return Number.isFinite(number) ? number : null
}

function findNumber(value: unknown, wanted: string[]): number | null {
  if (!value || typeof value !== "object") return null
  const record = value as Row
  for (const [key, child] of Object.entries(record)) {
    if (wanted.includes(key.toLowerCase().replace(/[^a-z0-9]/g, ""))) {
      const result = asNumber(child)
      if (result !== null) return result
    }
  }
  for (const child of Object.values(record)) {
    const result = findNumber(child, wanted)
    if (result !== null) return result
  }
  return null
}

function isToday(epoch: unknown) {
  const date = new Date(Number(epoch) * 1000)
  const now = new Date()
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
}

export async function GET() {
  const processStatus = fyersBotManager.status()
  const statePath = path.join(globalThis.process.cwd(), "algo_bot", "fyers-live-state.json")
  if (!existsSync(statePath)) {
    return NextResponse.json({ connected: processStatus.running, process: processStatus, message: processStatus.running ? "Fyers login or strategy warm-up is in progress." : "Bot is stopped. Press Start Bot to launch it." })
  }
  try {
    const state = JSON.parse(readFileSync(statePath, "utf8")) as Row
    const trades = Array.isArray(state.trades) ? state.trades as Row[] : []
    const realisedOverall = trades.reduce((sum, trade) => sum + (asNumber(trade.pnl_currency_estimate) ?? 0), 0)
    const dailyTrades = trades.filter((trade) => isToday(trade.entry_time))
    const realisedDaily = dailyTrades.reduce((sum, trade) => sum + (asNumber(trade.pnl_currency_estimate) ?? 0), 0)
    const open = state.open_position as Row | null
    const unrealised = asNumber(open?.unrealised_pnl_inr) ?? 0
    const balance = findNumber((state.account as Row | undefined)?.balance, ["availablebalance", "availablecash", "fundlimit", "net", "equityamount"])
    const usedMargin = findNumber((state.account as Row | undefined)?.balance, ["usedmargin", "marginused", "utilizedmargin"])
    return NextResponse.json({
      connected: true,
      process: processStatus,
      state,
      summary: {
        realisedOverall, realisedDaily, unrealised,
        totalOverall: realisedOverall + unrealised,
        totalDaily: realisedDaily + unrealised,
        balance, usedMargin,
        closedToday: dailyTrades.length,
        remainingTrades: Math.max(0, (Number((state.risk as Row | undefined)?.max_trades_per_day ?? 0) || 0) - dailyTrades.length),
        lastUpdated: state.updated_at ?? null,
      },
    })
  } catch {
    return NextResponse.json({ connected: false, message: "Fyers bot state could not be read. Stop the bot and inspect its state file." }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { action?: string; settings?: { mode?: "paper" | "live"; liveConfirmed?: boolean; lots?: number; lotSize?: number; capital?: number; maxTradesPerDay?: number; maxDailyLossInr?: number; timeframeSeconds?: number; pollSeconds?: number; strikeStep?: number; strategy?: Record<string, unknown> } }
    if (body.action === "start") return NextResponse.json(fyersBotManager.start(body.settings ?? {}))
    if (body.action === "stop") return NextResponse.json(fyersBotManager.stop())
    return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not manage Fyers bot." }, { status: 500 })
  }
}
