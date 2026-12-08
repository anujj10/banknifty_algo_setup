"""Local, paper-only EMA/WMA forward tester using Fyers market-data APIs.

It never submits an order to Fyers.  A paper trade is opened and closed at the
live LTP of the selected ATM option, while all strategy decisions use the spot
index candles.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import time
import urllib.parse
import urllib.request
import urllib.error
from dataclasses import fields
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .bot import BotState, CandleBuilder
from .indicators import Candle
from .strategy import EmaWmaStrategy, NoTradeWindow, StrategyConfig

IST = timezone(timedelta(hours=5, minutes=30))
QUOTE_URL = "https://api-t1.fyers.in/data/quotes"
HISTORY_URL = "https://api-t1.fyers.in/data/history"
MASTER_URL = "https://public.fyers.in/sym_details/NSE_FO.csv"


def request_json(url: str, app_id: str, access_token: str) -> dict[str, Any]:
    # FYERS rejects urllib's default user-agent with a bare 403 before it
    # evaluates the authorization header. The official SDK uses requests and
    # is unaffected; this runner also makes a couple of raw market-data calls.
    req = urllib.request.Request(url, headers={
        "Authorization": f"{app_id}:{access_token}",
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) FyersAlgoBot/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            value = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Fyers request failed ({exc.code}): {body or exc.reason}") from exc
    except Exception as exc:
        raise RuntimeError(f"Fyers request failed: {exc}") from exc
    if value.get("s") != "ok":
        raise RuntimeError(f"Fyers request failed: {value.get('message') or value}")
    return value


def quote(symbol: str, app_id: str, access_token: str) -> float:
    url = f"{QUOTE_URL}?{urllib.parse.urlencode({'symbols': symbol})}"
    data = request_json(url, app_id, access_token)
    rows = data.get("d") or []
    if not rows:
        raise RuntimeError(f"Fyers returned no quote for {symbol}.")
    values = rows[0].get("v") or rows[0]
    for key in ("lp", "ltp", "last_price"):
        if values.get(key) not in (None, ""):
            return float(values[key])
    raise RuntimeError(f"Fyers quote has no LTP for {symbol}.")


def history(symbol: str, app_id: str, access_token: str, minutes: int) -> list[Candle]:
    now = datetime.now(tz=IST)
    # Calendar days are intentional: holidays/weekends are harmless and this
    # comfortably supplies 200 one-minute bars after an overnight restart.
    start = now - timedelta(days=max(4, math.ceil(minutes / 300)))
    params = {"symbol": symbol, "resolution": "1", "date_format": "1", "range_from": start.strftime("%Y-%m-%d"), "range_to": now.strftime("%Y-%m-%d"), "cont_flag": "1"}
    data = request_json(f"{HISTORY_URL}?{urllib.parse.urlencode(params)}", app_id, access_token)
    return [Candle(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5] if len(r) > 5 else 0)) for r in data.get("candles") or []]


def _value(row: dict[str, str], *names: str) -> str:
    lowered = {k.lower(): v for k, v in row.items()}
    for name in names:
        value = lowered.get(name.lower(), "")
        if value:
            return value.strip()
    return ""


def _parse_expiry(value: str) -> date | None:
    value = value.strip().upper()
    for fmt in ("%Y-%m-%d", "%d-%b-%Y", "%d%b%Y", "%d/%m/%Y", "%Y%m%d"):
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            pass
    return None


def load_atm_option(master_path: str, master_url: str, spot: float, option_type: str, strike_step: int) -> tuple[str, float, str]:
    """Returns Fyers symbol, strike, expiry; supports Fyers CSVs with headers."""
    raw = Path(master_path).read_text(encoding="utf-8", errors="replace") if master_path else urllib.request.urlopen(master_url, timeout=30).read().decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    today = datetime.now(tz=IST).date()
    candidates: list[tuple[date, str, float]] = []
    for row in reader:
        symbol = _value(row, "symbol", "fyToken", "fyers_symbol", "trading_symbol", "description")
        text = " ".join(row.values()).upper()
        if "BANKNIFTY" not in text or not re.search(rf"(?:{option_type})\b", text):
            continue
        strike_text = _value(row, "strike_price", "strike", "strikeprice")
        match = re.search(r"(\d{4,6})(?:\.0+)?(?:CE|PE)\b", text)
        try:
            strike = float(strike_text or (match.group(1) if match else ""))
        except ValueError:
            continue
        expiry = _parse_expiry(_value(row, "expiry", "expiry_date", "expirydate"))
        if not symbol or not expiry or expiry < today:
            continue
        candidates.append((expiry, symbol if ":" in symbol else f"NSE:{symbol}", strike))
    if not candidates:
        raise RuntimeError("No Bank Nifty options were parsed. Download Fyers NSE_FO symbol master CSV and set instrumentMasterCsv.")
    nearest_expiry = min(c[0] for c in candidates)
    atm = round(spot / strike_step) * strike_step
    expiry_options = [item for item in candidates if item[0] == nearest_expiry]
    expiry, symbol, strike = min(expiry_options, key=lambda item: abs(item[2] - atm))
    return symbol, strike, expiry.isoformat()


def strategy_config(raw: dict[str, Any]) -> StrategyConfig:
    allowed = {f.name for f in fields(StrategyConfig)}
    value = {k: v for k, v in raw.items() if k in allowed}
    value["no_trade_windows"] = [NoTradeWindow(**window) for window in value.get("no_trade_windows", [])]
    return StrategyConfig(**value)


def run(path: Path) -> None:
    config = json.loads(path.read_text(encoding="utf-8"))
    app_id, access_token = str(config["app_id"]).strip(), str(config["access_token"]).strip()
    if not app_id or not access_token:
        raise RuntimeError("Fyers App ID and access token are required.")
    spot_symbol = str(config.get("spot_symbol", "NSE:NIFTYBANK-INDEX"))
    lots, lot_size = int(config.get("lots", 1)), int(config.get("lot_size", 30))
    quantity = lots * lot_size
    state = BotState(Path(config.get("state_path", "algo_bot/fyers-paper-state.json")), float(config.get("capital", 200000)), 0.0)
    state.set_runtime(dry_run=True, lots=lots, lot_size=lot_size, quantity=quantity)
    state.log(f"Fyers paper bot started | spot={spot_symbol} | qty={quantity} | paper-only")
    strategy = EmaWmaStrategy(strategy_config(config.get("strategy", {})))
    builder = CandleBuilder(int(config.get("timeframe_seconds", 60)))
    builder.seed(history(spot_symbol, app_id, access_token, strategy.warmup_bars_required() + 30))
    option_cfg = config.get("option_selection", {})
    poll_seconds = max(1.0, float(config.get("poll_seconds", 2)))

    def close_trade(signal: Any) -> None:
        open_position = state.open_position
        if not open_position:
            return
        premium = quote(str(open_position["trading_symbol"]), app_id, access_token)
        entry = float(open_position["entry_option_price"])
        pnl = (premium - entry) * int(open_position["quantity"])
        points = premium - entry
        state.trades.append({**open_position, "exit_time": int(time.time()), "exit_index_price": signal.index_price, "exit_option_price": premium, "exit_reason": signal.reason, "points": points, "pnl_currency_estimate": pnl})
        state.open_position = None
        state.save()
        state.log(f"[PAPER EXIT] {open_position['trading_symbol']} premium={premium:.2f} P&L=INR {pnl:.2f} reason={signal.reason}")
        strategy.confirm_exit()

    def process_candle() -> None:
        signal = strategy.on_closed_candle(builder.closed)
        if not signal:
            if strategy.open_position and state.open_position:
                state.open_position.update(stop_index_price=strategy.open_position.stop_index_price, best_index_price=strategy.open_position.best_index_price, stage=strategy.open_position.stage)
                state.save()
            return
        if signal.action == "EXIT":
            close_trade(signal)
            return
        option_type = "CE" if signal.side == "LONG" else "PE"
        symbol, strike, expiry = load_atm_option(str(option_cfg.get("instrument_master_csv", "")), str(option_cfg.get("instrument_master_url", MASTER_URL)), signal.index_price, option_type, int(option_cfg.get("strike_step", 100)))
        premium = quote(symbol, app_id, access_token)
        strategy.confirm_entry(signal, symbol, quantity)
        state.set_open({"side": signal.side, "entry_time": int(time.time()), "trading_symbol": symbol, "quantity": quantity, "entry_index_price": signal.index_price, "entry_option_price": premium, "stop_index_price": signal.stop_index_price, "expiry": expiry, "strike": strike, "option_type": option_type})
        state.log(f"[PAPER ENTRY] {signal.side} {symbol} strike={strike:g} premium={premium:.2f} qty={quantity}")

    try:
        while True:
            ltp = quote(spot_symbol, app_id, access_token)
            closed = builder.on_tick(int(time.time()), ltp)
            if closed:
                state.log(f"[SPOT CANDLE] C={closed.close:.2f}")
                process_candle()
            time.sleep(poll_seconds)
    finally:
        state.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run the local Fyers paper EMA/WMA bot.")
    parser.add_argument("--config", default="algo_bot/fyers-paper.example.json")
    run(Path(parser.parse_args().config))
