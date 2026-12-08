"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Activity, CircleDollarSign, LogIn, LogOut, RefreshCw, ShieldCheck } from "lucide-react"
import { adx, atr } from "@/lib/indicators"

type Key = "nifty" | "sensex" | "banknifty"
type Side = "LONG" | "SHORT"
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number }
type Position = { symbol: string; strike: number; expiry: string; lotSize: number; lots: number; side: Side; entryPremium: number; entrySpot: number; stop: number; target: number; risk: number; trailStep: number; entryTime: number; bestSpot: number; breakeven: boolean }
type Trade = { time: number; side: Side; symbol: string; lots: number; entry: number; exit: number; pnl: number; reason: string }
type Account = { capital: number; cash: number; position: Position | null; trades: Trade[]; lastTime: number; session: string; rangeHigh: number | null; rangeLow: number | null; breakout: Side | null; breakoutTime: number; traded: boolean; firstBreak: Side | null; weakBreak: Side | null; weakAt: number; seenBreak: boolean }
type Desk = Record<Key, Account>

const keys: Key[] = ["banknifty"]
const labels: Record<Key, string> = { nifty: "NIFTY 50 · 20m OR + EMA20", sensex: "SENSEX · 5m ORB", banknifty: "BANK NIFTY · EMA/WMA" }
const accountDefault = (): Account => ({ capital: 50_000, cash: 50_000, position: null, trades: [], lastTime: 0, session: "", rangeHigh: null, rangeLow: null, breakout: null, breakoutTime: 0, traded: false, firstBreak: null, weakBreak: null, weakAt: 0, seenBreak: false })
const defaults = (): Desk => ({ nifty: accountDefault(), sensex: accountDefault(), banknifty: accountDefault() })
const clock = (t: number) => new Date((t + 19800) * 1000)
const dayOf = (t: number) => clock(t).toISOString().slice(0, 10)
const minuteOf = (t: number) => { const d = clock(t); return d.getUTCHours() * 60 + d.getUTCMinutes() }

function ema(values: number[], period: number) { const out: (number | null)[] = Array(values.length).fill(null); if (values.length < period) return out; let v = values.slice(0, period).reduce((a, b) => a + b, 0) / period; out[period - 1] = v; const a = 2 / (period + 1); for (let i = period; i < values.length; i++) out[i] = v = values[i] * a + v * (1 - a); return out }
function wma(values: number[], period: number) { const out: (number | null)[] = Array(values.length).fill(null); const den = period * (period + 1) / 2; for (let i = period - 1; i < values.length; i++) { let s = 0; for (let j = 0; j < period; j++) s += values[i - j] * (period - j); out[i] = s / den } return out }
function initialRange(bars: Candle[], count: number) { const today = bars.filter(b => minuteOf(b.time) >= 555 && dayOf(b.time) === dayOf(bars.at(-1)?.time ?? 0)).slice(0, count); if (today.length < count) return null; return { high: Math.max(...today.map(b=>b.high)), low: Math.min(...today.map(b=>b.low)) } }

