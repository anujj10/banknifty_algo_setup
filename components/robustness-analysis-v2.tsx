"use client"

import { useMemo, useState } from "react"
import { AlertCircle, CalendarRange, Loader2, Play, ShieldCheck } from "lucide-react"
import { DEFAULT_CONFIG } from "@/components/backtest-form"
import { runBacktest } from "@/lib/backtest"
import { fmtInr, fmtNum } from "@/lib/format"
import type { BacktestResult, Candle } from "@/lib/types"

type Name = "Development" | "Out-of-sample" | "Final pseudo-forward"
type Period = { name: Name; start: number; end: number; days: number; result: BacktestResult }
type Analysis = { periods: Period[]; start: number; end: number; days: number }

const input = "h-10 rounded-md border border-border bg-input/40 px-3 text-sm outline-none focus:border-ring"
const config = { ...DEFAULT_CONFIG, lotSize: 30 }
const day = (time: number) => new Date((time + 19800) * 1000).toISOString().slice(0, 10)
const fiveYearsAgo = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 5); return d.toISOString().slice(0, 10) }

function split(candles: Candle[]): Analysis {
  const tradingDays = [...new Map(candles.map((c) => [day(c.time), c.time])).entries()]
  const cut1 = Math.floor(tradingDays.length * 0.6)
  const cut2 = Math.floor(tradingDays.length * 0.8)
  const groups: Array<[Name, typeof tradingDays]> = [["Development", tradingDays.slice(0, cut1)], ["Out-of-sample", tradingDays.slice(cut1, cut2)], ["Final pseudo-forward", tradingDays.slice(cut2)]]
  const periods = groups.map(([name, group]) => {
    const start = group[0][1]
    const startIndex = candles.findIndex((c) => c.time === start)
    const finalDay = group[group.length - 1][0]
    const endIndex = candles.findLastIndex((c) => day(c.time) === finalDay)
    const warmup = candles.slice(Math.max(0, startIndex - 300), endIndex + 1)
    return { name, start, end: candles[endIndex].time, days: group.length, result: runBacktest(warmup, config, start) }
  })
  return { periods, start: candles[0].time, end: candles[candles.length - 1].time, days: tradingDays.length }
}

function verdict(periods: Period[]): [string, string] {
  const [dev, oos, final] = periods
  const edge = (p: Period) => p.result.stats.profitFactor > 1 && p.result.metrics.expectancyCurrency > 0
  const unseen = [oos, final].filter(edge).length
  if (edge(dev) && unseen === 2 && oos.result.stats.totalTrades >= 15 && final.result.stats.totalTrades >= 15) return ["ROBUST", "Both unseen periods retain a positive expectancy and profit factor above 1."]
  if (edge(dev) && unseen === 0) return ["CLEARLY OVERFIT", "The development edge disappears in both unseen periods."]
  if (edge(dev) && unseen === 1) return ["LIKELY OVERFIT", "Only one unseen period retains an edge, which is not consistent enough."]
  return ["PROMISING BUT INSUFFICIENT EVIDENCE", "The sample or results are too mixed to establish a durable edge."]
}

function consistency(result: BacktestResult) {
  const months = result.monthly.filter((m) => m.netPnlCurrency > 0).length
  const years = result.yearly.filter((y) => y.netPnlCurrency > 0).length
  return `${months}/${result.monthly.length} profitable months; ${years}/${result.yearly.length} profitable years`
}

export function RobustnessAnalysisV2() {
  const [appId, setAppId] = useState("")
  const [accessToken, setAccessToken] = useState("")
  const [from, setFrom] = useState(fiveYearsAgo)
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const conclusion = useMemo(() => analysis ? verdict(analysis.periods) : null, [analysis])

  async function run() {
    setLoading(true); setError(null); setAnalysis(null)
    try {
      const response = await fetch("/api/candles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appId, accessToken, symbol: "NSE:NIFTYBANK-INDEX", resolution: "5", from, to }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || "Could not fetch candles.")
      if (!body.candles || body.candles.length < 500) throw new Error("Not enough data was returned for a meaningful test.")
      setAnalysis(split(body.candles as Candle[]))
    } catch (err) { setError(err instanceof Error ? err.message : "Analysis failed.") }
    finally { setLoading(false) }
  }

  return <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <div className="mb-6 rounded-xl border border-primary/30 bg-primary/10 p-5"><div className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /><div><h2 className="font-semibold">Is this strategy robust?</h2><p className="mt-1 text-sm text-muted-foreground">The exact strategy is tested in chronological order. Nothing is changed after seeing the unseen results.</p></div></div></div>
    <div className="grid gap-6 lg:grid-cols-[330px_1fr]">
      <aside className="h-fit rounded-xl border border-border bg-card p-5 lg:sticky lg:top-6"><div className="mb-4 flex items-center gap-2"><CalendarRange className="size-4 text-primary" /><h2 className="text-sm font-semibold">Run the test</h2></div><div className="flex flex-col gap-3"><input className={input} placeholder="Fyers App ID" value={appId} onChange={(e) => setAppId(e.target.value)} /><input className={input} placeholder="Fyers Access Token" type="password" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} /><label className="text-xs text-muted-foreground">From<input className={`${input} mt-1 w-full`} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-xs text-muted-foreground">To<input className={`${input} mt-1 w-full`} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label><div className="rounded-md bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">Bank Nifty, 5-minute data<br />Fixed EMA/WMA strategy<br />Monday, Tuesday, Friday only</div><button type="button" disabled={!appId.trim() || !accessToken.trim() || loading} onClick={run} className="flex h-11 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground disabled:opacity-50">{loading ? <><Loader2 className="size-4 animate-spin" /> Running...</> : <><Play className="size-4" /> Run fixed analysis</>}</button></div></aside>
      <main className="space-y-6">{error && <div className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="size-4 shrink-0" />{error}</div>}{!analysis && !error && <div className="rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">Choose your full historical range, ideally five years. The page will calculate the exact range from returned trading days and split it 60% / 20% / 20%.</div>}{analysis && <Summary analysis={analysis} conclusion={conclusion!} />}</main>
    </div>
  </div>
}

