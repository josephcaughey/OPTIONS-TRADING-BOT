# IBKR Options Bot — Claude Build Specification

## Objective

Build a **Phase 1 safe MVP** for an automated **options paper-trading bot** using **Interactive Brokers IB Gateway / TWS API** in **Node.js**.

This is not a high-frequency bot, not a live trading system, and not a multi-strategy framework.

The goal is to produce a **deterministic, testable, risk-first system** that can:

- connect to IBKR paper trading
- retrieve account and position data
- resolve stock and option contracts
- scan a single ticker for one tightly defined setup
- submit paper orders only after risk approval
- manage exits using predefined rules
- log all actions in structured form
- halt safely on critical failure

---

## Phase 1 Scope

### In Scope
- Node.js project using ES modules
- IBKR connection via TWS or IB Gateway
- One ticker only: `SPY`
- One strategy only: long call / long put
- Paper trading only
- Limit orders only
- JSON or SQLite persistence
- Structured machine-readable logging
- Unit-testable modules
- Explicit kill switch behavior

### Out of Scope
- Live trading
- Multiple tickers
- Credit spreads
- Debit spreads
- Naked options
- UI/dashboard
- Database servers
- Multi-broker support
- Backtesting engine
- Deployment automation

---

## Core Design Principles

1. Risk controls are mandatory and block trade execution.
2. No silent failures are allowed.
3. No trade is submitted without fresh market data.
4. No duplicate orders may be submitted for the same signal.
5. All important events must be logged in structured JSON.
6. Fail safe: when uncertain, do not trade.
7. Simplicity is preferred over abstraction.

---

## Tech Stack

- Node.js 18+
- ES modules
- A stable Node wrapper for IBKR API
- No TypeScript in Phase 1
- No frontend
- No external database required

---

## Folder Structure

/src
  /broker
    ibkrClient.js
    contracts.js
    marketData.js
    orders.js

  /strategy
    scanner.js
    entryRules.js
    exitRules.js

  /risk
    riskManager.js
    positionSizer.js
    killSwitch.js

  /state
    positionsStore.js
    ordersStore.js
    journal.js

  /utils
    logger.js
    time.js
    math.js

  /jobs
    scanLoop.js
    manageOpenPositions.js

  config.js
  bootstrap.js
  index.js

/tests
  riskManager.test.js
  positionSizer.test.js
  entryRules.test.js
  exitRules.test.js
  scanner.test.js

---

## Trading Constraints

The bot must enforce all of the following:

- Trade `SPY` only
- Paper account only
- Maximum 1 open position at a time
- Maximum 1 contract per trade initially
- Long options only
- No naked selling
- No market orders
- No trade if quote is stale
- No trade if bid/ask spread exceeds configured threshold
- No trade if daily loss limit is reached
- No trade if kill switch is active

---

## Initial Strategy Rules

Use a simple deterministic setup:

### Entry Logic
- Underlying: `SPY`
- Expiry window: 7 to 14 DTE
- Select nearest valid contract in configured DTE range
- Calls:
  - price above 20-period moving average
  - short-term momentum positive
- Puts:
  - price below 20-period moving average
  - short-term momentum negative

### Liquidity Filters
- minimum open interest: configurable
- minimum volume: configurable
- maximum bid/ask spread width: configurable
- quote must be fresh within configured age threshold

### Entry Order Type
- limit order only
- price based on configurable logic
- no chasing fills indefinitely

### Exit Logic
- take profit: configurable percentage
- stop loss: configurable percentage
- time exit: close before expiry threshold
- emergency exit if position data becomes invalid or kill switch triggers

---

## State Model

### System States
- DISCONNECTED
- CONNECTING
- CONNECTED
- READY
- TRADING_HALTED
- KILL_SWITCH_ACTIVE

### Order States
- PENDING_APPROVAL
- APPROVED
- SUBMITTED
- PARTIALLY_FILLED
- FILLED
- CANCELLED
- REJECTED

### Position States
- OPENING
- OPEN
- CLOSING
- CLOSED
- ERROR

Transitions must be explicit and logged.

---

## Module Responsibilities

### /broker/ibkrClient.js
- establish connection to IBKR
- handle reconnect logic
- expose account, position, order, and execution events
- provide a promise-based interface around event-driven callbacks
- prevent duplicate event registration on reconnect

### /broker/contracts.js
- build normalized stock and option contracts
- validate required option fields
- resolve contracts safely before use

