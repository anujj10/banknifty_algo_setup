from __future__ import annotations

import argparse
import csv
import getpass
import json
import os
import time
from dataclasses import fields
from pathlib import Path
from typing import Any

from .indicators import Candle
from .kotak_neo import KotakCredentials, KotakNeoBroker
from .option_selector import OptionSelectionConfig, OptionSelector
from .strategy import EmaWmaStrategy, NoTradeWindow, StrategyConfig


class CandleBuilder:
    def __init__(self, timeframe_seconds: int):
        self.timeframe_seconds = timeframe_seconds
        self.current: Candle | None = None
        self.closed: list[Candle] = []

    def seed(self, candles: list[Candle]) -> None:
        self.closed = sorted(candles, key=lambda c: c.time)

    def on_tick(self, epoch_seconds: int, ltp: float, volume: float = 0.0) -> Candle | None:
        bucket = epoch_seconds - (epoch_seconds % self.timeframe_seconds)
        if self.current is None:
            self.current = Candle(bucket, ltp, ltp, ltp, ltp, volume)
            return None
        if bucket == self.current.time:
            self.current = Candle(
                self.current.time,
                self.current.open,
                max(self.current.high, ltp),
                min(self.current.low, ltp),
                ltp,
                self.current.volume + volume,
            )
            return None
        closed = self.current
        self.closed.append(closed)
        self.current = Candle(bucket, ltp, ltp, ltp, ltp, volume)
        return closed


