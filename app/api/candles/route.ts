import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "node:crypto"
import { botManager, type BotStartPayload } from "@/lib/bot-process"
import type { Candle } from "@/lib/types"

const FYERS_HISTORY_URL = "https://api-t1.fyers.in/data/history"

interface FyersResponse {
  s: string
  candles?: number[][]
  code?: number
  message?: string
}

function describeError(err: unknown): string {
  if (!(err instanceof Error)) return "Unknown network error."
  const cause = err.cause instanceof Error ? ` (${err.cause.message})` : ""
  return `${err.message}${cause}`
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

function fmt(date: Date): string {
  // Date-only inputs are parsed as midnight UTC. Using local getters on a
  // Vercel worker in a western timezone turns e.g. 2022-01-01 into 2021-12-31.
  // Keep every historical request in one explicit UTC calendar.
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function controlSecret() {
  return process.env.CONTROL_SECRET || process.env.BOT_CONTROL_TOKEN || "dev-control-secret"
}

function cleanSecret(value: unknown) {
  return String(value ?? "").trim()
}

function controlLoginDiagnostics(user?: string, password?: string) {
  return {
    controlLoginConfigured: Boolean(process.env.CONTROL_USER && process.env.CONTROL_PASSWORD),
    expectedUserLength: cleanSecret(process.env.CONTROL_USER).length,
    expectedPasswordLength: cleanSecret(process.env.CONTROL_PASSWORD).length,
    receivedUserLength: user === undefined ? undefined : user.length,
    receivedPasswordLength: password === undefined ? undefined : password.length,
  }
}

function signSession(user: string) {
  const payload = `${user}:${Date.now()}`
  const sig = createHmac("sha256", controlSecret()).update(payload).digest("hex")
  return `${payload}:${sig}`
}

function validSession(req: Request) {
  const cookie = req.headers.get("cookie") ?? ""
  const match = /(?:^|;\s*)algo_session=([^;]+)/.exec(cookie)
  if (!match) return false
  const raw = decodeURIComponent(match[1])
  const parts = raw.split(":")
  if (parts.length !== 3) return false
  const [user, created, sig] = parts
  const ageMs = Date.now() - Number(created)
  if (!user || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > 12 * 60 * 60 * 1000) return false
  const expected = createHmac("sha256", controlSecret()).update(`${user}:${created}`).digest("hex")
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function requireControlToken(req: Request) {
  const expected = process.env.BOT_CONTROL_TOKEN
  if (!expected) return true
  const actual = req.headers.get("x-control-token") ?? ""
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function proxyDroplet(action: string, payload?: unknown) {
  const url = process.env.DROPLET_CONTROL_URL
  const token = process.env.DROPLET_CONTROL_TOKEN
  if (!url || !token) {
    return NextResponse.json({ error: "Remote droplet control is not configured." }, { status: 500 })
  }
  const res = await fetch(`${url.replace(/\/$/, "")}/api/candles`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-control-token": token,
    },
    body: JSON.stringify({ action, payload }),
    cache: "no-store",
  })
  const data = await res.json()
  return NextResponse.json(data, { status: res.status })
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    if (body?.action === "control-config") {
      return NextResponse.json({
        remoteConfigured: Boolean(process.env.DROPLET_CONTROL_URL),
        ...controlLoginDiagnostics(),
      })
    }
    if (body?.action === "control-login") {
      const user = cleanSecret(body?.payload?.username ?? body?.username)
      const password = cleanSecret(body?.payload?.password ?? body?.password)
      const expectedUser = cleanSecret(process.env.CONTROL_USER)
      const expectedPassword = cleanSecret(process.env.CONTROL_PASSWORD)
      if (!process.env.CONTROL_USER || !process.env.CONTROL_PASSWORD) {
        return NextResponse.json(
          { error: "Control login is not configured.", diagnostics: controlLoginDiagnostics(user, password) },
          { status: 500 },
        )
      }
      if (user !== expectedUser || password !== expectedPassword) {
        return NextResponse.json(
          { error: "Invalid login.", diagnostics: controlLoginDiagnostics(user, password) },
          { status: 401 },
        )
      }
      const res = NextResponse.json({ ok: true })
      res.cookies.set("algo_session", signSession(user), {
        httpOnly: true,
        sameSite: "strict",
        secure: true,
        path: "/",
        maxAge: 12 * 60 * 60,
      })
      return res
    }
    if (body?.action === "control-logout") {
      const res = NextResponse.json({ ok: true })
      res.cookies.set("algo_session", "", { path: "/", maxAge: 0 })
      return res
    }
    if (["control-status", "control-start", "control-stop"].includes(body?.action)) {
      if (!validSession(req)) return NextResponse.json({ error: "Login required." }, { status: 401 })
      const action = body.action === "control-status" ? "bot-status" : body.action === "control-start" ? "bot-start" : "bot-stop"
      return proxyDroplet(action, body.payload)
    }

    if (body?.action === "bot-status") {
      if (!requireControlToken(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 })
      return NextResponse.json(botManager.status())
    }
    if (body?.action === "bot-stop") {
      if (!requireControlToken(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 })
      return NextResponse.json(botManager.stop())
    }
    if (body?.action === "bot-start") {
      if (!requireControlToken(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 })
      const payload = body.payload as BotStartPayload
      if (!String(payload?.totp ?? "").trim()) {
        return NextResponse.json({ error: "totp is required." }, { status: 400 })
      }
      return NextResponse.json(botManager.start(payload))
    }

    const { appId, accessToken, symbol, resolution, from, to } = body as {
      appId?: string
      accessToken?: string
      symbol?: string
      resolution?: string
      from?: string
      to?: string
    }

    if (!appId || !accessToken) {
      return NextResponse.json(
        { error: "App ID and Access Token are required." },
        { status: 400 },
      )
    }
    if (!symbol || !from || !to) {
      return NextResponse.json(
        { error: "Symbol and date range are required." },
        { status: 400 },
      )
    }

    const authToken = `${appId}:${accessToken}`
    const startDate = new Date(`${from}T00:00:00.000Z`)
    const endDate = new Date(`${to}T00:00:00.000Z`)
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return NextResponse.json({ error: "Invalid date range." }, { status: 400 })
    }
    if (startDate > endDate) {
      return NextResponse.json({ error: "'From' date must be before 'To' date." }, { status: 400 })
    }

    // Keep 1-minute requests below the provider's candle cap. A smaller chunk
    // means the provider cannot silently truncate an older interval while
    // responding with an otherwise successful request.
    const chunkDays = resolution === "1" ? 30 : 90
    const all: Candle[] = []
    const seen = new Set<number>()
    let cursor = new Date(startDate)

    while (cursor <= endDate) {
      const chunkEnd = addDays(cursor, chunkDays - 1)
      const rangeTo = chunkEnd > endDate ? endDate : chunkEnd

      const params = new URLSearchParams({
        symbol,
        resolution: resolution || "1",
        date_format: "1",
        range_from: fmt(cursor),
        range_to: fmt(rangeTo),
        cont_flag: "1",
      })

      let res: Response
      try {
        res = await fetch(`${FYERS_HISTORY_URL}?${params.toString()}`, {
          method: "GET",
          headers: {
            Authorization: authToken,
            "Content-Type": "application/json",
          },
          cache: "no-store",
        })
      } catch (err) {
        return NextResponse.json(
          {
            error: `Could not reach the Fyers History API: ${describeError(err)}`,
            code: "FYERS_NETWORK_ERROR",
          },
          { status: 502 },
        )
      }

      let data: FyersResponse
      try {
        data = (await res.json()) as FyersResponse
      } catch (err) {
        return NextResponse.json(
          {
            error: `Fyers returned an unreadable response (${res.status}): ${describeError(err)}`,
            code: "FYERS_INVALID_RESPONSE",
          },
          { status: 502 },
        )
      }

      if (data.s !== "ok") {
        const authHint =
          res.status === 401 || data.code === -16
            ? " Generate a fresh access token and ensure it belongs to this App ID."
            : res.status === 403 || data.code === -403
              ? " Enable Historical Data permission for this Fyers app and verify the app is active."
              : " Check the symbol, resolution, and date range."
        const msg = `${data.message || "Fyers request failed."}${authHint}`
        // 401-style auth issues bubble up so the UI can prompt for new token.
        return NextResponse.json(
          { error: msg, code: data.code ?? res.status },
          { status: res.status === 200 ? 400 : res.status },
        )
      }

      for (const row of data.candles ?? []) {
        const t = row[0]
        if (seen.has(t)) continue
        seen.add(t)
        all.push({
          time: t,
          open: row[1],
          high: row[2],
          low: row[3],
          close: row[4],
          volume: row[5],
        })
      }

      cursor = addDays(rangeTo, 1)
    }

    all.sort((a, b) => a.time - b.time)

    return NextResponse.json({ candles: all, count: all.length })
  } catch (err) {
    const message = describeError(err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
