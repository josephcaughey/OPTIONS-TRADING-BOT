
// US Eastern timezone identifier
const ET = 'America/New_York';

/**
 * Returns the current time as a Date object in ET context.
 * The underlying Date is still UTC; use getETComponents() for wall-clock fields.
 *
 * @param {Date} [now] - injectable for testing
 * @returns {Date}
 */
export function nowET(now = new Date()) {
	return now;
}

/**
 * Decompose a Date into Eastern Time wall-clock components.
 * Uses Intl.DateTimeFormat which handles DST correctly.
 *
 * @param {Date} date
 * @returns {{ year, month, day, hour, minute, second, weekday }}
 *   weekday: 0=Sunday … 6=Saturday
 */
export function getETComponents(date) {
	const fmt = new Intl.DateTimeFormat('en-US', {
		timeZone: ET,
		year: 'numeric', month: '2-digit', day: '2-digit',
		hour: '2-digit', minute: '2-digit', second: '2-digit',
		hour12: false,
		weekday: 'short',
	});
	const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
	const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
	return {
		year:    parseInt(parts.year, 10),
		month:   parseInt(parts.month, 10),
		day:     parseInt(parts.day, 10),
		hour:    parseInt(parts.hour, 10),
		minute:  parseInt(parts.minute, 10),
		second:  parseInt(parts.second, 10),
		weekday: weekdayMap[parts.weekday],
	};
}

/**
 * Returns true if the given time is within regular US equity market hours
 * (9:30 AM – 4:00 PM ET, Monday–Friday).
 * Does NOT account for market holidays — caller should layer that on top.
 *
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isMarketOpen(now = new Date()) {
	const { hour, minute, weekday } = getETComponents(now);
	if (weekday === 0 || weekday === 6) return false; // weekend
	const minuteOfDay = hour * 60 + minute;
	const open  = 9 * 60 + 30;  // 570
	const close = 16 * 60;      // 960
	return minuteOfDay >= open && minuteOfDay < close;
}

/**
 * Returns true if we are within the last N minutes of the trading day.
 * Used to avoid entering positions too close to close.
 *
 * @param {number} minutesBeforeClose
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isNearMarketClose(minutesBeforeClose, now = new Date()) {
	if (!Number.isInteger(minutesBeforeClose) || minutesBeforeClose < 0) {
		throw new Error(`isNearMarketClose: minutesBeforeClose must be a non-negative integer, got ${minutesBeforeClose}`);
	}
	const { hour, minute, weekday } = getETComponents(now);
	if (weekday === 0 || weekday === 6) return false;
	const minuteOfDay = hour * 60 + minute;
	const close = 16 * 60; // 960
	return minuteOfDay >= (close - minutesBeforeClose) && minuteOfDay < close;
}

/**
 * Returns true if a timestamp (ms epoch) is stale beyond the threshold.
 *
 * @param {number} timestampMs - epoch ms of the data
 * @param {number} maxAgeSeconds
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isStale(timestampMs, maxAgeSeconds, now = new Date()) {
	if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
		throw new Error(`isStale: timestampMs must be a positive finite number, got ${timestampMs}`);
	}
	if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds < 0) {
		throw new Error(`isStale: maxAgeSeconds must be a non-negative number, got ${maxAgeSeconds}`);
	}
	const ageMs = now.getTime() - timestampMs;
	return ageMs > maxAgeSeconds * 1000;
}

/**
 * Returns the current UTC timestamp in milliseconds.
 * Thin wrapper — centralises clock access for easier testing.
 *
 * @param {Date} [now]
 * @returns {number}
 */
export function nowMs(now = new Date()) {
	return now.getTime();
}
