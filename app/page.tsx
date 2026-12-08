"use client"

import { useState } from "react"
import Link from "next/link"
import { Activity, AlertCircle, CandlestickChart, TrendingDown } from "lucide-react"
import { BacktestForm, type RunPayload } from "@/components/backtest-form"
import { EquityChart } from "@/components/equity-chart"
import { StatCards } from "@/components/stat-cards"
import { TradesTable } from "@/components/trades-table"
import type { BacktestResult } from "@/lib/types"

type YearCoverage = {
  year: number
  candles: number
  tradingDays: number
  averageBarsPerDay: number
  fullIntradayDays: number
}

export default function Page() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [meta, setMeta] = useState<{
    delta: number
    candles: number
    requestedFrom: string
    requestedTo: string
    returnedFrom: string
    returnedTo: string
    coverage: YearCoverage[]
  } | null>(null)

  const handleRun = async (payload: RunPayload) => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch("/api/options-backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: payload.appId,
          accessToken: payload.accessToken,
          resolution: payload.resolution,
          from: payload.from,
          to: payload.to,
          config: payload.config,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not run the BANK NIFTY spot backtest.")
      if (!data.result) throw new Error("The backtest response did not include a result.")
      setResult(data.result as BacktestResult)
      setMeta({
        delta: Number(data.delta),
        candles: Number(data.candles),
        requestedFrom: payload.from,
        requestedTo: payload.to,
        returnedFrom: String(data.returnedFrom),
        returnedTo: String(data.returnedTo),
        coverage: (data.coverage ?? []) as YearCoverage[],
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
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-5 sm:px-6">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <TrendingDown className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-balance">Bank Nifty EMA 200 / WMA 100 Backtest</h1>
            <p className="text-xs text-muted-foreground">Historical Fyers spot candles with configurable fixed-delta P&amp;L estimates</p>
            <Link href="/paper" className="mt-2 inline-block text-sm text-primary underline">Live Bank Nifty paper trading</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[380px_1fr]">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <BacktestForm onRun={handleRun} loading={loading} />
        </div>

        <div className="flex flex-col gap-6">
          {error && (
            <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div><p className="font-medium">Backtest failed</p><p className="text-destructive/90">{error}</p></div>
            </div>
          )}
          {!result && !error && <EmptyState />}
          {result && (
            <>
              {meta && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><Activity className="size-3.5 text-primary" />BANK NIFTY spot · delta {meta.delta}</span>
                  <span className="inline-flex items-center gap-1.5"><CandlestickChart className="size-3.5" />{meta.candles.toLocaleString()} spot candles processed</span>
                  <span className="inline-flex items-center gap-1.5">Tested spot range: {meta.returnedFrom} to {meta.returnedTo}{meta.requestedFrom !== meta.returnedFrom || meta.requestedTo !== meta.returnedTo ? ` (requested ${meta.requestedFrom} to ${meta.requestedTo})` : ""}</span>
                  <span className="inline-flex items-center gap-1.5 font-medium">CALL on long signal · PUT on short signal</span>
                </div>
              )}
              {meta?.coverage.length ? (
                <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Spot data coverage: </span>
                  {meta.coverage.map((year) => <span key={year.year} className="mr-3">{year.year}: {year.tradingDays} days, {year.candles.toLocaleString()} bars</span>)}
                </div>
              ) : null}
              <StatCards result={result} />
              <EquityChart result={result} />
              {meta && <TradesTable result={result} label="Bank Nifty Spot Delta" delta={meta.delta} />}
            </>
          )}
        </div>
      </div>
    </main>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-card/40 p-8">
      <h2 className="text-base font-semibold">Ready to backtest</h2>
      <p className="text-sm text-muted-foreground">Enter your Fyers App ID and daily access token, select a date range, delta, lots, and charges, then run the BANK NIFTY EMA 200 / WMA 100 backtest. Entries and exits use spot; INR P&amp;L is an estimate, not historical option premium P&amp;L.</p>
    </div>
  )
}
