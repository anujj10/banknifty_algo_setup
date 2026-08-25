"use client"

import { useState } from "react"
import { CalendarDays, Clock, Filter, KeyRound, LineChart, Loader2, Play, Plus, SlidersHorizontal, Trash2, Wallet } from "lucide-react"
import { cn } from "@/lib/utils"
import { INDICES, RESOLUTIONS } from "@/lib/format"
import type { BacktestConfig } from "@/lib/types"

export interface RunPayload {
  appId: string
  accessToken: string
  symbol: string
  resolution: string
  from: string
  to: string
  config: BacktestConfig
}

export const DEFAULT_CONFIG: BacktestConfig = {
  strategyType: "emaWma",
  enableLong: true,
  enableShort: true,
  emaPeriod: 200,
  wmaPeriod: 100,
  smaPeriod: 31,
  signalWmaPeriod: 50,
  initialSL: 39,
  breakevenTrigger: 20,
  lockTrigger: 29,
  lockAmount: 30,
  trailGap: 5,
  slopeLookback: 10,
  slopeThreshold: 2,
  squareOffIntraday: true,
  useAtrFilter: true,
  atrPeriod: 14,
  atrThreshold: 20,
  useAdxFilter: true,
  adxPeriod: 14,
  adxThreshold: 21,
  useNoTradeWindow: false,
  noTradeWindows: [{ start: "09:15", end: "09:45" }],
  noTradeStart: "09:15",
  noTradeEnd: "09:45",
  tradeDays: [1, 2, 5],
  useMonthlyRiskControls: true,
  monthlyReduceSizeAtPct: 5,
  monthlyReducedSizePct: 50,
  monthlyFirstLockFloorPct: 3,
  monthlySecondTargetPct: 8,
  monthlySecondLockFloorPct: 5,
  useMonthlyStopAfterReturn: false,
  monthlyStopAfterReturnPct: 10,
  useMonthlyStopAfterLoss: false,
  monthlyStopAfterLossPct: 3,
  lots: 1,
  lotSize: INDICES[0].lotSize,
  delta: 0.5,
  slippage: 0.5,
  brokerPerLot: 40,
  capital: 200000,
}

function isoDaysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}

// IST weekday values match JS getUTCDay(): 1=Mon ... 5=Fri. NSE trades Mon-Fri.
const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
] as const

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

const inputCls =
  "h-9 w-full rounded-md border border-border bg-input/40 px-3 text-sm text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 placeholder:text-muted-foreground/50"

function NumberInput({
  value,
  onChange,
  step = 1,
  min,
  max,
}: {
  value: number
  onChange: (n: number) => void
  step?: number
  min?: number
  max?: number
}) {
  return (
    <input
      type="number"
      className={inputCls}
      value={value}
      step={step}
      min={min}
      max={max}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: React.ElementType
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-2 pb-1">
      <Icon className="size-4 text-primary" />
      <h2 className="text-sm font-semibold tracking-tight">{children}</h2>
    </div>
  )
}

