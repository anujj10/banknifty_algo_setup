import { NextRequest, NextResponse } from "next/server"
import { FYERS_SESSION_COOKIE, FYERS_STATE_COOKIE, readSession } from "@/lib/fyers-session"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const session = readSession(request)
  return NextResponse.json({ connected: Boolean(session), expiresAt: session?.expiresAt ?? null })
}

export async function DELETE() {
  const response = NextResponse.json({ connected: false })
  for (const name of [FYERS_SESSION_COOKIE, FYERS_STATE_COOKIE]) {
    response.cookies.set(name, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 })
  }
  return response
}
