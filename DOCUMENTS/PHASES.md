Phase 1 first. Finish and harden the bot as specced — working IBKR connection, real market data, real order submission, real risk controls, real tests. Without this, no signal layer matters.

Phase 2 — High-value, low-noise edges:

IV Rank/Percentile (uses data you'll already have from IBKR)
GEX levels (free weekly data, static lookup)
Economic calendar filter (don't trade on FOMC/CPI day)
OPEX awareness
Phase 3 — Sentiment layer:

Options flow via a paid API (Unusual Whales has a reasonable tier)
Put/call ratio from CBOE
News sentiment via Polygon.io or Benzinga
Phase 4 — ML/statistical:

Vol regime classification
IV skew-based directional bias
Backtest harness to validate any new signal before live use