function signalFor(key: Key, bars: Candle[], candle: Candle, account: Account): { side: Side; stop: number; target: number; reason: string; trailStep?: number } | null {
  const minute = minuteOf(candle.time)
  if (minute < 555 || minute >= 885 || account.traded) return null
  const todays = bars.filter(b => dayOf(b.time) === dayOf(candle.time))
  if (key === "nifty") {
    if (todays.length <= 20) return null
    const range = initialRange(todays, 20); if (!range) return null
    const level = range.low + 0.618 * (range.high - range.low)
    const closes = bars.map(b => b.close); const ema20 = ema(closes, 20); const index = bars.indexOf(candle); const previous = bars[index - 1]
    if (!previous || ema20[index] == null) return null
    const side: Side | null = previous.close <= level && candle.close > level && candle.close > ema20[index]! ? "LONG" : previous.close >= level && candle.close < level && candle.close < ema20[index]! ? "SHORT" : null
    if (!side) return null
    const target = side === "LONG" ? range.high : range.low
    if ((side === "LONG" && target <= candle.close) || (side === "SHORT" && target >= candle.close)) return null
    return { side, stop: candle.close + (side === "LONG" ? -30 : 30), target, reason: "20-candle opening range · EMA20-filtered 0.618 cross" }
  }
  if (key === "sensex") {
    const range = initialRange(todays, 5); if (!range || account.rangeHigh == null) return null
    const rangePct=(range.high-range.low)/(todays[0]?.open||1)*100; const previous=todays[todays.indexOf(candle)-1]; if (!previous) return null
    const priorDay=[...new Set(bars.map(b=>dayOf(b.time)))].filter(d=>d<dayOf(candle.time)).at(-1);const priorBars=priorDay?bars.filter(b=>dayOf(b.time)===priorDay):[];const priorClose=priorBars.at(-1)?.close;const opening=todays[0];const gap=priorBars.length>0&&((opening.low-priorBars.at(-1)!.high>200)||(priorBars.at(-1)!.low-opening.high>200))
    const side: Side | null = previous.close<=range.high && candle.high>range.high ? "LONG" : previous.close>=range.low && candle.low<range.low ? "SHORT" : null
    const wide=rangePct>=0.46||gap
    const createTrade=(direction:Side, entry:number, reason:string)=>{const anchor=direction==="LONG"?Math.min(candle.low,previous.low):Math.max(candle.high,previous.high);const natural=direction==="LONG"?entry-anchor:anchor-entry;if(natural<=0||natural>100)return null;const risk=Math.max(40,natural);const trailStep=Math.min(100,(candle.high-candle.low)+(previous.high-previous.low));return {side:direction,stop:direction==="LONG"?entry-risk:entry+risk,target:entry+(direction==="LONG"?3:-3)*risk,reason,trailStep}}
    if(account.weakBreak){const direction=account.weakBreak;account.weakBreak=null;const clear=direction==="LONG"?candle.close-range.high:range.low-candle.close;const span=candle.high-candle.low;const body=span>0&&Math.abs(candle.close-candle.open)/span>=0.6&&(direction==="LONG"?candle.close>candle.open:candle.close<candle.open);if(candle.time-account.weakAt===60&&body&&clear>=10)return createTrade(direction,candle.close,"Confirmed 5-minute range breakout")}
    if(account.firstBreak&&account.breakout&&candle.time>account.breakoutTime&&((account.breakout==="LONG"&&candle.close<range.high)||(account.breakout==="SHORT"&&candle.close>range.low))){const reverse:Side=account.breakout==="LONG"?"SHORT":"LONG";return createTrade(reverse,candle.close,"5-minute range reversal")}
    if (!side) return null
    if (wide) { account.firstBreak=side; account.breakout=side; account.breakoutTime=candle.time; return null }
    const span=candle.high-candle.low; const strong=span>0 && Math.abs(candle.close-candle.open)/span>=0.6 && (side==="LONG"?candle.close>candle.open:candle.close<candle.open);const clearance=side==="LONG"?candle.close-range.high:range.low-candle.close
    if(!strong||clearance<10){account.weakBreak=side;account.weakAt=candle.time;return null}
    return createTrade(side,candle.close,"5-minute opening-range breakout")
  }
  const weekday = clock(candle.time).getUTCDay(); if (![1,2,5].includes(weekday)) return null
  const close=bars.map(b=>b.close); const e=ema(close,200); const w=wma(close,100); const i=bars.indexOf(candle);const volatility=atr(bars,14);const strength=adx(bars,14)
  if (i<200 || e[i]==null || w[i]==null || w[i-1]==null || w[i-10]==null || volatility[i]==null || strength[i]==null || volatility[i]!<20 || strength[i]!<21 || minute>=885) return null
  const long=candle.close>e[i]! && bars[i-1].close<=w[i-1]! && candle.close>w[i]! && w[i]!-w[i-10]!>=2
  const short=candle.close<e[i]! && bars[i-1].close>=w[i-1]! && candle.close<w[i]! && w[i]!-w[i-10]!<=-2
  if (long) return { side:"LONG",stop:candle.close-39,target:Number.POSITIVE_INFINITY,reason:"EMA200/WMA100 long cross; 1m paper signal" }
  if (short) return { side:"SHORT",stop:candle.close+39,target:Number.NEGATIVE_INFINITY,reason:"EMA200/WMA100 short cross; 1m paper signal" }
  return null
}

