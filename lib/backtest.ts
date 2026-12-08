import type { BacktestConfig, BacktestResult, Candle, MonthlyStat, RiskMetrics, Trade, YearlyStat } from "./types"
import { adx, atr, ema, sma, wma } from "./indicators"

// Returns the IST day-of-year key for a candle so we can detect day changes
// for intraday square-off. Times from Fyers are epoch seconds.
function dayKey(epochSeconds: number): string {
  // Convert to IST (UTC+5:30) then take the date portion.
  const d = new Date((epochSeconds + 5.5 * 3600) * 1000)
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`
}

// IST month key used for monthly profit locks and position-size reduction.
function monthKey(epochSeconds: number): string {
  const d = new Date((epochSeconds + 5.5 * 3600) * 1000)
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}`
}

// Calendar year in IST for a candle time.
function istYear(epochSeconds: number): number {
  return new Date((epochSeconds + 5.5 * 3600) * 1000).getUTCFullYear()
}

// Minutes since midnight in IST for a candle time.
function istMinutes(epochSeconds: number): number {
  const d = new Date((epochSeconds + 5.5 * 3600) * 1000)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

// IST weekday for a candle time. 0=Sun, 1=Mon ... 6=Sat.
function istWeekday(epochSeconds: number): number {
  return new Date((epochSeconds + 5.5 * 3600) * 1000).getUTCDay()
}

const TRADE_CUTOFF_MINUTES = 14 * 60 + 45

// Parse "HH:MM" into minutes since midnight. Returns null if invalid.
function parseHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

interface OpenPosition {
  side: "LONG" | "SHORT"
  entryTime: number
  entryPrice: number
  lots: number
  qty: number
  sl: number
  bestPrice: number // lowest price for a short, highest price for a long
  stage: "initial" | "breakeven" | "trailing"
}

interface MonthlyRiskState {
  key: string
  pnlCurrency: number
  reachedFirstTarget: boolean
  reachedSecondTarget: boolean
  stopped: boolean
}

/**
 * Two-sided index strategy:
 * - PUT / SHORT: close below EMA, crosses below WMA, and WMA slopes down.
 * - CALL / LONG: close above EMA, crosses above WMA, and WMA slopes up.
 * - Both directions use the same configurable risk-management distances.
 * - Risk: initial SL `initialSL` pts above entry. Move to breakeven once profit
 *   hits `breakevenTrigger`. Once profit crosses `lockTrigger`, lock `lockAmount`
 *   pts of profit and trail with `trailGap` pts behind the best price.
 */
// evaluationStartTime lets a caller supply earlier candles solely to warm up
// indicators. Entries before that boundary are never allowed.
export function runBacktest(candles: Candle[], config: BacktestConfig, evaluationStartTime?: number): BacktestResult {
  const closes = candles.map((c) => c.close)
  const emaArr = ema(closes, config.emaPeriod)
  const wmaArr = wma(closes, config.wmaPeriod)
  const smaArr = config.strategyType === "smaWma" ? sma(closes, config.smaPeriod) : null
  const signalWmaArr = config.strategyType === "smaWma" ? wma(closes, config.signalWmaPeriod) : null
  const atrArr = config.useAtrFilter ? atr(candles, config.atrPeriod) : null
  const adxArr = config.useAdxFilter ? adx(candles, config.adxPeriod) : null

  // Pre-parse the no-trade windows once. Fall back to the old single-window
  // fields so older saved configs still behave the same way.
  const configuredNoTradeWindows =
    config.noTradeWindows?.length
      ? config.noTradeWindows
      : [{ start: config.noTradeStart, end: config.noTradeEnd }]
  const noTradeWindows = config.useNoTradeWindow
    ? configuredNoTradeWindows
        .map((window) => ({
          start: parseHHMM(window.start),
          end: parseHHMM(window.end),
        }))
        .filter((window): window is { start: number; end: number } => window.start != null && window.end != null)
    : []

  // Allowed weekdays. Empty array => no day restriction (trade every day).
  const allowedDays = new Set(config.tradeDays ?? [])
  const restrictDays = allowedDays.size > 0

  const trades: Trade[] = []
  let open: OpenPosition | null = null
  let tradeId = 0

  const baseLots = Math.max(0, config.lots)
  const lotSize = Math.max(0, config.lotSize)
  const baseQty = baseLots * lotSize
  let monthly: MonthlyRiskState | null = null

  const getMonthlyState = (time: number): MonthlyRiskState => {
    const key = monthKey(time)
    if (!monthly || monthly.key !== key) {
      monthly = {
        key,
        pnlCurrency: 0,
        reachedFirstTarget: false,
        reachedSecondTarget: false,
        stopped: false,
      }
    }
    return monthly
  }

  const monthlyReturnPct = (state: MonthlyRiskState) =>
    config.capital > 0 ? (state.pnlCurrency / config.capital) * 100 : 0

  const effectiveLotsForEntry = (state: MonthlyRiskState) =>
    config.useMonthlyRiskControls && (state.reachedFirstTarget || state.reachedSecondTarget)
      ? baseLots * Math.max(0, config.monthlyReducedSizePct) / 100
      : baseLots

  const closePosition = (
    exitTime: number,
    exitPrice: number,
    reason: Trade["exitReason"],
  ) => {
    if (!open) return
    const grossPnl = open.side === "SHORT"
      ? open.entryPrice - exitPrice
      : exitPrice - open.entryPrice
    // Slippage worsens both fills for either direction.
    const pnl = grossPnl - 2 * config.slippage
    const costCurrency = config.brokerPerLot * open.lots
    // Option premium moves by delta x index points, so premium points captured = pnl * delta.
    const premiumPts = pnl * Math.max(0, config.delta)
    const pnlCurrency = premiumPts * open.qty - costCurrency
    trades.push({
      id: ++tradeId,
      side: open.side,
      entryTime: open.entryTime,
      entryPrice: open.entryPrice,
      lots: open.lots,
      qty: open.qty,
      exitTime,
      exitPrice,
      pnl,
      grossPnl,
      costCurrency,
      pnlCurrency,
      exitReason: reason,
      maxFavorable: open.side === "SHORT"
        ? open.entryPrice - open.bestPrice
        : open.bestPrice - open.entryPrice,
      slAtExit: open.sl,
    })

    const state = getMonthlyState(exitTime)
    state.pnlCurrency += pnlCurrency
    const monthPct = monthlyReturnPct(state)
    if (config.useMonthlyRiskControls) {
      if (monthPct >= config.monthlyReduceSizeAtPct) state.reachedFirstTarget = true
      if (monthPct >= config.monthlySecondTargetPct) state.reachedSecondTarget = true
      const floorPct = state.reachedSecondTarget
        ? config.monthlySecondLockFloorPct
        : state.reachedFirstTarget
          ? config.monthlyFirstLockFloorPct
          : null
      if (floorPct != null && monthPct < floorPct) state.stopped = true
    }
    if (config.useMonthlyStopAfterReturn && monthPct >= config.monthlyStopAfterReturnPct) {
      state.stopped = true
    }
    if (config.useMonthlyStopAfterLoss && monthPct <= -config.monthlyStopAfterLossPct) {
      state.stopped = true
    }

    open = null
  }

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const monthState = getMonthlyState(c.time)
    const emaVal = emaArr[i]
    const wmaVal = wmaArr[i]
    const smaVal = smaArr?.[i] ?? null
    const signalWmaVal = signalWmaArr?.[i] ?? null
    const prevWma = wmaArr[i - config.slopeLookback]
    const prevClose = i > 0 ? closes[i - 1] : null
    const prevWmaBar = i > 0 ? wmaArr[i - 1] : null

    // --- Manage an open position first ---
    if (open) {
      // 1) Check the stop against the adverse side of this candle.
      const stopHit = open.side === "SHORT" ? c.high >= open.sl : c.low <= open.sl
      if (stopHit) {
        closePosition(c.time, open.sl, "SL Hit")
      } else {
        // 2) Update most-favorable excursion and trailing stop.
        if (open.side === "SHORT") {
          if (c.low < open.bestPrice) open.bestPrice = c.low
        } else if (c.high > open.bestPrice) {
          open.bestPrice = c.high
        }
        const profit = open.side === "SHORT"
          ? open.entryPrice - open.bestPrice
          : open.bestPrice - open.entryPrice

        if (config.strategyType === "smaWma" && profit >= config.breakevenTrigger) {
          // At +10 move to breakeven; thereafter trail 5 points from the best price.
          open.stage = "trailing"
          if (open.side === "SHORT") {
            const target = Math.min(open.entryPrice, open.bestPrice + config.trailGap)
            if (target < open.sl) open.sl = target
          } else {
            const target = Math.max(open.entryPrice, open.bestPrice - config.trailGap)
            if (target > open.sl) open.sl = target
          }
        } else if (profit >= config.lockTrigger) {
          open.stage = "trailing"
          if (open.side === "SHORT") {
            const trailingSL = open.bestPrice + config.trailGap
            const lockedSL = open.entryPrice - config.lockAmount
            const target = Math.min(lockedSL, trailingSL)
            if (target < open.sl) open.sl = target
          } else {
            const trailingSL = open.bestPrice - config.trailGap
            const lockedSL = open.entryPrice + config.lockAmount
            const target = Math.max(lockedSL, trailingSL)
            if (target > open.sl) open.sl = target
          }
        } else if (profit >= config.breakevenTrigger) {
          open.stage = "breakeven"
          if (open.side === "SHORT" && open.entryPrice < open.sl) open.sl = open.entryPrice
          if (open.side === "LONG" && open.entryPrice > open.sl) open.sl = open.entryPrice
        }

        // 3) Intraday square-off before the cutoff, or at the end of the day.
        if (config.squareOffIntraday) {
          const next = candles[i + 1]
          const isLast = !next || dayKey(next.time) !== dayKey(c.time)
          const nextStartsAtOrAfterCutoff =
            !!next &&
            dayKey(next.time) === dayKey(c.time) &&
            istMinutes(c.time) < TRADE_CUTOFF_MINUTES &&
            istMinutes(next.time) >= TRADE_CUTOFF_MINUTES
          if (nextStartsAtOrAfterCutoff || isLast) closePosition(c.time, c.close, "Square Off")
        }
      }
    }

    // --- Look for a new entry (only if flat) ---
    if (
      !open &&
      emaVal != null &&
      (config.strategyType === "smaWma" ? smaVal != null && signalWmaVal != null : wmaVal != null && prevWma != null) &&
      prevClose != null &&
      prevWmaBar != null
    ) {
      const shortTrend = c.close < emaVal
      const longTrend = c.close > emaVal
      const signalWma = wmaVal ?? 0
      const priorSlopeWma = prevWma ?? 0
      const crossedBelow = prevClose >= prevWmaBar && c.close < signalWma
      const crossedAbove = prevClose <= prevWmaBar && c.close > signalWma
      const slope = signalWma - priorSlopeWma
      const slopeDown = slope <= -config.slopeThreshold
      const slopeUp = slope >= config.slopeThreshold

      // Volatility / trend-strength filters (skip entry if below threshold).
      const atrVal = atrArr ? atrArr[i] : null
      const adxVal = adxArr ? adxArr[i] : null
      const atrOk = !config.useAtrFilter || (atrVal != null && atrVal >= config.atrThreshold)
      const adxOk = !config.useAdxFilter || (adxVal != null && adxVal >= config.adxThreshold)

      // No-trade time windows (IST). Block entries inside any [start, end) slot.
      let timeOk = true
      if (noTradeWindows.length > 0) {
        const mins = istMinutes(c.time)
        const inWindow = noTradeWindows.some((window) =>
          window.start <= window.end
            ? mins >= window.start && mins < window.end
            : mins >= window.start || mins < window.end, // wrap past midnight
        )
        timeOk = !inWindow
      }

      // Weekday filter (IST). Only allow entries on selected weekdays.
      const dayOk = !restrictDays || allowedDays.has(istWeekday(c.time))

      // Don't open a fresh trade on the final candle of a day when squaring off.
      let dayHasRoom = true
      if (config.squareOffIntraday) {
        const next = candles[i + 1]
        dayHasRoom =
          !!next &&
          dayKey(next.time) === dayKey(c.time) &&
          istMinutes(next.time) < TRADE_CUTOFF_MINUTES
      }

      const beforeCutoff = istMinutes(c.time) < TRADE_CUTOFF_MINUTES

      const prevSma = smaArr?.[i - 1] ?? null
      // SMA/WMA strategy: price crosses SMA(31), with SMA(31) already on
      // the correct side of WMA(50). The prior implementation instead
      // required SMA(31) itself to cross WMA(50), which is a much rarer,
      // different signal and was the reason older years showed no trades.
      const priceCrossedAboveSma = prevSma != null && prevClose <= prevSma && c.close > smaVal!
      const priceCrossedBelowSma = prevSma != null && prevClose >= prevSma && c.close < smaVal!
      const smaAboveSignalWma = smaVal! > signalWmaVal!
      const smaBelowSignalWma = smaVal! < signalWmaVal!
      const shortEntry = config.strategyType === "smaWma"
        ? config.enableShort && shortTrend && priceCrossedBelowSma && smaBelowSignalWma
        : config.enableShort && shortTrend && crossedBelow && slopeDown
      const longEntry = config.strategyType === "smaWma"
        ? config.enableLong && longTrend && priceCrossedAboveSma && smaAboveSignalWma
        : config.enableLong && longTrend && crossedAbove && slopeUp

      if (
        (evaluationStartTime == null || c.time >= evaluationStartTime) &&
        (shortEntry || longEntry) && atrOk && adxOk && timeOk && dayOk && dayHasRoom && beforeCutoff && !monthState.stopped
      ) {
        const side = shortEntry ? "SHORT" : "LONG"
        const lots = effectiveLotsForEntry(monthState)
        const qty = lots * lotSize
        if (lots > 0 && qty > 0) {
          open = {
            side,
            entryTime: c.time,
            entryPrice: c.close,
            lots,
            qty,
            sl: side === "SHORT" ? c.close + config.initialSL : c.close - config.initialSL,
            bestPrice: side === "SHORT" ? c.low : c.high,
            stage: "initial",
          }
        }
      }
    }
  }

  // Close any position still open at the end of the dataset.
  if (open) {
    const last = candles[candles.length - 1]
    closePosition(last.time, last.close, "End of Data")
  }

  const result = buildResult(trades, config, baseQty)
  // Keep zero-trade calendar years visible. Without this, the yearly table can
  // misleadingly look as though older returned data was never evaluated.
  const yearsInData = [...new Set(candles.map((c) => istYear(c.time)))].sort((a, b) => a - b)
  const byYear = new Map(result.yearly.map((year) => [year.year, year]))
  result.yearly = yearsInData.map((year) => byYear.get(year) ?? ({
    year,
    trades: 0,
    wins: 0,
    winRate: 0,
    netPnl: 0,
    netPnlCurrency: 0,
    startCapital: config.capital,
    endCapital: config.capital,
    growthPct: 0,
  }))
  return result
}

