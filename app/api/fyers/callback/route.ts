import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { encryptSession, FYERS_SESSION_COOKIE, FYERS_STATE_COOKIE, isSameState } from "@/lib/fyers-session"

export const dynamic = "force-dynamic"

function nextTokenExpiry() {
  // FYERS tokens expire at 06:30 IST; represent that instant as 01:00 UTC.
  const now = new Date()
  const ist = new Date(now.getTime() + 330 * 60_000)
  let expiry = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 1, 0, 0)
  if (expiry <= now.getTime()) expiry += 24 * 60 * 60_000
  return expiry
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("auth_code") || ""
  const state = request.nextUrl.searchParams.get("state") || ""
  const expected = request.cookies.get(FYERS_STATE_COOKIE)?.value || ""
  if (!code || !state || !expected || !isSameState(state, expected)) {
    return NextResponse.redirect(new URL("/paper?fyers=login_failed", request.url))
  }
  const appId = process.env.FYERS_APP_ID || ""
  const appSecret = process.env.FYERS_APP_SECRET || ""
  const redirectUri = process.env.FYERS_REDIRECT_URI || ""
  if (!appId || !appSecret || !redirectUri || !process.env.FYERS_SESSION_ENCRYPTION_KEY) {
    return NextResponse.json({ error: "Fyers OAuth environment is not configured." }, { status: 503 })
  }
  try {
    const appIdHash = createHash("sha256").update(`${appId}:${appSecret}`).digest("hex")
    const tokenResponse = await fetch("https://api-t1.fyers.in/api/v3/validate-authcode", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "authorization_code", appIdHash, code }), cache: "no-store",
    })
    const result = await tokenResponse.json() as { s?: string; access_token?: string; message?: string }
    if (!tokenResponse.ok || result.s !== "ok" || !result.access_token) {
      throw new Error(result.message || "Fyers did not return an access token.")
    }
    const expiresAt = nextTokenExpiry()
    const response = NextResponse.redirect(new URL("/paper?fyers=connected", request.url))
    response.cookies.set(FYERS_SESSION_COOKIE, encryptSession(result.access_token, expiresAt), {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
      expires: new Date(expiresAt), maxAge: Math.max(1, Math.floor((expiresAt - Date.now()) / 1000)),
    })
    response.cookies.set(FYERS_STATE_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 })
    return response
  } catch (error) {
    const response = NextResponse.redirect(new URL("/paper?fyers=login_failed", request.url))
    response.cookies.set(FYERS_STATE_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 })
    return response
  }
}

