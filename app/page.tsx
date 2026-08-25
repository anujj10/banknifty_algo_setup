"use client"

import { useMemo, useState } from "react"
import { Activity, AlertCircle, TrendingDown, CandlestickChart } from "lucide-react"
import { BacktestForm, type RunPayload } from "@/components/backtest-form"
import { BotDashboardSwitch } from "@/components/bot-dashboard-switch"
import { StatCards } from "@/components/stat-cards"
import { EquityChart } from "@/components/equity-chart"
import { MetricsPanel } from "@/components/metrics-panel"
import { TradesTable } from "@/components/trades-table"
import { RobustnessAnalysisV2 } from "@/components/robustness-analysis-v2"
import { RobustnessConditions } from "@/components/robustness-conditions"
import { runBacktest } from "@/lib/backtest"
import { INDICES } from "@/lib/format"
import type { BacktestResult, Candle, MonthlyStat } from "@/lib/types"

type YearCoverage = {
  year: number
  candles: number
  tradingDays: number
  averageBarsPerDay: number
  fullIntradayDays: number
}

function istDateAndMinutes(time: number) {
  const date = new Date((time + 19800) * 1000)
  return {
    date: date.toISOString().slice(0, 10),
    year: date.getUTCFullYear(),
    minutes: date.getUTCHours() * 60 + date.getUTCMinutes(),
  }
}

function yearCoverage(candles: Candle[]): YearCoverage[] {
  const byYear = new Map<number, Map<string, number[]>>()
  for (const candle of candles) {
    const { date, year, minutes } = istDateAndMinutes(candle.time)
    const days = byYear.get(year) ?? new Map<string, number[]>()
    const bars = days.get(date) ?? []
    bars.push(minutes)
    days.set(date, bars)
    byYear.set(year, days)
  }

  return [...byYear.entries()].map(([year, days]) => {
    const candlesInYear = [...days.values()].reduce((sum, bars) => sum + bars.length, 0)
    // At least 20 bars between 09:15–15:30 is enough to identify a genuine
    // intraday day for any of the supported 1/5/15 minute resolutions.
    const fullIntradayDays = [...days.values()].filter((bars) =>
      bars.filter((minutes) => minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30).length >= 20,
    ).length
    return {
      year,
      candles: candlesInYear,
      tradingDays: days.size,
      averageBarsPerDay: days.size ? candlesInYear / days.size : 0,
      fullIntradayDays,
    }
  }).sort((a, b) => a.year - b.year)
}

function mergeMonthlyNoLockComparison(actual: MonthlyStat[], noLock: MonthlyStat[]): MonthlyStat[] {
  const actualByMonth = new Map(actual.map((m) => [m.label, m]))
  const noLockByMonth = new Map(noLock.map((m) => [m.label, m]))
  const labels = [...new Set([...actualByMonth.keys(), ...noLockByMonth.keys()])].sort()

  return labels.map((label) => {
    const actualMonth = actualByMonth.get(label)
    const noLockMonth = noLockByMonth.get(label)
    const source = actualMonth ?? noLockMonth!
    return {
      ...source,
      trades: actualMonth?.trades ?? 0,
      netPnl: actualMonth?.netPnl ?? 0,
      netPnlCurrency: actualMonth?.netPnlCurrency ?? 0,
      peakPnlCurrency: actualMonth?.peakPnlCurrency ?? 0,
      endReturnPct: actualMonth?.endReturnPct ?? 0,
      peakReturnPct: actualMonth?.peakReturnPct ?? 0,
      noLockNetPnlCurrency: noLockMonth?.netPnlCurrency ?? 0,
      noLockPeakPnlCurrency: noLockMonth?.peakPnlCurrency ?? 0,
      noLockEndReturnPct: noLockMonth?.endReturnPct ?? 0,
      noLockPeakReturnPct: noLockMonth?.peakReturnPct ?? 0,
    }
  })
}

