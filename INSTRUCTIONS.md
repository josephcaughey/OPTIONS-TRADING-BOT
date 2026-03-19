# IBKR Options Trading Bot — Instructions

A paper-trading bot for SPY options using Interactive Brokers TWS API. Buys long calls or puts based on SMA(20) momentum signals. All risk checks run before every trade.

---

## Requirements

- Node.js 18+
- Interactive Brokers account with Trader Workstation (TWS) installed
- TWS paper trading account (recommended before live trading)

---

## Installation

```bash
npm install
```

---

## Configuration

Copy `.env.example` to `.env` and fill in all values:

```bash
cp .env.example .env
```

### Required fields

| Variable | Description | Example |
|---|---|---|
| `IB_HOST` | TWS host (usually localhost) | `127.0.0.1` |
| `IB_PORT` | TWS API port (paper: 7497, live: 7496) | `7497` |
| `IB_CLIENT_ID` | Unique integer per connected session | `123` |
| `IB_ACCOUNT` | Your paper account ID from TWS | `DU1234567` |
| `TICKER` | Underlying symbol to trade | `SPY` |

### Risk parameters

| Variable | Description | Example |
|---|---|---|
| `MAX_RISK_PER_TRADE` | Max dollars to spend per trade (ask × 100) | `100` |
| `MAX_DAILY_LOSS` | Halt trading if realized P&L drops below this | `200` |
| `MAX_SPREAD` | Max bid/ask spread allowed on option | `0.20` |
| `MIN_VOLUME` | Minimum daily volume on option contract | `10` |
| `MIN_OPEN_INTEREST` | Minimum open interest | `50` |

### Strategy parameters

| Variable | Description | Example |
|---|---|---|
| `QUOTE_FRESHNESS_SEC` | Max age of a quote before it's considered stale | `5` |
| `SCAN_INTERVAL_SEC` | How often to scan for signals (seconds) | `60` |
| `TAKE_PROFIT_PCT` | Close position at this % gain | `0.20` |
| `STOP_LOSS_PCT` | Close position at this % loss | `0.10` |
| `EXPIRY_EXIT_DAYS` | Exit position when DTE reaches this value | `2` |
| `MIN_DTE` | Minimum days to expiry when entering | `7` |
| `MAX_DTE` | Maximum days to expiry when entering | `14` |

### Mock mode (no TWS required)

| Variable | Description | Example |
|---|---|---|
| `USE_MOCK` | Use mock IBKR client instead of real TWS | `false` |
| `MOCK_SCENARIO` | Price scenario: `BEARISH`, `BULLISH`, or `FLAT` | `BEARISH` |
| `MOCK_BASE_PRICE` | Starting price for mock data generation | `560` |

---

## TWS Setup

1. Open TWS and log into your **paper trading** account
2. Go to **Edit → Global Configuration → API → Settings**
3. Enable: **Enable ActiveX and Socket Clients**
4. Disable: **Read-Only API** (required to place orders)
5. Set **Socket port** to `7497` for paper, `7496` for live
6. Optionally disable: **Precaution order warnings** (reduces confirmation dialogs)
7. Click **Apply** and **OK**

Your paper account ID is shown in the TWS title bar (e.g. `DU1234567`). Put it in `.env` as `IB_ACCOUNT`.

---

## Running

### Against TWS (paper trading)

Make sure TWS is open and logged in, then:

```bash
npm start
```

### In mock mode (no TWS required)

```bash
USE_MOCK=true npm start
```

Or set `USE_MOCK=true` in your `.env` file. Change `MOCK_SCENARIO` to `BULLISH` or `BEARISH` to test different signal paths.

---

## Tests

```bash
npm test
```

Tests use Node.js built-in test runner. No external dependencies needed. All tests are unit tests — no TWS connection required.

---

## Smoke Tests

Smoke tests require TWS to be running with API access enabled.

Run them in order:

```bash
# 1. Verify connection and account summary
node scripts/smoke-connection.js

# 2. Verify contract resolution (SPY stock + option)
node scripts/smoke-contract.js

# 3. Verify order placement and cancellation
node scripts/smoke-order.js

# 4. Verify historical data and signal generation
node scripts/smoke-history.js
```

Each script exits with code `0` on success, `1` on failure.

Wait ~15 seconds between runs if you see a "client ID already in use" error — TWS needs time to release the previous connection.

---

## Architecture

