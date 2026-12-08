import { NextResponse } from "next/server"
import { revalueWithOptionPremiums, runBacktest } from "@/lib/backtest"
import type { BacktestConfig, Candle } from "@/lib/types"

export const dynamic = "force-dynamic"

const DATA_BASE = "https://api-t1.fyers.in/data"
const UNDERLYING = "NSE:NIFTYBANK-INDEX"
type Row = Record<string, unknown>
type FyersCandle = [number, number, number, number, number, number]
type OptionContract = { symbol: string; strike: number; type: "CE" | "PE"; expiry: string }

function dateAdd(value: string, days: number) {
  const d = new Date(`${value}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function istDate(epoch: number) {
  return new Date((epoch + 19_800) * 1000).toISOString().slice(0, 10)
}

function todayIst() {
  return istDate(Math.floor(Date.now() / 1000))
}

function epochDate(epoch: number) {
  return new Date(epoch * 1000).toISOString().slice(0, 10)
}

function stringValue(value: unknown) {
  return String(value ?? "").trim()
}

function numberValue(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function expiryDate(value: unknown) {
  if (typeof value === "number") return epochDate(value > 10_000_000_000 ? Math.floor(value / 1000) : value)
  const raw = stringValue(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  if (/^\d{10,13}$/.test(raw)) return expiryDate(Number(raw))
  return ""
}

async function fyersGet<T extends Row>(path: string, query: Record<string, string>, auth: string) {
  const params = new URLSearchParams(query)
  const response = await fetch(`${DATA_BASE}${path}?${params}`, {
    headers: { Authorization: auth },
    cache: "no-store",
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
      throw new Error(`${message} FYERS limits expired intraday F&O data requests on some plans; shorten the date range or check your data-plan access.`)
    }
    if (response.status === 401 || code === "-8" || code === "-16") {
      throw new Error(`${message} Check that the App ID matches this fresh access token and that its market-data permissions are enabled.`)
    }
    throw new Error(`${message} (${path})`)
  }
  return data
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const output = Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      output[index] = await fn(items[index])
    }
  }))
  return output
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

async function fetchOptionExpiryDates(auth: string, from: string, to: string) {
  const all = new Set<string>()
  let cursor = from
  while (cursor <= to) {
    const rangeTo = dateAdd(cursor, 365) < to ? dateAdd(cursor, 365) : to
    const data = await fyersGet<{ data?: { expiry_dates?: { options?: unknown[] } } }>("/history/fno/expired/expiry-dates", {
      symbol: UNDERLYING,
      range_from: cursor,
      range_to: rangeTo,
      date_format: "1",
    }, auth)
    for (const date of data.data?.expiry_dates?.options ?? []) {
      const normalized = expiryDate(date)
      if (normalized) all.add(normalized)
    }
    cursor = dateAdd(rangeTo, 1)
  }
  return [...all].sort()
}

function parseExpiredContract(symbol: string, expiry: string): OptionContract | null {
  const match = /(\d{4,6})(CE|PE)$/i.exec(symbol)
  if (!match) return null
  return { symbol, strike: Number(match[1]), type: match[2].toUpperCase() as "CE" | "PE", expiry }
}

async function fetchExpiredContracts(auth: string, expiry: string) {
  const data = await fyersGet<{ data?: { contracts?: { options?: string[] } } }>("/history/fno/expired/underlying-symbols", {
    symbol: UNDERLYING,
    expiry_date: expiry,
  }, auth)
  return (data.data?.contracts?.options ?? [])
    .map((symbol) => parseExpiredContract(stringValue(symbol), expiry))
    .filter((contract): contract is OptionContract => Boolean(contract))
}

async function fetchActiveContracts(auth: string, expiry: string) {
  const data = await fyersGet<{ data?: { optionsChain?: Row[]; expiryData?: Row[] }; optionsChain?: Row[]; expiryData?: Row[] }>("/options-chain-v3", {
    symbol: UNDERLYING,
    strikecount: "50",
  }, auth)
  const rows = data.data?.optionsChain ?? data.optionsChain ?? []
  const contracts: OptionContract[] = []
  for (const row of rows) {
    const symbol = stringValue(row.symbol ?? row.option_symbol)
    const strike = numberValue(row.strike_price ?? row.strikePrice ?? row.strike)
    const rawType = stringValue(row.option_type ?? row.optionType ?? row.type).toUpperCase()
    const type = rawType === "CALL" ? "CE" : rawType === "PUT" ? "PE" : rawType
    const rowExpiry = expiryDate(row.expiry ?? row.expiryDate ?? row.expiry_epoch)
    if (symbol && strike && (type === "CE" || type === "PE") && (!rowExpiry || rowExpiry === expiry)) {
      contracts.push({ symbol, strike, type, expiry })
    }
  }
  return contracts
}

function candlePrice(candles: Candle[], time: number, resolutionSeconds: number, kind: "entry" | "close" | "stop", symbol: string) {
  let selected: Candle | undefined
  for (const candle of candles) {
    if (candle.time === time) { selected = candle; break }
    if (candle.time <= time && (!selected || candle.time > selected.time)) selected = candle
  }
  if (!selected || time - selected.time > resolutionSeconds * 1.25) {
    throw new Error(`No ${resolutionSeconds < 60 ? "matching" : "matching-minute"} premium candle for ${symbol} near ${new Date(time * 1000).toISOString()}.`)
  }
  return kind === "stop" ? selected.low : selected.close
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
    const candles = await fetchSpotCandles(auth, from, to, resolution)
    const config: BacktestConfig = {
      ...body.config,
      strategyType: "emaWma",
      emaPeriod: 200,
      wmaPeriod: 100,
      lotSize: 30,
      delta: 1,
      slippage: 0,
      useMonthlyRiskControls: false,
      useMonthlyStopAfterReturn: false,
      useMonthlyStopAfterLoss: false,
    }
    const spotResult = runBacktest(candles, config)
    const trades = spotResult.trades
    if (!trades.length) {
      const result = revalueWithOptionPremiums(spotResult, new Map(), config)
      return NextResponse.json({ result, candles: candles.length, coverage: yearCoverage(candles), returnedFrom: istDate(candles[0].time), returnedTo: istDate(candles.at(-1)!.time) })
    }

    const expiryDates = await fetchOptionExpiryDates(auth, from, dateAdd(to, 45))
    const expiryForTrade = new Map<number, string>()
    for (const trade of trades) {
      const entryDate = istDate(trade.entryTime)
      const expiry = expiryDates.find((date) => date >= entryDate)
      if (!expiry) throw new Error(`FYERS did not return a BANK NIFTY option expiry on or after ${entryDate}.`)
      expiryForTrade.set(trade.id, expiry)
    }

    const today = todayIst()
    const expiredExpiries = [...new Set([...expiryForTrade.values()].filter((expiry) => expiry < today))].sort()
    const contractsByExpiry = new Map<string, OptionContract[]>()
    for (const expiry of expiredExpiries) contractsByExpiry.set(expiry, await fetchExpiredContracts(auth, expiry))

    const activeExpiries = [...new Set([...expiryForTrade.values()].filter((expiry) => !expiredExpiries.includes(expiry)))].sort()
    for (const expiry of activeExpiries) contractsByExpiry.set(expiry, await fetchActiveContracts(auth, expiry))

    const selected = new Map<number, OptionContract>()
    for (const trade of trades) {
      const expiry = expiryForTrade.get(trade.id)!
      const optionType = trade.side === "LONG" ? "CE" : "PE"
      const candidates = (contractsByExpiry.get(expiry) ?? []).filter((contract) => contract.type === optionType)
      const chosen = candidates.sort((a, b) => Math.abs(a.strike - trade.entryPrice) - Math.abs(b.strike - trade.entryPrice))[0]
      if (!chosen) throw new Error(`No BANK NIFTY ${optionType} contract was returned for expiry ${expiry}. Confirm your FYERS expired F&O/Option Chain data access.`)
      selected.set(trade.id, chosen)
    }

    const candleRequests = new Map<string, { contract: OptionContract; from: string; to: string }>()
    for (const trade of trades) {
      const contract = selected.get(trade.id)!
      const entryDate = istDate(trade.entryTime)
      const exitDate = istDate(trade.exitTime)
      const existing = candleRequests.get(contract.symbol)
      candleRequests.set(contract.symbol, {
        contract,
        from: existing && existing.from < entryDate ? existing.from : entryDate,
        to: existing && existing.to > exitDate ? existing.to : exitDate,
      })
    }

    const resolutionSeconds = Number(resolution) * 60
    const premiumCandles = new Map<string, Candle[]>()
    await mapLimit([...candleRequests.values()], 2, async ({ contract, from: rangeFrom, to: rangeTo }) => {
      const expired = contract.expiry < today
      const optionBars: Candle[] = []
      let cursor = rangeFrom
      while (cursor <= rangeTo) {
        const chunkTo = dateAdd(cursor, 89) < rangeTo ? dateAdd(cursor, 89) : rangeTo
        const data = await fyersGet<{ s?: string; message?: string; candles?: FyersCandle[] }>(
          expired ? "/history/fno/expired/historical-data" : "/history",
          {
            symbol: contract.symbol,
            resolution,
            date_format: "1",
            range_from: cursor,
            range_to: chunkTo,
            ...(expired ? {} : { cont_flag: "1" }),
          },
          auth,
        )
        for (const [time, open, high, low, close, volume] of data.candles ?? []) {
          optionBars.push({ time, open, high, low, close, volume })
        }
        cursor = dateAdd(chunkTo, 1)
      }
      if (!optionBars.length) throw new Error(`FYERS has no historical premium candles for ${contract.symbol} (${rangeFrom} to ${rangeTo}). Try a shorter/newer range or check your expired F&O data plan.`)
      optionBars.sort((a, b) => a.time - b.time)
      premiumCandles.set(contract.symbol, optionBars)
    })

    const fills = new Map<number, { symbol: string; entryPremium: number; exitPremium: number }>()
    for (const trade of trades) {
      const contract = selected.get(trade.id)!
      const optionBars = premiumCandles.get(contract.symbol) ?? []
      const entryPremium = candlePrice(optionBars, trade.entryTime, resolutionSeconds, "entry", contract.symbol)
      const exitPremium = candlePrice(optionBars, trade.exitTime, resolutionSeconds, trade.exitReason === "SL Hit" ? "stop" : "close", contract.symbol)
      fills.set(trade.id, { symbol: contract.symbol, entryPremium, exitPremium })
    }

    const result = revalueWithOptionPremiums(spotResult, fills, config)
    return NextResponse.json({ result, candles: candles.length, coverage: yearCoverage(candles), returnedFrom: istDate(candles[0].time), returnedTo: istDate(candles.at(-1)!.time) })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not backtest BANK NIFTY option premiums." }, { status: 500 })
  }
}
