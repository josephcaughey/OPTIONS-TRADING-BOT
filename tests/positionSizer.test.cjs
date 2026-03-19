
const assert = require('assert');
const positionSizer = require('../src/risk/positionSizer.js').default;

describe('positionSizer', () => {
	it('returns 1 contract for MVP', () => {
		const account = {};
		const config = {};
		assert.strictEqual(positionSizer(account, config), 1);
	});
});
