# FYERS forward paper mode on Vercel

## FYERS app configuration

Create or use a FYERS API app with market-data History, Quotes, and Option Chain access. Add the exact callback URL to the FYERS app, for example:

`https://YOUR-VERCEL-DOMAIN/api/fyers/callback`

Set these Vercel environment variables for the deployment:

| Variable | Value |
| --- | --- |
| `FYERS_APP_ID` | FYERS app ID (the client ID, including the suffix FYERS provides) |
| `FYERS_APP_SECRET` | FYERS app secret |
| `FYERS_REDIRECT_URI` | Exact HTTPS callback URL registered in the FYERS app |
| `FYERS_SESSION_ENCRYPTION_KEY` | A long random secret used to encrypt the HttpOnly session cookie |

Generate the encryption key locally with PowerShell:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
```

Redeploy after setting variables. FYERS access tokens expire at 06:30 IST, so log in again on a new trading day.

## How forward paper mode runs

Open the deployed site, choose **Live Paper Test**, log in to FYERS, and start the session. The open page requests the latest completed one-minute candles for NIFTY 50, SENSEX, and BANK NIFTY, then requests quotes for any open options. On a strategy signal it reads the option chain and chooses the closest strike to the underlying spot. It never calls a broker order endpoint.

Each index has an independent ₹50,000 starting balance. Lots are sized to fit the option premium in that account. The round-trip cost field defaults to ₹100 and can be changed in the dashboard. Paper trades and settings are stored in browser localStorage, not a cloud database; they are tied to that browser profile and are not shared between devices.

The page must stay open for the one-minute loop. Vercel Hobby scheduled functions do not provide a once-per-minute background schedule. For unattended operation after the browser closes, add a persistent database and a minute scheduler (such as a Vercel plan that supports minute cron), then move the runner state out of localStorage.

## Strategy notes

- NIFTY uses your setup: the first 20 one-minute candles define the opening range; a close cross of the range's low-to-high 0.618 level is filtered by EMA20; the stop is fixed at 30 index points, the target is the far opening-range endpoint, and breakeven is disabled.
- SENSEX uses the existing five one-minute bars as its five-minute range, 0.46% wide-range and 200-point gap reversal filters, a strong-body breakout and one-candle confirmation, structural stops (40-point minimum / 100-point maximum), a 3R target, and +1R breakeven/trailing.
- BANK NIFTY uses the extracted one-minute EMA200/WMA100 cross, weekday filter, ATR/ADX thresholds, 39-point stop, 20-point breakeven, 29-point lock/trail, and 14:45 square-off.

Paper option P&L is marked from FYERS option quotes while stop/target triggers are based on the underlying index. This is forward simulation, not a historical option-premium replay.
