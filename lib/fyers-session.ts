import { createDecipheriv, createCipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto"
import type { NextRequest } from "next/server"

export const FYERS_SESSION_COOKIE = "fyers_paper_session"
export const FYERS_STATE_COOKIE = "fyers_oauth_state"

function secret() {
  const value = process.env.FYERS_SESSION_ENCRYPTION_KEY || process.env.CONTROL_SECRET
  if (!value) throw new Error("Set FYERS_SESSION_ENCRYPTION_KEY in the Vercel environment.")
  return createHash("sha256").update(value).digest()
}

export function encryptSession(token: string, expiresAt: number) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", secret(), iv)
  const body = Buffer.concat([cipher.update(JSON.stringify({ token, expiresAt }), "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")
}

export function readSession(request: NextRequest): { token: string; expiresAt: number } | null {
  const value = request.cookies.get(FYERS_SESSION_COOKIE)?.value
  if (!value) return null
  try {
    const raw = Buffer.from(value, "base64url")
    if (raw.length < 29) return null
    const decipher = createDecipheriv("aes-256-gcm", secret(), raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(12, 28))
    const parsed = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as { token?: string; expiresAt?: number }
    if (!parsed.token || !parsed.expiresAt || parsed.expiresAt <= Date.now()) return null
    return { token: parsed.token, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}

export function isSameState(received: string, expected: string) {
  const a = Buffer.from(received)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function fyersAuthHeader(token: string) {
  const appId = process.env.FYERS_APP_ID
  if (!appId) throw new Error("Set FYERS_APP_ID in the Vercel environment.")
  return `${appId}:${token}`
}

