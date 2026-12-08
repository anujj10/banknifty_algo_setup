"use client"

import { Download } from "lucide-react"
import { cn } from "@/lib/utils"
import { fmtDateTime, fmtInr, fmtNum, fmtPts } from "@/lib/format"
import { exportTradesCsv } from "@/lib/export"
import type { BacktestResult } from "@/lib/types"

export function TradesTable({ result, label }: { result: BacktestResult; label: string }) {
  const { trades } = result
  const longTrades = trades.filter((t) => t.side === "LONG").length
  const shortTrades = trades.filter((t) => t.side === "SHORT").length

  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h3 className="text-sm font-semibold">Trade Log</h3>
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-muted-foreground">
            {trades.length} trades ({longTrades} CALL buys, {shortTrades} PUT buys)
          </span>
          <button
            type="button"
            onClick={() => exportTradesCsv(result, label)}
            disabled={trades.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="size-3.5" />
            Download CSV
          </button>
        </div>
      </div>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-card">
            <tr className="text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">#</th>
              <th className="px-4 py-2 font-medium">Side</th>
              <th className="px-4 py-2 font-medium">ATM contract</th>
              <th className="px-4 py-2 font-medium">Entry</th>
              <th className="px-4 py-2 text-right font-medium">Spot</th>
              <th className="px-4 py-2 text-right font-medium">Buy premium</th>
              <th className="px-4 py-2 text-right font-medium">Lots</th>
              <th className="px-4 py-2 font-medium">Exit</th>
              <th className="px-4 py-2 text-right font-medium">Spot</th>
              <th className="px-4 py-2 text-right font-medium">Sell premium</th>
              <th className="px-4 py-2 font-medium">Reason</th>
              <th className="px-4 py-2 text-right font-medium">Premium P&L (pts)</th>
              <th className="px-4 py-2 text-right font-medium">P&L (₹)</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => (
              <tr key={t.id} className="border-t border-border/60">
                <td className="px-4 py-2 text-muted-foreground">{t.id}</td>
                <td className={cn("px-4 py-2 text-xs font-semibold", t.side === "LONG" ? "text-primary" : "text-destructive")}>
                  {t.side === "LONG" ? "BUY CALL" : "BUY PUT"}
                </td>
                <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">{t.optionSymbol ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-muted-foreground">
                  {fmtDateTime(t.entryTime)}
                </td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(t.entryPrice)}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">{t.entryPremium == null ? "—" : fmtNum(t.entryPremium)}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-muted-foreground">{fmtNum(t.lots, 2)}</td>
                <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-muted-foreground">
                  {fmtDateTime(t.exitTime)}
                </td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtNum(t.exitPrice)}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">{t.exitPremium == null ? "—" : fmtNum(t.exitPremium)}</td>
                <td className="px-4 py-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px]",
                      t.exitReason === "SL Hit"
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {t.exitReason}
                  </span>
                </td>
                <td
                  className={cn(
                    "px-4 py-2 text-right font-mono font-semibold tabular-nums",
                    t.pnl >= 0 ? "text-primary" : "text-destructive",
                  )}
                >
                  {fmtPts(t.pnl)}
                </td>
                <td
                  className={cn(
                    "px-4 py-2 text-right font-mono font-semibold tabular-nums",
                    t.pnlCurrency >= 0 ? "text-primary" : "text-destructive",
                  )}
                >
                  {fmtInr(t.pnlCurrency, true)}
                </td>
              </tr>
            ))}
            {trades.length === 0 && (
              <tr>
                <td colSpan={13} className="px-4 py-10 text-center text-sm text-muted-foreground">
                  No trades were generated for these parameters and date range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