export default function Page() {
  const [view, setView] = useState<"live" | "backtest" | "robustness">("live")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [meta, setMeta] = useState<{ candles: number; label: string; requestedFrom: string; requestedTo: string; returnedFrom: string; returnedTo: string; strategyType: string; firstPositiveVolume: string | null; volumeCoveragePct: number; yearCoverage: YearCoverage[] } | null>(null)

  const handleRun = async (payload: RunPayload) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/candles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: payload.appId,
          accessToken: payload.accessToken,
          symbol: payload.symbol,
          resolution: payload.resolution,
          from: payload.from,
          to: payload.to,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Failed to fetch candles from Fyers.")
      }
      const candles = data.candles as Candle[]
      if (!candles.length) {
        throw new Error("Fyers returned no candles for this range. Try a different date range.")
      }

      const lockedBt = runBacktest(candles, payload.config)
      const noLockBt = runBacktest(candles, {
        ...payload.config,
        useMonthlyRiskControls: false,
        useMonthlyStopAfterReturn: false,
      })
      setResult({
        ...lockedBt,
        monthly: mergeMonthlyNoLockComparison(lockedBt.monthly, noLockBt.monthly),
      })
      setMeta({
        candles: candles.length,
        label: INDICES.find((i) => i.symbol === payload.symbol)?.label ?? payload.symbol,
        requestedFrom: payload.from,
        requestedTo: payload.to,
        returnedFrom: new Date((candles[0].time + 19800) * 1000).toISOString().slice(0, 10),
        returnedTo: new Date((candles[candles.length - 1].time + 19800) * 1000).toISOString().slice(0, 10),
        strategyType: payload.config.strategyType,
        firstPositiveVolume: candles.find((c) => c.volume > 0) ? new Date(((candles.find((c) => c.volume > 0)!.time) + 19800) * 1000).toISOString().slice(0, 10) : null,
        volumeCoveragePct: candles.length ? (candles.filter((c) => c.volume > 0).length / candles.length) * 100 : 0,
        yearCoverage: yearCoverage(candles),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.")
      setResult(null)
      setMeta(null)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <TrendingDown className="size-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-balance">
                Bank Nifty EMA/WMA Algo Desk
              </h1>
              <p className="text-xs text-muted-foreground">
                Fyers API trading bot and backtest workspace for the CALL / PUT strategy
              </p>
            </div>
          </div>
          <div className="flex overflow-hidden rounded-md border border-border">
            <button
              type="button"
              onClick={() => setView("live")}
              className={`h-9 px-4 text-sm font-semibold transition ${view === "live" ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              Live Bot
            </button>
            <button
              type="button"
              onClick={() => setView("backtest")}
              className={`h-9 px-4 text-sm font-semibold transition ${view === "backtest" ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              Backtest
            </button>
            <button
              type="button"
              onClick={() => setView("robustness")}
              className={`h-9 px-4 text-sm font-semibold transition ${view === "robustness" ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              Robustness
            </button>
          </div>
        </div>
      </header>

      {view === "live" ? (
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <BotDashboardSwitch />
        </div>
      ) : view === "robustness" ? (
        <>
          <RobustnessAnalysisV2 />
          <RobustnessConditions />
        </>
      ) : (
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[380px_1fr]">
        {/* Left: form */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <BacktestForm onRun={handleRun} loading={loading} />
        </div>

        {/* Right: results */}
        <div className="flex flex-col gap-6">
          {error && (
            <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium">Backtest failed</p>
                <p className="text-destructive/90">{error}</p>
              </div>
            </div>
          )}

          {!result && !error && <EmptyState />}

          {result && (
            <>
              {meta && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Activity className="size-3.5 text-primary" />
                    {meta.label}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CandlestickChart className="size-3.5" />
                    {meta.candles.toLocaleString()} candles processed
                  </span>
                  <span className={meta.requestedFrom === meta.returnedFrom && meta.requestedTo === meta.returnedTo ? "inline-flex items-center gap-1.5" : "inline-flex items-center gap-1.5 font-medium text-amber-500"}>
                    Data returned: {meta.returnedFrom} to {meta.returnedTo}
                    {meta.requestedFrom !== meta.returnedFrom || meta.requestedTo !== meta.returnedTo ? ` (requested ${meta.requestedFrom} to ${meta.requestedTo})` : ""}
                  </span>
                  {meta.strategyType === "smaVwma" && <span className={meta.firstPositiveVolume ? "inline-flex items-center gap-1.5" : "inline-flex items-center gap-1.5 font-medium text-amber-500"}>
                    VWMA volume: {meta.volumeCoveragePct.toFixed(1)}% usable{meta.volumeCoveragePct < 100 ? " · all-zero 50-bar windows use WMA(50) fallback" : ""}{meta.firstPositiveVolume ? ` · first usable candle ${meta.firstPositiveVolume}` : " · Fyers returned no volume; WMA(50) fallback used"}
                  </span>}
                  <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
                    Trade side: CALL / LONG + PUT / SHORT
                  </span>
                </div>
              )}
              {meta && (
                <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Historical data audit: </span>
                  {meta.yearCoverage.map((year) => (
                    <span key={year.year} className={year.fullIntradayDays === 0 ? "mr-3 font-medium text-destructive" : "mr-3"}>
                      {year.year}: {year.tradingDays} days, {year.candles.toLocaleString()} bars, {year.averageBarsPerDay.toFixed(0)} bars/day{year.fullIntradayDays === 0 ? " — no usable intraday sessions" : ""}
                    </span>
                  ))}
                </div>
              )}
              <StatCards result={result} />
              <EquityChart result={result} />
              <MetricsPanel result={result} label={meta?.label ?? "backtest"} />
              <TradesTable result={result} label={meta?.label ?? "backtest"} />
            </>
          )}
        </div>
      </div>
      )}
    </main>
  )
}

function EmptyState() {
  const rules = [
    "Trade side: CALL / LONG and PUT / SHORT, controlled by the strategy toggles.",
    "EMA/WMA: CALL above EMA 200 on a WMA cross with positive slope; PUT below EMA 200 on a WMA cross with negative slope.",
    "SMA/VWMA: price crosses SMA 31 while SMA 31 confirms above/below VWMA 50, in the EMA 200 trend direction.",
    "Both sides use the same configurable stop, breakeven, lock, and trailing rules.",
  ]
  return (
    <div className="flex flex-col gap-5 rounded-xl border border-dashed border-border bg-card/40 p-8">
      <div className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <TrendingDown className="size-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold">Ready to backtest</h2>
          <p className="text-sm text-muted-foreground">
            Enter your Fyers App ID and Access Token, pick an index and range, then run.
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {rules.map((r, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm text-muted-foreground">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
            {r}
          </li>
        ))}
      </ul>
    </div>
  )
}
