"use client"

import { useEffect, useState } from "react"
import { CircleStop, KeyRound, Lock, Play, RefreshCw, ShieldCheck } from "lucide-react"
import { cn } from "@/lib/utils"

type BotStatus = {
  running: boolean
  pid: number | null
  logs: string[]
  state: null | {
    dry_run: boolean
    lots: number
    lot_size: number
    quantity: number
    open_position: null | Record<string, any>
    stats: {
      total_trades: number
      wins: number
      losses: number
      win_rate: number
      net_points: number
      net_pnl_currency_estimate: number
      roi_estimate: number
    }
    logs: string[]
  }
}

const inputCls =
  "h-9 w-full rounded-md border border-border bg-input/40 px-3 text-sm text-foreground outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 placeholder:text-muted-foreground/50"

async function request(action: string, payload?: unknown) {
  const res = await fetch("/api/candles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || "Request failed.")
  return data
}

function inr(value: number) {
  return `INR ${Math.round(value).toLocaleString("en-IN")}`
}

function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: "pos" | "neg"; sub?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-mono text-xl font-semibold", tone === "pos" && "text-primary", tone === "neg" && "text-destructive")}>{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-muted-foreground/70">{sub}</p> : null}
    </div>
  )
}

export function RemoteControlDashboard() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [totp, setTotp] = useState("")
  const [dryRun, setDryRun] = useState(true)
  const [indexToken, setIndexToken] = useState("")
  const [lots, setLots] = useState(1)
  const [lotSize, setLotSize] = useState(35)
  const [capital, setCapital] = useState(200000)
  const [status, setStatus] = useState<BotStatus | null>(null)

  const refresh = async () => {
    try {
      const data = await request("control-status")
      setStatus(data)
      setLoggedIn(true)
    } catch (err) {
      if (err instanceof Error && err.message.includes("Login")) setLoggedIn(false)
      else setError(err instanceof Error ? err.message : "Could not refresh status.")
    }
  }

  useEffect(() => {
    refresh()
    const id = window.setInterval(refresh, 5000)
    return () => window.clearInterval(id)
  }, [])

  const login = async () => {
    setBusy(true)
    setError(null)
    try {
      await request("control-login", { username, password })
      setLoggedIn(true)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.")
    } finally {
      setBusy(false)
    }
  }

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const data = await request("control-start", { dryRun, totp, indexToken, lots, lotSize, capital })
      setStatus(data)
      setTotp("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start algo.")
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await request("control-stop"))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop algo.")
    } finally {
      setBusy(false)
    }
  }

  if (!loggedIn) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md items-center">
        <section className="w-full rounded-lg border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-2">
            <Lock className="size-5 text-primary" />
            <h2 className="text-base font-semibold">Algo Control Login</h2>
          </div>
          <div className="grid gap-3">
            <input className={inputCls} placeholder="Login ID" value={username} onChange={(e) => setUsername(e.target.value)} />
            <input className={inputCls} placeholder="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            {error ? <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
            <button disabled={busy} onClick={login} className="h-10 rounded-md bg-primary font-semibold text-primary-foreground disabled:opacity-45">
              Login
            </button>
          </div>
        </section>
      </div>
    )
  }

  const running = Boolean(status?.running)
  const stats = status?.state?.stats
  const logs = [...(status?.state?.logs ?? []), ...(status?.logs ?? [])].slice(-100)
  const pnl = stats?.net_pnl_currency_estimate ?? 0

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[380px_1fr]">
      <section className="rounded-lg border border-border bg-card p-5 lg:sticky lg:top-6 lg:self-start">
        <div className="mb-4 flex items-center gap-2">
          <KeyRound className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">Start Algo</h2>
        </div>
        <div className="grid gap-3">
          <label className="grid gap-1.5">
            <span className="text-xs text-muted-foreground">Current Kotak TOTP</span>
            <input className={inputCls} value={totp} onChange={(e) => setTotp(e.target.value)} autoComplete="one-time-code" />
          </label>
          <label className="grid gap-1.5">
            <span className="text-xs text-muted-foreground">Bank Nifty Index Token</span>
            <input className={inputCls} value={indexToken} onChange={(e) => setIndexToken(e.target.value)} />
          </label>
          <button onClick={() => setDryRun((v) => !v)} className={cn("h-9 rounded-md border text-sm font-semibold", dryRun ? "border-primary bg-primary/15 text-primary" : "border-destructive bg-destructive/15 text-destructive")}>
            {dryRun ? "Dry Run" : "Live Orders"}
          </button>
          <div className="grid grid-cols-3 gap-2">
            <input className={inputCls} type="number" min={1} value={lots} onChange={(e) => setLots(Number(e.target.value))} />
            <input className={inputCls} type="number" min={1} value={lotSize} onChange={(e) => setLotSize(Number(e.target.value))} />
            <input className={inputCls} type="number" min={1} value={capital} onChange={(e) => setCapital(Number(e.target.value))} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button disabled={busy || running} onClick={start} className="flex h-10 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground disabled:opacity-45">
              <Play className="size-4" /> Start
            </button>
            <button disabled={busy || !running} onClick={stop} className="flex h-10 items-center justify-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 font-semibold text-destructive disabled:opacity-45">
              <CircleStop className="size-4" /> Stop
            </button>
            <button disabled={busy} onClick={refresh} className="flex h-10 items-center justify-center gap-2 rounded-md border border-border bg-input/30 font-semibold text-muted-foreground">
              <RefreshCw className="size-4" /> Refresh
            </button>
          </div>
          {error ? <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
        </div>
      </section>

      <div className="grid gap-6">
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Bot Status" value={running ? "Running" : "Stopped"} tone={running ? "pos" : undefined} />
          <Stat label="Net P&L Estimate" value={inr(pnl)} tone={pnl > 0 ? "pos" : pnl < 0 ? "neg" : undefined} />
          <Stat label="Trades" value={String(stats?.total_trades ?? 0)} sub={`${stats?.wins ?? 0}W / ${stats?.losses ?? 0}L`} />
          <Stat label="Quantity" value={String(status?.state?.quantity ?? lots * lotSize)} />
        </section>
        <section className="rounded-lg border border-border bg-card p-5">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Remote Droplet Status</h2>
          </div>
          {status?.state?.open_position ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Symbol" value={String(status.state.open_position.trading_symbol)} />
              <Stat label="Side" value={String(status.state.open_position.side)} />
              <Stat label="Entry Index" value={String(status.state.open_position.entry_index_price)} />
              <Stat label="Active SL" value={String(status.state.open_position.stop_index_price)} tone="neg" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No open position.</p>
          )}
        </section>
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 text-sm font-semibold">Logs</h2>
          <div className="max-h-72 overflow-auto rounded-md border border-border bg-background/60 p-3 font-mono text-xs text-muted-foreground">
            {logs.length ? logs.slice().reverse().map((line, idx) => <p key={`${line}-${idx}`}>{line}</p>) : <p>No logs yet.</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
