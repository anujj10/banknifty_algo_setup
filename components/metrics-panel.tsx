"use client"

import { cn } from "@/lib/utils"
import { fmtInr, fmtNum, fmtPts } from "@/lib/format"
import { exportSummaryCsv } from "@/lib/export"
import type { BacktestResult } from "@/lib/types"
import { Download, Gauge } from "lucide-react"

export function MetricsPanel({ result, label }: { result: BacktestResult; label: string }) {
  const m = result.metrics

  const items: { label: string; value: string; hint?: string; tone?: "pos" | "neg" | "neutral" }[] = [
    { label: "Sharpe Ratio", value: fmtNum(m.sharpe), hint: "annualized", tone: m.sharpe >= 1 ? "pos" : m.sharpe < 0 ? "neg" : "neutral" },
    { label: "Sortino Ratio", value: fmtNum(m.sortino), hint: "downside risk", tone: m.sortino >= 1 ? "pos" : m.sortino < 0 ? "neg" : "neutral" },
    { label: "Annualized Return", value: `${fmtPts(m.cagr, 2)}%`, hint: "fixed capital / yr", tone: m.cagr >= 0 ? "pos" : "neg" },
    { label: "Recovery Factor", value: fmtNum(m.recoveryFactor), hint: "profit / drawdown", tone: m.recoveryFactor >= 1 ? "pos" : "neutral" },
    { label: "Max Win Streak", value: String(m.maxConsecutiveWins), hint: "consecutive", tone: "pos" },
    { label: "Max Loss Streak", value: String(m.maxConsecutiveLosses), hint: "consecutive", tone: "neg" },
    { label: "Avg Duration", value: `${fmtNum(m.avgDurationMin, 0)}m`, hint: `max ${fmtNum(m.maxDurationMin, 0)}m` },
    { label: "Return Std Dev", value: `${fmtNum(m.returnStdDev, 2)}%`, hint: "per trade" },
    { label: "Trading Days", value: String(m.tradingDays), hint: `${fmtNum(m.years, 2)} yrs` },
    { label: "Trades / Year", value: fmtNum(m.avgTradesPerYear, 1), hint: "frequency" },
  ]

  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Gauge className="size-4 text-primary" />
          Risk & Statistical Metrics
        </h3>
        <button
          type="button"
          onClick={() => exportSummaryCsv(result, label)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent"
        >
          <Download className="size-3.5" />
          Export summary
        </button>
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
        {items.map((it) => (
          <div key={it.label} className="bg-card px-4 py-3">
            <p className="text-[11px] text-muted-foreground">{it.label}</p>
            <p
              className={cn(
                "mt-0.5 font-mono text-base font-semibold tabular-nums",
                it.tone === "pos" && "text-primary",
                it.tone === "neg" && "text-destructive",
              )}
            >
              {it.value}
            </p>
            {it.hint && <p className="text-[10px] text-muted-foreground">{it.hint}</p>}
          </div>
        ))}
      </div>

      {/* Month-by-month breakdown */}
      <div className="border-b border-border px-5 py-4">
        <h4 className="mb-3 text-xs font-semibold text-muted-foreground">Monthly Return: No-Lock vs Actual</h4>
        {result.monthly.length === 0 ? (
          <p className="text-sm text-muted-foreground">No monthly data.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 pr-4 font-medium">Month</th>
                  <th className="pb-2 pr-4 text-right font-medium">Trades</th>
                  <th className="pb-2 pr-4 text-right font-medium">Actual P&L (pts)</th>
                  <th className="pb-2 pr-4 text-right font-medium">No-Lock Peak %</th>
                  <th className="pb-2 pr-4 text-right font-medium">No-Lock End %</th>
                  <th className="pb-2 text-right font-medium">Actual %</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly.map((m) => (
                  <tr key={m.label} className="border-t border-border/60">
                    <td className="py-2 pr-4 font-medium">{m.label}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-muted-foreground">{m.trades}</td>
                    <td
                      className={cn(
                        "py-2 pr-4 text-right font-mono tabular-nums",
                        m.netPnl >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(m.netPnl, 0)}
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-4 text-right font-mono font-semibold tabular-nums",
                        m.noLockPeakReturnPct >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(m.noLockPeakReturnPct, 2)}%
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-4 text-right font-mono font-semibold tabular-nums",
                        m.noLockEndReturnPct >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(m.noLockEndReturnPct, 2)}%
                    </td>
                    <td
                      className={cn(
                        "py-2 text-right font-mono font-semibold tabular-nums",
                        m.endReturnPct >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(m.endReturnPct, 2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Year-over-year breakdown */}
      <div className="px-5 py-4">
        <h4 className="mb-3 text-xs font-semibold text-muted-foreground">Year-over-Year Growth</h4>
        {result.yearly.length === 0 ? (
          <p className="text-sm text-muted-foreground">No yearly data.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 pr-4 font-medium">Year</th>
                  <th className="pb-2 pr-4 text-right font-medium">Trades</th>
                  <th className="pb-2 pr-4 text-right font-medium">Win %</th>
                  <th className="pb-2 pr-4 text-right font-medium">P&L (pts)</th>
                  <th className="pb-2 pr-4 text-right font-medium">P&L (₹)</th>
                  <th className="pb-2 pr-4 text-right font-medium">End Capital</th>
                  <th className="pb-2 text-right font-medium">Growth %</th>
                </tr>
              </thead>
              <tbody>
                {result.yearly.map((y) => (
                  <tr key={y.year} className="border-t border-border/60">
                    <td className="py-2 pr-4 font-medium">{y.year}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-muted-foreground">{y.trades}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-muted-foreground">
                      {fmtNum(y.winRate, 1)}
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-4 text-right font-mono tabular-nums",
                        y.netPnl >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(y.netPnl, 0)}
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-4 text-right font-mono font-semibold tabular-nums",
                        y.netPnlCurrency >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtInr(y.netPnlCurrency, true)}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-muted-foreground">
                      {fmtInr(y.endCapital)}
                    </td>
                    <td
                      className={cn(
                        "py-2 text-right font-mono font-semibold tabular-nums",
                        y.growthPct >= 0 ? "text-primary" : "text-destructive",
                      )}
                    >
                      {fmtPts(y.growthPct, 2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