export function revalueWithOptionPremiums(
  result: BacktestResult,
  fills: Map<number, { symbol: string; entryPremium: number; exitPremium: number }>,
  config: BacktestConfig,
): BacktestResult {
  const lotSize = 30
  const trades = result.trades.map((trade) => {
    const fill = fills.get(trade.id)
    if (!fill) throw new Error(`Missing historical option prices for trade ${trade.id}.`)
    const premiumPnl = fill.exitPremium - fill.entryPremium
    const quantity = trade.lots * lotSize
    const brokerage = config.brokerPerLot * trade.lots
    const grossPnlCurrency = premiumPnl * quantity
    return {
      ...trade,
      qty: quantity,
      optionSymbol: fill.symbol,
      entryPremium: fill.entryPremium,
      exitPremium: fill.exitPremium,
      underlyingPnl: trade.pnl,
      pnl: premiumPnl,
      grossPnl: premiumPnl,
      costCurrency: brokerage,
      pnlCurrency: grossPnlCurrency - brokerage,
    }
  })
  return buildResult(trades, { ...config, lotSize, delta: 1, slippage: 0 }, lotSize * config.lots)
}

function buildResult(trades: Trade[], config: BacktestConfig, qty: number): BacktestResult {
  let netPnl = 0
  let grossProfit = 0
  let grossLoss = 0
  let wins = 0
  let losses = 0
  let bestTrade = trades.length ? Number.NEGATIVE_INFINITY : 0
  let worstTrade = trades.length ? Number.POSITIVE_INFINITY : 0

  const equity: BacktestResult["equity"] = [
    { time: 0, equity: 0, equityCurrency: config.capital, tradeIndex: 0 },
  ]
  let running = 0
  let peak = 0
  let maxDrawdown = 0
  let runningCurrency = 0
  let peakCurrency = 0
  let maxDrawdownCurrency = 0
  let netPnlCurrency = 0
  let totalCost = 0

  trades.forEach((t, idx) => {
    netPnl += t.pnl
    running += t.pnl
    netPnlCurrency += t.pnlCurrency
    totalCost += t.costCurrency
    runningCurrency += t.pnlCurrency
    if (t.pnl >= 0) {
      wins++
      grossProfit += t.pnl
    } else {
      losses++
      grossLoss += Math.abs(t.pnl)
    }
    bestTrade = Math.max(bestTrade, t.pnl)
    worstTrade = Math.min(worstTrade, t.pnl)
    peak = Math.max(peak, running)
    maxDrawdown = Math.max(maxDrawdown, peak - running)
    peakCurrency = Math.max(peakCurrency, runningCurrency)
    maxDrawdownCurrency = Math.max(maxDrawdownCurrency, peakCurrency - runningCurrency)
    equity.push({
      time: t.exitTime,
      equity: running,
      equityCurrency: config.capital + runningCurrency,
      tradeIndex: idx + 1,
    })
  })

  const totalTrades = trades.length
  const winRate = totalTrades ? (wins / totalTrades) * 100 : 0
  const avgWin = wins ? grossProfit / wins : 0
  const avgLoss = losses ? grossLoss / losses : 0
  const profitFactor = grossLoss ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0
  const avgPnl = totalTrades ? netPnl / totalTrades : 0
  const expectancy =
    (winRate / 100) * avgWin - ((100 - winRate) / 100) * avgLoss

  const totalSlippagePts = totalTrades * 2 * config.slippage
  const grossPnlCurrency = netPnlCurrency + totalCost
  const capital = config.capital
  const roi = capital > 0 ? (netPnlCurrency / capital) * 100 : 0
  const finalCapital = capital + netPnlCurrency
  const avgQty = totalTrades
    ? trades.reduce((sum, t) => sum + t.qty, 0) / totalTrades
    : qty

  const metrics = computeMetrics(trades, capital, netPnlCurrency, maxDrawdownCurrency, finalCapital)
  const yearly = computeYearly(trades, capital)
  const monthly = computeMonthly(trades, capital)

  return {
    trades,
    equity,
    metrics,
    yearly,
    monthly,
    stats: {
      totalTrades,
      wins,
      losses,
      winRate,
      netPnl,
      grossProfit,
      grossLoss,
      profitFactor,
      avgWin,
      avgLoss,
      maxDrawdown,
      bestTrade: totalTrades ? bestTrade : 0,
      worstTrade: totalTrades ? worstTrade : 0,
      avgPnl,
      expectancy,
      qty: avgQty,
      netPnlCurrency,
      grossPnlCurrency,
      totalCost,
      totalSlippagePts,
      capital,
      roi,
      finalCapital,
      maxDrawdownCurrency,
    },
  }
}

