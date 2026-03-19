import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import entryRules from '../src/strategy/entryRules.js';

// Generate a price history of length N where the last value is `latest`
// and the trend is as specified.
function makeHistory(length, last, trend = 'flat') {
	const prices = [];
	for (let i = 0; i < length; i++) {
		if (trend === 'up')   prices.push(last - (length - i) * 0.5);
		else if (trend === 'down') prices.push(last + (length - i) * 0.5);
		else prices.push(last); // flat
	}
	return prices;
}

// Build a price history that ensures: SMA < latest (bullish) with positive momentum
function bullishHistory(length = 21) {
	const prices = [];
	// Slow rise: start at 490, end at 510 (latest two: 509, 510 → positive momentum)
	for (let i = 0; i < length; i++) {
		prices.push(490 + i);
	}
	return prices; // last = 490 + 20 = 510, SMA(20) ≈ avg of [491..510] = 500.5
}

function bearishHistory(length = 21) {
	const prices = [];
	// Slow decline: start at 510, end at 490
	for (let i = 0; i < length; i++) {
		prices.push(510 - i);
	}
	return prices; // last = 510 - 20 = 490, SMA(20) ≈ avg of [491..509] ≈ 500. last < SMA, momentum negative
}

const callQuote = {
	right: 'C', strike: 500, bid: 1.00, ask: 1.10,
	timestampMs: Date.now(), symbol: 'SPY', secType: 'OPT',
	lastTradeDateOrContractMonth: '20260401',
};
const putQuote = {
	right: 'P', strike: 500, bid: 1.00, ask: 1.10,
	timestampMs: Date.now(), symbol: 'SPY', secType: 'OPT',
	lastTradeDateOrContractMonth: '20260401',
};

describe('entryRules', () => {
	// ---------------------------------------------------------------------------
	// Null / empty inputs
	// ---------------------------------------------------------------------------
	it('returns null when underlying is null', () => {
		assert.equal(entryRules(null, [callQuote]), null);
	});

	it('returns null when optionQuotes is empty', () => {
		const underlying = { priceHistory: bullishHistory() };
		assert.equal(entryRules(underlying, []), null);
	});

	it('returns null when priceHistory is too short', () => {
		const underlying = { priceHistory: [500, 501] }; // only 2 points
		assert.equal(entryRules(underlying, [callQuote]), null);
	});

	it('returns null when priceHistory is exactly 20 (need 21 for momentum)', () => {
		const underlying = { priceHistory: Array(20).fill(500) };
		assert.equal(entryRules(underlying, [callQuote]), null);
	});

	// ---------------------------------------------------------------------------
	// Bullish signal (CALL)
	// ---------------------------------------------------------------------------
	it('returns CALL signal when price > SMA and momentum positive', () => {
		const history = bullishHistory();
		const underlying = { priceHistory: history };
		const signal = entryRules(underlying, [callQuote, putQuote]);
		assert.ok(signal !== null, 'expected a signal');
		assert.equal(signal.type, 'CALL');
		assert.equal(signal.action, 'BUY');
		assert.equal(signal.contract.right, 'C');
	});

	// ---------------------------------------------------------------------------
	// Bearish signal (PUT)
	// ---------------------------------------------------------------------------
	it('returns PUT signal when price < SMA and momentum negative', () => {
		const history = bearishHistory();
		const underlying = { priceHistory: history };
		const signal = entryRules(underlying, [callQuote, putQuote]);
		assert.ok(signal !== null, 'expected a signal');
		assert.equal(signal.type, 'PUT');
		assert.equal(signal.action, 'BUY');
		assert.equal(signal.contract.right, 'P');
	});

	// ---------------------------------------------------------------------------
	// No signal when conditions are not met
	// ---------------------------------------------------------------------------
	it('returns null when flat (no momentum)', () => {
		// All prices are the same → momentum is 0, no signal
		const underlying = { priceHistory: Array(21).fill(500) };
		const signal = entryRules(underlying, [callQuote, putQuote]);
		assert.equal(signal, null);
	});

	it('returns null when price > SMA but momentum negative', () => {
		// Build history where SMA < latest but last tick went down
		const prices = bullishHistory();
		// Override the last two prices: previous higher than latest
		prices[prices.length - 1] = 509;  // latest
		prices[prices.length - 2] = 510;  // previous (higher)
		const underlying = { priceHistory: prices };
		const signal = entryRules(underlying, [callQuote, putQuote]);
		assert.equal(signal, null);
	});

	// ---------------------------------------------------------------------------
	// No matching quotes for the signal direction
	// ---------------------------------------------------------------------------
	it('returns null when bullish but no call quotes available', () => {
		const underlying = { priceHistory: bullishHistory() };
		// Only put quotes available
		const signal = entryRules(underlying, [putQuote]);
		assert.equal(signal, null);
	});

	it('returns null when bearish but no put quotes available', () => {
		const underlying = { priceHistory: bearishHistory() };
		const signal = entryRules(underlying, [callQuote]);
		assert.equal(signal, null);
	});

	// ---------------------------------------------------------------------------
	// Quote selection — prefers tightest spread
	// ---------------------------------------------------------------------------
	it('selects the call with the tightest spread', () => {
		const wideCall  = { ...callQuote, strike: 502, bid: 0.50, ask: 1.50 }; // spread 1.00
		const tightCall = { ...callQuote, strike: 500, bid: 1.00, ask: 1.10 }; // spread 0.10
		const underlying = { priceHistory: bullishHistory() };
		const signal = entryRules(underlying, [wideCall, tightCall]);
		assert.equal(signal?.contract.strike, 500);
	});

	// ---------------------------------------------------------------------------
	// Filters out quotes with invalid bid/ask
	// ---------------------------------------------------------------------------
	it('ignores quotes with zero bid', () => {
		const zeroBid = { ...callQuote, bid: 0 };
		const underlying = { priceHistory: bullishHistory() };
		const signal = entryRules(underlying, [zeroBid]);
		assert.equal(signal, null);
	});

	it('ignores quotes with NaN ask', () => {
		const badAsk = { ...callQuote, ask: NaN };
		const underlying = { priceHistory: bullishHistory() };
		const signal = entryRules(underlying, [badAsk]);
		assert.equal(signal, null);
	});

	// ---------------------------------------------------------------------------
	// Signal shape
	// ---------------------------------------------------------------------------
	it('signal includes required fields', () => {
		const underlying = { priceHistory: bullishHistory() };
		const signal = entryRules(underlying, [callQuote]);
		if (signal) {
			assert.ok('type' in signal);
			assert.ok('action' in signal);
			assert.ok('contract' in signal);
			assert.ok('bid' in signal);
			assert.ok('ask' in signal);
			assert.ok('timestampMs' in signal);
			assert.ok('reason' in signal);
		}
	});
});