export function BacktestForm({
  onRun,
  loading,
}: {
  onRun: (payload: RunPayload) => void
  loading: boolean
}) {
  const [appId, setAppId] = useState("")
  const [accessToken, setAccessToken] = useState("")
  const [symbol, setSymbol] = useState<string>(INDICES[0].symbol)
  const [resolution, setResolution] = useState<string>(RESOLUTIONS[0].value)
  const [from, setFrom] = useState(isoDaysAgo(30))
  const [to, setTo] = useState(isoDaysAgo(0))
  const [config, setConfig] = useState<BacktestConfig>(DEFAULT_CONFIG)

  const setCfg = (patch: Partial<BacktestConfig>) =>
    setConfig((c) => ({ ...c, ...patch }))

  const selectStrategy = (strategyType: BacktestConfig["strategyType"]) => {
    if (strategyType === "smaWma") {
      setConfig((c) => ({
        ...c,
        strategyType,
        emaPeriod: 200,
        smaPeriod: 31,
        signalWmaPeriod: 50,
        initialSL: 20,
        breakevenTrigger: 10,
        trailGap: 5,
      }))
      return
    }
    setCfg({ strategyType })
  }

  const setNoTradeWindow = (
    index: number,
    patch: Partial<BacktestConfig["noTradeWindows"][number]>,
  ) =>
    setConfig((c) => ({
      ...c,
      noTradeWindows: c.noTradeWindows.map((window, i) =>
        i === index ? { ...window, ...patch } : window,
      ),
    }))

  const addNoTradeWindow = () =>
    setConfig((c) => ({
      ...c,
      useNoTradeWindow: true,
      noTradeWindows: [...c.noTradeWindows, { start: "12:00", end: "12:30" }],
    }))

  const removeNoTradeWindow = (index: number) =>
    setConfig((c) => {
      const noTradeWindows = c.noTradeWindows.filter((_, i) => i !== index)
      return {
        ...c,
        noTradeWindows: noTradeWindows.length ? noTradeWindows : [{ start: "09:15", end: "09:45" }],
      }
    })

  const canRun = appId.trim() && accessToken.trim() && !loading

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canRun) return
    onRun({ appId: appId.trim(), accessToken: accessToken.trim(), symbol, resolution, from, to, config })
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-6 rounded-xl border border-border bg-card p-5"
    >
      {/* Credentials */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={KeyRound}>Fyers Credentials</SectionTitle>
        <Field label="App ID" hint="e.g. XXXXXXXXXX-100">
          <input
            className={inputCls}
            placeholder="Your Fyers App ID"
            value={appId}
            onChange={(e) => setAppId(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label="Access Token" hint="Daily access token from your Fyers auth flow">
          <input
            className={inputCls}
            placeholder="Paste access token"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            type="password"
            autoComplete="off"
          />
        </Field>
      </section>

      <div className="h-px bg-border" />

      {/* Market & range */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={LineChart}>Market & Range</SectionTitle>
        <Field label="Index">
          <div className="grid grid-cols-2 gap-2">
            {INDICES.map((idx) => (
              <button
                key={idx.symbol}
                type="button"
                onClick={() => {
                  setSymbol(idx.symbol)
                  setCfg({ lotSize: idx.lotSize })
                }}
                className={cn(
                  "h-9 rounded-md border text-sm font-medium transition",
                  symbol === idx.symbol
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
                )}
              >
                {idx.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Timeframe">
          <div className="grid grid-cols-3 gap-2">
            {RESOLUTIONS.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setResolution(r.value)}
                className={cn(
                  "h-9 rounded-md border text-sm font-medium transition",
                  resolution === r.value
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From">
            <input
              type="date"
              className={inputCls}
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              className={inputCls}
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </Field>
        </div>
      </section>

      <div className="h-px bg-border" />

      {/* Strategy params */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={SlidersHorizontal}>Strategy Parameters</SectionTitle>
        <Field label="Strategy">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => selectStrategy("emaWma")} className={cn("min-h-12 rounded-md border px-2 text-left text-xs font-medium transition", config.strategyType === "emaWma" ? "border-primary bg-primary/15 text-primary" : "border-border bg-input/30 text-muted-foreground hover:text-foreground")}>
              EMA 200 + WMA crossover
            </button>
            <button type="button" onClick={() => selectStrategy("smaWma")} className={cn("min-h-12 rounded-md border px-2 text-left text-xs font-medium transition", config.strategyType === "smaWma" ? "border-primary bg-primary/15 text-primary" : "border-border bg-input/30 text-muted-foreground hover:text-foreground")}>
              EMA 200 + SMA/WMA crossover
            </button>
          </div>
        </Field>
        {config.strategyType === "smaWma" && <p className="rounded-md bg-primary/10 p-3 text-xs leading-5 text-muted-foreground">CALL: price above EMA 200, price crosses above SMA 31, and SMA 31 is above WMA 50. PUT: price below EMA 200, price crosses below SMA 31, and SMA 31 is below WMA 50. This version never uses volume. Initial SL 20 pts; at +10 the stop moves to breakeven and trails 5 pts behind the best move.</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="CALL / LONG trades">
            <button
              type="button"
              onClick={() => setCfg({ enableLong: !config.enableLong })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.enableLong
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.enableLong ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="PUT / SHORT trades">
            <button
              type="button"
              onClick={() => setCfg({ enableShort: !config.enableShort })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.enableShort
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.enableShort ? "Enabled" : "Disabled"}
            </button>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="EMA Period (trend)">
            <NumberInput value={config.emaPeriod} onChange={(n) => setCfg({ emaPeriod: n })} min={1} />
          </Field>
          {config.strategyType === "emaWma" ? <Field label="WMA Period (signal)"><NumberInput value={config.wmaPeriod} onChange={(n) => setCfg({ wmaPeriod: n })} min={1} /></Field> : <Field label="SMA Period (signal)"><NumberInput value={config.smaPeriod} onChange={(n) => setCfg({ smaPeriod: n })} min={1} /></Field>}
          {config.strategyType === "smaWma" && <Field label="WMA Period (confirmation)"><NumberInput value={config.signalWmaPeriod} onChange={(n) => setCfg({ signalWmaPeriod: n })} min={1} /></Field>}
          <Field label="Initial SL (pts)">
            <NumberInput value={config.initialSL} onChange={(n) => setCfg({ initialSL: n })} min={1} />
          </Field>
          <Field label="Breakeven at (pts)">
            <NumberInput value={config.breakevenTrigger} onChange={(n) => setCfg({ breakevenTrigger: n })} min={1} />
          </Field>
          {config.strategyType === "emaWma" && <Field label="Lock trigger (pts)">
            <NumberInput value={config.lockTrigger} onChange={(n) => setCfg({ lockTrigger: n })} min={1} />
          </Field>}
          {config.strategyType === "emaWma" && <Field label="Locked profit (pts)">
            <NumberInput value={config.lockAmount} onChange={(n) => setCfg({ lockAmount: n })} min={1} />
          </Field>}
          <Field label="Trail gap (pts)">
            <NumberInput value={config.trailGap} onChange={(n) => setCfg({ trailGap: n })} min={1} />
          </Field>
          {config.strategyType === "emaWma" && <Field label="Slope lookback (bars)">
            <NumberInput value={config.slopeLookback} onChange={(n) => setCfg({ slopeLookback: n })} min={1} />
          </Field>}
          {config.strategyType === "emaWma" && <Field label="Slope threshold (pts)" hint="Min downward WMA slope to allow entry">
            <NumberInput value={config.slopeThreshold} onChange={(n) => setCfg({ slopeThreshold: n })} min={0} step={0.5} />
          </Field>}
          <Field label="Intraday square-off">
            <button
              type="button"
              onClick={() => setCfg({ squareOffIntraday: !config.squareOffIntraday })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.squareOffIntraday
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.squareOffIntraday ? "Enabled" : "Disabled"}
            </button>
          </Field>
        </div>
      </section>

      <div className="h-px bg-border" />

      {/* Entry filters */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={Filter}>Entry Filters</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field label="ATR filter" hint="Only trade when ATR ≥ threshold">
            <button
              type="button"
              onClick={() => setCfg({ useAtrFilter: !config.useAtrFilter })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useAtrFilter
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useAtrFilter ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="ADX filter" hint="Only trade when ADX ≥ threshold">
            <button
              type="button"
              onClick={() => setCfg({ useAdxFilter: !config.useAdxFilter })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useAdxFilter
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useAdxFilter ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="ATR period">
            <NumberInput value={config.atrPeriod} onChange={(n) => setCfg({ atrPeriod: n })} min={1} />
          </Field>
          <Field label="ATR threshold (pts)">
            <NumberInput value={config.atrThreshold} onChange={(n) => setCfg({ atrThreshold: n })} min={0} step={1} />
          </Field>
          <Field label="ADX period">
            <NumberInput value={config.adxPeriod} onChange={(n) => setCfg({ adxPeriod: n })} min={1} />
          </Field>
          <Field label="ADX threshold" hint="0-100 · 20 = trending">
            <NumberInput value={config.adxThreshold} onChange={(n) => setCfg({ adxThreshold: n })} min={0} max={100} step={1} />
          </Field>
        </div>
      </section>

      <div className="h-px bg-border" />

      {/* No-trade time windows */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={Clock}>No-Trade Windows (IST)</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Block entries" hint="Skip new trades in this window">
            <button
              type="button"
              onClick={() => setCfg({ useNoTradeWindow: !config.useNoTradeWindow })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useNoTradeWindow
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useNoTradeWindow ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="Add slot" hint="Create another blocked time range">
            <button
              type="button"
              onClick={addNoTradeWindow}
              className="flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-input/30 text-sm font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="size-4" />
              Add
            </button>
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          {config.noTradeWindows.map((window, index) => (
            <div key={index} className="grid grid-cols-[1fr_1fr_36px] items-end gap-2">
              <Field label={`From ${index + 1}`}>
                <input
                  type="time"
                  className={inputCls}
                  value={window.start}
                  disabled={!config.useNoTradeWindow}
                  onChange={(e) => setNoTradeWindow(index, { start: e.target.value })}
                />
              </Field>
              <Field label={`To ${index + 1}`}>
                <input
                  type="time"
                  className={inputCls}
                  value={window.end}
                  disabled={!config.useNoTradeWindow}
                  onChange={(e) => setNoTradeWindow(index, { end: e.target.value })}
                />
              </Field>
              <button
                type="button"
                aria-label={`Remove no-trade slot ${index + 1}`}
                disabled={!config.useNoTradeWindow || config.noTradeWindows.length === 1}
                onClick={() => removeNoTradeWindow(index)}
                className="flex size-9 items-center justify-center rounded-md border border-border bg-input/30 text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="h-px bg-border" />

      {/* Trading days */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={CalendarDays}>Trading Days (IST)</SectionTitle>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => {
            const active = config.tradeDays.includes(d.value)
            return (
              <button
                key={d.value}
                type="button"
                onClick={() =>
                  setCfg({
                    tradeDays: active
                      ? config.tradeDays.filter((v) => v !== d.value)
                      : [...config.tradeDays, d.value].sort((a, b) => a - b),
                  })
                }
                className={cn(
                  "h-9 min-w-14 flex-1 rounded-md border px-3 text-sm font-medium transition",
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
                )}
              >
                {d.label}
              </button>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          {config.tradeDays.length === 0
            ? "No days selected — no trades will be taken."
            : "Entries are only taken on the highlighted weekdays."}
        </p>
      </section>

      <div className="h-px bg-border" />

      {/* Monthly risk controls */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={Filter}>Monthly Risk Controls</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly locks" hint="Reduce size and protect monthly gains">
            <button
              type="button"
              onClick={() => setCfg({ useMonthlyRiskControls: !config.useMonthlyRiskControls })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useMonthlyRiskControls
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useMonthlyRiskControls ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="Stop after return" hint="Optional monthly target stop">
            <button
              type="button"
              onClick={() => setCfg({ useMonthlyStopAfterReturn: !config.useMonthlyStopAfterReturn })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useMonthlyStopAfterReturn
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useMonthlyStopAfterReturn ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="Stop after loss" hint="Optional monthly loss circuit breaker">
            <button
              type="button"
              onClick={() => setCfg({ useMonthlyStopAfterLoss: !config.useMonthlyStopAfterLoss })}
              className={cn(
                "h-9 rounded-md border text-sm font-medium transition",
                config.useMonthlyStopAfterLoss
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {config.useMonthlyStopAfterLoss ? "Enabled" : "Disabled"}
            </button>
          </Field>
          <Field label="Reduce size at (%)" hint="Monthly target that switches to reduced size">
            <NumberInput
              value={config.monthlyReduceSizeAtPct}
              onChange={(n) => setCfg({ monthlyReduceSizeAtPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
          <Field label="Reduced size (%)" hint="0 skips entries after target">
            <NumberInput
              value={config.monthlyReducedSizePct}
              onChange={(n) => setCfg({ monthlyReducedSizePct: n })}
              min={0}
              max={100}
              step={5}
            />
          </Field>
          <Field label="First lock floor (%)" hint="Stop if monthly return falls below this">
            <NumberInput
              value={config.monthlyFirstLockFloorPct}
              onChange={(n) => setCfg({ monthlyFirstLockFloorPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
          <Field label="Second target (%)" hint="Higher target that raises the lock floor">
            <NumberInput
              value={config.monthlySecondTargetPct}
              onChange={(n) => setCfg({ monthlySecondTargetPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
          <Field label="Second lock floor (%)" hint="Stop if return falls below this after second target">
            <NumberInput
              value={config.monthlySecondLockFloorPct}
              onChange={(n) => setCfg({ monthlySecondLockFloorPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
          <Field label="Stop target (%)" hint="No more trades once monthly return reaches this">
            <NumberInput
              value={config.monthlyStopAfterReturnPct}
              onChange={(n) => setCfg({ monthlyStopAfterReturnPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
          <Field label="Monthly loss limit (%)" hint="No more trades once realized return reaches this loss">
            <NumberInput
              value={config.monthlyStopAfterLossPct}
              onChange={(n) => setCfg({ monthlyStopAfterLossPct: n })}
              min={0}
              step={0.25}
            />
          </Field>
        </div>
      </section>

      <div className="h-px bg-border" />

      {/* Position & costs */}
      <section className="flex flex-col gap-3">
        <SectionTitle icon={Wallet}>Position & Costs</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Lots">
            <NumberInput value={config.lots} onChange={(n) => setCfg({ lots: n })} min={1} />
          </Field>
          <Field label="Lot size (units)" hint="Nifty 75 · Bank Nifty 30">
            <NumberInput value={config.lotSize} onChange={(n) => setCfg({ lotSize: n })} min={1} />
          </Field>
          <Field label="Option delta" hint="0.5 = ATM · premium = pts × delta">
            <NumberInput value={config.delta} onChange={(n) => setCfg({ delta: n })} min={0.01} max={1} step={0.05} />
          </Field>
          <Field label="Slippage (pts/side)" hint="Applied on entry & exit">
            <NumberInput value={config.slippage} onChange={(n) => setCfg({ slippage: n })} min={0} step={0.25} />
          </Field>
          <Field label="Cost / lot (₹)" hint="Round-trip brokerage + charges">
            <NumberInput value={config.brokerPerLot} onChange={(n) => setCfg({ brokerPerLot: n })} min={0} step={5} />
          </Field>
          <Field label="Capital (₹)" hint="For ROI %">
            <NumberInput value={config.capital} onChange={(n) => setCfg({ capital: n })} min={1} step={10000} />
          </Field>
          <Field label="Qty / trade" hint="Lots × lot size">
            <div className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-mono tabular-nums text-muted-foreground">
              {(config.lots * config.lotSize).toLocaleString("en-IN")}
            </div>
          </Field>
        </div>
      </section>

      <button
        type="submit"
        disabled={!canRun}
        className="mt-1 flex h-11 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Running backtest…
          </>
        ) : (
          <>
            <Play className="size-4" />
            Run Backtest
          </>
        )}
      </button>
    </form>
  )
}