const YEAR_SECONDS = 365.25 * 24 * 3600

function computeMetrics(
  trades: Trade[],
  capital: number,
  netPnlCurrency: number,
  maxDrawdownCurrency: number,
  finalCapital: number,
): RiskMetrics {
  const n = trades.length
  if (n === 0) {
    return {
      sharpe: 0,
      sortino: 0,
      cagr: 0,
      recoveryFactor: 0,
      maxConsecutiveWins: 0,
      maxConsecutiveLosses: 0,
      avgDurationMin: 0,
      maxDurationMin: 0,
      expectancyCurrency: 0,
      returnStdDev: 0,
      tradingDays: 0,
      years: 0,
      avgTradesPerYear: 0,
    }
  }

  // Per-trade returns as a fraction of (fixed) capital.
  const rets = trades.map((t) => (capital > 0 ? t.pnlCurrency / capital : 0))
  const mean = rets.reduce((a, b) => a + b, 0) / n
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / n
  const std = Math.sqrt(variance)
  const downside = rets.filter((r) => r < 0)
  const downsideVar = downside.length
    ? downside.reduce((a, b) => a + b ** 2, 0) / downside.length
    : 0
  const downsideDev = Math.sqrt(downsideVar)

  // Time span & annualization.
  const firstT = trades[0].entryTime
  const lastT = trades[n - 1].exitTime
  const years = Math.max((lastT - firstT) / YEAR_SECONDS, 1 / 365.25)
  const avgTradesPerYear = n / years
  const annualFactor = Math.sqrt(avgTradesPerYear)

  const sharpe = std > 0 ? (mean / std) * annualFactor : 0
  const sortino = downsideDev > 0 ? (mean / downsideDev) * annualFactor : 0

  // Fixed-capital accounting: profits are not added to the capital base for
  // future periods. This is an annualized simple return, not compounded CAGR.
  const cagr = capital > 0 ? ((netPnlCurrency / capital) / years) * 100 : 0
  const recoveryFactor = maxDrawdownCurrency > 0 ? netPnlCurrency / maxDrawdownCurrency : 0

  // Consecutive win/loss streaks.
  let maxWinStreak = 0
  let maxLossStreak = 0
  let curWin = 0
  let curLoss = 0
  for (const t of trades) {
    if (t.pnl >= 0) {
      curWin++
      curLoss = 0
    } else {
      curLoss++
      curWin = 0
    }
    maxWinStreak = Math.max(maxWinStreak, curWin)
    maxLossStreak = Math.max(maxLossStreak, curLoss)
  }

  // Durations (minutes) and distinct trading days.
  let durSum = 0
  let durMax = 0
  const days = new Set<string>()
  for (const t of trades) {
    const mins = (t.exitTime - t.entryTime) / 60
    durSum += mins
    durMax = Math.max(durMax, mins)
    days.add(dayKey(t.entryTime))
  }

  return {
    sharpe,
    sortino,
    cagr,
    recoveryFactor,
    maxConsecutiveWins: maxWinStreak,
    maxConsecutiveLosses: maxLossStreak,
    avgDurationMin: durSum / n,
    maxDurationMin: durMax,
    expectancyCurrency: netPnlCurrency / n,
    returnStdDev: std * 100,
    tradingDays: days.size,
    years,
    avgTradesPerYear,
  }
}

