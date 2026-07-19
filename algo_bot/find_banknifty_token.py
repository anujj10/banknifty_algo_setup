from __future__ import annotations

import getpass
import os
from pathlib import Path
from typing import Any

from .kotak_neo import KotakCredentials, KotakNeoBroker
from .option_selector import _rows_from_scrip_master

ENV_PATH = Path("algo_bot/kotak.env")


def load_env_file(path: Path = ENV_PATH) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def value(env_key: str, label: str, *, secret: bool = False, default: str = "") -> str:
    existing = os.getenv(env_key)
    if existing:
        return existing
    prompt = f"{label}"
    if default:
        prompt += f" [{default}]"
    prompt += ": "
    entered = getpass.getpass(prompt) if secret else input(prompt).strip()
    return entered or default


def first(row: dict[str, Any], *keys: str) -> Any:
    lower = {str(k).lower(): v for k, v in row.items()}
    for key in keys:
        value = row.get(key)
        if value not in (None, ""):
            return value
        value = lower.get(key.lower())
        if value not in (None, ""):
            return value
    return None


def text_blob(row: dict[str, Any]) -> str:
    return " ".join(str(v).upper() for v in row.values() if v not in (None, ""))


def likely_banknifty(row: dict[str, Any]) -> bool:
    blob = text_blob(row)
    compact = blob.replace(" ", "").replace("_", "").replace("-", "")
    return (
        "NIFTYBANK" in compact
        or "BANKNIFTY" in compact
        or ("NIFTY" in blob and "BANK" in blob and "BEES" not in blob)
    )


def token_value(row: dict[str, Any]) -> Any:
    return first(row, "instrument_token", "instrumentToken", "pSymbol", "token", "scripToken", "pSymbolToken")


def symbol_value(row: dict[str, Any]) -> Any:
    return first(row, "trading_symbol", "tradingSymbol", "pSymbolName", "symbol", "sym", "exchTradingSymbol", "name")


def print_rows(rows: list[dict[str, Any]], limit: int = 20) -> None:
    for idx, row in enumerate(rows[:limit], start=1):
        token = token_value(row)
        symbol = symbol_value(row)
        segment = first(row, "exchange_segment", "exchangeSegment", "exchSeg", "segment")
        instrument_type = first(row, "instrumentType", "instrument_type", "pInstType", "pExchSeg")
        print(f"{idx}. token={token} | symbol={symbol} | segment={segment} | type={instrument_type}")


def error_value(rows: list[dict[str, Any]]) -> Any:
    if len(rows) != 1:
        return None
    return first(rows[0], "error", "message", "errorMessage", "error_description")


def search_banknifty(broker: KotakNeoBroker) -> list[dict[str, Any]]:
    if broker.client is None:
        return []

    matches: list[dict[str, Any]] = []
    for symbol in ("BANKNIFTY", "NIFTY BANK"):
        try:
            raw = broker.client.search_scrip(
                exchange_segment="nse_cm",
                symbol=symbol,
                expiry="",
                option_type="",
                strike_price="",
            )
        except Exception as exc:
            print(f"Search {symbol}: failed: {exc}")
            continue

        rows = _rows_from_scrip_master(raw)
        error = error_value(rows)
        if error:
            print(f"Search {symbol}: {error}")
            continue
        matches.extend(row for row in rows if likely_banknifty(row))
    return matches


def main() -> None:
    load_env_file()
    print("Kotak Neo Bank Nifty index token finder")
    print(f"Credentials are loaded from {ENV_PATH} when present, then prompts fill any missing values.\n")

    credentials = KotakCredentials(
        consumer_key=value("KOTAK_CONSUMER_KEY", "Kotak consumer key", secret=True),
        mobile_number=value("KOTAK_MOBILE_NUMBER", "Registered mobile number"),
        ucc=value("KOTAK_UCC", "UCC / client code"),
        mpin=value("KOTAK_MPIN", "MPIN", secret=True),
        totp=value("KOTAK_TOTP", "Current TOTP", secret=True),
        environment=value("KOTAK_ENVIRONMENT", "Environment", default="prod"),
    )

    broker = KotakNeoBroker(credentials, dry_run=False)
    broker.login()

    # The current Kotak v2 SDK documents nse_cm as the supported NSE cash segment.
    segments = ["nse_cm"]
    all_candidates: list[tuple[str, dict[str, Any]]] = []
    samples: list[tuple[str, list[dict[str, Any]]]] = []

    for segment in segments:
        try:
            raw = broker.scrip_master(segment)
        except Exception as exc:
            print(f"Segment {segment or '<blank>'}: failed: {exc}")
            continue

        rows = _rows_from_scrip_master(raw)
        error = error_value(rows)
        if error:
            print(f"Segment {segment}: {error}")
            continue
        print(f"Segment {segment}: {len(rows)} row(s)")
        if rows:
            samples.append((segment or "<blank>", rows[:3]))
        for row in rows:
            if likely_banknifty(row):
                all_candidates.append((segment or "<blank>", row))

    if not all_candidates:
        for row in search_banknifty(broker):
            all_candidates.append(("nse_cm search", row))

    if not all_candidates:
        print("\nNo Bank Nifty rows found by text search.")
        if samples:
            print("\nSample rows returned by Kotak, to help identify the column format:\n")
            for segment, rows in samples:
                print(f"--- {segment} ---")
                print(f"Columns: {', '.join(rows[0].keys())}")
                print_rows(rows, limit=3)
        return

    print(f"\nFound {len(all_candidates)} possible Bank Nifty row(s):\n")
    for idx, (segment, row) in enumerate(all_candidates[:30], start=1):
        token = token_value(row)
        symbol = symbol_value(row)
        instrument_type = first(row, "instrumentType", "instrument_type", "pInstType", "pExchSeg")
        print(f"{idx}. token={token} | symbol={symbol} | master={segment} | type={instrument_type}")

    recommended = all_candidates[0][1]
    token = token_value(recommended)
    print("\nUse this in the UI if it is the NIFTY BANK index row:")
    print(token)


if __name__ == "__main__":
    main()
