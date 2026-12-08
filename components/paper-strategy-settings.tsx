"use client"

import { useState } from "react"
import { Loader2, Play, Settings2 } from "lucide-react"

type Strategy = Record<string, boolean | number | string | { start: string; end: string }[] | number[]>

const defaults: Strategy = {
  enable_long: true, enable_short: true, ema_period: 200, wma_period: 100,
  initial_sl: 39, breakeven_trigger: 20, lock_trigger: 29, lock_amount: 30, trail_gap: 5,
  slope_lookback: 10, slope_threshold: 2, square_off_intraday: true, square_off_time: "14:45",
  use_atr_filter: true, atr_period: 14, atr_threshold: 20, use_adx_filter: true, adx_period: 14, adx_threshold: 21,
  use_no_trade_window: false, no_trade_windows: [{ start: "09:15", end: "09:45" }], trade_days: [1, 2, 5],
}

const box = "h-9 w-full rounded-md border border-border bg-input px-2 text-sm"

function NumberField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (n: number) => void; step?: number }) {
  return <label className="grid gap-1 text-xs text-muted-foreground"><span>{label}</span><input className={box} type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>
}

export function PaperStrategySettings() {
  const [strategy, setStrategy] = useState<Strategy>(defaults)
  const [capital, setCapital] = useState(200000)
  const [lots, setLots] = useState(1)
  const [lotSize, setLotSize] = useState(30)
  const [timeframeSeconds, setTimeframeSeconds] = useState(60)
  const [pollSeconds, setPollSeconds] = useState(2)
  const [strikeStep, setStrikeStep] = useState(100)
  const [maxTrades, setMaxTrades] = useState(2)
  const [maxLoss, setMaxLoss] = useState(3000)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const set = (key: string, value: Strategy[string]) => setStrategy((s) => ({ ...s, [key]: value }))
  const n = (key: string) => Number(strategy[key])
  const b = (key: string) => Boolean(strategy[key])
  const days = Array.isArray(strategy.trade_days) ? strategy.trade_days as number[] : []
  const windows = Array.isArray(strategy.no_trade_windows) ? strategy.no_trade_windows as { start: string; end: string }[] : []

  async function start() {
    setBusy(true); setMessage(null)
    try {
      const response = await fetch("/api/fyers-dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", settings: { mode: "paper", capital, lots, lotSize, timeframeSeconds, pollSeconds, strikeStep, maxTradesPerDay: maxTrades, maxDailyLossInr: maxLoss, strategy } }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not start paper simulator.")
      setMessage("Paper simulator started with this exact configuration. No real orders are sent.")
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not start paper simulator.") }
    finally { setBusy(false) }
  }

  return <section className="mb-6 rounded-xl border border-primary/30 bg-card p-5">
    <div className="flex items-start gap-3"><Settings2 className="mt-0.5 size-5 text-primary" /><div><h2 className="font-semibold">Paper simulator settings</h2><p className="mt-1 text-sm text-muted-foreground">Edit any setting before starting. The snapshot below is written to the paper bot; it places no real Fyers orders.</p></div></div>
    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <Section title="Account and execution"><div className="grid grid-cols-2 gap-3"><NumberField label="Paper capital (Rs)" value={capital} onChange={setCapital} step={10000} /><NumberField label="Lots" value={lots} onChange={setLots} /><NumberField label="Lot size" value={lotSize} onChange={setLotSize} /><NumberField label="Max trades / day" value={maxTrades} onChange={setMaxTrades} /><NumberField label="Daily loss limit (Rs)" value={maxLoss} onChange={setMaxLoss} step={500} /><NumberField label="Option strike interval" value={strikeStep} onChange={setStrikeStep} /><label className="grid gap-1 text-xs text-muted-foreground"><span>Candle timeframe</span><select className={box} value={timeframeSeconds} onChange={(e) => setTimeframeSeconds(Number(e.target.value))}><option value={60}>1 minute</option><option value={300}>5 minutes</option><option value={900}>15 minutes</option></select></label><NumberField label="Quote polling (seconds)" value={pollSeconds} onChange={setPollSeconds} step={1} /></div></Section>
      <Section title="Trade direction and days"><div className="grid grid-cols-2 gap-3"><Toggle label="Allow CALL / long" checked={b("enable_long")} onChange={(v) => set("enable_long", v)} /><Toggle label="Allow PUT / short" checked={b("enable_short")} onChange={(v) => set("enable_short", v)} /></div><p className="mt-4 text-xs text-muted-foreground">Trading weekdays (IST)</p><div className="mt-2 flex flex-wrap gap-2">{[[1,"Mon"],[2,"Tue"],[3,"Wed"],[4,"Thu"],[5,"Fri"]].map(([value, label]) => <button key={String(value)} type="button" onClick={() => set("trade_days", days.includes(value as number) ? days.filter((d) => d !== value) : [...days, value as number].sort())} className={`rounded-md border px-3 py-2 text-sm ${days.includes(value as number) ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground"}`}>{label}</button>)}</div></Section>
      <Section title="Entry indicators"><div className="grid grid-cols-2 gap-3"><NumberField label="EMA period" value={n("ema_period")} onChange={(v) => set("ema_period", v)} /><NumberField label="WMA period" value={n("wma_period")} onChange={(v) => set("wma_period", v)} /><NumberField label="Slope lookback bars" value={n("slope_lookback")} onChange={(v) => set("slope_lookback", v)} /><NumberField label="Slope threshold" value={n("slope_threshold")} onChange={(v) => set("slope_threshold", v)} step={0.5} /><Toggle label="Use ATR filter" checked={b("use_atr_filter")} onChange={(v) => set("use_atr_filter", v)} /><Toggle label="Use ADX filter" checked={b("use_adx_filter")} onChange={(v) => set("use_adx_filter", v)} /><NumberField label="ATR period" value={n("atr_period")} onChange={(v) => set("atr_period", v)} /><NumberField label="ATR minimum" value={n("atr_threshold")} onChange={(v) => set("atr_threshold", v)} /><NumberField label="ADX period" value={n("adx_period")} onChange={(v) => set("adx_period", v)} /><NumberField label="ADX minimum" value={n("adx_threshold")} onChange={(v) => set("adx_threshold", v)} /></div></Section>
      <Section title="Exits and trading hours"><div className="grid grid-cols-2 gap-3"><NumberField label="Initial stop (index pts)" value={n("initial_sl")} onChange={(v) => set("initial_sl", v)} /><NumberField label="Breakeven trigger" value={n("breakeven_trigger")} onChange={(v) => set("breakeven_trigger", v)} /><NumberField label="Lock trigger" value={n("lock_trigger")} onChange={(v) => set("lock_trigger", v)} /><NumberField label="Locked profit" value={n("lock_amount")} onChange={(v) => set("lock_amount", v)} /><NumberField label="Trail gap" value={n("trail_gap")} onChange={(v) => set("trail_gap", v)} /><Toggle label="Intraday square-off" checked={b("square_off_intraday")} onChange={(v) => set("square_off_intraday", v)} /><label className="grid gap-1 text-xs text-muted-foreground"><span>Square-off time (IST)</span><input className={box} type="time" value={String(strategy.square_off_time)} onChange={(e) => set("square_off_time", e.target.value)} /></label><Toggle label="Block no-trade window" checked={b("use_no_trade_window")} onChange={(v) => set("use_no_trade_window", v)} /><label className="grid gap-1 text-xs text-muted-foreground"><span>No-trade start</span><input className={box} type="time" value={windows[0]?.start ?? "09:15"} onChange={(e) => set("no_trade_windows", [{ start: e.target.value, end: windows[0]?.end ?? "09:45" }])} /></label><label className="grid gap-1 text-xs text-muted-foreground"><span>No-trade end</span><input className={box} type="time" value={windows[0]?.end ?? "09:45"} onChange={(e) => set("no_trade_windows", [{ start: windows[0]?.start ?? "09:15", end: e.target.value }])} /></label></div></Section>
    </div>
    <div className="mt-5 flex flex-wrap items-center gap-3"><button type="button" disabled={busy} onClick={start} className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50">{busy ? <><Loader2 className="size-4 animate-spin" /> Starting...</> : <><Play className="size-4" /> Start paper simulator</>}</button>{message && <p className="text-sm text-muted-foreground">{message}</p>}</div>
  </section>
}

function Section({ title, children }: { title: string; children: React.ReactNode }) { return <div className="rounded-lg border border-border bg-muted/20 p-4"><h3 className="mb-3 text-sm font-semibold">{title}</h3>{children}</div> }
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) { return <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"><span>{label}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label> }
