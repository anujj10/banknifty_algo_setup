export interface Candle {
  time: number // epoch seconds (IST-adjusted for display)
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface BacktestConfig {
  strategyType: "emaWma" | "smaWma"
  enableLong: boolean // CALL / LONG trades
  enableShort: boolean // PUT / SHORT trades
  emaPeriod: number // 200
  wmaPeriod: number // 100
  smaPeriod: number // 31, used by SMA/WMA strategy
  signalWmaPeriod: number // 50, used by SMA/WMA strategy
  initialSL: number // 40 pts
  breakevenTrigger: number // 30 pts profit -> SL to breakeven
  lockTrigger: number // 40 pts profit -> lock profit + start trailing
  lockAmount: number // 30 pts locked once lockTrigger crossed
  trailGap: number // 10 pts trailing distance
  slopeLookback: number // bars used to measure WMA slope
  slopeThreshold: number // min downward slope (points) to allow entry
  squareOffIntraday: boolean // close open position at end of each trading day
  // --- volatility / trend-strength filters ---
  useAtrFilter: boolean // only enter when ATR >= atrThreshold
  atrPeriod: number // ATR lookback (default 14)
  atrThreshold: number // min ATR (points) to allow entry
  useAdxFilter: boolean // only enter when ADX >= adxThreshold
  adxPeriod: number // ADX lookback (default 14)
  adxThreshold: number // min ADX (0-100) to allow entry (default 20)
  // --- no-trade time windows (IST HH:MM) ---
  useNoTradeWindow: boolean // block entries during any configured [start, end) window
  noTradeWindows: NoTradeWindow[]
  noTradeStart: string // legacy single-window start, kept for saved configs
  noTradeEnd: string // legacy single-window end, kept for saved configs
  // --- weekday filter (IST). Days allowed for entries; 1=Mon ... 5=Fri ---
  tradeDays: number[] // e.g. [1,2,3,4,5]
  // --- monthly risk controls ---
  useMonthlyRiskControls: boolean // apply monthly profit locks and optional target stop
  monthlyReduceSizeAtPct: number // reduce position size once monthly return reaches this %
  monthlyReducedSizePct: number // percent of normal size after monthly target is reached
  monthlyFirstLockFloorPct: number // stop new trades if return falls below this after first target
  monthlySecondTargetPct: number // stronger monthly target that raises the lock floor
  monthlySecondLockFloorPct: number // stop new trades if return falls below this after second target
  useMonthlyStopAfterReturn: boolean // stop new trades as soon as monthly return reaches target
  monthlyStopAfterReturnPct: number // monthly return % where trading stops for the month
  useMonthlyStopAfterLoss: boolean // stop new trades after the realized monthly loss limit
  monthlyStopAfterLossPct: number // positive loss percentage, e.g. 3 means stop at -3%
  // --- position sizing & costs ---
  lots: number // number of lots traded per position
  lotSize: number // units per lot (Nifty 50 = 75, Bank Nifty = 30)
  delta: number // option delta (0.5 = ATM); premium moves delta x index points
  slippage: number // points of slippage per side (applied on entry and exit)
  brokerPerLot: number // round-trip brokerage + charges per lot (INR)
  capital: number // starting capital (INR) used to compute ROI %
}

export interface NoTradeWindow {
  start: string // "HH:MM"
  end: string // "HH:MM"
}

export type SLStage = "initial" | "breakeven" | "trailing"

export interface Trade {
  id: number
  side: "LONG" | "SHORT"
  entryTime: number
  entryPrice: number
  lots: number // effective lots used for this trade
  qty: number // effective units used for this trade
  exitTime: number
  exitPrice: number
  pnl: number // net points after slippage
  grossPnl: number // points before slippage
  costCurrency: number // brokerage + charges for this trade (INR)
  pnlCurrency: number // net INR after slippage and costs
  exitReason: "SL Hit" | "Square Off" | "End of Data"
  maxFavorable: number
  slAtExit: number
  optionSymbol?: string
  entryPremium?: number
  exitPremium?: number
  underlyingPnl?: number
}

export interface BacktestResult {
  trades: Trade[]
  stats: {
    totalTrades: number
    wins: number
    losses: number
    winRate: number
    netPnl: number
    grossProfit: number
    grossLoss: number
    profitFactor: number
    avgWin: number
    avgLoss: number
    maxDrawdown: number
    bestTrade: number
    worstTrade: number
    avgPnl: number
    expectancy: number
    // --- currency / capital ---
    qty: number // average units traded per position
    netPnlCurrency: number // net INR after slippage & brokerage
    grossPnlCurrency: number // INR before costs (still net of slippage points? no: raw points value)
    totalCost: number // total brokerage + charges (INR)
    totalSlippagePts: number // total points lost to slippage
    capital: number // starting capital (INR)
    roi: number // net return on capital (%)
    finalCapital: number // capital + netPnlCurrency
    maxDrawdownCurrency: number // peak-to-trough drawdown in INR
  }
  metrics: RiskMetrics
  yearly: YearlyStat[]
  monthly: MonthlyStat[]
  equity: { time: number; equity: number; equityCurrency: number; tradeIndex: number }[]
}

export interface RiskMetrics {
  sharpe: number // annualized Sharpe ratio (per-trade returns)
  sortino: number // annualized Sortino ratio (downside deviation)
  cagr: number // annualized return on fixed starting capital (%)
  recoveryFactor: number // net profit / max drawdown
  maxConsecutiveWins: number
  maxConsecutiveLosses: number
  avgDurationMin: number // average time in a trade (minutes)
  maxDurationMin: number // longest time in a trade (minutes)
  expectancyCurrency: number // average INR per trade
  returnStdDev: number // std dev of per-trade return (% of capital)
  tradingDays: number // distinct calendar days with a trade
  years: number // span of the backtest in years
  avgTradesPerYear: number
}

export interface YearlyStat {
  year: number
  trades: number
  wins: number
  winRate: number
  netPnl: number // points
  netPnlCurrency: number // INR
  startCapital: number // equity at start of year (INR)
  endCapital: number // equity at end of year (INR)
  growthPct: number // year-over-year equity growth (%)
}

export interface MonthlyStat {
  year: number
  month: number // 1=Jan ... 12=Dec
  label: string // YYYY-MM
  trades: number
  netPnl: number // points
  netPnlCurrency: number // INR
  peakPnlCurrency: number // best realized monthly P&L after a closed trade
  endReturnPct: number // final monthly return on starting capital
  peakReturnPct: number // peak realized monthly return on starting capital
  noLockNetPnlCurrency: number // final monthly P&L if monthly locks/stops were disabled
  noLockPeakPnlCurrency: number // best realized monthly P&L if monthly locks/stops were disabled
  noLockEndReturnPct: number // final monthly return if monthly locks/stops were disabled
  noLockPeakReturnPct: number // peak monthly return if monthly locks/stops were disabled
}
