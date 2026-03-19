
const assert = require('assert');
const riskManager = require('../src/risk/riskManager.js').default;

const config = { MAX_DAILY_LOSS: 100 };

describe('riskManager', () => {
	it('rejects trade if daily loss exceeded', () => {
		const trade = { size: 1 };
		const account = { dailyLoss: 150 };
		const result = riskManager(trade, account, config);
		assert.strictEqual(result.approved, false);
	});
	it('rejects trade if size > 1', () => {
		const trade = { size: 2 };
		const account = { dailyLoss: 0 };
		const result = riskManager(trade, account, config);
		assert.strictEqual(result.approved, false);
	});
	it('approves valid trade', () => {
		const trade = { size: 1 };
		const account = { dailyLoss: 0 };
		const result = riskManager(trade, account, config);
		assert.strictEqual(result.approved, true);
	});
});