function Summary({ analysis, conclusion }: { analysis: Analysis; conclusion: [string, string] }) {
  const dev = analysis.periods[0].result
  const [oos, final] = [analysis.periods[1].result, analysis.periods[2].result]
  const check = [
    final.stats.profitFactor > 1 && final.metrics.expectancyCurrency > 0 ? "Final test: edge survives" : "Final test: edge does not survive",
    oos.metrics.avgTradesPerYear >= dev.metrics.avgTradesPerYear * 0.5 && final.metrics.avgTradesPerYear >= dev.metrics.avgTradesPerYear * 0.5 ? "Trade frequency: broadly stable" : "Trade frequency: materially lower outside development",
    oos.stats.totalTrades >= 30 && final.stats.totalTrades >= 30 ? "Sample size: at least 30 trades in each unseen period" : "Sample size warning: fewer than 30 trades in an unseen period",
  ]
  return <><section className="rounded-xl border border-border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Dataset used</p><p className="mt-1 text-lg font-semibold">{day(analysis.start)} to {day(analysis.end)}</p><p className="mt-1 text-sm text-muted-foreground">{analysis.days} trading days. First 60% is development; next 20% is validation; final 20% is the untouched historical pseudo-forward test.</p></section><section className="rounded-xl border border-primary/35 bg-primary/10 p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Bottom line</p><h3 className="mt-1 text-xl font-bold">{conclusion[0]}</h3><p className="mt-2 text-sm text-muted-foreground">{conclusion[1]} The Mon/Tue/Fri rule was not changed.</p></section><section><h3 className="font-semibold">Results, in order</h3><p className="mt-1 text-sm text-muted-foreground">Only the second and third cards count as unseen tests.</p><div className="mt-3 grid gap-4 xl:grid-cols-3">{analysis.periods.map((period, index) => <PeriodCard key={period.name} period={period} development={dev} index={index} />)}</div></section><section className="rounded-xl border border-border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Skeptical checks</p><div className="mt-3 grid gap-2 sm:grid-cols-3">{check.map((item) => <div key={item} className="rounded-md bg-muted/40 px-3 py-2 text-sm text-muted-foreground">{item}</div>)}</div></section></>
}

function PeriodCard({ period, development, index }: { period: Period; development: BacktestResult; index: number }) {
  const { stats, metrics } = period.result
  const label = ["1. Development", "2. Unseen validation", "3. Final unseen test"][index]
  const delta = index ? ((metrics.expectancyCurrency - development.metrics.expectancyCurrency) / Math.max(Math.abs(development.metrics.expectancyCurrency), 1)) * 100 : null
  const good = stats.profitFactor > 1 && metrics.expectancyCurrency > 0
  return <article className={`rounded-xl border bg-card p-5 ${index === 2 ? "border-primary/50" : "border-border"}`}><p className="text-xs font-semibold uppercase tracking-wide text-primary">{label}</p><h4 className="mt-1 font-semibold">{period.name}</h4><p className="mt-1 text-xs text-muted-foreground">{day(period.start)} to {day(period.end)}<br />{period.days} trading days</p><div className="mt-4 border-y border-border py-4"><p className="text-xs text-muted-foreground">Net return</p><p className={`mt-1 text-2xl font-bold ${stats.netPnlCurrency >= 0 ? "text-primary" : "text-destructive"}`}>{fmtInr(stats.netPnlCurrency, true)}</p><p className="text-sm text-muted-foreground">{fmtNum(stats.roi)}% return; {fmtNum(metrics.cagr)}% CAGR</p></div><div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4"><Metric label="Profit factor" value={fmtNum(stats.profitFactor)} good={stats.profitFactor > 1} /><Metric label="Expectancy" value={fmtInr(metrics.expectancyCurrency, true)} good={metrics.expectancyCurrency > 0} /><Metric label="Maximum drawdown" value={fmtInr(stats.maxDrawdownCurrency)} /><Metric label="Trades" value={String(stats.totalTrades)} /><Metric label="Win rate" value={`${fmtNum(stats.winRate)}%`} /><Metric label="Max loss streak" value={`${metrics.maxConsecutiveLosses} trades`} /></div>{delta !== null && <p className={`mt-4 rounded-md px-3 py-2 text-xs ${good ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"}`}>Expectancy is {delta >= 0 ? `${delta.toFixed(0)}% higher` : `${Math.abs(delta).toFixed(0)}% lower`} than development.</p>}<p className="mt-4 text-xs text-muted-foreground">Consistency: {consistency(period.result)}</p></article>
}

function Metric({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className={good === undefined ? "mt-0.5 font-semibold" : `mt-0.5 font-semibold ${good ? "text-primary" : "text-destructive"}`}>{value}</p></div>
}
