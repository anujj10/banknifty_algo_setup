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
  const netTone = s.netPnl > 0 ? "pos" : s.netPnl < 0 ? "neg" : "neutral"
  const pnlTone = s.netPnlCurrency > 0 ? "pos" : s.netPnlCurrency < 0 ? "neg" : "neutral"

  return (
    <div className="flex flex-col gap-3">
      {/* Capital / ROI row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card
          label="Net P&L (₹)"
          value={fmtInr(s.netPnlCurrency, true)}
          tone={pnlTone}
          sub={`after ₹${Math.round(s.totalCost).toLocaleString("en-IN")} costs`}
        />
        <Card
          label="ROI"
          value={`${fmtPts(s.roi, 2)}%`}
          tone={s.roi >= 0 ? "pos" : "neg"}
          sub={`on ${fmtInr(s.capital)} capital`}
        />
        <Card
          label="Final Capital"
          value={fmtInr(s.finalCapital)}
          tone={pnlTone}
          sub={`${Math.round(s.qty).toLocaleString("en-IN")} avg qty/trade`}
        />
        <Card
          label="Max Drawdown (₹)"
          value={fmtInr(-s.maxDrawdownCurrency)}
          tone="neg"
          sub="peak to trough"
        />
      </div>

      {/* Points / quality row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Card label="Net P&L (pts)" value={fmtPts(s.netPnl)} tone={netTone} sub={`${s.totalTrades} trades`} />
        <Card label="Win Rate" value={`${fmtNum(s.winRate, 1)}%`} sub={`${s.wins}W / ${s.losses}L`} />
        <Card label="Profit Factor" value={fmtNum(s.profitFactor)} sub="gross profit / gross loss" />
        <Card label="Expectancy (pts)" value={fmtPts(s.expectancy)} tone={s.expectancy >= 0 ? "pos" : "neg"} sub="per trade" />
        <Card label="Avg Win (pts)" value={fmtPts(s.avgWin)} tone="pos" />
        <Card label="Avg Loss (pts)" value={fmtPts(-s.avgLoss)} tone="neg" />
        <Card label="Slippage cost (pts)" value={fmtNum(s.totalSlippagePts, 1)} tone="neg" sub="total, both sides" />
        <Card
          label="Best / Worst"
          value={`${fmtPts(s.bestTrade, 0)} / ${fmtPts(s.worstTrade, 0)}`}
          sub="single trade extremes"
        />
      </div>
    </div>
  )
}
