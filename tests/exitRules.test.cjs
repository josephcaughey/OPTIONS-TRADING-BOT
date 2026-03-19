
const assert = require('assert');
const exitRules = require('../src/strategy/exitRules.js').default;

const config = { TAKE_PROFIT_PCT: 0.2, STOP_LOSS_PCT: 0.1 };

describe('exitRules', () => {
	it('triggers take profit', () => {
		const pos = { entryPrice: 100 };
		const result = exitRules(pos, 121, config);
		assert.ok(result && result.type === 'TAKE_PROFIT');
	});
	it('triggers stop loss', () => {
		const pos = { entryPrice: 100 };
		const result = exitRules(pos, 89, config);
		assert.ok(result && result.type === 'STOP_LOSS');
	});
	it('returns null if no exit', () => {
		const pos = { entryPrice: 100 };
		const result = exitRules(pos, 110, config);
		assert.strictEqual(result, null);
	});
});
