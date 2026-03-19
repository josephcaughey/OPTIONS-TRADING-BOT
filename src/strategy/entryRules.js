
import { sma, pctChange } from '../utils/math.js';

const SMA_PERIOD = 20;

/**
 * Evaluate entry conditions against underlying price history and an option quote.
 * Returns a signal object or null — no side effects.
 *
 * Rules:
 *   CALL: latest price > 20-period SMA AND short-term momentum positive
 *   PUT:  latest price < 20-period SMA AND short-term momentum negative
 *
 * @param {Object} underlying - { symbol, last, bid, ask, priceHistory: number[] }
 *   priceHistory: array of closes ordered oldest→newest, length >= SMA_PERIOD + 1
 * @param {Object[]} optionQuotes - array of quote objects with { right, bid, ask, ... }
 * @returns {{ type, contract, bid, ask, timestampMs, reason } | null}
 */
export default function entryRules(underlying, optionQuotes) {
	if (!underlying || !Array.isArray(optionQuotes) || optionQuotes.length === 0) {
		return null;
	}

	const prices = underlying.priceHistory;
	if (!Array.isArray(prices) || prices.length < SMA_PERIOD + 1) {
		return null;
	}

	const latest   = prices[prices.length - 1];
	const previous = prices[prices.length - 2];

	if (!Number.isFinite(latest) || !Number.isFinite(previous) || latest <= 0 || previous <= 0) {
		return null;
	}

	let movingAvg;
	try {
		movingAvg = sma(prices, SMA_PERIOD);
	} catch {
		return null;
	}

	const momentum = pctChange(previous, latest); // positive = price rising

	const bullish = latest > movingAvg && momentum > 0;
	const bearish = latest < movingAvg && momentum < 0;

	if (!bullish && !bearish) return null;

	const targetRight = bullish ? 'C' : 'P';
	const targetType  = bullish ? 'CALL' : 'PUT';

	// Find the best candidate option of the right type
	// "Best" = tightest spread (lowest ask - bid) among valid quotes
	const candidates = optionQuotes.filter(q =>
		q.right === targetRight &&
		Number.isFinite(q.bid) && q.bid > 0 &&
		Number.isFinite(q.ask) && q.ask > 0
	);

	if (candidates.length === 0) return null;

	candidates.sort((a, b) => (a.ask - a.bid) - (b.ask - b.bid));
	const best = candidates[0];

	return {
		type:        targetType,
		action:      'BUY',
		contract:    best,
		bid:         best.bid,
		ask:         best.ask,
		timestampMs: best.timestampMs,
		reason:      `${targetType}: price ${latest} ${bullish ? '>' : '<'} SMA(${SMA_PERIOD}) ${movingAvg.toFixed(2)}, momentum ${(momentum * 100).toFixed(3)}%`,
	};
}
