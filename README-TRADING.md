# XRP Trading Desk Integration

## Temporary Admin Login
Email: Cortlandblackstone@gmail.com
Password: `<set-in-admin-profile>`

**Change this password immediately after first login.** The previous temporary password is no longer documented here.

POST /admin/auth/login
{ "email": "Cortlandblackstone@gmail.com", "password": "<admin-password>" }

Returns a temporary token. Use `Authorization: Bearer temp-admin-token` on trading endpoints.

## Endpoints (protected by AdminGuard)
- GET  /v1/trading/status
- POST /v1/trading/mode     { autoTrade: boolean }
- POST /v1/trading/risk     { risk: "high" | "low" }
- POST /v1/trading/manual   { side: "buy" | "sell", token?, amount? }
- POST /v1/trading/submit   { tx: unsigned xrpl.js JSON }
- GET  /api/v1/trading/desk  shadow decisions and parity vs the live bot (admin)

## Desk cron (shadow by default)
`/api/cron/desk` runs every 5 minutes (`*/5 * * * *`) and ports the Level 5 Aggressive scan, exit, guard, and panel-decision logic.

- `DESK_MODE=shadow|live` (default `shadow`). Unset or unrecognized values stay `shadow` and never fall back to live. Shadow never submits XRPL transactions. Live `TrustSet` / `OfferCreate` also require the bot trading switch.
- Time stops use `entry_time` / `opened_at`, then `time_stop_utc` (12h / 24h), then the ledger buy time.
- Candidate entries skip names on the `/api/v1/trading/dismissed` list.
- Daily realized P&L includes closed trades, partial exits, and ledger sells on the NY day.
- Optional `DESK_WEBHOOK_URL` and `DESK_WEBHOOK_SECRET`. Shadow does not ping the webhook unless `DESK_WEBHOOK_SHADOW=true`.
- Existing `/api/cron/trade` is unchanged.
- Level 5 size cap is 400 XRP, stop-loss stays 8%, trailing stop arms at +1.5% with a +0.25% floor and 1% trail, hard take-profit stays +5%. Base open slots are 4, or 5 when spendable XRP is over 600. `cooldownAfterStopHours` is 0.

## POST /api/v1/trading/execute sell-below-cost
Arbitrary sells below cost stay blocked (`sellAtLoss: false`). Reasoned exits may pass one of these fields: `exitReason`, `exit_reason`, `reason`, `why`, `exitTriggers`, or `metadata.exitReason`.

- `smart_time_stop` / `time_stop`: allowed up to 2.0% below cost.
- `smart_time_stop_24h_cap` / `time_stop_24h` / `hard_time_stop`, or `smart_time_stop` with `ageHours >= 24` / `hardCap: true`: allowed down to 11% below cost (8% stop + 3% exit slip).
- `stop_loss` / `stop`: same 11% ceiling. A sell whose limit is at the stored `stop_loss_price` is still accepted without a reason, also within that ceiling.
- Unreasoned sells more than 0.5% below cost return `SELL_BELOW_COST`. Reasoned sells deeper than the matching ceiling return `SELL_LOSS_TOO_DEEP`.

## Restricted signer
Set TRADING_WALLET_SEED in the environment for the trading wallet only.
The bot never sees the seed. DCP signs and submits.

## Dashboard
Add <TradingDeskPanel /> to the admin section of the Next.js dashboard.
Login form can post to /admin/auth/login.
