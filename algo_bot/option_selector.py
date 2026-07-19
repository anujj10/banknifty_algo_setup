from __future__ import annotations

import csv
import io
import json
import math
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class OptionSelectionConfig:
    enabled: bool = True
    underlying: str = "BANKNIFTY"
    exchange_segment: str = "nse_fo"
    target_delta: float = 0.50
    strike_step: int = 100
    scrip_master_csv: str = ""
    allow_atm_fallback: bool = True


@dataclass(frozen=True)
class OptionContract:
    trading_symbol: str
    instrument_token: str
    expiry: date
    strike: float
    option_type: str
    delta: float | None = None


class OptionSelector:
    def __init__(self, broker: Any, config: OptionSelectionConfig):
        self.broker = broker
        self.config = config
        self._contracts: list[OptionContract] | None = None

    def select(self, side: str, index_price: float) -> OptionContract:
        option_type = "CE" if side == "LONG" else "PE"
        contracts = [c for c in self._load_contracts() if c.option_type == option_type]
        if not contracts:
            raise RuntimeError(f"No {option_type} contracts found for {self.config.underlying}.")

        today = datetime.now(tz=timezone.utc).date()
        future_expiries = sorted({c.expiry for c in contracts if c.expiry >= today})
        expiry = future_expiries[0] if future_expiries else sorted({c.expiry for c in contracts})[0]
        expiry_contracts = [c for c in contracts if c.expiry == expiry]

        with_delta = [c for c in expiry_contracts if c.delta is not None]
        if with_delta:
            target = abs(self.config.target_delta)
            return min(with_delta, key=lambda c: (abs(abs(c.delta or 0) - target), abs(c.strike - index_price)))

        if not self.config.allow_atm_fallback:
            raise RuntimeError("Scrip master has no delta field and ATM fallback is disabled.")

        atm = round(index_price / self.config.strike_step) * self.config.strike_step
        return min(expiry_contracts, key=lambda c: (abs(c.strike - atm), abs(c.strike - index_price)))

    def _load_contracts(self) -> list[OptionContract]:
        if self._contracts is not None:
            return self._contracts

        raw = self._load_raw_scrip_master()
        rows = _rows_from_scrip_master(raw)
        contracts = [_contract_from_row(row, self.config.underlying) for row in rows]
        self._contracts = [contract for contract in contracts if contract is not None]
        if not self._contracts:
            raise RuntimeError(
                "No option contracts could be parsed from Kotak scrip master. "
                "Check option_selection.scrip_master_csv or Kotak scrip_master access."
            )
        return self._contracts

    def _load_raw_scrip_master(self) -> Any:
        if self.config.scrip_master_csv:
            path = Path(self.config.scrip_master_csv)
            return path.read_text(encoding="utf-8")
        return self.broker.scrip_master(self.config.exchange_segment)


def _rows_from_scrip_master(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, bytes):
        return _rows_from_scrip_master(raw.decode("utf-8"))
    if isinstance(raw, list):
        return [r for r in raw if isinstance(r, dict)]
    if isinstance(raw, dict):
        if "baseFolder" in raw and "filesPaths" in raw:
            return _rows_from_file_manifest(raw)
        for key in ("data", "result", "scrips", "records"):
            value = raw.get(key)
            if isinstance(value, list):
                return [r for r in value if isinstance(r, dict)]
            if isinstance(value, str):
                return _rows_from_scrip_master(value)
        return [raw]
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return []
        possible_path = Path(text)
        if possible_path.exists() and possible_path.is_file():
            return _rows_from_scrip_master(possible_path.read_text(encoding="utf-8"))
        if text.startswith("{") or text.startswith("["):
            return _rows_from_scrip_master(json.loads(text))
        reader = csv.DictReader(io.StringIO(text))
        return list(reader)
    return []


