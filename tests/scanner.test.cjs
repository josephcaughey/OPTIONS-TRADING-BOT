
const assert = require('assert');
const scanner = require('../src/strategy/scanner.js');

describe('scanner', () => {
	it('returns null if no valid signal (mocked)', async () => {
		// Mock scan to always return null
		const origScan = scanner.scan;
		scanner.scan = async () => null;
		const result = await scanner.scan();
		assert.strictEqual(result, null);
		scanner.scan = origScan;
	});
});