function computeYearly(trades: Trade[], capital: number): YearlyStat[] {
  if (trades.length === 0) return []

  const byYear = new Map<number, { trades: number; wins: number; pnl: number; pnlCurrency: number }>()
  for (const t of trades) {
    const y = istYear(t.exitTime)
    const bucket = byYear.get(y) ?? { trades: 0, wins: 0, pnl: 0, pnlCurrency: 0 }
    bucket.trades++
    if (t.pnl >= 0) bucket.wins++
    bucket.pnl += t.pnl
    bucket.pnlCurrency += t.pnlCurrency
    byYear.set(y, bucket)
  }

  const years = [...byYear.keys()].sort((a, b) => a - b)
  return years.map((year) => {
    const b = byYear.get(year)!
    // Each calendar year is measured against the same original capital.
    const startCapital = capital
    const endCapital = capital + b.pnlCurrency
    return {
      year,
      trades: b.trades,
      wins: b.wins,
      winRate: b.trades ? (b.wins / b.trades) * 100 : 0,
      netPnl: b.pnl,
      netPnlCurrency: b.pnlCurrency,
      startCapital,
      endCapital,
      growthPct: startCapital > 0 ? (b.pnlCurrency / startCapital) * 100 : 0,
    }
  })
}

function computeMonthly(trades: Trade[], capital: number): MonthlyStat[] {
  if (trades.length === 0) return []

  const byMonth = new Map<string, { trades: number; pnl: number; pnlCurrency: number; peakPnlCurrency: number }>()
  for (const t of trades) {
    const key = monthKey(t.exitTime)
    const bucket = byMonth.get(key) ?? { trades: 0, pnl: 0, pnlCurrency: 0, peakPnlCurrency: 0 }
    bucket.trades++
    bucket.pnl += t.pnl
    bucket.pnlCurrency += t.pnlCurrency
    bucket.peakPnlCurrency = Math.max(bucket.peakPnlCurrency, bucket.pnlCurrency)
    byMonth.set(key, bucket)
  }

  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bucket]) => {
      const [yearPart, monthIndexPart] = key.split("-")
      const year = Number(yearPart)
      const month = Number(monthIndexPart) + 1
      const endReturnPct = capital > 0 ? (bucket.pnlCurrency / capital) * 100 : 0
      const peakReturnPct = capital > 0 ? (bucket.peakPnlCurrency / capital) * 100 : 0
      return {
        year,
        month,
        label: `${year}-${String(month).padStart(2, "0")}`,
        trades: bucket.trades,
        netPnl: bucket.pnl,
        netPnlCurrency: bucket.pnlCurrency,
        peakPnlCurrency: bucket.peakPnlCurrency,
        endReturnPct,
        peakReturnPct,
        noLockNetPnlCurrency: bucket.pnlCurrency,
        noLockPeakPnlCurrency: bucket.peakPnlCurrency,
        noLockEndReturnPct: endReturnPct,
        noLockPeakReturnPct: peakReturnPct,
      }
    })
}
