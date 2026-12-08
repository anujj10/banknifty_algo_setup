"""Interactive Fyers OAuth login that caches an access token locally.

Fyers credentials, PIN, and OTP are entered only on the official Fyers login
page.  This program never asks for or stores them.
"""
from __future__ import annotations

import argparse
import json
import secrets
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from typing import Any
from urllib.parse import parse_qs, urlparse


def login(config: dict[str, Any]) -> str:
    app_id = str(config.get("app_id", "")).strip()
    app_secret = str(config.get("app_secret", "")).strip()
    redirect_uri = str(config.get("redirect_uri", "")).strip()
    if not app_id or not app_secret or not redirect_uri or app_id.startswith("YOUR_"):
        raise RuntimeError("Set app_id, app_secret, and redirect_uri in fyers-live.local.json first.")
    callback = urlparse(redirect_uri)
    if callback.scheme != "http" or callback.hostname not in {"127.0.0.1", "localhost"} or not callback.port:
        raise RuntimeError("This helper supports a local callback such as http://127.0.0.1:8765/callback. Register this exact URL in your Fyers app.")
    try:
        from fyers_apiv3 import fyersModel
    except ImportError as exc:
        raise RuntimeError("Install dependencies first: py -m pip install -r algo_bot\\requirements.txt") from exc

    result: dict[str, str] = {}
    done = Event()
    expected_state = secrets.token_urlsafe(24)

    class Callback(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 - required by BaseHTTPRequestHandler
            query = parse_qs(urlparse(self.path).query)
            if query.get("state", [""])[0] != expected_state:
                self.send_response(400); self.end_headers(); self.wfile.write(b"Invalid login state. Return to the terminal and try again.")
                return
            code = query.get("auth_code", [""])[0]
            if not code:
                self.send_response(400); self.end_headers(); self.wfile.write(b"No Fyers authorization code was received.")
                return
            result["code"] = code
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
            self.wfile.write(b"<h2>Fyers login completed.</h2><p>You can close this tab and return to the bot terminal.</p>")
            done.set()

        def log_message(self, _format: str, *_args: object) -> None:
            return

    server = ThreadingHTTPServer((callback.hostname, callback.port), Callback)
    session = fyersModel.SessionModel(client_id=app_id, secret_key=app_secret, redirect_uri=redirect_uri, response_type="code", grant_type="authorization_code", state=expected_state)
    auth_url = session.generate_authcode()
    print("Opening the official Fyers login page. Complete login and approve access in the browser.")
    print(f"If it does not open, visit: {auth_url}")
    Thread(target=server.serve_forever, daemon=True).start()
    webbrowser.open(auth_url)
    try:
        if not done.wait(timeout=300):
            raise RuntimeError("Fyers login timed out after 5 minutes. Run the command again.")
    finally:
        server.shutdown(); server.server_close()
    session.set_token(result["code"])
    response = session.generate_token()
    token = str(response.get("access_token", "")) if isinstance(response, dict) else ""
    if not token:
        raise RuntimeError(f"Fyers did not return an access token: {response}")
    cache_path = Path(str(config.get("token_cache_path", "algo_bot/fyers-token.json")))
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps({"access_token": token}, indent=2), encoding="utf-8")
    print(f"Fyers token saved to {cache_path}. Start the bot now.")
    return token


def main() -> None:
    parser = argparse.ArgumentParser(description="Sign in to Fyers and cache an access token.")
    parser.add_argument("--config", default="algo_bot/fyers-live.local.json")
    args = parser.parse_args()
    config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    login(config)


if __name__ == "__main__":
    main()
