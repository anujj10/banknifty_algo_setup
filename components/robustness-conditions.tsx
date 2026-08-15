import { CheckCircle2, CircleOff, ListChecks } from "lucide-react"

type RuleGroup = {
  title: string
  rules: string[]
}

const groups: RuleGroup[] = [
  {
    title: "CALL / long entry - every condition must be true",
    rules: [
      "Price is above the 200-period EMA (uptrend).",
      "Price crosses above the 100-period WMA on the current 5-minute bar.",
      "The WMA slope is at least +2 points versus 10 bars earlier.",
      "ATR(14) is at least 20 points and ADX(14) is at least 21.",
    ],
  },
  {
    title: "PUT / short entry - every condition must be true",
    rules: [
      "Price is below the 200-period EMA (downtrend).",
      "Price crosses below the 100-period WMA on the current 5-minute bar.",
      "The WMA slope is at most -2 points versus 10 bars earlier.",
      "ATR(14) is at least 20 points and ADX(14) is at least 21.",
    ],
  },
  {
    title: "Entry gates applied to both sides",
    rules: [
      "Only Monday, Tuesday, and Friday in IST.",
      "Only before 14:45 IST; no fresh entry on the last candle of a trading day.",
      "Only one position can be open at a time.",
      "The monthly risk state must not have stopped new entries.",
      "No-trade time window is disabled, so it does not block any entries.",
    ],
  },
  {
    title: "Exit and stop management",
    rules: [
      "Initial stop loss: 39 index points from entry.",
      "At +20 points of favourable movement, stop moves to breakeven.",
      "At +29 points, trailing mode begins: a 30-point locked-profit stop and 5-point trailing gap are applied.",
      "There is no fixed profit target. Positions close on stop, 14:45/day-end square-off, or end of the dataset.",
    ],
  },
  {
    title: "Monthly risk rules",
    rules: [
      "At +5% monthly return, position size is reduced to 50%.",
      "After reaching +5%, new entries stop if monthly return later falls below +3%.",
      "After reaching +8%, new entries stop if monthly return later falls below +5%.",
      "The separate monthly stop-at-10% rule is disabled.",
    ],
  },
  {
    title: "P&L and execution assumptions",
    rules: [
      "Bank Nifty, 5-minute candles; 1 lot of 30 units.",
      "Option delta is fixed at 0.50: option P&L is estimated from index movement, not actual historical option prices.",
      "Slippage is 0.5 index points on entry and 0.5 on exit.",
      "Costs are Rs 40 per lot per completed trade; starting capital is Rs 200,000.",
    ],
  },
]

export function RobustnessConditions() {
  return <section className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start gap-3"><ListChecks className="mt-0.5 size-5 shrink-0 text-primary" /><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Strategy audit</p><h2 className="mt-1 text-lg font-semibold">Every condition used in this backtest</h2><p className="mt-1 text-sm text-muted-foreground">These settings are fixed for development, validation, and final unseen testing. Each entry requires all applicable conditions to pass.</p></div></div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">{groups.map((group) => <article key={group.title} className="rounded-lg border border-border bg-muted/20 p-4"><h3 className="text-sm font-semibold">{group.title}</h3><ul className="mt-3 space-y-2">{group.rules.map((rule) => <li key={rule} className="flex gap-2 text-sm leading-5 text-muted-foreground"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />{rule}</li>)}</ul></article>)}</div>
      <div className="mt-4 flex items-start gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground"><CircleOff className="mt-0.5 size-3.5 shrink-0" />Disabled means the rule is not evaluated as an entry block or monthly stop in this run.</div>
    </div>
  </section>
}
