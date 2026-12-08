"use client"

import { useEffect, useMemo, useState } from "react"
import { Activity, BarChart3, CircleStop, Play, RefreshCw, ShieldAlert, Wallet } from "lucide-react"
import { cn } from "@/lib/utils"

type Trade = Record<string, unknown>
type Dashboard = {
  connected: boolean
  message?: string
  state?: { running: boolean; dry_run: boolean; lots: number; lot_size: number; quantity: number; capital: number; open_position: Trade | null; trades: Trade[]; stats: { total_trades: number; wins: number; losses: number; win_rate: number }; risk?: { max_trades_per_day?: number; max_daily_loss_inr?: number; max_open_positions?: number }; account?: { error?: string }; logs: string[]; updated_at?: number }
  summary?: { realisedOverall: number; realisedDaily: number; unrealised: number; totalOverall: number; totalDaily: number; balance: number | null; usedMargin: number | null; closedToday: number; remainingTrades: number; lastUpdated: number | null }
  process?: { running: boolean; configured: boolean; logs: string[]; lastExit: { code: number | null } | null }
}

const inr = (value: number | null | undefined) => value == null ? "Waiting" : `₹${Math.round(value).toLocaleString("en-IN")}`
const tone = (value: number) => value > 0 ? "pos" : value < 0 ? "neg" : undefined
const date = (epoch: unknown) => epoch ? new Date(Number(epoch) * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"

function Stat({ label, value, pnl, sub }: { label: string; value: string; pnl?: number; sub?: string }) {
  return <div className="rounded-lg border border-border bg-card p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className={cn("mt-1 font-mono text-xl font-semibold tabular-nums", tone(pnl ?? 0) === "pos" && "text-primary", tone(pnl ?? 0) === "neg" && "text-destructive")}>{value}</p>{sub && <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>}</div>
}

export function FyersDashboard() {
  const [data, setData] = useState<Dashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<"paper" | "live">("paper")
  const [liveConfirmed, setLiveConfirmed] = useState(false)
  const [lots, setLots] = useState(1)
  const [maxTrades, setMaxTrades] = useState(2)
  const [maxLoss, setMaxLoss] = useState(3000)
  const refresh = async () => {
    try {
      const response = await fetch("/api/fyers-dashboard", { cache: "no-store" })
      const next = await response.json() as Dashboard
      if (!response.ok) throw new Error(next.message || "Could not load Fyers dashboard.")
      setData(next); setError(null)
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load Fyers dashboard.") }
  }
  useEffect(() => { refresh(); const id = window.setInterval(refresh, 3000); return () => window.clearInterval(id) }, [])
  const manage = async (action: "start" | "stop") => {
    setBusy(true)
    try {
      const response = await fetch("/api/fyers-dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, settings: action === "start" ? { mode, liveConfirmed, lots, maxTradesPerDay: maxTrades, maxDailyLossInr: maxLoss } : undefined }) })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || "Could not manage the bot.")
      await refresh()
    } catch (err) { setError(err instanceof Error ? err.message : "Could not manage the bot.") } finally { setBusy(false) }
  }
  const state = data?.state
  const summary = data?.summary
  const trades = useMemo(() => [...(state?.trades ?? [])].reverse(), [state?.trades])
  const settings = <section className="rounded-lg border border-border bg-card p-5"><h2 className="mb-4 text-sm font-semibold">Pre-start controls</h2><div className="grid gap-4 md:grid-cols-4"><label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Execution mode</span><select value={mode} onChange={(e) => setMode(e.target.value as "paper" | "live")} className="h-9 rounded-md border border-border bg-input px-2 text-sm"><option value="paper">Dry run (paper)</option><option value="live">Live Fyers orders</option></select></label><label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Lots per trade</span><input type="number" min={1} value={lots} onChange={(e) => setLots(Math.max(1, Number(e.target.value)))} className="h-9 rounded-md border border-border bg-input px-2 text-sm" /></label><label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Max trades / day</span><input type="number" min={1} value={maxTrades} onChange={(e) => setMaxTrades(Math.max(1, Number(e.target.value)))} className="h-9 rounded-md border border-border bg-input px-2 text-sm" /></label><label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Daily loss limit (₹)</span><input type="number" min={1} step={500} value={maxLoss} onChange={(e) => setMaxLoss(Math.max(1, Number(e.target.value)))} className="h-9 rounded-md border border-border bg-input px-2 text-sm" /></label></div>{mode === "live" && <label className="mt-4 flex items-start gap-2 text-sm text-destructive"><input type="checkbox" checked={liveConfirmed} onChange={(e) => setLiveConfirmed(e.target.checked)} className="mt-1" />I understand this will send real market orders through my Fyers account.</label>}</section>
  if (!data?.connected) return <div className="grid gap-6">{settings}<section className="rounded-lg border border-border bg-card p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">Fyers execution bot</p><p className="mt-1 text-sm text-muted-foreground">{error || data?.message || "Loading dashboard..."}</p></div><button disabled={busy || !data?.process?.configured || (mode === "live" && !liveConfirmed)} onClick={() => manage("start")} className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-45"><Play className="size-4" />Start Bot</button></div>{data?.process && !data.process.configured && <p className="mt-4 text-xs text-muted-foreground">First create <code>algo_bot/fyers-live.local.json</code> from the example and enter your App ID, App Secret, and redirect URL.</p>}</section></div>
  const open = state?.open_position
  return <div className="grid gap-6">
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-2"><Activity className={cn("size-4", data.process?.running ? "text-primary" : "text-muted-foreground")} /><div><p className="text-sm font-semibold">FYERS execution dashboard</p><p className="text-xs text-muted-foreground">{data.process?.running ? "Bot running" : "Bot stopped"} · {state?.dry_run ? "Paper mode" : "Live orders"} · updated {date(summary?.lastUpdated)}</p></div></div>
      <div className="flex gap-2"><button disabled={busy || data.process?.running} onClick={() => manage("start")} className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-45"><Play className="size-4" />Start</button><button disabled={busy || !data.process?.running} onClick={() => manage("stop")} className="inline-flex h-9 items-center gap-2 rounded-md border border-destructive/50 px-3 text-sm font-semibold text-destructive disabled:opacity-45"><CircleStop className="size-4" />Stop</button><button onClick={refresh} className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium"><RefreshCw className="size-4" />Refresh</button></div>
    </section>
    {settings}<section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="Overall P&L" value={inr(summary?.totalOverall)} pnl={summary?.totalOverall} sub={`Realised ${inr(summary?.realisedOverall)}`} />
      <Stat label="Today’s P&L" value={inr(summary?.totalDaily)} pnl={summary?.totalDaily} sub={`${summary?.closedToday ?? 0} closed today`} />
      <Stat label="Open P&L" value={inr(summary?.unrealised)} pnl={summary?.unrealised} sub={open ? String(open.trading_symbol) : "No open trade"} />
      <Stat label="Trading balance" value={inr(summary?.balance)} sub={summary?.usedMargin == null ? "From Fyers funds" : `Used margin ${inr(summary.usedMargin)}`} />
      <Stat label="Win rate" value={`${(state?.stats.win_rate ?? 0).toFixed(1)}%`} sub={`${state?.stats.wins ?? 0}W / ${state?.stats.losses ?? 0}L`} />
    </section>
    <section className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-5 md:grid-cols-4"><Stat label="Risk circuit breaker" value={inr(state?.risk?.max_daily_loss_inr)} sub="Blocks new entries after realised loss" /><Stat label="Trade limit" value={`${state?.risk?.max_trades_per_day ?? 0} / day`} sub={`${summary?.remainingTrades ?? 0} remaining today`} /><Stat label="Position limit" value={`${state?.risk?.max_open_positions ?? 1}`} sub="Only one option position at a time" /><Stat label="Order quantity" value={`${state?.quantity ?? 0}`} sub={`${state?.lots ?? 0} lot × ${state?.lot_size ?? 0}`} /></section>
    <section className="grid gap-3 rounded-lg border border-border bg-card p-5 md:grid-cols-5"><div className="md:col-span-5 flex items-center gap-2"><BarChart3 className="size-4 text-primary" /><h2 className="text-sm font-semibold">Live position</h2></div>{open ? <><Stat label="Contract" value={String(open.trading_symbol ?? "—")} /><Stat label="Side" value={String(open.option_type ?? open.side ?? "—")} /><Stat label="Entry premium" value={inr(Number(open.entry_option_price ?? 0))} /><Stat label="Last premium" value={inr(Number(open.last_option_price ?? 0))} sub={`Marked ${date(open.marked_at)}`} /><Stat label="Active stop" value={String(open.stop_index_price ?? "—")} sub="Index level" /></> : <p className="md:col-span-5 text-sm text-muted-foreground">No open Fyers position in bot state.</p>}</section>
    {state?.account?.error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{state.account.error}</p>}
    <section className="rounded-lg border border-border bg-card"><div className="flex items-center gap-2 border-b border-border px-5 py-4"><Wallet className="size-4 text-primary" /><h2 className="text-sm font-semibold">Closed trades</h2></div><div className="max-h-[420px] overflow-auto"><table className="w-full min-w-[780px] text-sm"><thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground"><tr><th className="p-3">Time</th><th className="p-3">Contract</th><th className="p-3">Type</th><th className="p-3 text-right">Qty</th><th className="p-3 text-right">Entry</th><th className="p-3 text-right">Exit</th><th className="p-3">Reason</th><th className="p-3 text-right">P&L</th></tr></thead><tbody>{trades.map((trade, index) => { const pnl = Number(trade.pnl_currency_estimate ?? 0); return <tr key={String(trade.exit_order_id ?? index)} className="border-t border-border/60"><td className="p-3 font-mono text-xs">{date(trade.entry_time)}</td><td className="p-3">{String(trade.trading_symbol ?? "—")}</td><td className="p-3">{String(trade.option_type ?? trade.side ?? "—")}</td><td className="p-3 text-right">{String(trade.quantity ?? "—")}</td><td className="p-3 text-right">{inr(Number(trade.entry_option_price ?? 0))}</td><td className="p-3 text-right">{inr(Number(trade.exit_option_price ?? 0))}</td><td className="p-3">{String(trade.exit_reason ?? "—")}</td><td className={cn("p-3 text-right font-mono font-semibold", pnl >= 0 ? "text-primary" : "text-destructive")}>{inr(pnl)}</td></tr> })}{!trades.length && <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">No closed trades yet.</td></tr>}</tbody></table></div></section>
    <section className="rounded-lg border border-border bg-card p-5"><div className="mb-3 flex items-center gap-2"><ShieldAlert className="size-4 text-primary" /><h2 className="text-sm font-semibold">Bot activity</h2></div><div className="max-h-52 overflow-auto rounded-md border border-border bg-background/60 p-3 font-mono text-xs text-muted-foreground">{[...(state?.logs ?? []), ...(data.process?.logs ?? [])].length ? [...(state?.logs ?? []), ...(data.process?.logs ?? [])].slice().reverse().map((line, index) => <p key={`${line}-${index}`}>{line}</p>) : <p>No activity yet.</p>}</div></section>
  </div>
}
