"""Fyers v3 execution runner for the Bank Nifty EMA/WMA strategy.

Strategy decisions use closed spot-index candles.  This runner buys one ATM CE
for a CALL/LONG signal or one ATM PE for a PUT/SHORT signal, then sells that
same option only after a confirmed strategy exit.  It deliberately starts in
paper mode; live mode requires two separate configuration switches.
"""
from __future__ import annotations

import argparse
import json
import time
from dataclasses import fields
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .bot import BotState, CandleBuilder
from .fyers_paper_bot import MASTER_URL, history, load_atm_option, quote
from .fyers_login import login as fyers_login
from .strategy import EmaWmaStrategy, NoTradeWindow, Signal, StrategyConfig

IST = timezone(timedelta(hours=5, minutes=30))


def _strategy_config(raw: dict[str, Any]) -> StrategyConfig:
    allowed = {field.name for field in fields(StrategyConfig)}
    value = {key: raw[key] for key in raw if key in allowed}
    value["no_trade_windows"] = [NoTradeWindow(**item) for item in value.get("no_trade_windows", [])]
    return StrategyConfig(**value)


def _response_ok(response: Any, operation: str) -> dict[str, Any]:
    if not isinstance(response, dict) or response.get("s") != "ok":
        raise RuntimeError(f"Fyers {operation} failed: {response}")
    return response


def _access_token(config: dict[str, Any]) -> str:
    configured = str(config.get("access_token", "")).strip()
    if configured:
        return configured
    cache_path = Path(str(config.get("token_cache_path", "algo_bot/fyers-token.json")))
    if cache_path.exists():
        try:
            cached = str(json.loads(cache_path.read_text(encoding="utf-8")).get("access_token", "")).strip()
            if cached:
                return cached
        except json.JSONDecodeError:
            raise RuntimeError(f"Cannot read Fyers token cache: {cache_path}")
    return fyers_login(config)


class FyersBroker:
    def __init__(self, app_id: str, access_token: str, dry_run: bool):
        self.app_id, self.access_token, self.dry_run = app_id, access_token, dry_run
        try:
            from fyers_apiv3 import fyersModel
        except ImportError as exc:
            raise RuntimeError("Install dependencies first: py -m pip install -r algo_bot\\requirements.txt") from exc
        self.client = fyersModel.FyersModel(client_id=app_id, token=access_token, is_async=False, log_path="")

    def validate(self) -> None:
        _response_ok(self.client.get_profile(), "profile validation")

    def market_order(self, symbol: str, quantity: int, side: int, product_type: str, tag: str) -> dict[str, Any]:
        order = {
            "symbol": symbol, "qty": quantity, "type": 2, "side": side,
            "productType": product_type, "limitPrice": 0, "stopPrice": 0,
            "validity": "DAY", "disclosedQty": 0, "offlineOrder": False,
            "stopLoss": 0, "takeProfit": 0, "orderTag": tag[:20],
        }
        if self.dry_run:
            return {"s": "ok", "id": f"PAPER-{int(time.time())}", "data": order}
        return _response_ok(self.client.place_order(data=order), "order placement")

    def account(self) -> dict[str, Any]:
        def call(method: str) -> Any:
            try:
                return getattr(self.client, method)()
            except Exception as exc:
                return {"error": str(exc)}
        funds, positions, orders, trades, holdings = (call(name) for name in ("funds", "positions", "orderbook", "tradebook", "holdings"))
        return {"balance": funds, "positions": positions, "orders": orders, "trades": trades, "holdings": holdings}


class RiskGuard:
    def __init__(self, state: BotState, max_trades: int, max_loss: float):
        self.state, self.max_trades, self.max_loss = state, max_trades, max_loss

    def can_enter(self) -> tuple[bool, str]:
        today = datetime.now(tz=IST).date()
        todays = [trade for trade in self.state.trades if datetime.fromtimestamp(int(trade["entry_time"]), tz=IST).date() == today]
        if self.max_trades and len(todays) >= self.max_trades:
            return False, f"daily trade limit ({self.max_trades}) reached"
        realised = sum(float(trade.get("pnl_currency_estimate", 0)) for trade in todays)
        if self.max_loss > 0 and realised <= -self.max_loss:
            return False, f"daily loss limit (INR {self.max_loss:.0f}) reached"
        return True, ""


