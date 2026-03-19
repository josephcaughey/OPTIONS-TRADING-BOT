import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isMarketOpen, isNearMarketClose, isStale, nowMs, getETComponents } from '../src/utils/time.js';

// Helper: build a Date at a specific ET wall-clock time.
// We construct it by finding the UTC offset for ET on that date.
// Simpler approach: use known UTC times.
// ET is UTC-5 (EST) or UTC-4 (EDT). March 2026 is EDT (UTC-4).
function etToUtc(year, month, day, hour, minute) {
	// March 2026 — EDT = UTC-4
	const utcHour = hour + 4;
	return new Date(Date.UTC(year, month - 1, day, utcHour, minute, 0));
}

describe('isMarketOpen', () => {
	it('returns true during market hours on a weekday', () => {
		// Wednesday 2026-03-18, 10:00 AM ET
		const t = etToUtc(2026, 3, 18, 10, 0);
		assert.equal(isMarketOpen(t), true);
	});
	it('returns false before market open', () => {
		// Wednesday 2026-03-18, 9:00 AM ET
		const t = etToUtc(2026, 3, 18, 9, 0);
		assert.equal(isMarketOpen(t), false);
	});
	it('returns false exactly at 4:00 PM ET (market closed)', () => {
		const t = etToUtc(2026, 3, 18, 16, 0);
		assert.equal(isMarketOpen(t), false);
	});
	it('returns true at 9:30 AM exactly', () => {
		const t = etToUtc(2026, 3, 18, 9, 30);
		assert.equal(isMarketOpen(t), true);
	});
	it('returns false on Saturday', () => {
		// 2026-03-21 is a Saturday
		const t = etToUtc(2026, 3, 21, 12, 0);
		assert.equal(isMarketOpen(t), false);
	});
	it('returns false on Sunday', () => {
		// 2026-03-22 is a Sunday
		const t = etToUtc(2026, 3, 22, 12, 0);
		assert.equal(isMarketOpen(t), false);
	});
	it('returns false after 4 PM', () => {
		const t = etToUtc(2026, 3, 18, 17, 0);
		assert.equal(isMarketOpen(t), false);
	});
});

describe('isNearMarketClose', () => {
	it('returns true within the close window', () => {
		// 3:50 PM ET — within 15 min of close
		const t = etToUtc(2026, 3, 18, 15, 50);
		assert.equal(isNearMarketClose(15, t), true);
	});
	it('returns false outside the close window', () => {
		// 3:30 PM ET — 30 min before close
		const t = etToUtc(2026, 3, 18, 15, 30);
		assert.equal(isNearMarketClose(15, t), false);
	});
	it('returns false on weekend', () => {
		const t = etToUtc(2026, 3, 21, 15, 50);
		assert.equal(isNearMarketClose(15, t), false);
	});
	it('throws on negative minutesBeforeClose', () => {
		assert.throws(() => isNearMarketClose(-1, new Date()), /non-negative integer/);
	});
});

describe('isStale', () => {
	it('returns false for fresh data', () => {
		const now = new Date('2026-03-19T12:00:00Z');
		const ts  = now.getTime() - 3_000; // 3 seconds ago
		assert.equal(isStale(ts, 5, now), false);
	});
	it('returns true for stale data', () => {
		const now = new Date('2026-03-19T12:00:00Z');
		const ts  = now.getTime() - 10_000; // 10 seconds ago
		assert.equal(isStale(ts, 5, now), true);
	});
	it('returns false exactly at threshold', () => {
		const now = new Date('2026-03-19T12:00:00Z');
		const ts  = now.getTime() - 5_000; // exactly 5s
		assert.equal(isStale(ts, 5, now), false);
	});
	it('throws on invalid timestampMs', () => {
		assert.throws(() => isStale(NaN, 5, new Date()), /positive finite/);
		assert.throws(() => isStale(0, 5, new Date()), /positive finite/);
	});
	it('throws on negative maxAgeSeconds', () => {
		assert.throws(() => isStale(Date.now(), -1, new Date()), /non-negative/);
	});
});

describe('nowMs', () => {
	it('returns a reasonable timestamp', () => {
		const t = nowMs();
		assert.ok(t > 1_700_000_000_000, 'should be after 2023');
	});
	it('is injectable for testing', () => {
		const fake = new Date('2026-01-01T00:00:00Z');
		assert.equal(nowMs(fake), fake.getTime());
	});
});
