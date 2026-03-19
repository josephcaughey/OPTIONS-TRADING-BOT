import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { roundTo, calcDTE, sma, pctChange, midPrice, spreadWidth } from '../src/utils/math.js';

// ---------------------------------------------------------------------------
// roundTo
// ---------------------------------------------------------------------------
describe('roundTo', () => {
	it('rounds up when clearly above .5', () => {
		assert.equal(roundTo(1.236, 2), 1.24);
	});
	it('rounds to 0 decimals', () => {
		assert.equal(roundTo(1.6, 0), 2);
	});
	it('is exact when already rounded', () => {
		assert.equal(roundTo(1.50, 2), 1.50);
	});
	it('handles negative values', () => {
		assert.equal(roundTo(-1.236, 2), -1.24);
	});
	it('throws on non-finite value', () => {
		assert.throws(() => roundTo(NaN, 2), /finite/);
		assert.throws(() => roundTo(Infinity, 2), /finite/);
	});
	it('throws on negative decimals', () => {
		assert.throws(() => roundTo(1.5, -1), /non-negative integer/);
	});
	it('throws on fractional decimals', () => {
		assert.throws(() => roundTo(1.5, 1.5), /non-negative integer/);
	});
});

// ---------------------------------------------------------------------------
// calcDTE
// ---------------------------------------------------------------------------
describe('calcDTE', () => {
	it('returns 0 for today', () => {
		const today = new Date('2026-03-19T12:00:00Z');
		assert.equal(calcDTE('20260319', today), 0);
	});
	it('returns positive for future expiry', () => {
		const today = new Date('2026-03-19T12:00:00Z');
		assert.equal(calcDTE('20260326', today), 7);
	});
	it('returns negative for past expiry', () => {
		const today = new Date('2026-03-19T12:00:00Z');
		assert.equal(calcDTE('20260312', today), -7);
	});
	it('is not affected by time of day (UTC normalization)', () => {
		const morning  = new Date('2026-03-19T09:00:00Z');
		const evening  = new Date('2026-03-19T23:00:00Z');
		assert.equal(calcDTE('20260326', morning), calcDTE('20260326', evening));
	});
	it('throws on non-string input', () => {
		assert.throws(() => calcDTE(20260319), /YYYYMMDD/);
	});
	it('throws on wrong format', () => {
		assert.throws(() => calcDTE('2026-03-19'), /YYYYMMDD/);
	});
});

// ---------------------------------------------------------------------------
// sma
// ---------------------------------------------------------------------------
describe('sma', () => {
	it('calculates correctly', () => {
		assert.equal(sma([1, 2, 3, 4, 5], 5), 3);
	});
	it('uses only the last N prices', () => {
		// [1,2,3,4,5,6,7,8,9,10], period 5 => average of [6,7,8,9,10] = 8
		assert.equal(sma([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5), 8);
	});
	it('throws when not enough data', () => {
		assert.throws(() => sma([1, 2, 3], 5), /not enough data/);
	});
	it('throws on non-array', () => {
		assert.throws(() => sma('not an array', 5), /must be an array/);
	});
	it('throws on non-positive period', () => {
		assert.throws(() => sma([1, 2, 3], 0), /positive integer/);
	});
	it('throws on NaN in prices', () => {
		assert.throws(() => sma([1, NaN, 3, 4, 5], 5), /finite numbers/);
	});
});

// ---------------------------------------------------------------------------
// pctChange
// ---------------------------------------------------------------------------
describe('pctChange', () => {
	it('calculates positive change', () => {
		assert.equal(pctChange(100, 110), 0.1);
	});
	it('calculates negative change', () => {
		assert.equal(pctChange(100, 90), -0.1);
	});
	it('returns 0 for no change', () => {
		assert.equal(pctChange(100, 100), 0);
	});
	it('throws on entryPrice = 0', () => {
		assert.throws(() => pctChange(0, 100), /cannot be zero/);
	});
	it('throws on non-finite inputs', () => {
		assert.throws(() => pctChange(NaN, 100), /finite/);
		assert.throws(() => pctChange(100, Infinity), /finite/);
	});
});

// ---------------------------------------------------------------------------
// midPrice
// ---------------------------------------------------------------------------
describe('midPrice', () => {
	it('calculates mid correctly', () => {
		assert.equal(midPrice(1.00, 1.10), 1.05);
	});
	it('handles tight spread', () => {
		assert.equal(midPrice(5.00, 5.00), 5.00);
	});
	it('rounds to 2 decimal places', () => {
		// 1.00 + 1.03 = 2.03 / 2 = 1.015 → rounds to 1.02
		assert.equal(midPrice(1.00, 1.03), 1.02);
	});
	it('throws on crossed market', () => {
		assert.throws(() => midPrice(1.10, 1.00), /crossed market/);
	});
	it('throws on negative values', () => {
		assert.throws(() => midPrice(-1, 1), /non-negative/);
	});
	it('throws on non-finite', () => {
		assert.throws(() => midPrice(NaN, 1), /finite/);
	});
});

// ---------------------------------------------------------------------------
// spreadWidth
// ---------------------------------------------------------------------------
describe('spreadWidth', () => {
	it('calculates width correctly', () => {
		assert.equal(spreadWidth(1.00, 1.20), 0.20);
	});
	it('returns 0 for zero spread', () => {
		assert.equal(spreadWidth(5.00, 5.00), 0);
	});
	it('throws on crossed market', () => {
		assert.throws(() => spreadWidth(1.20, 1.00), /crossed market/);
	});
	it('throws on negative values', () => {
		assert.throws(() => spreadWidth(-0.5, 1), /non-negative/);
	});
});
