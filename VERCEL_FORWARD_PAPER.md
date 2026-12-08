# FYERS forward paper mode on Vercel

## Connect FYERS market data

Open /paper and enter your FYERS App ID and daily access token. The page keeps them in tab memory and sends them only with the paper market-data requests. No Vercel FYERS variables or callback are required for this flow. Do not share the token in chat or source control.

## How forward paper mode runs

Open the deployed site, choose **Live Bank Nifty paper trading**, connect FYERS, and start the session. The open page requests the latest completed one-minute Bank Nifty candles and quotes for any open paper option. On a strategy signal it reads the option chain and chooses the closest strike to the underlying spot. It never calls a broker order endpoint.

The Bank Nifty paper account has a ₹50,000 starting balance. Lots are sized to fit the option premium in that account. The round-trip cost field defaults to ₹100 and can be changed in the dashboard. Paper trades and settings are stored in browser localStorage, not a cloud database; they are tied to that browser profile and are not shared between devices.

The page must stay open for the one-minute loop. Vercel Hobby scheduled functions do not provide a once-per-minute background schedule. For unattended operation after the browser closes, add a persistent database and a minute scheduler (such as a Vercel plan that supports minute cron), then move the runner state out of localStorage.

## Strategy notes

- BANK NIFTY uses the extracted one-minute EMA200/WMA100 cross, weekday filter, ATR/ADX thresholds, 39-point stop, 20-point breakeven, 29-point lock/trail, and 14:45 square-off.

Paper option P&L is marked from FYERS option quotes while stop/target triggers are based on the underlying index. This is forward simulation, not a historical option-premium replay.
