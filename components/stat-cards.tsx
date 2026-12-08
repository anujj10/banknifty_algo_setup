import { cn } from "@/lib/utils"
import { fmtInr, fmtNum, fmtPts } from "@/lib/format"
import type { BacktestResult } from "@/lib/types"

function Card({
  label,
  value,
  tone = "neutral",
  sub,
}: {
  label: string
  value: string
  tone?: "neutral" | "pos" | "neg"
  sub?: string
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-mono text-2xl font-semibold tabular-nums",
          tone === "pos" && "text-primary",
          tone === "neg" && "text-destructive",
        )}
      >
        {value}
      </span>
      {sub ? <span className="text-[11px] text-muted-foreground/70">{sub}</span> : null}
    </div>
  )
}

export function StatCards({ result }: { result: BacktestResult }) {
  const s = result.stats
  const pnlTone = s.netPnlCurrency > 0 ? "pos" : s.netPnlCurrency < 0 ? "neg" : "neutral"

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card
          label="Net P&L (₹)"
          value={fmtInr(s.netPnlCurrency, true)}
          tone={pnlTone}
          sub="option premium change × quantity, less brokerage"
        />
        <Card
          label="Brokerage & charges"
          value={fmtInr(s.totalCost)}
          sub="round trip, all trades"
        />
        <Card
          label="Max drawdown (₹)"
          value={fmtInr(-s.maxDrawdownCurrency)}
          tone="neg"
          sub="peak to trough"
        />
        <Card label="Trades / win rate" value={`${s.totalTrades} / ${fmtNum(s.winRate, 1)}%`} sub={`${s.wins} wins · ${s.losses} losses`} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Card label="Premium P&L (pts)" value={fmtPts(s.netPnl)} tone={pnlTone} sub="sum of option premium changes" />
        <Card label="Profit Factor" value={fmtNum(s.profitFactor)} sub="gross profit / gross loss" />
        <Card label="Expectancy (premium pts)" value={fmtPts(s.expectancy)} tone={s.expectancy >= 0 ? "pos" : "neg"} sub="per trade" />
        <Card label="Avg win (premium pts)" value={fmtPts(s.avgWin)} tone="pos" />
        <Card label="Avg loss (premium pts)" value={fmtPts(-s.avgLoss)} tone="neg" />
        <Card
          label="Best / Worst"
          value={`${fmtPts(s.bestTrade, 0)} / ${fmtPts(s.worstTrade, 0)}`}
          sub="single trade extremes"
        />
      </div>
    </div>
  )
}