```
src/
  index.js              — Entry point, process error handlers, scheduled jobs
  bootstrap.js          — Connect to IBKR, validate account, sync positions
  config.js             — Load and validate all env vars at startup

  broker/
    ibkrClient.js       — TWS connection, state machine, all IBKR API calls
    mockIbkrClient.js   — Drop-in mock client (USE_MOCK=true)
    marketData.js       — Underlying and option quote fetching
    contracts.js        — Build and validate IBKR contract objects
    orders.js           — Submit/cancel limit orders, order state tracking

  strategy/
    scanner.js          — Scan for option signals each cycle
    entryRules.js       — SMA(20) + momentum signal logic
    exitRules.js        — Take profit, stop loss, time exit logic

  risk/
    riskManager.js      — 12-point risk check gate before every order
    killSwitch.js       — Global halt — activates on daily loss or API failures
    positionSizer.js    — Position sizing (returns 1 contract in Phase 1)

  state/
    positionsStore.js   — JSON file persistence for open/closed positions
    ordersStore.js      — JSON file persistence for order history
    journal.js          — Append-only JSONL event log

  jobs/
    scanLoop.js         — Scan cycle: signal → risk → order → position
    manageOpenPositions.js — Exit cycle: fetch quotes → evaluate exits → close

  utils/
    math.js             — roundTo, sma, pctChange, midPrice, spreadWidth, calcDTE
    time.js             — Market hours, ET timezone, quote staleness
    logger.js           — Structured JSON logging
```

---

## Trading Logic

### Entry

A scan runs every `SCAN_INTERVAL_SEC` seconds during market hours (9:30–16:00 ET).

- Fetches the last 30 daily closes for SPY
- Computes SMA(20) and one-period momentum
- **CALL signal**: latest price > SMA(20) and momentum > 0
- **PUT signal**: latest price < SMA(20) and momentum < 0
- Selects the nearest Friday expiry within the DTE window (`MIN_DTE`–`MAX_DTE`)
- Checks ATM ±2 strikes, picks the tightest-spread liquid contract
- Passes signal through 12 risk checks (see Risk section)
- Places a limit order at the ask price

### Exit

Open positions are checked every 30 seconds.

Priority order:
1. **Take profit** — current price ≥ entry price × (1 + `TAKE_PROFIT_PCT`)
2. **Stop loss** — current price ≤ entry price × (1 − `STOP_LOSS_PCT`)
3. **Time exit** — DTE ≤ `EXPIRY_EXIT_DAYS`

Exits place a limit sell order at the mid-price.

### Risk checks (in order)

1. Kill switch not active
2. Signal, account, and config are not null
3. Symbol matches `TICKER`
4. Action is BUY only (long options only)
5. Quote is not stale (age ≤ `QUOTE_FRESHNESS_SEC`)
6. Bid and ask are valid and positive
7. Market is not crossed (bid < ask)
8. Spread ≤ `MAX_SPREAD`
9. No existing open position (max 1 at a time)
10. Daily realized P&L hasn't breached `MAX_DAILY_LOSS`
11. Net liquidation is positive
12. Trade cost (ask × 100) ≤ `MAX_RISK_PER_TRADE` and available funds

### Kill switch

The kill switch halts all new trades immediately when activated. It activates on:
- Daily loss limit breach (checked in riskManager)
- 3 consecutive IBKR API errors (code 1xxx)
- Manual call to `activateKillSwitch(reason)`
- Unhandled exception or unhandled promise rejection

Once active, only a process restart resets it.

---

## State Files

The bot persists state to `data/` (created automatically):

| File | Contents |
|---|---|
| `data/positions.json` | All positions (open and closed) |
| `data/orders.json` | All submitted orders |
| `data/journal.jsonl` | Append-only event log (one JSON object per line) |

If a write to `journal.jsonl` fails, the kill switch activates — journal integrity is treated as a critical safety property.

---

## Logging

All output is structured JSON. Key fields: `level`, `timestamp`, `message`, plus context fields.

Levels: `info`, `warn`, `error`

IBKR error codes in the 2000–2199 range are informational and logged at `info` level, not `error`.

---

## Known Limitations (Phase 1)

- Trades only SPY options (configurable but single-ticker)
- Maximum 1 open position at a time
- Position sizing is fixed at 1 contract
- No multi-leg or spread strategies
- No sentiment, news, or IV-rank filters
- Kill switch state is in-memory only (resets on restart)
