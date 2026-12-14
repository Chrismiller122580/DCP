# XRP Trading Desk Integration

Admin login email: Cortlandblackstone@gmail.com

## Endpoints (protected by AdminGuard)
- GET  /v1/trading/status
- POST /v1/trading/mode     { autoTrade: boolean }
- POST /v1/trading/risk     { risk: "high" | "low" }
- POST /v1/trading/manual   { side: "buy" | "sell", token?, amount? }
- POST /v1/trading/submit   { tx: unsigned xrpl.js JSON }

## Restricted signer
Set TRADING_WALLET_SEED in the environment for the trading wallet only.
The bot never sees the seed. DCP signs and submits.

## Dashboard
Add <TradingDeskPanel /> to the admin section of the Next.js dashboard.
