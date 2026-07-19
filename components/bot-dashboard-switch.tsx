"use client"

import { useEffect, useState } from "react"
import { LiveBotDashboard } from "@/components/live-bot-dashboard"
import { RemoteControlDashboard } from "@/components/remote-control-dashboard"

async function getConfig() {
  const res = await fetch("/api/candles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "control-config" }),
  })
  if (!res.ok) return { remoteConfigured: false }
  return (await res.json()) as { remoteConfigured: boolean }
}

export function BotDashboardSwitch() {
  const [remote, setRemote] = useState<boolean | null>(null)

  useEffect(() => {
    getConfig().then((config) => setRemote(config.remoteConfigured)).catch(() => setRemote(false))
  }, [])

  if (remote == null) {
    return <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">Loading control mode...</div>
  }

  return remote ? <RemoteControlDashboard /> : <LiveBotDashboard />
}
