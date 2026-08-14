"use client"

import { useMemo, useState } from "react"
import { AlertCircle, CalendarRange, Loader2, Play, ShieldCheck } from "lucide-react"
import { DEFAULT_CONFIG } from "@/components/backtest-form"
import { runBacktest } from "@/lib/backtest"
import { fmtInr, fmtNum } from "@/lib/format"
import type { BacktestResult, Candle } from "@/lib/types"

type PeriodName = "Development" | "Out-of-sample" | "Final pseudo-forward"
type Period = { name: PeriodName; start: number; end: number; result: BacktestResult; days: number }

const input = "h-10 rounded-md border border-border bg-input/40 px-3 text-sm outline-none focus:border-ring"
const FIXED_BANK_NIFTY_CONFIG = { ...DEFAULT_CONFIG, lotSize: 30 }
const istDay = (t: number) => new Date((t + 19800) * 1000).toISOString().slice(0, 10)
const dateLabel = (t: number) => istDay(t)
const fiveYearsAgo = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 5); return d.toISOString().slice(0, 10) }

function splitChronologically(candles: Candle[]): { periods: Period[]; range: { start: number; end: number; days: number } } {
  const days = [...new Map(candles.map((c) => [istDay(c.time), c.time])).entries()]
  const devEnd = Math.floor(days.length * 0.6)
  const oosEnd = Math.floor(days.length * 0.8)
  const groups: Array<[PeriodName, typeof days]> = [
    ["Development", days.slice(0, devEnd)],
    ["Out-of-sample", days.slice(devEnd, oosEnd)],
    ["Final pseudo-forward", days.slice(oosEnd)],
  ]
  const periods = groups.map(([name, group]) => {
    const start = group[0][1]
    const endDay = group[group.length - 1][0]
    const endIndex = candles.findLastIndex((c) => istDay(c.time) === endDay)
    const startIndex = candles.findIndex((c) => c.time === start)
    // Include a small pre-history buffer for EMA/WMA/ATR/ADX calculation only.
    const warmup = candles.slice(Math.max(0, startIndex - 300), endIndex + 1)
    return { name, start, end: candles[endIndex].time, days: group.length, result: runBacktest(warmup, FIXED_BANK_NIFTY_CONFIG, start) }
  })
  return { periods, range: { start: candles[0].time, end: candles[candles.length - 1].time, days: days.length } }
}

function consistency(result: BacktestResult) {
  const positiveMonths = result.monthly.filter((m) => m.netPnlCurrency > 0).length
  const positiveYears = result.yearly.filter((y) => y.netPnlCurrency > 0).length
  return `${positiveMonths}/${result.monthly.length} months · ${positiveYears}/${result.yearly.length} years`
}

function verdict(periods: Period[]): [string, string] {
  const [dev, oos, final] = periods
  const surviving = [oos, final].filter((p) => p.result.stats.profitFactor > 1 && p.result.stats.expectancy > 0).length
  const devWorks = dev.result.stats.profitFactor > 1 && dev.result.stats.expectancy > 0
  if (devWorks && surviving === 2 && oos.result.stats.totalTrades >= 15 && final.result.stats.totalTrades >= 15) return ["ROBUST", "Both untouched periods remain profitable with positive expectancy and profit factor above 1."]
  if (devWorks && surviving === 0) return ["CLEARLY OVERFIT", "The development result does not survive in either untouched historical period."]
  if (devWorks && surviving === 1) return ["LIKELY OVERFIT", "Only one untouched period retains an edge; the result is materially inconsistent."]
  return ["PROMISING BUT INSUFFICIENT EVIDENCE", "The evidence is mixed or the sample is too small to establish a durable edge."]
}

export function RobustnessAnalysis() {
  const [appId, setAppId] = useState("")
  const [accessToken, setAccessToken] = useState("")
  const [from, setFrom] = useState(fiveYearsAgo)
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<ReturnType<typeof splitChronologically> | null>(null)
  const conclusion = useMemo(() => data ? verdict(data.periods) : null, [data])

  async function run() {
    setLoading(true); setError(null); setData(null)
    try {
      const res = await fetch("/api/candles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appId, accessToken, symbol: "NSE:NIFTYBANK-INDEX", resolution: "5", from, to }) })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Failed to fetch candles.")
      const candles = body.candles as Candle[]
      if (candles.length < 500) throw new Error("Not enough candles were returned for a meaningful chronological split.")
      setData(splitChronologically(candles))
    } catch (e) { setError(e instanceof Error ? e.message : "Analysis failed.") }
    finally { setLoading(false) }
  }

  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <div className="mb-6 rounded-xl border border-primary/30 bg-primary/10 p-5">
      <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 size-5 text-primary" /><div><h2 className="font-semibold">Chronological robustness test</h2><p className="mt-1 text-sm text-muted-foreground">The strategy is locked to its existing defaults, including Monday, Tuesday and Friday entries. No parameter is optimized from validation or final-test results.</p></div></div>
    </div>
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <section className="h-fit rounded-xl border border-border bg-card p-5 lg:sticky lg:top-6">
        <div className="mb-4 flex items-center gap-2"><CalendarRange className="size-4 text-primary" /><h2 className="text-sm font-semibold">Dataset</h2></div>
        <div className="flex flex-col gap-3"><input className={input} placeholder="Fyers App ID" value={appId} onChange={(e) => setAppId(e.target.value)} /><input className={input} type="password" placeholder="Fyers Access Token" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} /><label className="text-xs text-muted-foreground">From<input className={`${input} mt-1 w-full`} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-xs text-muted-foreground">To<input className={`${input} mt-1 w-full`} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label><div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">Bank Nifty · 5 min · fixed EMA/WMA strategy<br />Allowed weekdays: Mon, Tue, Fri</div><button type="button" disabled={!appId.trim() || !accessToken.trim() || loading} onClick={run} className="flex h-11 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground disabled:opacity-50">{loading ? <><Loader2 className="size-4 animate-spin" /> Running…</> : <><Play className="size-4" /> Run fixed analysis</>}</button></div>
      </section>
      <section className="space-y-6">
        {error && <div className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="size-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">Use a full historical range (ideally five years). The exact returned date range and split boundaries will be calculated from the actual trading dates.</div>}
        {data && <Results data={data} conclusion={conclusion!} />}
      </section>
    </div>
  </div>
}

