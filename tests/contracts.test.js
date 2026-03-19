import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildStockContract,
	buildOptionContract,
	validateOptionContract,
} from '../src/broker/contracts.js';

// ---------------------------------------------------------------------------
// buildStockContract
// ---------------------------------------------------------------------------
describe('buildStockContract', () => {
	it('returns a valid stock contract', () => {
		const c = buildStockContract('SPY');
		assert.equal(c.symbol, 'SPY');
		assert.equal(c.secType, 'STK');
		assert.equal(c.exchange, 'SMART');
		assert.equal(c.currency, 'USD');
	});

	it('normalizes symbol to uppercase', () => {
		const c = buildStockContract('spy');
		assert.equal(c.symbol, 'SPY');
	});

	it('trims whitespace from symbol', () => {
		const c = buildStockContract('  SPY  ');
		assert.equal(c.symbol, 'SPY');
	});

	it('throws on null symbol', () => {
		assert.throws(() => buildStockContract(null), /symbol must be a non-empty string/);
	});

	it('throws on empty string symbol', () => {
		assert.throws(() => buildStockContract(''), /symbol must be a non-empty string/);
	});

	it('throws on whitespace-only symbol', () => {
		assert.throws(() => buildStockContract('   '), /symbol must be a non-empty string/);
	});

	it('throws on numeric symbol', () => {
		assert.throws(() => buildStockContract(123), /symbol must be a non-empty string/);
	});
});

// ---------------------------------------------------------------------------
// buildOptionContract
// ---------------------------------------------------------------------------
describe('buildOptionContract', () => {
	const valid = { symbol: 'SPY', expiry: '20260401', strike: 500, right: 'C' };

	it('returns a valid call contract', () => {
		const c = buildOptionContract(valid);
		assert.equal(c.symbol, 'SPY');
		assert.equal(c.secType, 'OPT');
		assert.equal(c.lastTradeDateOrContractMonth, '20260401');
		assert.equal(c.strike, 500);
		assert.equal(c.right, 'C');
		assert.equal(c.multiplier, '100');
		assert.equal(c.exchange, 'SMART');
		assert.equal(c.currency, 'USD');
	});

	it('accepts put right', () => {
		const c = buildOptionContract({ ...valid, right: 'P' });
		assert.equal(c.right, 'P');
	});

	it('normalizes symbol to uppercase', () => {
		const c = buildOptionContract({ ...valid, symbol: 'spy' });
		assert.equal(c.symbol, 'SPY');
	});

	it('accepts strike as string number', () => {
		const c = buildOptionContract({ ...valid, strike: '450.50' });
		assert.equal(c.strike, 450.50);
	});

	// --- Strike precision ---
	it('rounds strike to 2 decimal places', () => {
		const c = buildOptionContract({ ...valid, strike: 450.005 });
		assert.equal(c.strike, 450.01);
	});

	it('handles strike with float noise from string input', () => {
		const c = buildOptionContract({ ...valid, strike: '423.50000001' });
		assert.equal(c.strike, 423.50);
	});

	// --- Symbol validation ---
	it('throws on missing symbol', () => {
		const { symbol: _, ...rest } = valid;
		assert.throws(() => buildOptionContract(rest), /symbol must be a non-empty string/);
	});

	it('throws on null symbol', () => {
		assert.throws(() => buildOptionContract({ ...valid, symbol: null }), /symbol/);
	});

	// --- Expiry validation ---
	it('throws on missing expiry', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: undefined }), /expiry/);
	});

	it('throws on ISO format expiry', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: '2026-04-01' }), /expiry/);
	});

	it('throws on invalid calendar date (month 13)', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: '20261301' }), /expiry/);
	});

	it('throws on invalid calendar date (day 32)', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: '20260132' }), /expiry/);
	});

	it('throws on invalid calendar date (Feb 30)', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: '20260230' }), /expiry/);
	});

	it('throws on non-string expiry', () => {
		assert.throws(() => buildOptionContract({ ...valid, expiry: 20260401 }), /expiry/);
	});

	// --- Right validation ---
	it('throws on right = CALL (not normalized)', () => {
		assert.throws(() => buildOptionContract({ ...valid, right: 'CALL' }), /right must be 'C' or 'P'/);
	});

	it('throws on right = PUT (not normalized)', () => {
		assert.throws(() => buildOptionContract({ ...valid, right: 'PUT' }), /right must be 'C' or 'P'/);
	});

	it('throws on right = empty string', () => {
		assert.throws(() => buildOptionContract({ ...valid, right: '' }), /right must be 'C' or 'P'/);
	});

	it('throws on right = null', () => {
		assert.throws(() => buildOptionContract({ ...valid, right: null }), /right must be 'C' or 'P'/);
	});

	// --- Strike validation ---
	it('throws on strike = 0', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: 0 }), /strike must be a positive finite number/);
	});

	it('throws on negative strike', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: -100 }), /strike must be a positive finite number/);
	});

	it('throws on strike = NaN', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: NaN }), /strike must be a positive finite number/);
	});

	it('throws on strike = Infinity', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: Infinity }), /strike must be a positive finite number/);
	});

	it('throws on non-numeric strike string', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: 'abc' }), /strike must be a positive finite number/);
	});

	it('throws on strike = null', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: null }), /strike must be a positive finite number/);
	});

	// parseFloat('') = NaN — previously would have errored generically; now explicit
	it('throws on strike = empty string', () => {
		assert.throws(() => buildOptionContract({ ...valid, strike: '' }), /strike must be a positive finite number/);
	});
});

// ---------------------------------------------------------------------------
// validateOptionContract
// ---------------------------------------------------------------------------
describe('validateOptionContract', () => {
	const valid = {
		symbol: 'SPY',
		secType: 'OPT',
		lastTradeDateOrContractMonth: '20260401',
		strike: 500,
		right: 'C',
		multiplier: '100',
		exchange: 'SMART',
		currency: 'USD',
	};

	it('validates a good contract', () => {
		const result = validateOptionContract(valid);
		assert.equal(result.valid, true);
	});

	it('rejects null', () => {
		const result = validateOptionContract(null);
		assert.equal(result.valid, false);
		assert.match(result.reason, /null or not an object/);
	});

	it('rejects missing symbol', () => {
		const result = validateOptionContract({ ...valid, symbol: undefined });
		assert.equal(result.valid, false);
		assert.match(result.reason, /symbol/);
	});

	it('rejects secType != OPT', () => {
		const result = validateOptionContract({ ...valid, secType: 'STK' });
		assert.equal(result.valid, false);
		assert.match(result.reason, /secType/);
	});

	it('rejects invalid expiry format', () => {
		const result = validateOptionContract({ ...valid, lastTradeDateOrContractMonth: '2026-04-01' });
		assert.equal(result.valid, false);
		assert.match(result.reason, /YYYYMMDD/);
	});

	it('rejects invalid right value', () => {
		const result = validateOptionContract({ ...valid, right: 'CALL' });
		assert.equal(result.valid, false);
		assert.match(result.reason, /right/);
	});

	it('rejects non-positive strike', () => {
		const result = validateOptionContract({ ...valid, strike: -1 });
		assert.equal(result.valid, false);
		assert.match(result.reason, /strike/);
	});

	it('rejects NaN strike', () => {
		const result = validateOptionContract({ ...valid, strike: NaN });
		assert.equal(result.valid, false);
		assert.match(result.reason, /strike/);
	});
});
