// Technical indicator helpers. All return arrays aligned to the input length,
// with `null` for positions where there isn't enough data to compute a value.

interface HLC {
  high: number
  low: number
  close: number
}

// True Range for each bar (needs previous close).
function trueRange(bars: HLC[]): number[] {
  const tr: number[] = new Array(bars.length).fill(0)
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    if (i === 0) {
      tr[i] = b.high - b.low
    } else {
      const pc = bars[i - 1].close
      tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc))
    }
  }
  return tr
}

// Average True Range using Wilder's smoothing (in absolute price points).
export function atr(bars: HLC[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null)
  if (bars.length < period + 1) return out

  const tr = trueRange(bars)
  // Seed with the simple average of the first `period` true ranges.
  let sum = 0
  for (let i = 1; i <= period; i++) sum += tr[i]
  let prev = sum / period
  out[period] = prev

  for (let i = period + 1; i < bars.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period
    out[i] = prev
  }
  return out
}

// Average Directional Index (Wilder). Returns values 0-100 measuring trend
// strength (direction-agnostic). Needs ~2*period bars to warm up.
export function adx(bars: HLC[], period: number): (number | null)[] {
  const n = bars.length
  const out: (number | null)[] = new Array(n).fill(null)
  if (n < 2 * period + 1) return out

  const tr = trueRange(bars)
  const plusDM: number[] = new Array(n).fill(0)
  const minusDM: number[] = new Array(n).fill(0)
  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high
    const downMove = bars[i - 1].low - bars[i].low
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0
  }

  // Wilder-smoothed TR, +DM, -DM (seeded with sums over the first `period`).
  let trS = 0
  let plusS = 0
  let minusS = 0
  for (let i = 1; i <= period; i++) {
    trS += tr[i]
    plusS += plusDM[i]
    minusS += minusDM[i]
  }

  const dx: number[] = new Array(n).fill(NaN)
  const diAt = (i: number) => {
    const plusDI = trS === 0 ? 0 : (plusS / trS) * 100
    const minusDI = trS === 0 ? 0 : (minusS / trS) * 100
    const denom = plusDI + minusDI
    dx[i] = denom === 0 ? 0 : (Math.abs(plusDI - minusDI) / denom) * 100
  }
  diAt(period)

  for (let i = period + 1; i < n; i++) {
    trS = trS - trS / period + tr[i]
    plusS = plusS - plusS / period + plusDM[i]
    minusS = minusS - minusS / period + minusDM[i]
    diAt(i)
  }

  // ADX = Wilder-smoothed DX. First ADX at index 2*period.
  const firstAdxIdx = 2 * period
  let dxSum = 0
  for (let i = period + 1; i <= firstAdxIdx; i++) dxSum += dx[i]
  let adxVal = dxSum / period
  out[firstAdxIdx] = adxVal
  for (let i = firstAdxIdx + 1; i < n; i++) {
    adxVal = (adxVal * (period - 1) + dx[i]) / period
    out[i] = adxVal
  }
  return out
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null)
  if (values.length < period) return out

  const k = 2 / (period + 1)
  // Seed with the simple average of the first `period` values.
  let seed = 0
  for (let i = 0; i < period; i++) seed += values[i]
  let prev = seed / period
  out[period - 1] = prev

  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

export function wma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null)
  if (values.length < period) return out

  const denom = (period * (period + 1)) / 2
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0
    // Most recent value gets the highest weight (period).
    for (let j = 0; j < period; j++) {
      const weight = period - j
      sum += values[i - j] * weight
    }
    out[i] = sum / denom
  }
  return out
}

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null)
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export function vwma(bars: HLC[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null)
  if (period < 1 || bars.length < period) return out
  let priceVolume = 0
  let volume = 0
  for (let i = 0; i < bars.length; i++) {
    const currentVolume = Math.max(0, Number((bars[i] as HLC & { volume?: number }).volume ?? 0))
    priceVolume += bars[i].close * currentVolume
    volume += currentVolume
    if (i >= period) {
      const oldVolume = Math.max(0, Number((bars[i - period] as HLC & { volume?: number }).volume ?? 0))
      priceVolume -= bars[i - period].close * oldVolume
      volume -= oldVolume
    }
    if (i < period - 1) continue

    // Fyers' index history contains zero volume for some older periods.
    // A strict VWMA would be undefined for an all-zero window and previously
    // blocked every trade in those years. Use a price-only WMA fallback, as
    // configured for this strategy, until usable volume becomes available.
    if (volume > 0) {
      out[i] = priceVolume / volume
    } else {
      const denominator = (period * (period + 1)) / 2
      let weightedSum = 0
      for (let offset = 0; offset < period; offset++) weightedSum += bars[i - offset].close * (period - offset)
      out[i] = weightedSum / denominator
    }
  }
  return out
}
