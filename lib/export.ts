import type { BacktestResult } from "./types"
import { fmtDateTime } from "./format"

function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell)
          // Quote cells that contain commas, quotes, or newlines.
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(","),
    )
    .join("\n")
}

function download(filename: string, content: string, type = "text/csv;charset=utf-8;") {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
}

/** Download the trade log as CSV. */
export function exportTradesCsv(result: BacktestResult, label: string): void {
  const header = [
    "#",
    "Side",
    "ATM Option Contract",
    "Entry Time (IST)",
    "Underlying Entry Spot",
    "Option Buy Premium",
    "Lots",
    "Qty",
    "Exit Time (IST)",
    "Underlying Exit Spot",
    "Option Sell Premium",
    "Spot MFE (pts)",
    "Spot SL at Exit (pts)",
    "Exit Reason",
    "Gross P&L (pts)",
    "Net P&L (pts)",
    "Cost (INR)",
    "Net P&L (INR)",
  ]
  const rows: (string | number)[][] = [header]
  for (const t of result.trades) {
    rows.push([
      t.id,
      t.side === "LONG" ? "BUY CALL" : "BUY PUT",
      t.optionSymbol ?? "",
      fmtDateTime(t.entryTime),
      t.entryPrice.toFixed(2),
      t.entryPremium?.toFixed(2) ?? "",
      t.lots.toFixed(2),
      t.qty.toFixed(2),
      fmtDateTime(t.exitTime),
      t.exitPrice.toFixed(2),
      t.exitPremium?.toFixed(2) ?? "",
      t.maxFavorable.toFixed(2),
      t.slAtExit.toFixed(2),
      t.exitReason,
      t.grossPnl.toFixed(2),
      t.pnl.toFixed(2),
      Math.round(t.costCurrency),
      Math.round(t.pnlCurrency),
    ])
  }
  const safeLabel = label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()
  download(`trades-${safeLabel}-${stamp()}.csv`, toCsv(rows))
}

/** Download a full summary (stats + risk metrics + yearly breakdown) as CSV. */
export function exportSummaryCsv(result: BacktestResult, label: string): void {
  const s = result.stats
  const m = result.metrics
  const sections: (string | number)[][] = []

  sections.push(["Backtest Summary", label])
  sections.push([])
  sections.push(["Performance", ""])
  sections.push(["Total Trades", s.totalTrades])
  sections.push(["Wins", s.wins])
  sections.push(["Losses", s.losses])
  sections.push(["Win Rate (%)", s.winRate.toFixed(2)])
  sections.push(["Net P&L (pts)", s.netPnl.toFixed(2)])
  sections.push(["Net P&L (INR)", Math.round(s.netPnlCurrency)])
  sections.push(["Total Cost (INR)", Math.round(s.totalCost)])
  sections.push(["Profit Factor", Number.isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : "Inf"])
  sections.push(["Expectancy (pts)", s.expectancy.toFixed(2)])
  sections.push(["Avg Win (pts)", s.avgWin.toFixed(2)])
  sections.push(["Avg Loss (pts)", s.avgLoss.toFixed(2)])
  sections.push(["Best Trade (pts)", s.bestTrade.toFixed(2)])
  sections.push(["Worst Trade (pts)", s.worstTrade.toFixed(2)])
  sections.push(["Max Drawdown (pts)", s.maxDrawdown.toFixed(2)])
  sections.push(["Max Drawdown (INR)", Math.round(s.maxDrawdownCurrency)])
  sections.push([])
  sections.push(["Capital & Return", ""])
  sections.push(["Starting Capital (INR)", Math.round(s.capital)])
  sections.push(["Final Capital (INR)", Math.round(s.finalCapital)])
  sections.push(["ROI (%)", s.roi.toFixed(2)])
  sections.push(["Annualized Return - Fixed Capital (%)", m.cagr.toFixed(2)])
  sections.push([])
  sections.push(["Risk Metrics", ""])
  sections.push(["Sharpe Ratio", m.sharpe.toFixed(2)])
  sections.push(["Sortino Ratio", m.sortino.toFixed(2)])
  sections.push(["Recovery Factor", m.recoveryFactor.toFixed(2)])
  sections.push(["Return Std Dev (%)", m.returnStdDev.toFixed(3)])
  sections.push(["Max Consecutive Wins", m.maxConsecutiveWins])
  sections.push(["Max Consecutive Losses", m.maxConsecutiveLosses])
  sections.push(["Avg Trade Duration (min)", m.avgDurationMin.toFixed(1)])
  sections.push(["Max Trade Duration (min)", m.maxDurationMin.toFixed(1)])
  sections.push(["Trading Days", m.tradingDays])
  sections.push(["Span (years)", m.years.toFixed(2)])
  sections.push(["Avg Trades / Year", m.avgTradesPerYear.toFixed(1)])
  sections.push([])
  sections.push(["Monthly Breakdown", ""])
  sections.push([
    "Month",
    "Actual Trades",
    "Actual P&L (pts)",
    "Actual P&L (INR)",
    "No-Lock Peak P&L (INR)",
    "No-Lock Peak Return (%)",
    "No-Lock End P&L (INR)",
    "No-Lock End Return (%)",
    "Actual Return (%)",
  ])
  for (const month of result.monthly) {
    sections.push([
      month.label,
      month.trades,
      month.netPnl.toFixed(2),
      Math.round(month.netPnlCurrency),
      Math.round(month.noLockPeakPnlCurrency),
      month.noLockPeakReturnPct.toFixed(2),
      Math.round(month.noLockNetPnlCurrency),
      month.noLockEndReturnPct.toFixed(2),
      month.endReturnPct.toFixed(2),
    ])
  }
  sections.push([])
  sections.push(["Yearly Breakdown", ""])
  sections.push(["Year", "Trades", "Win Rate (%)", "Net P&L (pts)", "Net P&L (INR)", "Start Capital", "End Capital", "Growth (%)"])
  for (const y of result.yearly) {
    sections.push([
      y.year,
      y.trades,
      y.winRate.toFixed(2),
      y.netPnl.toFixed(2),
      Math.round(y.netPnlCurrency),
      Math.round(y.startCapital),
      Math.round(y.endCapital),
      y.growthPct.toFixed(2),
    ])
  }

  const safeLabel = label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()
  download(`summary-${safeLabel}-${stamp()}.csv`, toCsv(sections))
}