def _rows_from_file_manifest(raw: dict[str, Any]) -> list[dict[str, Any]]:
    base = str(raw.get("baseFolder") or "").strip()
    files = raw.get("filesPaths")
    if isinstance(files, str):
        files = [files]
    if not isinstance(files, list):
        return []

    rows: list[dict[str, Any]] = []
    for item in files:
        file_path = str(item).strip()
        if not file_path:
            continue
        location = file_path if file_path.startswith(("http://", "https://")) else f"{base.rstrip('/')}/{file_path.lstrip('/')}"
        try:
            with urllib.request.urlopen(location, timeout=30) as response:
                content = response.read().decode("utf-8", errors="replace")
            rows.extend(_rows_from_scrip_master(content))
        except Exception:
            continue
    return rows


def _contract_from_row(row: dict[str, Any], underlying: str) -> OptionContract | None:
    symbol = _first(row, "trading_symbol", "tradingSymbol", "pSymbolName", "symbol", "sym", "exchTradingSymbol")
    if not symbol:
        return None
    symbol_text = str(symbol).upper()
    underlying_text = underlying.upper().replace(" ", "")
    if underlying_text not in symbol_text.replace(" ", ""):
        return None

    option_type = _option_type(row, symbol_text)
    if option_type not in {"CE", "PE"}:
        return None

    strike = _float(_first(row, "strike_price", "strikePrice", "dStrikePrice", "strike", "stkPrc"))
    if strike is None or strike <= 0:
        strike = _strike_from_symbol(symbol_text)
    expiry = _expiry(_first(row, "expiry", "expiryDate", "expDt", "pExpiryDate", "lExpiryDate"))
    token = _first(row, "instrument_token", "instrumentToken", "pSymbol", "token", "scripToken", "pSymbolToken")
    if strike is None or expiry is None or not token:
        return None

    delta = _float(_first(row, "delta", "option_delta", "optionDelta", "greekDelta"))
    return OptionContract(
        trading_symbol=str(symbol),
        instrument_token=str(token),
        expiry=expiry,
        strike=strike,
        option_type=option_type,
        delta=delta if delta is not None and math.isfinite(delta) else None,
    )


def _first(row: dict[str, Any], *keys: str) -> Any:
    lower = {str(k).lower(): v for k, v in row.items()}
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
        value = lower.get(key.lower())
        if value not in (None, ""):
            return value
    return None


def _float(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        return float(str(value).replace(",", ""))
    except ValueError:
        return None


def _option_type(row: dict[str, Any], symbol: str) -> str | None:
    value = _first(row, "option_type", "optionType", "optType", "pOptionType", "instrumentType")
    if value:
        text = str(value).upper()
        if text in {"CE", "CALL"}:
            return "CE"
        if text in {"PE", "PUT"}:
            return "PE"
    if symbol.endswith("CE") or " CE" in symbol:
        return "CE"
    if symbol.endswith("PE") or " PE" in symbol:
        return "PE"
    return None


def _expiry(value: Any) -> date | None:
    if value in (None, ""):
        return None
    text = str(value).strip()
    if text.isdigit():
        number = int(text)
        if number > 10_000_000_000:
            return datetime.fromtimestamp(number / 1000, tz=timezone.utc).date()
        if number > 10_000_000:
            return datetime.fromtimestamp(number, tz=timezone.utc).date()
        if len(text) == 8:
            for fmt in ("%Y%m%d", "%d%m%Y"):
                try:
                    return datetime.strptime(text, fmt).date()
                except ValueError:
                    pass
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d%b%Y", "%d%b%y"):
        try:
            return datetime.strptime(text.upper(), fmt).date()
        except ValueError:
            pass
    return None


def _strike_from_symbol(symbol: str) -> float | None:
    digits = ""
    chunks: list[str] = []
    for char in symbol:
        if char.isdigit():
            digits += char
        elif digits:
            chunks.append(digits)
            digits = ""
    if digits:
        chunks.append(digits)
    candidates = [int(chunk) for chunk in chunks if 4 <= len(chunk) <= 6]
    return float(candidates[-1]) if candidates else None
