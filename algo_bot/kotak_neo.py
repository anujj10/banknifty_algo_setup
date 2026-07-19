from __future__ import annotations

import importlib
from dataclasses import dataclass
from typing import Any, Callable


@dataclass(frozen=True)
class KotakCredentials:
    consumer_key: str
    mobile_number: str
    ucc: str
    mpin: str
    totp: str
    environment: str = "prod"


class KotakNeoBroker:
    def __init__(self, credentials: KotakCredentials, dry_run: bool = True):
        self.credentials = credentials
        self.dry_run = dry_run
        self.client: Any | None = None

    def login(self) -> None:
        if self.dry_run:
            print("[DRY RUN] Kotak login skipped.")
            return

        module = importlib.import_module("neo_api_client")
        neo_api = getattr(module, "NeoAPI")
        self.client = neo_api(
            environment=self.credentials.environment,
            access_token=None,
            neo_fin_key=None,
            consumer_key=self.credentials.consumer_key,
        )
        login_response = self.client.totp_login(
            mobile_number=_normalize_mobile(self.credentials.mobile_number),
            ucc=self.credentials.ucc,
            totp=self.credentials.totp,
        )
        _raise_kotak_error(login_response, "totp_login")
        validate_response = self.client.totp_validate(mpin=self.credentials.mpin)
        _raise_kotak_error(validate_response, "totp_validate")

    def subscribe(
        self,
        instrument_tokens: list[dict[str, str]],
        on_message: Callable[[Any], None],
        *,
        is_index: bool = False,
    ) -> None:
        if self.dry_run:
            print(f"[DRY RUN] Market feed subscription skipped: {instrument_tokens}")
            return
        if self.client is None:
            raise RuntimeError("Call login() before subscribe().")
        self.client.on_message = on_message
        self.client.on_error = lambda message: print(f"[KOTAK ERROR] {message}")
        self.client.on_close = lambda message: print(f"[KOTAK CLOSED] {message}")
        self.client.on_open = lambda message: print(f"[KOTAK OPEN] {message}")
        self.client.subscribe(instrument_tokens=instrument_tokens, isIndex=is_index, isDepth=False)

    def scrip_master(self, exchange_segment: str) -> Any:
        if self.dry_run:
            raise RuntimeError("Dry-run mode cannot fetch Kotak scrip master. Set option_selection.scrip_master_csv.")
        if self.client is None:
            raise RuntimeError("Call login() before loading scrip master.")
        return self.client.scrip_master(exchange_segment=exchange_segment)

    def place_market_order(
        self,
        *,
        exchange_segment: str,
        product: str,
        trading_symbol: str,
        transaction_type: str,
        quantity: int,
        tag: str,
    ) -> Any:
        payload = {
            "exchange_segment": exchange_segment,
            "product": product,
            "price": "0",
            "order_type": "MKT",
            "quantity": str(quantity),
            "validity": "DAY",
            "trading_symbol": trading_symbol,
            "transaction_type": transaction_type,
            "amo": "NO",
            "disclosed_quantity": "0",
            "market_protection": "0",
            "pf": "N",
            "trigger_price": "0",
            "tag": tag,
        }
        if self.dry_run:
            print(f"[DRY RUN] place_order {payload}")
            return {"dry_run": True, "payload": payload}
        if self.client is None:
            raise RuntimeError("Call login() before placing orders.")
        return self.client.place_order(**payload)

    def close_long_option(self, *, exchange_segment: str, product: str, trading_symbol: str, quantity: int, tag: str) -> Any:
        return self.place_market_order(
            exchange_segment=exchange_segment,
            product=product,
            trading_symbol=trading_symbol,
            transaction_type="S",
            quantity=quantity,
            tag=tag,
        )

    def account_snapshot(self) -> dict[str, Any]:
        if self.dry_run:
            return {
                "balance": {"dry_run": True},
                "positions": [],
                "orders": [],
                "trades": [],
                "holdings": [],
            }
        if self.client is None:
            raise RuntimeError("Call login() before requesting account snapshot.")
        return {
            "balance": self._call_first(["limits", "margin", "funds", "fund_limits"]),
            "positions": self._call_first(["positions", "position_report"]),
            "orders": self._call_first(["order_report", "orders", "order_book"]),
            "trades": self._call_first(["trade_report", "trades", "trade_book"]),
            "holdings": self._call_first(["holdings", "portfolio_holdings"]),
        }

    def _call_first(self, names: list[str]) -> Any:
        errors: list[str] = []
        for name in names:
            method = getattr(self.client, name, None)
            if not callable(method):
                continue
            try:
                return method()
            except TypeError as err:
                errors.append(f"{name}: {err}")
            except Exception as err:
                errors.append(f"{name}: {err}")
        return {"unavailable": True, "tried": names, "errors": errors[-3:]}


def _normalize_mobile(value: str) -> str:
    mobile = value.strip().replace(" ", "").replace("-", "")
    if mobile.startswith("+"):
        return mobile
    if len(mobile) == 10 and mobile.isdigit():
        return f"+91{mobile}"
    if len(mobile) == 12 and mobile.startswith("91") and mobile.isdigit():
        return f"+{mobile}"
    return mobile


def _raise_kotak_error(response: Any, step: str) -> None:
    if not isinstance(response, dict):
        return
    error = response.get("error") or response.get("Error Message") or response.get("message")
    if error:
        raise RuntimeError(f"Kotak {step} failed: {error}")