function Results({ data, conclusion }: { data: ReturnType<typeof splitChronologically>; conclusion: [string, string] }) {
  const dev = data.periods[0].result
  const oos = data.periods[1].result
  const final = data.periods[2].result
  const allYears = data.periods.flatMap((p) => p.result.yearly)
  const positiveYearPnl = allYears.filter((y) => y.netPnlCurrency > 0).reduce((sum, y) => sum + y.netPnlCurrency, 0)
  const biggestYearShare = positiveYearPnl ? Math.max(...allYears.map((y) => Math.max(y.netPnlCurrency, 0))) / positiveYearPnl : 0
  const checks = [
    final.stats.profitFactor <= 1 || final.stats.expectancy <= 0 ? "Final edge does not survive" : "Final edge survives",
    oos.metrics.avgTradesPerYear < dev.metrics.avgTradesPerYear * 0.5 || final.metrics.avgTradesPerYear < dev.metrics.avgTradesPerYear * 0.5 ? "Trade frequency materially lower" : "No material trade-frequency collapse",
    oos.stats.totalTrades < 30 || final.stats.totalTrades < 30 ? "Unseen sample is small (<30 trades)" : "Unseen sample size is at least 30 trades",
    biggestYearShare > 0.6 ? `Year concentration warning: ${(biggestYearShare * 100).toFixed(0)}% of positive yearly P&L comes from one year` : "No single year supplies over 60% of positive yearly P&L",
  ]
  return <>
    <div className="rounded-xl border border-border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Exact returned dataset</p><p className="mt-1 text-lg font-semibold">{dateLabel(data.range.start)} → {dateLabel(data.range.end)}</p><p className="mt-1 text-sm text-muted-foreground">{data.range.days} chronological trading days; split by trading date: 60% / 20% / 20%. The final segment is a historical pseudo-forward test, not live forward performance.</p></div>
  <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[900px] text-sm"><thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr><th className="p-3">Period</th><th>Date range</th><th>Return</th><th>CAGR</th><th>Max DD</th><th>PF</th><th>Expectancy</th><th>Win rate</th><th>Trades</th><th>Avg win / loss</th><th>Max losses</th><th>Consistency</th></tr></thead><tbody>{data.periods.map((p) => { const s = p.result.stats, m = p.result.metrics; const degrade = p.name === "Development" ? "—" : `${((m.expectancyCurrency - dev.metrics.expectancyCurrency) / Math.max(Math.abs(dev.metrics.expectancyCurrency), 1) * 100).toFixed(0)}% expectancy vs dev`; return <tr key={p.name} className="border-t border-border"><td className="p-3 font-medium">{p.name}<div className="text-xs font-normal text-muted-foreground">{p.days} trading days<br />{degrade}</div></td><td>{dateLabel(p.start)}<br />{dateLabel(p.end)}</td><td className={s.roi >= 0 ? "text-primary" : "text-destructive"}>{fmtInr(s.netPnlCurrency, true)}<br />{fmtNum(s.roi)}%</td><td>{fmtNum(m.cagr)}%</td><td>{fmtInr(s.maxDrawdownCurrency)}</td><td>{fmtNum(s.profitFactor)}</td><td>{fmtInr(m.expectancyCurrency, true)}</td><td>{fmtNum(s.winRate)}%</td><td>{s.totalTrades}</td><td>{fmtNum(s.avgWin)} / -{fmtNum(s.avgLoss)} pts</td><td>{m.maxConsecutiveLosses}</td><td>{consistency(p.result)}</td></tr>})}</tbody></table></div>
    <div className="rounded-xl border border-border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Skeptical checks</p><ul className="mt-3 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">{checks.map((check) => <li key={check} className="rounded-md bg-muted/40 px-3 py-2">{check}</li>)}</ul></div>
    <div className="rounded-xl border border-border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Skeptical verdict</p><h3 className="mt-1 text-lg font-semibold">{conclusion[0]}</h3><p className="mt-2 text-sm text-muted-foreground">{conclusion[1]} This conclusion checks the unchanged Mon/Tue/Fri restriction specifically; it never alters it using unseen results.</p></div>
  </>
}