def run(config_path: Path) -> None:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    app_id = str(config.get("app_id", "")).strip()
    if not app_id or app_id.startswith("YOUR_"):
        raise RuntimeError("Set your activated Fyers App ID in fyers-live.local.json.")
    access_token = _access_token(config)
    dry_run = bool(config.get("dry_run", True))
    if not dry_run and not bool(config.get("live_trading_confirmed", False)):
        raise RuntimeError("Live trading is blocked: set live_trading_confirmed to true only after paper verification.")
    lots, lot_size = int(config.get("lots", 1)), int(config.get("lot_size", 30))
    if lots < 1 or lot_size < 1:
        raise ValueError("lots and lot_size must both be positive.")
    quantity = lots * lot_size
    state_path = Path(str(config.get("state_path", "algo_bot/fyers-live-state.json")))
    # Never overwrite evidence of an unclosed trade.  The operator must first
    # reconcile it in Fyers, then archive/delete the state file intentionally.
    if state_path.exists():
        try:
            previous = json.loads(state_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"Cannot read existing state file {state_path}; inspect it before restarting.") from exc
        if previous.get("open_position"):
            raise RuntimeError("State shows an open position. Reconcile it with Fyers before restarting; automatic duplicate entries are blocked.")
    state = BotState(state_path, float(config.get("capital", 0)), 0.0)
    state.set_runtime(dry_run=dry_run, lots=lots, lot_size=lot_size, quantity=quantity)
    state.set_risk({
        "max_trades_per_day": int(config.get("max_trades_per_day", 0)),
        "max_daily_loss_inr": float(config.get("max_daily_loss_inr", 0)),
        "max_open_positions": 1,
        "product_type": str(config.get("product_type", "INTRADAY")),
    })
    broker = FyersBroker(app_id, access_token, dry_run)
    try:
        broker.validate()
    except RuntimeError:
        # A cached token can expire between runs.  Explicitly supplied tokens
        # are never overwritten, but cached tokens may be refreshed via OAuth.
        if str(config.get("access_token", "")).strip():
            raise
        cache_path = Path(str(config.get("token_cache_path", "algo_bot/fyers-token.json")))
        cache_path.unlink(missing_ok=True)
        state.log("Cached Fyers token was rejected; opening the official Fyers login page.")
        access_token = fyers_login(config)
        broker = FyersBroker(app_id, access_token, dry_run)
        broker.validate()
    state.set_account(broker.account())
    strategy = EmaWmaStrategy(_strategy_config(config.get("strategy", {})))
    spot_symbol = str(config.get("spot_symbol", "NSE:NIFTYBANK-INDEX"))
    builder = CandleBuilder(int(config.get("timeframe_seconds", 60)))
    builder.seed(history(spot_symbol, app_id, access_token, strategy.warmup_bars_required() + 30))
    option_config = config.get("option_selection", {})
    risk = RiskGuard(state, int(config.get("max_trades_per_day", 0)), float(config.get("max_daily_loss_inr", 0)))
    product_type = str(config.get("product_type", "INTRADAY"))
    last_account_refresh = 0.0
    last_mark_refresh = 0.0
    state.log(f"Fyers bot started | mode={'PAPER' if dry_run else 'LIVE'} | spot={spot_symbol} | qty={quantity}")

    def refresh_snapshot(force: bool = False) -> None:
        nonlocal last_account_refresh
        if not force and time.time() - last_account_refresh < 15:
            return
        last_account_refresh = time.time()
        try:
            state.set_account(broker.account())
        except Exception as exc:
            state.set_account({"error": f"Fyers account refresh failed: {exc}"})

    def refresh_open_mark() -> None:
        nonlocal last_mark_refresh
        position = state.open_position
        if not position or time.time() - last_mark_refresh < 10:
            return
        last_mark_refresh = time.time()
        try:
            ltp = quote(str(position["trading_symbol"]), app_id, access_token)
            position["last_option_price"] = ltp
            position["unrealised_pnl_inr"] = (ltp - float(position["entry_option_price"])) * int(position["quantity"])
            position["marked_at"] = int(time.time())
            state.save()
        except Exception as exc:
            state.log(f"[WARN] Could not mark open option: {exc}")

    def enter(signal: Signal) -> None:
        allowed, reason = risk.can_enter()
        if not allowed:
            state.log(f"[BLOCKED] {signal.reason}: {reason}")
            return
        option_type = "CE" if signal.side == "LONG" else "PE"
        symbol, strike, expiry = load_atm_option(str(option_config.get("instrument_master_csv", "")), str(option_config.get("instrument_master_url", MASTER_URL)), signal.index_price, option_type, int(option_config.get("strike_step", 100)))
        premium = quote(symbol, app_id, access_token)
        result = broker.market_order(symbol, quantity, 1, product_type, f"BN_{option_type}_ENTRY")
        strategy.confirm_entry(signal, symbol, quantity)
        state.set_open({"side": signal.side, "entry_time": int(time.time()), "trading_symbol": symbol, "quantity": quantity, "entry_index_price": signal.index_price, "entry_option_price": premium, "stop_index_price": signal.stop_index_price, "expiry": expiry, "strike": strike, "option_type": option_type, "entry_order_id": result.get("id")})
        state.log(f"[{'PAPER' if dry_run else 'LIVE'} ENTRY] {option_type} {symbol} qty={quantity} premium={premium:.2f}")

    def exit_position(signal: Signal) -> None:
        position = state.open_position
        if not position or not strategy.open_position:
            return
        premium = quote(str(position["trading_symbol"]), app_id, access_token)
        result = broker.market_order(str(position["trading_symbol"]), int(position["quantity"]), -1, product_type, "BN_OPTION_EXIT")
        entry = float(position["entry_option_price"])
        state.trades.append({**position, "exit_time": int(time.time()), "exit_index_price": signal.index_price, "exit_option_price": premium, "exit_order_id": result.get("id"), "exit_reason": signal.reason, "points": premium - entry, "pnl_currency_estimate": (premium - entry) * int(position["quantity"])})
        state.open_position = None
        state.save()
        strategy.confirm_exit()
        state.log(f"[{'PAPER' if dry_run else 'LIVE'} EXIT] {position['trading_symbol']} reason={signal.reason}")

    try:
        while True:
            closed = builder.on_tick(int(time.time()), quote(spot_symbol, app_id, access_token))
            if closed:
                signal = strategy.on_closed_candle(builder.closed)
                if signal and signal.action == "ENTER":
                    enter(signal)
                elif signal and signal.action == "EXIT":
                    exit_position(signal)
                elif strategy.open_position and state.open_position:
                    state.open_position.update(stop_index_price=strategy.open_position.stop_index_price, best_index_price=strategy.open_position.best_index_price, stage=strategy.open_position.stage)
                    state.save()
            refresh_open_mark()
            refresh_snapshot()
            time.sleep(max(1.0, float(config.get("poll_seconds", 2))))
    finally:
        state.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run the Fyers Bank Nifty option execution bot.")
    parser.add_argument("--config", default="algo_bot/fyers-live.local.json")
    run(Path(parser.parse_args().config))
