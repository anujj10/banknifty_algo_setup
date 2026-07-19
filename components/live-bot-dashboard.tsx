"use client"

import { useEffect, useMemo, useState } from "react"
import { Activity, Bot, CircleStop, KeyRound, Play, RefreshCw, ShieldAlert, Target, Wallet } from "lucide-react"
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { cn } from "@/lib/utils"

type BotStatus = {
  running: boolean
  pid: number | null
  lastExit: { code: number | null; signal: string | null } | null
  logs: string[]
  state: null | {
    running: boolean
    dry_run: boolean
    lots: number
    lot_size: number
    quantity: number
    capital: number
    target_delta: number
    open_position: null | Record<string, any>
    trades: Record<string, any>[]
    stats: {
      total_trades: number
      wins: number
      losses: number
      win_rate: number
      net_points: number
      net_pnl_currency_estimate: number
      roi_estimate: number
    }
    logs: string[]
    updated_at: number
  }
}

const inputCls =
  "h-9 w-full rounded-md border border-border bg-input/40 px-3 text-sm text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 placeholder:text-muted-foreground/50"

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint ? <span className="text-[11px] text-muted-foreground/70">{hint}</span> : null}
    </label>
  )
}

function Stat({
  label,
  value,
  tone = "neutral",
  sub,
}: {
  label: string
  value: string
  tone?: "neutral" | "pos" | "neg"
  sub?: string
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-xl font-semibold tabular-nums",
          tone === "pos" && "text-primary",
          tone === "neg" && "text-destructive",
        )}
      >
        {value}
      </p>
      {sub ? <p className="mt-1 text-[11px] text-muted-foreground/70">{sub}</p> : null}
    </div>
  )
}

function inr(value: number) {
  return `INR ${Math.round(value).toLocaleString("en-IN")}`
}

function num(value: number, digits = 2) {
  return Number(value || 0).toFixed(digits)
}

