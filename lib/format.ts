export function fmtPts(n: number, digits = 2): string {
  const sign = n > 0 ? "+" : ""
  return `${sign}${n.toFixed(digits)}`
}

export function fmtNum(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "∞"
  return n.toFixed(digits)
}

export function fmtInr(n: number, withSign = false): string {
  if (!Number.isFinite(n)) return "∞"
  const sign = withSign && n > 0 ? "+" : n < 0 ? "-" : ""
  const abs = Math.abs(Math.round(n))
  return `${sign}₹${abs.toLocaleString("en-IN")}`
}

export function fmtDateTime(epochSeconds: number): string {
  // Fyers epoch is UTC seconds; show in IST.
  const d = new Date((epochSeconds + 5.5 * 3600) * 1000)
  const date = d.toISOString().slice(0, 10)
  const time = d.toISOString().slice(11, 16)
  return `${date} ${time}`
}

export const INDICES = [
  { label: "Nifty 50", symbol: "NSE:NIFTY50-INDEX", lotSize: 75 },
  { label: "Bank Nifty", symbol: "NSE:NIFTYBANK-INDEX", lotSize: 35 },
] as const

export const RESOLUTIONS = [
  { label: "1 min", value: "1" },
  { label: "5 min", value: "5" },
  { label: "15 min", value: "15" },
] as const
