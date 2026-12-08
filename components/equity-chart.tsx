"use client"

import { useState } from "react"
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { cn } from "@/lib/utils"
import type { BacktestResult } from "@/lib/types"
import { fmtInr, fmtPts } from "@/lib/format"

type Mode = "pts" | "inr"

export function EquityChart({ result }: { result: BacktestResult }) {
  const [mode, setMode] = useState<Mode>("inr")

  const data = result.equity.map((e) => ({
    trade: e.tradeIndex,
    equity: Number(e.equity.toFixed(2)),
    equityCurrency: Number(e.equityCurrency.toFixed(0)),
  }))

  const positive = result.stats.netPnl >= 0
  const stroke = positive ? "var(--color-primary)" : "var(--color-destructive)"
  const isInr = mode === "inr"
  const dataKey = isInr ? "equityCurrency" : "equity"

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <h3 className="text-sm font-semibold">
            {isInr ? "Estimated Equity Curve" : "Cumulative Spot P&L"}
          </h3>
          <span className="font-mono text-sm text-muted-foreground">
            {isInr
              ? fmtInr(result.stats.netPnlCurrency, true)
              : `${fmtPts(result.stats.netPnl)} pts`}
          </span>
        </div>
        <div className="flex overflow-hidden rounded-md border border-border">
          {(["inr", "pts"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "px-3 py-1 text-xs font-medium transition",
                mode === m
                  ? "bg-primary/15 text-primary"
                  : "bg-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "inr" ? "₹" : "Spot points"}
            </button>
          ))}
        </div>
      </div>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
                <stop offset="100%" stopColor={stroke} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="trade"
              tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--color-border)" }}
              label={{
                value: "Trade #",
                position: "insideBottom",
                offset: -2,
                fill: "var(--color-muted-foreground)",
                fontSize: 11,
              }}
            />
            <YAxis
              tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={isInr ? 64 : 48}
              tickFormatter={(v) =>
                isInr ? `₹${(Number(v) / 1000).toFixed(0)}k` : String(v)
              }
            />
            <Tooltip
              contentStyle={{
                background: "var(--color-popover)",
                border: "1px solid var(--color-border)",
                borderRadius: 8,
                fontSize: 12,
              }}
              labelStyle={{ color: "var(--color-muted-foreground)" }}
              formatter={(v) =>
                isInr
                  ? [fmtInr(Number(v)), "Capital"]
                  : [`${fmtPts(Number(v))} pts`, "Cumulative"]
              }
              labelFormatter={(l) => `Trade ${l}`}
            />
            <Area
              type="monotone"
              dataKey={dataKey}
              stroke={stroke}
              strokeWidth={2}
              fill="url(#equityFill)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