async function botRequest(action: string, payload?: unknown) {
  const res = await fetch("/api/candles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || "Bot request failed.")
  return data as BotStatus
}

export function LiveBotDashboard() {
  const [status, setStatus] = useState<BotStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dryRun, setDryRun] = useState(true)
  const [consumerKey, setConsumerKey] = useState("")
  const [mobileNumber, setMobileNumber] = useState("")
  const [ucc, setUcc] = useState("")
  const [mpin, setMpin] = useState("")
  const [totp, setTotp] = useState("")
  const [indexToken, setIndexToken] = useState("BANKNIFTY_INDEX_TOKEN_FROM_SCRIP_MASTER")
  const [scripMasterCsv, setScripMasterCsv] = useState("")
  const [lots, setLots] = useState(1)
  const [lotSize, setLotSize] = useState(35)
  const [capital, setCapital] = useState(200000)

  const refresh = async () => {
    try {
      setStatus(await botRequest("bot-status"))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh bot status.")
    }
  }

  useEffect(() => {
    refresh()
    const id = window.setInterval(refresh, 3000)
    return () => window.clearInterval(id)
  }, [])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await botRequest("bot-start", {
        dryRun,
        consumerKey,
        mobileNumber,
        ucc,
        mpin,
        totp,
        indexToken,
        scripMasterCsv,
        lots,
        lotSize,
        capital,
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start bot.")
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await botRequest("bot-stop"))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop bot.")
    } finally {
      setBusy(false)
    }
  }

  const state = status?.state
  const stats = state?.stats
  const trades = state?.trades ?? []
  const logs = [...(state?.logs ?? []), ...(status?.logs ?? [])].slice(-120)
  const equityData = useMemo(() => {
    let equity = capital
    return [
      { trade: 0, equity },
      ...trades.map((trade, idx) => {
        equity += Number(trade.pnl_currency_estimate ?? 0)
        return { trade: idx + 1, equity: Math.round(equity) }
      }),
    ]
  }, [capital, trades])

  const running = Boolean(status?.running)
  const pnl = stats?.net_pnl_currency_estimate ?? 0

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[390px_1fr]">
      <div className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Kotak Neo Credentials</h2>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <Field label="Consumer Key">
              <input className={inputCls} value={consumerKey} onChange={(e) => setConsumerKey(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Mobile Number">
              <input className={inputCls} value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} placeholder="+91..." autoComplete="off" />
            </Field>
            <Field label="UCC / Client Code">
              <input className={inputCls} value={ucc} onChange={(e) => setUcc(e.target.value)} autoComplete="off" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="MPIN">
                <input className={inputCls} type="password" value={mpin} onChange={(e) => setMpin(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Current TOTP">
                <input className={inputCls} value={totp} onChange={(e) => setTotp(e.target.value)} autoComplete="one-time-code" />
              </Field>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <Bot className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Live Bot Setup</h2>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <Field label="Mode">
              <button
                type="button"
                onClick={() => setDryRun((v) => !v)}
                className={cn(
                  "h-9 rounded-md border text-sm font-semibold transition",
                  dryRun ? "border-primary bg-primary/15 text-primary" : "border-destructive bg-destructive/15 text-destructive",
                )}
              >
                {dryRun ? "Dry Run" : "Live Orders"}
              </button>
            </Field>
            <Field label="Bank Nifty Index Token" hint="From Kotak scrip master, exchange_segment nse_cm">
              <input className={inputCls} value={indexToken} onChange={(e) => setIndexToken(e.target.value)} />
            </Field>
            <Field label="Scrip Master CSV Path" hint="Optional. Leave blank to fetch from Kotak after login.">
              <input className={inputCls} value={scripMasterCsv} onChange={(e) => setScripMasterCsv(e.target.value)} placeholder="C:\path\to\nse_fo.csv" />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Lots">
                <input className={inputCls} type="number" min={1} value={lots} onChange={(e) => setLots(Number(e.target.value))} />
              </Field>
              <Field label="Lot Size">
                <input className={inputCls} type="number" min={1} value={lotSize} onChange={(e) => setLotSize(Number(e.target.value))} />
              </Field>
              <Field label="Capital">
                <input className={inputCls} type="number" min={1} step={10000} value={capital} onChange={(e) => setCapital(Number(e.target.value))} />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button disabled={busy || running} onClick={start} className="flex h-10 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground disabled:opacity-45">
                <Play className="size-4" />
                Start
              </button>
              <button disabled={busy || !running} onClick={stop} className="flex h-10 items-center justify-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 font-semibold text-destructive disabled:opacity-45">
                <CircleStop className="size-4" />
                Stop
              </button>
              <button disabled={busy} onClick={refresh} className="flex h-10 items-center justify-center gap-2 rounded-md border border-border bg-input/30 font-semibold text-muted-foreground hover:text-foreground disabled:opacity-45">
                <RefreshCw className="size-4" />
                Refresh
              </button>
            </div>
            {error ? <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
          </div>
        </section>
      </div>

      <div className="flex flex-col gap-6">
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Bot Status" value={running ? "Running" : "Stopped"} tone={running ? "pos" : "neutral"} sub={status?.pid ? `PID ${status.pid}` : "No process"} />
          <Stat label="Net P&L Estimate" value={inr(pnl)} tone={pnl > 0 ? "pos" : pnl < 0 ? "neg" : "neutral"} sub={`${num(stats?.net_points ?? 0)} index pts`} />
          <Stat label="Win Rate" value={`${num(stats?.win_rate ?? 0, 1)}%`} sub={`${stats?.wins ?? 0}W / ${stats?.losses ?? 0}L`} />
          <Stat label="Quantity" value={String(state?.quantity ?? lots * lotSize)} sub={`${state?.lots ?? lots} lot x ${state?.lot_size ?? lotSize}`} />
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-primary" />
              <h2 className="text-sm font-semibold">Performance</h2>
            </div>
            <span className="font-mono text-xs text-muted-foreground">Target delta 0.50</span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={equityData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <XAxis dataKey="trade" tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--color-border)" }} />
                <YAxis width={72} tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                <Tooltip contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} formatter={(v) => [inr(Number(v)), "Equity"]} labelFormatter={(l) => `Trade ${l}`} />
                <Line type="monotone" dataKey="equity" stroke="var(--color-primary)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <Target className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Open Position</h2>
          </div>
          {state?.open_position ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Symbol" value={String(state.open_position.trading_symbol)} sub={`${state.open_position.option_type} ${state.open_position.strike}`} />
              <Stat label="Side" value={String(state.open_position.side)} />
              <Stat label="Entry Index" value={num(Number(state.open_position.entry_index_price))} />
              <Stat label="Active SL" value={num(Number(state.open_position.stop_index_price))} tone="neg" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No open position.</p>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <ShieldAlert className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">SL And Target Logic</h2>
          </div>
          <div className="grid gap-3 text-sm text-muted-foreground md:grid-cols-2">
            <p>On entry, the bot buys the nearest-expiry 0.50-delta CE for CALL/LONG or PE for PUT/SHORT. All stop movement is based on Bank Nifty index points, not option premium ticks.</p>
            <p>Initial SL is 39 points from entry. For a CALL/LONG at 48000, SL starts at 47961. For a PUT/SHORT signal at 48000, SL starts at 48039.</p>
            <p>There is no fixed target order. When profit reaches 20 points, SL moves to breakeven. When profit reaches 29 points, the bot locks 30 points and starts trailing by 5 points.</p>
            <p>After trailing starts, a CALL SL follows below the best high, and a PUT SL follows above the best low. The bot exits on SL hit or at 14:45 square-off.</p>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-center gap-2">
            <Wallet className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Closed Trades</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-2 text-left">Symbol</th>
                  <th className="py-2 text-left">Side</th>
                  <th className="py-2 text-right">Entry</th>
                  <th className="py-2 text-right">Exit</th>
                  <th className="py-2 text-right">Points</th>
                  <th className="py-2 text-right">P&L Est.</th>
                  <th className="py-2 text-left">Reason</th>
                </tr>
              </thead>
              <tbody>
                {trades.length ? trades.slice().reverse().map((trade, idx) => (
                  <tr key={`${trade.entry_time}-${idx}`} className="border-b border-border/60">
                    <td className="py-2 font-mono text-xs">{trade.trading_symbol}</td>
                    <td className="py-2">{trade.side}</td>
                    <td className="py-2 text-right font-mono">{num(Number(trade.entry_index_price))}</td>
                    <td className="py-2 text-right font-mono">{num(Number(trade.exit_index_price))}</td>
                    <td className={cn("py-2 text-right font-mono", Number(trade.points) >= 0 ? "text-primary" : "text-destructive")}>{num(Number(trade.points))}</td>
                    <td className={cn("py-2 text-right font-mono", Number(trade.pnl_currency_estimate) >= 0 ? "text-primary" : "text-destructive")}>{inr(Number(trade.pnl_currency_estimate))}</td>
                    <td className="py-2 text-muted-foreground">{trade.exit_reason}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={7} className="py-5 text-center text-muted-foreground">No closed trades yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 text-sm font-semibold">Bot Logs</h2>
          <div className="max-h-64 overflow-auto rounded-md border border-border bg-background/60 p-3 font-mono text-xs text-muted-foreground">
            {logs.length ? logs.slice().reverse().map((line, idx) => <p key={`${line}-${idx}`}>{line}</p>) : <p>No logs yet.</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
