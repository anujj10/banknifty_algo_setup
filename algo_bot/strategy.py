from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from .indicators import Candle, adx, atr, ema, wma

IST = ZoneInfo("Asia/Kolkata")


@dataclass(frozen=True)
class NoTradeWindow:
    start: str = "09:15"
    end: str = "09:45"


@dataclass
class StrategyConfig:
    enable_long: bool = True
    enable_short: bool = True
    ema_period: int = 200
    wma_period: int = 100
    initial_sl: float = 39.0
    breakeven_trigger: float = 20.0
    lock_trigger: float = 29.0
    lock_amount: float = 30.0
    trail_gap: float = 5.0
    slope_lookback: int = 10
    slope_threshold: float = 2.0
    square_off_intraday: bool = True
    square_off_time: str = "14:45"
    use_atr_filter: bool = True
    atr_period: int = 14
    atr_threshold: float = 20.0
    use_adx_filter: bool = True
    adx_period: int = 14
    adx_threshold: float = 21.0
    use_no_trade_window: bool = False
    no_trade_windows: list[NoTradeWindow] = field(default_factory=lambda: [NoTradeWindow()])
    trade_days: list[int] = field(default_factory=lambda: [1, 2, 5])


@dataclass
class OpenPosition:
    side: str
    entry_time: int
    entry_index_price: float
    stop_index_price: float
    best_index_price: float
    trading_symbol: str
    quantity: int
    stage: str = "initial"


@dataclass(frozen=True)
class Signal:
    action: str
    side: str
    reason: str
    index_price: float
    stop_index_price: float | None = None


def _minutes(value: str) -> int:
    hour, minute = value.split(":", 1)
    return int(hour) * 60 + int(minute)


def _ist_dt(epoch_seconds: int) -> datetime:
    return datetime.fromtimestamp(epoch_seconds, tz=timezone.utc).astimezone(IST)


def _weekday(epoch_seconds: int) -> int:
    return _ist_dt(epoch_seconds).isoweekday()


def _is_inside_window(epoch_seconds: int, windows: list[NoTradeWindow]) -> bool:
    now = _ist_dt(epoch_seconds)
    current = now.hour * 60 + now.minute
    for window in windows:
        start = _minutes(window.start)
        end = _minutes(window.end)
        if start <= end and start <= current < end:
            return True
        if start > end and (current >= start or current < end):
            return True
    return False


