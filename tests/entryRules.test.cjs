
const assert = require('assert');
const entryRules = require('../src/strategy/entryRules.js').default;

describe('entryRules', () => {
	it('returns null if no underlying', () => {
		assert.strictEqual(entryRules(null, [{}]), null);
	});
	it('returns null if no optionQuotes', () => {
		assert.strictEqual(entryRules({ price: 1 }, []), null);
	});
	it('returns signal if price > 0', () => {
		const result = entryRules({ price: 10 }, [{ strike: 400 }]);
		assert.ok(result && result.type === 'CALL');
	});
});
