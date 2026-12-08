import { NextResponse } from "next/server"
import { runBacktest } from "@/lib/backtest"
import type { BacktestConfig, Candle } from "@/lib/types"

export const dynamic = "force-dynamic"

const DATA_BASE = "https://api-t1.fyers.in/data"
const UNDERLYING = "NSE:NIFTYBANK-INDEX"
type Row = Record<string, unknown>
type FyersCandle = [number, number, number, number, number, number]
function dateAdd(value: string, days: number) {
  const d = new Date(`${value}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function istDate(epoch: number) {
  return new Date((epoch + 19_800) * 1000).toISOString().slice(0, 10)
}

function stringValue(value: unknown) {
  return String(value ?? "").trim()
}

async function fyersGet<T extends Row>(path: string, query: Record<string, string>, auth: string) {
  const params = new URLSearchParams(query)
  const response = await fetch(`${DATA_BASE}${path}?${params}`, {
    headers: { Authorization: auth },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  })
  let data: T
  try {
    data = await response.json() as T
  } catch {
    throw new Error(`FYERS returned an unreadable response (${response.status}) while requesting ${path}.`)
  }
  const status = stringValue(data.s)
  if (!response.ok || (status && status !== "ok" && status !== "no_data")) {
    const code = stringValue(data.code)
    const message = stringValue(data.message) || `FYERS returned ${response.status}`
    if (response.status === 429 || code === "-429") {
      throw new Error(`${message} FYERS rate-limited the spot history request. Try again shortly or use a shorter date range.`)
    }
    if (response.status === 401 || code === "-8" || code === "-16") {
      throw new Error(`${message} Check that the App ID matches this fresh access token and that its market-data permissions are enabled.`)
    }
    throw new Error(`${message} (${path})`)
  }
  return data
}

async function fetchSpotCandles(auth: string, from: string, to: string, resolution: string) {
  const candles: Candle[] = []
  const seen = new Set<number>()
  const chunkDays = resolution === "1" ? 30 : 90
  let cursor = from
  while (cursor <= to) {
    const rangeTo = dateAdd(cursor, chunkDays - 1) < to ? dateAdd(cursor, chunkDays - 1) : to
    const data = await fyersGet<{ s?: string; message?: string; candles?: FyersCandle[] }>("/history", {
      symbol: UNDERLYING,
      resolution,
      date_format: "1",
      range_from: cursor,
      range_to: rangeTo,
      cont_flag: "1",
    }, auth)
    for (const row of data.candles ?? []) {
      if (seen.has(row[0])) continue
      seen.add(row[0])
      candles.push({ time: row[0], open: row[1], high: row[2], low: row[3], close: row[4], volume: row[5] })
    }
    cursor = dateAdd(rangeTo, 1)
  }
  candles.sort((a, b) => a.time - b.time)
  if (!candles.length) throw new Error("FYERS returned no BANK NIFTY candles for this range. Check the token, date range, and Historical Data permission.")
  return candles
}

function yearCoverage(candles: Candle[]) {
  const years = new Map<number, Map<string, number[]>>()
  for (const candle of candles) {
    const d = new Date((candle.time + 19_800) * 1000)
    const date = d.toISOString().slice(0, 10)
    const year = d.getUTCFullYear()
    const minute = d.getUTCHours() * 60 + d.getUTCMinutes()
    const days = years.get(year) ?? new Map<string, number[]>()
    const bars = days.get(date) ?? []
    bars.push(minute)
    days.set(date, bars)
    years.set(year, days)
  }
  return [...years.entries()].map(([year, days]) => {
    const counts = [...days.values()]
    const count = counts.reduce((sum, values) => sum + values.length, 0)
    return {
      year,
      candles: count,
      tradingDays: days.size,
      averageBarsPerDay: days.size ? count / days.size : 0,
      fullIntradayDays: counts.filter((values) => values.filter((m) => m >= 555 && m <= 930).length >= 20).length,
    }
  }).sort((a, b) => a.year - b.year)
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as {
      appId?: string; accessToken?: string; from?: string; to?: string; resolution?: string; config?: BacktestConfig
    }
    const appId = stringValue(body.appId)
    const accessToken = stringValue(body.accessToken)
    const from = stringValue(body.from)
    const to = stringValue(body.to)
    const resolution = stringValue(body.resolution)
    if (!appId || !accessToken || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to || !["1", "5", "15"].includes(resolution)) {
      return NextResponse.json({ error: "Enter a valid Fyers App ID, daily access token, date range, and timeframe." }, { status: 400 })
    }
    if (!body.config) return NextResponse.json({ error: "Backtest settings are missing." }, { status: 400 })
    const auth = `${appId}:${accessToken}`
    const delta = body.config.delta
    if (typeof delta !== "number" || !Number.isFinite(delta) || delta <= 0 || delta > 1) {
      return NextResponse.json({ error: "Enter a delta greater than 0 and no more than 1 (e.g. 0.50)." }, { status: 400 })
    }
    const candles = await fetchSpotCandles(auth, from, to, resolution)
    const config: BacktestConfig = {
      ...body.config,
      strategyType: "emaWma",
      emaPeriod: 200,
      wmaPeriod: 100,
      lotSize: 30,
      delta,
      slippage: 0,
      useMonthlyRiskControls: false,
      useMonthlyStopAfterReturn: false,
      useMonthlyStopAfterLoss: false,
    }
    const result = runBacktest(candles, config)
    return NextResponse.json({ result, delta, candles: candles.length, coverage: yearCoverage(candles), returnedFrom: istDate(candles[0].time), returnedTo: istDate(candles.at(-1)!.time) })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not run the BANK NIFTY spot backtest." }, { status: 500 })
  }
}