export function ForwardPaperDesk() {
  const [appId,setAppId]=useState(""); const [accessToken,setAccessToken]=useState("");
  const [connected,setConnected]=useState(false); const [connecting,setConnecting]=useState(false);
  const credentialRef=useRef<{ auth: string; controller: AbortController } | null>(null); const [running,setRunning]=useState(false); const [desk,setDesk]=useState<Desk>(defaults); const [quotes,setQuotes]=useState<Record<string,{ltp:number;bid:number|null;ask:number|null}>>({}); const [spot,setSpot]=useState<Record<Key,number>>({nifty:0,sensex:0,banknifty:0}); const [charges,setCharges]=useState(100); const [status,setStatus]=useState("Connect FYERS, then start Live Paper Test."); const [error,setError]=useState(""); const busy=useRef(false); const deskRef=useRef(desk); const runningRef=useRef(running)
  useEffect(()=>{deskRef.current=desk;localStorage.setItem("fyers-banknifty-paper-v2",JSON.stringify(desk))},[desk]); useEffect(()=>{runningRef.current=running},[running])
  useEffect(()=>{try{const saved=localStorage.getItem("fyers-banknifty-paper-v2");if(saved){const parsed=JSON.parse(saved) as Desk;setDesk(Object.fromEntries(keys.map(k=>[k,{...defaults()[k],...parsed[k]}])) as Desk)}const cost=Number(localStorage.getItem("fyers-forward-paper-cost-v1"));if(Number.isFinite(cost)&&cost>=0)setCharges(cost)}catch{}},[])
  useEffect(()=>{localStorage.setItem("fyers-forward-paper-cost-v1",String(charges))},[charges])

  const poll=useCallback(async()=>{
    const credentials=credentialRef.current
    if(busy.current||!credentials)return; busy.current=true;setError("")
    const market=(path: string, init?: RequestInit)=>fetch(path,{...init,headers:{Authorization:credentials.auth,...init?.headers},cache:"no-store",credentials:"omit",redirect:"error",signal:credentials.controller.signal})
    const read=async(response: Response)=>{
      const data=await response.json()
      if(response.status===401 && credentialRef.current===credentials){credentials.controller.abort();credentialRef.current=null;setConnected(false);setRunning(false);runningRef.current=false}
      if(!response.ok) throw new Error(data.error||"FYERS market data request failed.")
      return data
    }
    try {
      const symbols=keys.map(k=>deskRef.current[k].position?.symbol).filter(Boolean).join(",")
      const response=await market(`/api/paper/market?index=banknifty${symbols?`&symbols=${encodeURIComponent(symbols)}`:""}`,{cache:"no-store"}); const data=await read(response); if(credentialRef.current!==credentials)return
      setQuotes(data.quotes||{}); const next=structuredClone(deskRef.current); const nextSpot:Record<Key,number>={nifty:0,sensex:0,banknifty:0}; let events=0
      for(const key of keys){const bars=(data.candles?.[key]||[]) as Candle[];if(!bars.length)continue;nextSpot[key]=bars.at(-1)!.close;if(!runningRef.current)continue;const account=next[key];const latestDay=dayOf(bars.at(-1)!.time)
        if(account.session!==latestDay){if(account.position){const p=account.position;const q=(data.quotes||{})[p.symbol];const exit=Number(q?.bid||q?.ltp||0);if(!Number.isFinite(exit)||exit<=0)throw new Error("No usable exit quote yet for "+p.symbol);const pnl=(exit-p.entryPremium)*p.lotSize*p.lots-charges;account.cash+=exit*p.lotSize*p.lots-charges;account.trades.unshift({time:bars.at(-1)!.time,side:p.side,symbol:p.symbol,lots:p.lots,entry:p.entryPremium,exit,pnl,reason:"Session boundary (runner was offline)"});account.position=null}account.session=latestDay;account.traded=false;account.firstBreak=null;account.weakBreak=null;account.breakout=null;account.breakoutTime=0;account.rangeHigh=null;account.rangeLow=null;account.seenBreak=false;account.lastTime=0;const count=key==="nifty"?20:key==="sensex"?5:0;const r=count?initialRange(bars,count):null;if(r){account.rangeHigh=r.high;account.rangeLow=r.low}}
        if(!account.lastTime){account.lastTime=bars.at(-1)!.time;continue}
        const pending=bars.filter(b=>b.time>account.lastTime); if(!pending.length)continue
        for(const candle of pending){
          if(account.position){const p=account.position;const minuteNow=minuteOf(candle.time);const adverse=p.side==="LONG"?candle.low<=p.stop:candle.high>=p.stop;const targetHit=Number.isFinite(p.target)&&(p.side==="LONG"?candle.high>=p.target:candle.low<=p.target);const squareOff=key==="banknifty"?minuteNow>=885:minuteNow>=929;const hit=adverse||targetHit||squareOff;const favorable=p.side==="LONG"?candle.high-p.entrySpot:p.entrySpot-candle.low;
            if(hit){const q=(data.quotes||{})[p.symbol];const exit=Number(q?.bid||q?.ltp||0);if(!Number.isFinite(exit)||exit<=0)throw new Error("No usable exit quote yet for "+p.symbol);const reason=squareOff?"Session square-off":adverse?(p.breakeven?"Trailing/stop":"Underlying stop"):"Underlying target";const pnl=(exit-p.entryPremium)*p.lotSize*p.lots-charges;account.cash+=exit*p.lotSize*p.lots-charges;account.trades.unshift({time:candle.time,side:p.side,symbol:p.symbol,lots:p.lots,entry:p.entryPremium,exit,pnl,reason});account.position=null;events++}
            else if(key==="banknifty"){p.bestSpot=p.side==="LONG"?Math.max(p.bestSpot,candle.high):Math.min(p.bestSpot,candle.low);const best=p.side==="LONG"?p.bestSpot-p.entrySpot:p.entrySpot-p.bestSpot;if(best>=29){p.breakeven=true;p.stop=p.side==="LONG"?Math.max(p.stop,p.entrySpot+30,p.bestSpot-5):Math.min(p.stop,p.entrySpot-30,p.bestSpot+5)}else if(best>=20){p.breakeven=true;p.stop=p.side==="LONG"?Math.max(p.stop,p.entrySpot):Math.min(p.stop,p.entrySpot)}}
            else if(key==="sensex"){p.bestSpot=p.side==="LONG"?Math.max(p.bestSpot,candle.high):Math.min(p.bestSpot,candle.low);const best=p.side==="LONG"?p.bestSpot-p.entrySpot:p.entrySpot-p.bestSpot;if(best>=p.risk){p.breakeven=true;const steps=p.trailStep>0?Math.floor((best-p.risk)/p.trailStep):0;const locked=steps*p.trailStep;p.stop=p.side==="LONG"?Math.max(p.stop,p.entrySpot+locked):Math.min(p.stop,p.entrySpot-locked)}}
          }
          if(!account.position&&!account.traded&&candle.time===bars.at(-1)?.time&&Date.now()/1000-candle.time<180){const history=bars.filter(b=>b.time<=candle.time);const sig=signalFor(key,history,candle,account);if(sig){const op=await market("/api/paper/market",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({index:key,side:sig.side,spot:candle.close})});const option=await read(op);const qres=await market(`/api/paper/market?index=banknifty&symbols=${encodeURIComponent(option.symbol)}`,{cache:"no-store"});const qdata=await read(qres);if(credentialRef.current!==credentials||!runningRef.current)return;const q=qdata.quotes?.[option.symbol];const premium=Number(q?.ask||q?.ltp||option.ltp);if(!premium)throw new Error(`No option price for ${option.symbol}`);const lots=Math.floor((account.cash-charges)/(premium*option.lotSize));if(lots<1){account.traded=true;continue}account.cash-=premium*option.lotSize*lots;account.position={symbol:option.symbol,strike:option.strike,expiry:option.expiry,lotSize:option.lotSize,lots,side:sig.side,entryPremium:premium,entrySpot:candle.close,stop:sig.stop,target:sig.target,risk:Math.abs(candle.close-sig.stop),trailStep:sig.trailStep??0,entryTime:candle.time,bestSpot:candle.close,breakeven:false};account.traded=true;events++}}
          account.lastTime=candle.time
        }
      }
      if(credentialRef.current!==credentials)return;
      if(runningRef.current){setDesk(next);deskRef.current=next}
      setSpot(nextSpot);setStatus(`Updated ${new Date(data.asOf).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST · ${events} paper event${events===1?"":"s"}.`)
      return true
    } catch(e){if(!credentials.controller.signal.aborted||credentialRef.current===null&&!(e instanceof DOMException&&e.name==="AbortError")){setError(e instanceof Error?e.message:"Paper poll failed.");setStatus(credentialRef.current?"FYERS data was unavailable.":"FYERS disconnected. Enter a fresh token.")}} finally{busy.current=false}
  },[charges])

  useEffect(()=>{if(!running)return;void poll();const id=window.setInterval(()=>{if(runningRef.current)void poll()},60_000);return()=>window.clearInterval(id)},[running,poll])
  const connect=async()=>{
    if(connecting||busy.current||!appId.trim()||!accessToken.trim())return
    const credentials={auth:appId.trim()+":"+accessToken.trim(),controller:new AbortController()}
    credentialRef.current=credentials;setAccessToken("");setConnecting(true)
    try {
      const ok=await poll()
      if(credentialRef.current===credentials){
        if(ok){setConnected(true);setStatus("FYERS market data connected. Start Live Paper Test when ready.")}
        else credentialRef.current=null
      }
    } finally {setConnecting(false)}
  }
  const logout=()=>{credentialRef.current?.controller.abort();credentialRef.current=null;runningRef.current=false;setConnected(false);setRunning(false);setAppId("");setAccessToken("");setQuotes({});setError("");setStatus("FYERS disconnected.")}; const reset=()=>{const d=defaults();setDesk(d);deskRef.current=d;setStatus("Paper accounts reset to ₹50,000 each.")}

  return <div className="space-y-6">
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5"><div><h2 className="text-lg font-semibold">Live Paper Test · FYERS</h2><p className="mt-1 text-sm text-muted-foreground">Signs in with FYERS market data, selects the nearest ATM CE/PE on each index signal, and simulates option-premium P&L. No broker orders are sent.</p><p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><Activity className="size-3.5"/>{status}</p></div><div className="flex flex-wrap items-end gap-2">{connected?<><button className="rounded-md border border-border px-3 py-2 text-sm" onClick={logout}><LogOut className="mr-2 inline size-4"/>Disconnect</button><button className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={()=>{runningRef.current=!running;setRunning(!running)}}>{running?"Pause paper session":"Start Live Paper Test"}</button></>:<form className="flex flex-wrap items-end gap-2" autoComplete="off" onSubmit={e=>{e.preventDefault();void connect()}}><label className="grid gap-1 text-xs">FYERS App ID<input className="rounded-md border border-border bg-background px-2 py-1" value={appId} onChange={e=>setAppId(e.target.value)} spellCheck={false} autoComplete="off" required /></label><label className="grid gap-1 text-xs">FYERS Access Token<input className="rounded-md border border-border bg-background px-2 py-1" type="password" value={accessToken} onChange={e=>setAccessToken(e.target.value)} autoComplete="off" required /></label><button className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60" disabled={connecting||!appId.trim()||!accessToken.trim()}><LogIn className="mr-2 inline size-4"/>{connecting?"Checking FYERS…":"Connect FYERS"}</button></form>}<label className="grid gap-1 text-xs text-muted-foreground">Round-trip cost ₹<input aria-label="Round-trip brokerage and charges" type="number" min="0" value={charges} onChange={e=>setCharges(Math.max(0,Number(e.target.value)||0))} className="w-36 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"/></label><button className="rounded-md border border-border px-3 py-2 text-sm" onClick={()=>void poll()} disabled={!connected||running}><RefreshCw className="mr-2 inline size-4"/>Refresh</button><button className="rounded-md border border-border px-3 py-2 text-sm" onClick={reset}>Reset accounts</button></div></section>
    {error&&<div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{error}</div>}
    <section className="grid gap-4 lg:grid-cols-3">{keys.map(key=>{const a=desk[key];const p=a.position;const quote=p?quotes[p.symbol]?.ltp:undefined;const exitMark=p?(quotes[p.symbol]?.bid??quote):undefined;const unreal=p&&exitMark!=null?(exitMark-p.entryPremium)*p.lotSize*p.lots-charges:0;const equity=a.cash+(p&&exitMark!=null?exitMark*p.lotSize*p.lots-charges:0);const realized=a.trades.reduce((s,t)=>s+t.pnl,0);const winners=a.trades.filter(t=>t.pnl>0).length;const grossWin=a.trades.reduce((s,t)=>s+Math.max(0,t.pnl),0);const grossLoss=Math.abs(a.trades.reduce((s,t)=>s+Math.min(0,t.pnl),0));let run=50_000,peak=50_000,drawdown=0;for(const trade of [...a.trades].reverse()){run+=trade.pnl;peak=Math.max(peak,run);drawdown=Math.max(drawdown,peak-run)}const factor=grossLoss?grossWin/grossLoss:grossWin?Infinity:0;return <article key={key} className="rounded-xl border border-border bg-card p-5"><div className="flex items-start justify-between"><h3 className="font-semibold">{labels[key]}</h3><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{p?"IN POSITION":"FLAT"}</span></div><div className="mt-4 grid grid-cols-2 gap-3 text-sm"><Metric label="Paper equity" value={`₹${Math.round(equity).toLocaleString("en-IN")}`}/><Metric label="Realized P&L" value={`₹${Math.round(realized).toLocaleString("en-IN")}`}/><Metric label="Open P&L (net, bid mark)" value={`₹${Math.round(unreal).toLocaleString("en-IN")}`}/><Metric label="Index spot" value={spot[key]?spot[key].toFixed(2):"—"}/><Metric label="Closed trades / win rate" value={`${a.trades.length} / ${a.trades.length?(100*winners/a.trades.length).toFixed(1):"0.0"}%`}/><Metric label="Profit factor / expectancy" value={`${Number.isFinite(factor)?factor.toFixed(2):"∞"} / ₹${a.trades.length?(realized/a.trades.length).toFixed(0):"0"}`}/><Metric label="Max realized drawdown" value={`₹${Math.round(drawdown).toLocaleString("en-IN")}`}/><Metric label="Return on ₹50k" value={`${(100*realized/50_000).toFixed(2)}%`}/></div>{p&&<div className="mt-4 rounded-lg border border-border p-3 text-xs leading-5"><div className="font-semibold">{p.symbol} · {p.side} · {p.lots} lot{p.lots===1?"":"s"}</div><div>ATM {p.strike} · expiry {p.expiry} · option entry ₹{p.entryPremium.toFixed(2)} · exit mark ₹{Number(exitMark||0).toFixed(2)}</div><div>Underlying stop {p.stop.toFixed(2)} · target {Number.isFinite(p.target)?p.target.toFixed(2):"No fixed target; trailing stop / square-off"}</div></div>}<div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground"><CircleDollarSign className="size-4"/>Starting capital: ₹50,000 · available cash: ₹{Math.round(a.cash).toLocaleString("en-IN")}</div></article>})}</section>
    <section className="rounded-xl border border-border bg-card p-5"><div className="mb-3 flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-primary"/>Paper rules & hosting notes</div><div className="grid gap-2 text-sm text-muted-foreground md:grid-cols-2"><p>NIFTY: first 20 one-minute candles set the opening range; a close crossing its 0.618 level must agree with EMA20. Stop is fixed at 30 index points; target is the far opening-range endpoint. No breakeven move.</p><p>SENSEX: first five 1m candles form the 5m range; narrow range breakout / wide range reversal, structural stop and 3R target.</p><p>BANK NIFTY: extracted EMA200/WMA100 1m cross with weekday, ATR and ADX filters, 39-point stop, +20 breakeven, +29 lock/trail, 14:45 square-off. Entry size uses available ₹50,000 account cash.</p><p>Keep this page open while running. Each index stores its account locally in this browser; a Vercel Hobby cron cannot run every minute and this runner stops when the tab closes.</p></div><p className="mt-3 text-xs text-muted-foreground">Premium P&L uses actual polled option quotes, affordability-based whole-lot sizing and configurable round-trip costs. Strategy exits use the underlying index levels. Paper simulation only.</p></section>
    <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="border-b border-border p-4 font-semibold">Closed paper trades</div><div className="max-h-96 overflow-auto"><table className="w-full min-w-[750px] text-left text-xs"><thead className="sticky top-0 bg-muted"><tr>{["Index","Time (IST)","Option","Side","Lots","Entry ₹","Exit ₹","Net P&L","Reason"].map(x=><th key={x} className="px-3 py-3">{x}</th>)}</tr></thead><tbody>{keys.flatMap(key=>desk[key].trades.map((t,i)=><tr key={`${key}-${i}`} className="border-t border-border"><td className="px-3 py-2">{key.toUpperCase()}</td><td className="px-3 py-2">{new Date(t.time*1000).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</td><td className="px-3 py-2">{t.symbol}</td><td className="px-3 py-2">{t.side}</td><td className="px-3 py-2">{t.lots}</td><td className="px-3 py-2">{t.entry.toFixed(2)}</td><td className="px-3 py-2">{t.exit.toFixed(2)}</td><td className={`px-3 py-2 ${t.pnl>=0?"text-emerald-400":"text-red-400"}`}>₹{t.pnl.toFixed(2)}</td><td className="px-3 py-2">{t.reason}</td></tr>))}</tbody></table>{keys.every(k=>desk[k].trades.length===0)&&<p className="p-8 text-center text-sm text-muted-foreground">No paper trades yet.</p>}</div></section>
    {!connected&&<p className="text-center text-xs text-muted-foreground">Enter your FYERS App ID and fresh daily token here, not in chat. Credentials are held only in this tab until you refresh, close it, or disconnect.</p>}
  </div>
}

function Metric({label,value}:{label:string;value:string}){return <div className="rounded-lg bg-muted/40 p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 font-semibold">{value}</div></div>}
