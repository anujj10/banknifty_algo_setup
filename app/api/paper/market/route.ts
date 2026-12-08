import { NextRequest, NextResponse } from "next/server"
import { fyersAuthHeader, readSession } from "@/lib/fyers-session"

export const dynamic = "force-dynamic"

const instruments = {
  nifty: "NSE:NIFTY50-INDEX",
  sensex: "BSE:SENSEX-INDEX",
  banknifty: "NSE:NIFTYBANK-INDEX",
} as const

type Key = keyof typeof instruments
type CandleRow = [number, number, number, number, number, number]

export async function GET(request: NextRequest) {
  const session = readSession(request)
  if (!session) return NextResponse.json({ error: "Connect FYERS first. The access token may have expired." }, { status: 401 })
  try {
    const auth = fyersAuthHeader(session.token)
    const now = new Date()
    // Only request fully closed minutes; FYERS timestamps candles in epoch seconds.
    const complete = new Date(Math.floor(now.getTime() / 60_000) * 60_000 - 60_000)
    const from = new Date(complete.getTime() - 5 * 24 * 60 * 60_000)
    const date = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    const requested = request.nextUrl.searchParams.get("index")
    const selected = Object.entries(instruments).filter(([key]) => !requested || requested === key)
    if (!selected.length) return NextResponse.json({ error: "Unknown index." }, { status: 400 })
    const candles = await Promise.all(selected.map(async ([key, symbol]) => {
      const params = new URLSearchParams({ symbol, resolution: "1", date_format: "1", range_from: date(from), range_to: date(complete), cont_flag: "1" })
      const response = await fetch(`https://api-t1.fyers.in/data/history?${params}`, { headers: { Authorization: auth }, cache: "no-store" })
      const data = await response.json() as { s?: string; message?: string; candles?: CandleRow[] }
      if (!response.ok || data.s !== "ok") throw new Error(`${key}: ${data.message || `FYERS returned ${response.status}`}`)
      return [key, (data.candles ?? []).filter(([time]) => time <= complete.getTime() / 1000).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))] as const
    }))

    const symbols = (request.nextUrl.searchParams.get("symbols") ?? "").split(",").filter(Boolean).slice(0, 3)
    let quotes: Record<string, { ltp: number; bid: number | null; ask: number | null }> = {}
    if (symbols.length) {
      const params = new URLSearchParams({ symbols: symbols.join(",") })
      const response = await fetch(`https://api-t1.fyers.in/data/quotes?${params}`, { headers: { Authorization: auth }, cache: "no-store" })
      const data = await response.json() as { s?: string; message?: string; d?: Array<{ n: string; v?: { lp?: number; bid?: number; ask?: number; bid_price?: number; ask_price?: number } }> }
      if (!response.ok || data.s !== "ok") throw new Error(data.message || "FYERS quotes request failed")
      quotes = Object.fromEntries((data.d ?? []).map((q) => [q.n, { ltp: Number(q.v?.lp ?? 0), bid: Number(q.v?.bid ?? q.v?.bid_price ?? 0) || null, ask: Number(q.v?.ask ?? q.v?.ask_price ?? 0) || null }]))
    }
    return NextResponse.json({ candles: Object.fromEntries(candles), quotes, asOf: complete.toISOString() })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load FYERS market data." }, { status: 502 })
  }
}

export async function POST(request: NextRequest) {
  const session = readSession(request)
  if (!session) return NextResponse.json({ error: "Connect FYERS first." }, { status: 401 })
  try {
    const { index, side, spot } = await request.json() as { index: Key; side: "LONG" | "SHORT"; spot: number }
    if (!(index in instruments) || !["LONG", "SHORT"].includes(side) || !Number.isFinite(spot) || spot <= 0) return NextResponse.json({ error: "Invalid index, direction, or spot price." }, { status: 400 })
    const underlying = instruments[index]
    const response = await fetch(`https://api-t1.fyers.in/data/options-chain-v3?${new URLSearchParams({ symbol: underlying, strikecount: "10" })}`, { headers: { Authorization: fyersAuthHeader(session.token) }, cache: "no-store" })
    const data = await response.json() as { s?: string; message?: string; data?: { expiryData?: Array<{ expiry?: string; expiryDate?: string; expiry_epoch?: number }>; optionsChain?: Array<Record<string, unknown>> }; expiryData?: Array<{ expiry?: string; expiryDate?: string; expiry_epoch?: number }>; optionsChain?: Array<Record<string, unknown>> }
    if (!response.ok || data.s !== "ok") throw new Error(data.message || "FYERS option chain request failed")
    const chain = data.data?.optionsChain ?? data.optionsChain ?? []
    const expiries = data.data?.expiryData ?? data.expiryData ?? []
    const expiry = expiries[0]
    const expiryValue = String(expiry?.expiry ?? expiry?.expiryDate ?? "")
    const matchingExpiry = chain.filter((row) => !expiryValue || String(row.expiry ?? row.expiryDate ?? "") === expiryValue)
    const contracts = matchingExpiry.length ? matchingExpiry : chain
    const chosen = contracts.map((row) => ({ row, strike: Number(row.strike_price ?? row.strikePrice ?? row.strike ?? NaN), type: String(row.option_type ?? row.optionType ?? row.type ?? "").toUpperCase(), symbol: String(row.symbol ?? row.option_symbol ?? "") }))
      .filter((x) => Number.isFinite(x.strike) && x.symbol && (x.type === (side === "LONG" ? "CE" : "PE") || x.type === (side === "LONG" ? "CALL" : "PUT")))
      .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))[0]
    if (!chosen) throw new Error("No matching ATM option was returned by the FYERS chain. Confirm Options Data permission.")
    const expiryRaw = expiry?.expiry_epoch ?? expiry?.expiry
    const expiryYear = typeof expiryRaw === "number" ? new Date(expiryRaw * (expiryRaw < 10_000_000_000 ? 1000 : 1)).getUTCFullYear() : Number(expiryValue.match(/20\d{2}/)?.[0] ?? 2026)
    const lotSize = index === "nifty" ? 65 : index === "banknifty" ? 30 : expiryYear >= 2027 ? 25 : 20
    return NextResponse.json({ symbol: chosen.symbol, strike: chosen.strike, expiry: expiryValue, lotSize, ltp: Number(chosen.row.ltp ?? chosen.row.last_price ?? 0), spot })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not select nearest ATM option." }, { status: 502 })
  }
}
