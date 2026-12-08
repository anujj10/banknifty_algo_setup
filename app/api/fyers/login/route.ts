import { randomBytes } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { FYERS_STATE_COOKIE } from "@/lib/fyers-session"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const appId = process.env.FYERS_APP_ID
  const redirectUri = process.env.FYERS_REDIRECT_URI
  if (!appId || !redirectUri || !process.env.FYERS_SESSION_ENCRYPTION_KEY) {
    return NextResponse.json({ error: "Vercel needs FYERS_APP_ID, FYERS_REDIRECT_URI, and FYERS_SESSION_ENCRYPTION_KEY." }, { status: 503 })
  }
  const state = randomBytes(24).toString("base64url")
  const url = new URL("https://api-t1.fyers.in/api/v3/generate-authcode")
  url.searchParams.set("client_id", appId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  const response = NextResponse.redirect(url)
  response.cookies.set(FYERS_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 600 })
  return response
}

