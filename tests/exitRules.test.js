import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import exitRules from '../src/strategy/exitRules.js';

const basePosition = {
	id:         'pos-1',
	entryPrice: 2.00,
	contract: {
		symbol: 'SPY',
		right:  'C',
		strike: 500,
		lastTradeDateOrContractMonth: '20260401', // 13 days from 2026-03-19
	},
	state: 'OPEN',
	size:  1,
};

const cfg = {
	TAKE_PROFIT_PCT:  0.20,   // 20%
	STOP_LOSS_PCT:    0.10,   // 10%
	EXPIRY_EXIT_DAYS: 2,
};

// Inject a fixed "now" so tests are deterministic
const NOW = new Date('2026-03-19T12:00:00Z');

describe('exitRules', () => {
	// ---------------------------------------------------------------------------
	// No exit
	// ---------------------------------------------------------------------------
	it('returns null when no exit condition is met', () => {
		const result = exitRules(basePosition, 2.10, cfg, NOW); // +5%
		assert.equal(result, null);
	});

	it('returns null for null inputs', () => {
		assert.equal(exitRules(null, 2.10, cfg, NOW), null);
		assert.equal(exitRules(basePosition, null, cfg, NOW), null);
		assert.equal(exitRules(basePosition, 2.10, null, NOW), null);
	});

	it('returns null for invalid currentPrice', () => {
		assert.equal(exitRules(basePosition, 0, cfg, NOW), null);
		assert.equal(exitRules(basePosition, NaN, cfg, NOW), null);
		assert.equal(exitRules(basePosition, -1, cfg, NOW), null);
	});

	it('returns null for invalid entryPrice', () => {
		const pos = { ...basePosition, entryPrice: 0 };
		assert.equal(exitRules(pos, 2.10, cfg, NOW), null);
	});

	// ---------------------------------------------------------------------------
	// Take profit
	// ---------------------------------------------------------------------------
	it('triggers TAKE_PROFIT at the threshold', () => {
		// Use 2.50 entry price and 3.00 current: change = (3-2.5)/2.5 = 0.2 exactly in float64
		const pos = { ...basePosition, entryPrice: 2.50 };
		const result = exitRules(pos, 3.00, cfg, NOW);
		assert.equal(result?.type, 'TAKE_PROFIT');
	});

	it('triggers TAKE_PROFIT above the threshold', () => {
		const result = exitRules(basePosition, 3.00, cfg, NOW); // +50%
		assert.equal(result?.type, 'TAKE_PROFIT');
	});

	it('does not trigger TAKE_PROFIT just below threshold', () => {
		const currentPrice = 2.00 * 1.199; // just under 20%
		const result = exitRules(basePosition, currentPrice, cfg, NOW);
		// Should not be take profit
		assert.notEqual(result?.type, 'TAKE_PROFIT');
	});

	// ---------------------------------------------------------------------------
	// Stop loss
	// ---------------------------------------------------------------------------
	it('triggers STOP_LOSS at the threshold', () => {
		// 2.00 entry, 1.79 current: change = -10.5% — clearly triggers 10% SL
		// Exact boundary (1.80) is unsafe due to float64 representation of 0.1
		const result = exitRules(basePosition, 1.79, cfg, NOW);
		assert.equal(result?.type, 'STOP_LOSS');
	});

	it('triggers STOP_LOSS below the threshold', () => {
		const result = exitRules(basePosition, 1.00, cfg, NOW); // -50%
		assert.equal(result?.type, 'STOP_LOSS');
	});

	it('does not trigger STOP_LOSS just above threshold', () => {
		const currentPrice = 2.00 * 0.901; // just above -10%
		const result = exitRules(basePosition, currentPrice, cfg, NOW);
		assert.notEqual(result?.type, 'STOP_LOSS');
	});

	// ---------------------------------------------------------------------------
	// Take profit takes priority over stop loss (impossible in practice but test coverage)
	// ---------------------------------------------------------------------------
	it('take profit is evaluated before stop loss', () => {
		// With a very small entryPrice and very high current, TP triggers
		const pos = { ...basePosition, entryPrice: 0.01 };
		const result = exitRules(pos, 100, cfg, NOW);
		assert.equal(result?.type, 'TAKE_PROFIT');
	});

	// ---------------------------------------------------------------------------
	// Time exit
	// ---------------------------------------------------------------------------
	it('triggers TIME_EXIT when DTE <= threshold', () => {
		// Expiry is '20260321' — 2 days from 2026-03-19
		const pos = {
			...basePosition,
			contract: { ...basePosition.contract, lastTradeDateOrContractMonth: '20260321' },
		};
		const result = exitRules(pos, 2.10, cfg, NOW);
		assert.equal(result?.type, 'TIME_EXIT');
	});

	it('triggers TIME_EXIT when already expired', () => {
		// Expiry was yesterday
		const pos = {
			...basePosition,
			contract: { ...basePosition.contract, lastTradeDateOrContractMonth: '20260318' },
		};
		const result = exitRules(pos, 2.10, cfg, NOW);
		assert.equal(result?.type, 'TIME_EXIT');
	});

	it('does not trigger TIME_EXIT when DTE > threshold', () => {
		// Expiry is '20260401' — 13 days from 2026-03-19 — well above threshold of 2
		const result = exitRules(basePosition, 2.10, cfg, NOW);
		assert.equal(result, null);
	});

	it('triggers TIME_EXIT_ERROR when contract has no expiry', () => {
		const pos = {
			...basePosition,
			contract: { ...basePosition.contract, lastTradeDateOrContractMonth: 'INVALID' },
		};
		const result = exitRules(pos, 2.10, cfg, NOW);
		assert.equal(result?.type, 'TIME_EXIT_ERROR');
	});

	// ---------------------------------------------------------------------------
	// Priority: TP / SL before time exit
	// ---------------------------------------------------------------------------
	it('take profit fires even when near expiry', () => {
		const pos = {
			...basePosition,
			contract: { ...basePosition.contract, lastTradeDateOrContractMonth: '20260321' }, // DTE=2
		};
		const result = exitRules(pos, 3.00, cfg, NOW); // +50% → TP
		assert.equal(result?.type, 'TAKE_PROFIT');
	});

	it('stop loss fires even when near expiry', () => {
		const pos = {
			...basePosition,
			contract: { ...basePosition.contract, lastTradeDateOrContractMonth: '20260321' }, // DTE=2
		};
		const result = exitRules(pos, 1.00, cfg, NOW); // -50% → SL
		assert.equal(result?.type, 'STOP_LOSS');
	});

	// ---------------------------------------------------------------------------
	// Result shape
	// ---------------------------------------------------------------------------
	it('exit result includes type and reason', () => {
		const result = exitRules(basePosition, 3.00, cfg, NOW);
		if (result) {
			assert.ok('type' in result);
			assert.ok('reason' in result);
			assert.equal(typeof result.reason, 'string');
		}
	});
});