class BotState:
    def __init__(self, path: Path, capital: float, target_delta: float):
        self.path = path
        self.capital = capital
        self.target_delta = target_delta
        self.open_position: dict[str, Any] | None = None
        self.trades: list[dict[str, Any]] = []
        self.logs: list[str] = []
        self.account: dict[str, Any] = {
            "balance": None,
            "positions": [],
            "orders": [],
            "trades": [],
            "holdings": [],
            "error": None,
            "updated_at": None,
        }
        self.running = True
        self.dry_run = True
        self.lots = 0
        self.lot_size = 0
        self.quantity = 0
        self.risk: dict[str, Any] = {}
        self.save()

    def log(self, message: str) -> None:
        print(message)
        self.logs = (self.logs + [f"{time.strftime('%H:%M:%S')} {message}"])[-200:]
        self.save()

    def set_runtime(self, *, dry_run: bool, lots: int, lot_size: int, quantity: int) -> None:
        self.dry_run = dry_run
        self.lots = lots
        self.lot_size = lot_size
        self.quantity = quantity
        self.save()

    def set_open(self, position: dict[str, Any]) -> None:
        self.open_position = position
        self.save()

    def set_risk(self, risk: dict[str, Any]) -> None:
        self.risk = risk
        self.save()

    def close_trade(self, *, exit_index_price: float, reason: str) -> None:
        if not self.open_position:
            return
        entry = self.open_position
        side = str(entry["side"])
        entry_index_price = float(entry["entry_index_price"])
        points = exit_index_price - entry_index_price if side == "LONG" else entry_index_price - exit_index_price
        pnl_currency = points * self.target_delta * int(entry["quantity"])
        self.trades.append({
            **entry,
            "exit_time": int(time.time()),
            "exit_index_price": exit_index_price,
            "exit_reason": reason,
            "points": points,
            "pnl_currency_estimate": pnl_currency,
        })
        self.open_position = None
        self.save()

    def set_account(self, snapshot: dict[str, Any]) -> None:
        self.account = {
            "balance": snapshot.get("balance"),
            "positions": snapshot.get("positions") or [],
            "orders": snapshot.get("orders") or [],
            "trades": snapshot.get("trades") or [],
            "holdings": snapshot.get("holdings") or [],
            "error": snapshot.get("error"),
            "updated_at": int(time.time()),
        }
        self.save()

    def stop(self) -> None:
        self.running = False
        self.save()

    def save(self) -> None:
        net_points = sum(float(t["points"]) for t in self.trades)
        net_currency = sum(float(t["pnl_currency_estimate"]) for t in self.trades)
        wins = sum(1 for t in self.trades if float(t["points"]) >= 0)
        payload = {
            "running": self.running,
            "dry_run": self.dry_run,
            "lots": self.lots,
            "lot_size": self.lot_size,
            "quantity": self.quantity,
            "risk": self.risk,
            "capital": self.capital,
            "target_delta": self.target_delta,
            "open_position": self.open_position,
            "trades": self.trades[-100:],
            "stats": {
                "total_trades": len(self.trades),
                "wins": wins,
                "losses": len(self.trades) - wins,
                "win_rate": (wins / len(self.trades) * 100) if self.trades else 0,
                "net_points": net_points,
                "net_pnl_currency_estimate": net_currency,
                "roi_estimate": (net_currency / self.capital * 100) if self.capital else 0,
            },
            "account": self.account,
            "logs": self.logs,
            "updated_at": int(time.time()),
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def _load_seed_candles(path: str | None) -> list[Candle]:
    if not path:
        return []
    candles: list[Candle] = []
    with Path(path).open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            candles.append(
                Candle(
                    time=int(row["time"]),
                    open=float(row["open"]),
                    high=float(row["high"]),
                    low=float(row["low"]),
                    close=float(row["close"]),
                    volume=float(row.get("volume") or 0),
                )
            )
    return candles


def _strategy_config(raw: dict[str, Any]) -> StrategyConfig:
    allowed = {f.name for f in fields(StrategyConfig)}
    data = {k: v for k, v in raw.items() if k in allowed}
    data["no_trade_windows"] = [NoTradeWindow(**w) for w in data.get("no_trade_windows", [])]
    return StrategyConfig(**data)


def _option_selection_config(raw: dict[str, Any]) -> OptionSelectionConfig:
    return OptionSelectionConfig(
        enabled=bool(raw.get("enabled", True)),
        underlying=str(raw.get("underlying", "BANKNIFTY")),
        exchange_segment=str(raw.get("exchange_segment", "nse_fo")),
        target_delta=float(raw.get("target_delta", 0.50)),
        strike_step=int(raw.get("strike_step", 100)),
        scrip_master_csv=str(raw.get("scrip_master_csv", "")),
        allow_atm_fallback=bool(raw.get("allow_atm_fallback", True)),
    )


def _credentials(raw: dict[str, Any], prompt: bool) -> KotakCredentials:
    def value(key: str, env_key: str, label: str, secret: bool = False) -> str:
        existing = os.getenv(env_key) or raw.get(key)
        if existing and not prompt:
            return str(existing)
        suffix = f" [{existing}]" if existing and not secret else ""
        question = f"{label}{suffix}: "
        entered = getpass.getpass(question) if secret else input(question).strip()
        return entered or str(existing or "")

    return KotakCredentials(
        consumer_key=value("consumer_key", "KOTAK_CONSUMER_KEY", "Kotak consumer key", True),
        mobile_number=value("mobile_number", "KOTAK_MOBILE_NUMBER", "Registered mobile number"),
        ucc=value("ucc", "KOTAK_UCC", "UCC / client code"),
        mpin=value("mpin", "KOTAK_MPIN", "MPIN", True),
        totp=value("totp", "KOTAK_TOTP", "Current TOTP", True),
        environment=str(raw.get("environment") or os.getenv("KOTAK_ENVIRONMENT") or "prod"),
    )


def _extract_tick(message: Any) -> tuple[int, float, float] | None:
    if isinstance(message, list):
        for item in message:
            tick = _extract_tick(item)
            if tick:
                return tick
        return None
    if not isinstance(message, dict):
        return None

    ltp = message.get("ltp") or message.get("last_traded_price") or message.get("last_price") or message.get("close")
    if ltp is None and isinstance(message.get("data"), dict):
        return _extract_tick(message["data"])
    if ltp is None:
        return None
    epoch = message.get("time") or message.get("timestamp") or message.get("exchange_time") or int(time.time())
    volume = message.get("volume") or message.get("last_traded_quantity") or 0
    return int(float(epoch)), float(ltp), float(volume)


def run(config_path: Path) -> None:
    raw = _read_json(config_path)
    dry_run = bool(raw.get("dry_run", True))
    strategy = EmaWmaStrategy(_strategy_config(raw.get("strategy", {})))

    exchange_segment = str(raw["exchange_segment"])
    product = str(raw.get("product", "MIS"))
    lot_size = int(raw.get("lot_size", 30))
    lots = int(raw.get("lots", 1))
    quantity = lots * lot_size
    prompt_credentials = bool(raw.get("prompt_credentials", True))
    index_subscription = raw["index_subscription"]
    is_index_subscription = bool(raw.get("index_subscription_is_index", True))
    timeframe_seconds = int(raw.get("timeframe_seconds", 60))
    option_selection_config = _option_selection_config(raw.get("option_selection", {}))
    state_path = Path(str(raw.get("state_path", "algo_bot/state.json")))
    capital = float(raw.get("capital", 200000))
    state = BotState(state_path, capital, option_selection_config.target_delta)
    state.set_runtime(dry_run=dry_run, lots=lots, lot_size=lot_size, quantity=quantity)

    builder = CandleBuilder(timeframe_seconds)
    builder.seed(_load_seed_candles(raw.get("seed_candles_csv")))
    broker = KotakNeoBroker(_credentials(raw.get("kotak", {}), prompt_credentials), dry_run=dry_run)
    broker.login()
    option_selector = OptionSelector(broker, option_selection_config) if option_selection_config.enabled else None
    last_account_refresh = 0.0

    def refresh_account_snapshot(force: bool = False) -> None:
        nonlocal last_account_refresh
        now = time.time()
        if not force and now - last_account_refresh < 15:
            return
        last_account_refresh = now
        try:
            state.set_account(broker.account_snapshot())
        except Exception as exc:
            state.set_account({"error": str(exc)})

    refresh_account_snapshot(force=True)

    state.log(
        f"Bot started | dry_run={dry_run} | lots={lots} | lot_size={lot_size} | qty={quantity} | "
        f"warmup={strategy.warmup_bars_required()} closed candles | target_delta={option_selection_config.target_delta:.2f}"
    )

    def handle_closed_candle() -> None:
        signal = strategy.on_closed_candle(builder.closed)
        if signal is None:
            if strategy.open_position and state.open_position:
                state.open_position["stop_index_price"] = strategy.open_position.stop_index_price
                state.open_position["best_index_price"] = strategy.open_position.best_index_price
                state.open_position["stage"] = strategy.open_position.stage
                state.save()
            return

        if signal.action == "ENTER":
            if option_selector is None:
                raise RuntimeError("option_selection.enabled must be true for dynamic 0.50-delta option trading.")
            contract = option_selector.select(signal.side, signal.index_price)
            symbol = contract.trading_symbol
            delta_text = f"{contract.delta:.3f}" if contract.delta is not None else "ATM fallback"
            state.log(
                f"[SIGNAL] BUY {signal.side} {symbol} qty={quantity} index={signal.index_price:.2f} "
                f"expiry={contract.expiry} strike={contract.strike:g} delta={delta_text}"
            )
            broker.place_market_order(
                exchange_segment=exchange_segment,
                product=product,
                trading_symbol=symbol,
                transaction_type="B",
                quantity=quantity,
                tag=f"EMA_WMA_{signal.side}",
            )
            refresh_account_snapshot(force=True)
            strategy.confirm_entry(signal, symbol, quantity)
            state.set_open({
                "side": signal.side,
                "entry_time": int(time.time()),
                "trading_symbol": symbol,
                "quantity": quantity,
                "entry_index_price": signal.index_price,
                "stop_index_price": signal.stop_index_price,
                "expiry": str(contract.expiry),
                "strike": contract.strike,
                "option_type": contract.option_type,
                "delta": contract.delta,
            })
            return

        pos = strategy.open_position
        if signal.action == "EXIT" and pos is not None:
            state.log(f"[SIGNAL] EXIT {pos.trading_symbol} qty={pos.quantity} reason={signal.reason}")
            broker.close_long_option(
                exchange_segment=exchange_segment,
                product=product,
                trading_symbol=pos.trading_symbol,
                quantity=pos.quantity,
                tag=f"EMA_WMA_EXIT_{signal.side}",
            )
            state.close_trade(exit_index_price=signal.index_price, reason=signal.reason)
            refresh_account_snapshot(force=True)
            strategy.confirm_exit()

    def on_message(message: Any) -> None:
        refresh_account_snapshot()
        tick = _extract_tick(message)
        if tick is None:
            return
        closed = builder.on_tick(*tick)
        if closed is not None:
            state.log(f"[CANDLE] {closed.time} O={closed.open:.2f} H={closed.high:.2f} L={closed.low:.2f} C={closed.close:.2f}")
            handle_closed_candle()

    broker.subscribe([index_subscription], on_message, is_index=is_index_subscription)

    if dry_run:
        state.log("Dry-run mode is active. Feed a CSV into seed_candles_csv or switch dry_run off after verifying symbols.")
        state.stop()
        return

    try:
        while True:
            refresh_account_snapshot()
            time.sleep(1)
    finally:
        state.stop()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Kotak Neo EMA/WMA algo bot.")
    parser.add_argument("--config", default="algo_bot/config.example.json", help="Path to bot config JSON.")
    args = parser.parse_args()
    run(Path(args.config))


if __name__ == "__main__":
    main()