class EmaWmaStrategy:
    def __init__(self, config: StrategyConfig):
        self.config = config
        self.open_position: OpenPosition | None = None

    def warmup_bars_required(self) -> int:
        return max(
            self.config.ema_period,
            self.config.wma_period + self.config.slope_lookback,
            self.config.atr_period + 1 if self.config.use_atr_filter else 0,
            2 * self.config.adx_period + 1 if self.config.use_adx_filter else 0,
        )

    def on_closed_candle(self, candles: list[Candle]) -> Signal | None:
        if len(candles) < self.warmup_bars_required():
            return None

        candle = candles[-1]
        if self.open_position:
            exit_signal = self._manage_position(candle)
            if exit_signal:
                return exit_signal

        if self.open_position:
            return None
        return self._entry_signal(candles)

    def confirm_entry(self, signal: Signal, trading_symbol: str, quantity: int) -> None:
        stop = signal.stop_index_price
        if signal.action != "ENTER" or stop is None:
            raise ValueError("confirm_entry expects an ENTER signal with stop_index_price")
        self.open_position = OpenPosition(
            side=signal.side,
            entry_time=int(datetime.now(tz=timezone.utc).timestamp()),
            entry_index_price=signal.index_price,
            stop_index_price=stop,
            best_index_price=signal.index_price,
            trading_symbol=trading_symbol,
            quantity=quantity,
        )

    def confirm_exit(self) -> None:
        self.open_position = None

    def _manage_position(self, candle: Candle) -> Signal | None:
        pos = self.open_position
        if pos is None:
            return None

        stop_hit = candle.low <= pos.stop_index_price if pos.side == "LONG" else candle.high >= pos.stop_index_price
        if stop_hit:
            return Signal("EXIT", pos.side, "SL Hit", pos.stop_index_price, pos.stop_index_price)

        if pos.side == "LONG":
            pos.best_index_price = max(pos.best_index_price, candle.high)
            profit = pos.best_index_price - pos.entry_index_price
            if profit >= self.config.lock_trigger:
                pos.stage = "trailing"
                pos.stop_index_price = max(
                    pos.stop_index_price,
                    max(pos.entry_index_price + self.config.lock_amount, pos.best_index_price - self.config.trail_gap),
                )
            elif profit >= self.config.breakeven_trigger:
                pos.stage = "breakeven"
                pos.stop_index_price = max(pos.stop_index_price, pos.entry_index_price)
        else:
            pos.best_index_price = min(pos.best_index_price, candle.low)
            profit = pos.entry_index_price - pos.best_index_price
            if profit >= self.config.lock_trigger:
                pos.stage = "trailing"
                pos.stop_index_price = min(
                    pos.stop_index_price,
                    min(pos.entry_index_price - self.config.lock_amount, pos.best_index_price + self.config.trail_gap),
                )
            elif profit >= self.config.breakeven_trigger:
                pos.stage = "breakeven"
                pos.stop_index_price = min(pos.stop_index_price, pos.entry_index_price)

        if self.config.square_off_intraday and _minutes(self.config.square_off_time) <= (
            _ist_dt(candle.time).hour * 60 + _ist_dt(candle.time).minute
        ):
            return Signal("EXIT", pos.side, "Square Off", candle.close, pos.stop_index_price)
        return None

    def _entry_signal(self, candles: list[Candle]) -> Signal | None:
        c = candles[-1]
        cfg = self.config
        if cfg.trade_days and _weekday(c.time) not in cfg.trade_days:
            return None
        if cfg.use_no_trade_window and _is_inside_window(c.time, cfg.no_trade_windows):
            return None
        if cfg.square_off_intraday and _minutes(cfg.square_off_time) <= (_ist_dt(c.time).hour * 60 + _ist_dt(c.time).minute):
            return None

        closes = [bar.close for bar in candles]
        ema_arr = ema(closes, cfg.ema_period)
        wma_arr = wma(closes, cfg.wma_period)
        atr_arr = atr(candles, cfg.atr_period) if cfg.use_atr_filter else None
        adx_arr = adx(candles, cfg.adx_period) if cfg.use_adx_filter else None

        ema_value = ema_arr[-1]
        wma_value = wma_arr[-1]
        prev_wma = wma_arr[-1 - cfg.slope_lookback] if len(wma_arr) > cfg.slope_lookback else None
        prev_close = closes[-2]
        prev_wma_bar = wma_arr[-2]
        if ema_value is None or wma_value is None or prev_wma is None or prev_wma_bar is None:
            return None

        atr_ok = not cfg.use_atr_filter or (atr_arr is not None and atr_arr[-1] is not None and atr_arr[-1] >= cfg.atr_threshold)
        adx_ok = not cfg.use_adx_filter or (adx_arr is not None and adx_arr[-1] is not None and adx_arr[-1] >= cfg.adx_threshold)
        if not atr_ok or not adx_ok:
            return None

        slope = wma_value - prev_wma
        long_entry = (
            cfg.enable_long
            and c.close > ema_value
            and prev_close <= prev_wma_bar
            and c.close > wma_value
            and slope >= cfg.slope_threshold
        )
        short_entry = (
            cfg.enable_short
            and c.close < ema_value
            and prev_close >= prev_wma_bar
            and c.close < wma_value
            and slope <= -cfg.slope_threshold
        )
        if long_entry:
            return Signal("ENTER", "LONG", "CALL signal", c.close, c.close - cfg.initial_sl)
        if short_entry:
            return Signal("ENTER", "SHORT", "PUT signal", c.close, c.close + cfg.initial_sl)
        return None
