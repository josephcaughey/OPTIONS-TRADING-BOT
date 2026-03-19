# IBKR Options Trading Bot

Automated paper-trading bot for SPY options via Interactive Brokers TWS. Buys long calls or puts based on SMA(20) momentum signals with a 12-point risk gate before every order.

## Quick Start

```bash
npm install
cp .env.example .env   # fill in your IBKR details
npm start              # requires TWS running
```

**No TWS? Run in mock mode:**

```bash
USE_MOCK=true npm start
```

## Commands

| Command | Description |
|---|---|
| `npm start` | Start the bot |
| `npm test` | Run all unit tests |
| `node scripts/smoke-connection.js` | Verify TWS connection + account |
| `node scripts/smoke-contract.js` | Verify contract resolution |
| `node scripts/smoke-order.js` | Verify order placement |
| `node scripts/smoke-history.js` | Verify historical data + signals |

## How It Works

1. Every `SCAN_INTERVAL_SEC` seconds during market hours, the bot scans for a signal
2. **CALL** if SPY price > SMA(20) with positive momentum; **PUT** if below with negative momentum
3. Selects the nearest Friday expiry within your DTE window, ATM ±2 strikes, tightest spread
4. Signal passes through 12 risk checks (spread, cost, daily loss, kill switch, etc.)
5. Places a limit buy order at the ask
6. Every 30 seconds, open positions are evaluated for take profit / stop loss / time exit

## Safety

- Max 1 open position at a time
- Kill switch halts all trading on daily loss breach, repeated API errors, or unhandled exceptions
- All trades require `riskApproved === true` — no bypass path
- Journal writes are treated as critical — failure activates kill switch

## Documentation

See [INSTRUCTIONS.md](INSTRUCTIONS.md) for full configuration reference, TWS setup steps, architecture overview, and trading logic details.
