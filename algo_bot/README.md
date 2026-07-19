# Kotak Neo EMA/WMA Algo Bot

This is a live-trading shell for the same EMA 200 / WMA 100 Bank Nifty logic used by the backtest app.

It is deliberately safe by default:

- `dry_run` is `true` in `config.example.json`.
- `lots` is `1`.
- `prompt_credentials` is `true`, so the bot asks for Kotak credentials at startup.
- The bot buys the nearest-expiry Bank Nifty CE/PE nearest to 0.50 delta. If Kotak scrip master has no delta field, it uses the ATM strike as the 0.50-delta proxy.
- It sells that option when the index-based stop or square-off rule triggers.

## Setup

Install Kotak Neo's current v2 Python SDK. If `py` works on your system, use:

```powershell
py -m pip install -r algo_bot\requirements.txt
```

If `py` is not recognized, use the bundled Python path that exists on this machine:

```powershell
& "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -m pip install -r algo_bot\requirements.txt
```

Your private config already exists at `algo_bot\config.local.json` with the screenshot settings.

Update:

- `index_subscription.instrument_token`: Bank Nifty index token from Kotak scrip master.
- `index_subscription_is_index`: keep `true` when subscribing to the Bank Nifty index token.
- `option_selection.scrip_master_csv`: optional local Kotak `nse_fo` scrip-master CSV path. Leave blank to fetch with `client.scrip_master(exchange_segment="nse_fo")` after login.
- `option_selection.target_delta`: keep `0.5`.
- `lots`: keep `1` for now, or change later.
- `lot_size`: keep `35` for Bank Nifty unless NSE changes the contract size.

The bot asks for credentials each time. You can prefill non-secret values in the config or environment variables, then press Enter to reuse them:

```powershell
$env:KOTAK_CONSUMER_KEY="..."
$env:KOTAK_MOBILE_NUMBER="+91..."
$env:KOTAK_UCC="..."
$env:KOTAK_MPIN="..."
$env:KOTAK_TOTP="123456"
```

## Run

First run in dry-run mode:

```powershell
.\algo_bot\run.ps1
```

After checking the symbols, tokens, quantities, and console output, set `"dry_run": false` in your private config and run the same command.

Kotak currently documents scrip master, search scrip, quotes, and websocket subscribe in the Python SDK. Their support page says Option Chain API is unavailable, so this bot does not call an option-chain endpoint. It selects a 0.50-delta contract from scrip master when a delta field is available; otherwise it chooses the nearest ATM CE/PE for the nearest expiry.

## Vercel Control Panel

For Vercel, do not run the trading bot on Vercel. Vercel hosts only the login page and sends the fresh TOTP to the droplet. The droplet keeps the Kotak session and places orders from the whitelisted IP.

On the droplet, store stable Kotak values in `algo_bot/kotak.env`:

```env
KOTAK_CONSUMER_KEY=...
KOTAK_MOBILE_NUMBER=...
KOTAK_UCC=...
KOTAK_MPIN=...
KOTAK_ENVIRONMENT=prod
BANKNIFTY_INDEX_TOKEN=...
```

Do not store `KOTAK_TOTP` for the daily control flow.

Then create `algo_bot/control.env`:

```env
PUBLIC_UI_HOST=0.0.0.0
BOT_CONTROL_TOKEN=use_a_long_random_token_here
```

On Vercel, set:

```env
CONTROL_USER=your_login_id
CONTROL_PASSWORD=your_login_password
CONTROL_SECRET=long_random_cookie_secret
DROPLET_CONTROL_URL=http://134.209.147.35:3000
DROPLET_CONTROL_TOKEN=same_token_as_BOT_CONTROL_TOKEN
```

After redeploying, Vercel shows a login page. Once logged in, enter the current Kotak TOTP and press Start. If `BANKNIFTY_INDEX_TOKEN` is not set on the droplet, paste the Bank Nifty index token in the remote panel before starting.

The active strategy settings are:

```text
CALL / LONG: enabled
PUT / SHORT: enabled
EMA: 200
WMA: 100
Initial SL: 39
Breakeven: 20
Lock trigger: 29
Locked profit: 30
Trail gap: 5
Slope lookback: 10
Slope threshold: 2
ATR: enabled, period 14, threshold 20
ADX: enabled, period 14, threshold 21
No-trade window: disabled
Trading days: Monday, Tuesday, Friday
Lots: 1
Target option delta: 0.50
```

## Important Notes

Kotak's SDK expects the order quantity as units, not lots. The bot calculates:

```text
quantity = lots * lot_size
```

With the current config this is:

```text
1 * 35 = 35
```

The strategy needs enough closed candles before it can trade. With the defaults it waits for at least 200 closed candles so EMA/WMA/ADX are warmed up. If you want it ready immediately after market open, provide a CSV path in `seed_candles_csv` with columns:

```text
time,open,high,low,close,volume
```

`time` must be epoch seconds.
