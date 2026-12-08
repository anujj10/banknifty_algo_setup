import Link from "next/link"
import { ForwardPaperDesk } from "@/components/forward-paper-desk"

export default function PaperPage() {
  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <Link href="/" className="text-sm text-primary underline">Back to historical backtest</Link>
      <header>
        <h1 className="text-xl font-semibold">Bank Nifty live paper trading</h1>
        <p className="text-sm text-muted-foreground">Existing 1-minute EMA 200 / WMA 100 setup. Simulated orders only. Keep this tab open while running.</p>
      </header>
      <ForwardPaperDesk />
    </main>
  )
}
