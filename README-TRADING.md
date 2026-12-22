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

- `DESK_MODE=shadow|live` (default `shadow`). Shadow never submits XRPL transactions.
- Optional `DESK_WEBHOOK_URL` and `DESK_WEBHOOK_SECRET`. Shadow does not ping the webhook unless `DESK_WEBHOOK_SHADOW=true`.
- Existing `/api/cron/trade` is unchanged.

## Restricted signer
Set TRADING_WALLET_SEED in the environment for the trading wallet only.
The bot never sees the seed. DCP signs and submits.

## Dashboard
Add <TradingDeskPanel /> to the admin section of the Next.js dashboard.
Login form can post to /admin/auth/login.
