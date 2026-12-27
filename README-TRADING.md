# XRP Trading Desk Integration

## Admin Login
POST `/api/admin/auth/login`
```
{ "email": "<ADMIN_EMAIL>", "password": "<ADMIN_PASSWORD>" }
```

The server sets an HMAC-signed session in an `HttpOnly`, `SameSite=Lax` cookie (`dcp_admin_session`; `Secure` in production). Browser admin pages send that cookie automatically. POST `/api/v1/admin/logout` clears it. GET `/api/v1/admin/session` returns 401 when the cookie is missing or expired.

Automated desk clients authenticate with the `x-admin-key` header matching the server-side `ADMIN_API_KEY`. Do not put `ADMIN_API_KEY` in `NEXT_PUBLIC_*` variables or the browser bundle. Programmatic callers may also send a previously issued session as `Authorization: Bearer <session>`.

Required server env:
- `ADMIN_API_KEY`
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`
- `ADMIN_SESSION_SECRET` (optional; falls back to `ADMIN_API_KEY`)

## Health
GET `/api/health` and GET `/api/v1/health` return HTTP 200 `{ ok: true, timestamp }` with no auth.

## Endpoints (admin session or `x-admin-key`)
- GET  /v1/trading/status
- POST /v1/trading/mode     { autoTrade: boolean }
- POST /v1/trading/risk     { risk: "high" | "low" }
- POST /v1/trading/manual   { side: "buy" | "sell", token?, amount? }
- POST /v1/trading/submit   { tx: unsigned xrpl.js JSON }
- GET  /api/v1/trading/desk  shadow decisions and parity vs the live bot (admin)

GET `/api/v1/trading/status` overlays the latest proceeds sweep from the ledger onto `last_sweep` and rewrites the excluded-from-goal note with the active `goalXrp`. `goal_progress.progress_pct` is clamped to 0–100 for the progress bar; negative net P&L therefore shows `0`, and `progress_pct_raw` keeps the signed percent.

GET `/api/v1/trading/sweep` returns the effective `pct` / `floor` from admin preferences, caches the XRPL proceeds snapshot briefly, and falls back instead of throwing 500 when the public node is `tooBusy`.

## Desk cron (shadow by default)
`/api/cron/desk` runs every 5 minutes (`*/5 * * * *`) and ports the Level 5 Aggressive scan, exit, guard, and panel-decision logic.

- `DESK_MODE=shadow|live` (default `shadow`). Unset or unrecognized values stay `shadow` and never fall back to live. Shadow never submits XRPL transactions. Live `TrustSet` / `OfferCreate` also require the bot trading switch.
- Time stops use `entry_time` / `opened_at`, then `time_stop_utc` (12h / 24h), then the ledger buy time.
- Candidate entries skip names on the `/api/v1/trading/dismissed` list.
- Daily realized P&L includes closed trades, partial exits, and ledger sells on the NY day.
- Optional `DESK_WEBHOOK_URL` and `DESK_WEBHOOK_SECRET`. Shadow does not ping the webhook unless `DESK_WEBHOOK_SHADOW=true`.
- Existing `/api/cron/trade` is unchanged.
- Level 5 size is pool-tiered: 250 XRP for 25k–60k XRP pools, 300 XRP for 60k–150k, and 400 XRP at 150k+. Stop-loss is 5.5%. Trailing stop arms at +1.25% with a +0.25% floor and 0.9% trail. Partial take-profit sells 50% at +3.0% net, and the final take-profit stays +5%. The 24h move filter is +2.5% to +12.0%. A 6h momentum exit fires when the position is held at least 6h, net P&L is <= -1.5%, and vol pace is < 1.0. Base open slots are 4, or 5 when spendable XRP is over 600. `cooldownAfterStopHours` is 0.

## Member auto-trade cron
`/api/cron/members` scans opted-in member desks, writes only `member:<id>:positions` and `member:<id>:status`, and applies the same Level 5 exits. Peaks live on each member position (`positionId`, `peakPriceXrp`, `peakExitValueXrp`, `trailingArmed`, `partialTpTaken`) and reset when that position closes.

- Members default to `enabled: false` and `mode: 'shadow'`. Shadow records exit decisions and never submits XRPL transactions.
- Live member sells require a verified RegularKey and use `OfferCreate` with `Flags: 655360`.
- `MEMBER_FEE_PCT` sets the prepaid auto-trade fee (clamped 0–5). Unset or invalid values stay `0` so beta remains free. Prepaid top-ups are user-approved Xaman `Payment`s to `desk.feeWallet`.

## POST /api/v1/trading/execute sell-below-cost
Arbitrary sells below cost stay blocked (`sellAtLoss: false`). Reasoned exits may pass one of these fields: `exitReason`, `exit_reason`, `reason`, `why`, `exitTriggers`, or `metadata.exitReason`.

- `smart_time_stop` / `time_stop`: allowed up to 2.0% below cost.
- `momentum_6h_exit`: allowed up to 4.0% below cost.
- `smart_time_stop_24h_cap` / `time_stop_24h` / `hard_time_stop`, or `smart_time_stop` with `ageHours >= 24` / `hardCap: true`: allowed down to 11% below cost.
- `stop_loss` / `stop`: same 11% ceiling. A sell whose limit is at the stored `stop_loss_price` is still accepted without a reason, also within that ceiling.
- `partial_take_profit_3pct` and other sells at or above cost pass without a below-cost check.
- Unreasoned sells more than 0.5% below cost return `SELL_BELOW_COST`. Reasoned sells deeper than the matching ceiling return `SELL_LOSS_TOO_DEEP`.
- OfferCreate issued-currency `TakerPays` / `TakerGets` values are capped at 16 significant digits.

## Restricted signer
Set TRADING_WALLET_SEED in the environment for the trading wallet only.
The bot never sees the seed. DCP signs and submits.

`/api/v1/trading/execute` derives buy size from the XRPL `OfferCreate` `TakerGets` drops and rejects buys under 25 XRP.

## Dashboard
Add <TradingDeskPanel /> to the admin section of the Next.js dashboard.
Login form posts to `/api/admin/auth/login`. The browser keeps the admin session in the HttpOnly cookie and does not store `adminToken` in `localStorage`.