### /broker/marketData.js
- fetch underlying data
- fetch option candidate data
- normalize quotes
- reject stale or incomplete data

### /broker/orders.js
- submit and cancel limit orders
- track order lifecycle
- prevent duplicate order submission
- require explicit risk approval before submission

### /strategy/scanner.js
- pull data for SPY
- compute candidate contracts
- call entry rules
- return zero or one valid signal

### /strategy/entryRules.js
- implement deterministic entry checks only
- no hidden randomness
- no side effects

### /strategy/exitRules.js
- evaluate open positions for take profit, stop loss, and time exit

### /risk/riskManager.js
- approve or reject candidate trades
- enforce account-level and trade-level limits
- reject trades when any required data is missing

### /risk/positionSizer.js
- calculate size from account value and risk limits
- clamp size to allowed maximums
- default to 1 contract if sizing logic is uncertain

### /risk/killSwitch.js
- activate on:
  - daily loss limit breach
  - repeated API failures
  - manual flag
- once active:
  - cancel all open orders
  - block all new entries

### /state/positionsStore.js
- track and persist open positions

### /state/ordersStore.js
- track and persist order lifecycle

### /state/journal.js
- append all key system events and trading decisions

### /utils/logger.js
- output structured JSON logs
- support levels: info, warn, error, fatal

### /jobs/scanLoop.js
- run on interval
- skip execution unless system state is READY
- fetch data, generate signal, validate risk, submit order

### /jobs/manageOpenPositions.js
- monitor open positions
- apply exit logic
- sync with broker state
- log discrepancies

---

## Error Handling Rules

The bot must behave as follows:

- On broker disconnect:
  - change system state to DISCONNECTED
  - stop scanning
  - do not submit new orders
  - attempt reconnect
  - resume only after state is fully resynced

- On stale market data:
  - skip scan iteration
  - log warning
  - do not trade

- On order rejection:
  - log broker response
  - mark order REJECTED
  - do not retry automatically unless explicitly safe

- On duplicate execution event:
  - ignore if already processed
  - log deduplication event if needed

- On journal persistence failure:
  - log fatal error
  - activate kill switch

- On risk engine failure:
  - reject trade
  - log error
  - never fail open

---

## Configuration

All thresholds must live in `config.js` or environment variables.

Required config:
- IB host
- IB port
- client ID
- account identifier if needed
- ticker symbol
- max risk per trade
- max daily loss
- max allowed spread
- min volume
- min open interest
- quote freshness threshold
- scan interval
- take profit %
- stop loss %
- expiry exit threshold

The application must validate config at startup and exit if invalid.

---

## Testing Requirements

Claude must include at minimum:

### Unit Tests
- riskManager rejects oversize trades
- riskManager rejects trades after daily loss threshold
- positionSizer returns valid contract count
- entryRules correctly approve/reject fixtures
- exitRules correctly trigger TP/SL/time exits
- scanner returns no signal when liquidity checks fail

### Smoke Tests / Manual Validation Scripts
- broker connection test
- account summary fetch test
- contract resolution test
- paper order placement test
- order cancellation test

If a full automated test suite is not possible for broker interaction, provide deterministic manual scripts.

---

## Acceptance Criteria

The project is only complete if all of the following are true:

1. App connects successfully to IBKR paper environment
2. App retrieves account summary and positions
3. App resolves SPY stock contract and valid option contracts
4. App scans on interval without crashing
5. App produces at most one valid signal at a time
6. App blocks invalid trades through risk manager
7. App submits a paper limit order when all checks pass
8. App logs all key lifecycle events
9. App manages exits according to configured rules
10. App halts safely on critical failure

---

## Deliverables

Claude must produce:

1. Complete Node.js project
2. All source files implemented
3. `.env.example`
4. README with:
   - prerequisites
   - IB Gateway/TWS setup
   - paper trading setup
   - how to run tests
   - how to run smoke checks
   - how to run bot safely
5. Example structured logs
6. No placeholder functions or fake implementations

---

## Build Order

Claude must implement in this order:

1. config validation
2. logger
3. broker connection
4. contract builders
5. market data layer
6. state stores
7. risk engine
8. order manager
9. scanner
10. exit manager
11. scan loop
12. smoke tests
13. README

Do not skip ahead.

---

## Final Instruction

Build this as a **risk engine with trade execution attached**, not as a trading bot with optional safeguards.

If any requirement conflicts with trading convenience, prioritize safety and determinism.