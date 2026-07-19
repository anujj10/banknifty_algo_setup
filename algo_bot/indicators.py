from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Candle:
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


def ema(values: list[float], period: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    if period <= 0 or len(values) < period:
        return out

    k = 2 / (period + 1)
    prev = sum(values[:period]) / period
    out[period - 1] = prev
    for i in range(period, len(values)):
        prev = values[i] * k + prev * (1 - k)
        out[i] = prev
    return out


def wma(values: list[float], period: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    if period <= 0 or len(values) < period:
        return out

    denom = period * (period + 1) / 2
    for i in range(period - 1, len(values)):
        total = 0.0
        for j in range(period):
            total += values[i - j] * (period - j)
        out[i] = total / denom
    return out


def _true_range(bars: list[Candle]) -> list[float]:
    out = [0.0] * len(bars)
    for i, bar in enumerate(bars):
        if i == 0:
            out[i] = bar.high - bar.low
            continue
        prev_close = bars[i - 1].close
        out[i] = max(
            bar.high - bar.low,
            abs(bar.high - prev_close),
            abs(bar.low - prev_close),
        )
    return out


def atr(bars: list[Candle], period: int) -> list[float | None]:
    out: list[float | None] = [None] * len(bars)
    if period <= 0 or len(bars) < period + 1:
        return out

    tr = _true_range(bars)
    prev = sum(tr[1 : period + 1]) / period
    out[period] = prev
    for i in range(period + 1, len(bars)):
        prev = (prev * (period - 1) + tr[i]) / period
        out[i] = prev
    return out


def adx(bars: list[Candle], period: int) -> list[float | None]:
    n = len(bars)
    out: list[float | None] = [None] * n
    if period <= 0 or n < 2 * period + 1:
        return out

    tr = _true_range(bars)
    plus_dm = [0.0] * n
    minus_dm = [0.0] * n
    for i in range(1, n):
        up_move = bars[i].high - bars[i - 1].high
        down_move = bars[i - 1].low - bars[i].low
        plus_dm[i] = up_move if up_move > down_move and up_move > 0 else 0.0
        minus_dm[i] = down_move if down_move > up_move and down_move > 0 else 0.0

    tr_s = sum(tr[1 : period + 1])
    plus_s = sum(plus_dm[1 : period + 1])
    minus_s = sum(minus_dm[1 : period + 1])
    dx = [0.0] * n

    def set_dx(i: int) -> None:
        plus_di = 0.0 if tr_s == 0 else (plus_s / tr_s) * 100
        minus_di = 0.0 if tr_s == 0 else (minus_s / tr_s) * 100
        denom = plus_di + minus_di
        dx[i] = 0.0 if denom == 0 else abs(plus_di - minus_di) / denom * 100

    set_dx(period)
    for i in range(period + 1, n):
        tr_s = tr_s - tr_s / period + tr[i]
        plus_s = plus_s - plus_s / period + plus_dm[i]
        minus_s = minus_s - minus_s / period + minus_dm[i]
        set_dx(i)

    first = 2 * period
    prev = sum(dx[period + 1 : first + 1]) / period
    out[first] = prev
    for i in range(first + 1, n):
        prev = (prev * (period - 1) + dx[i]) / period
        out[i] = prev
    return out
