
/**
 * Round a number to a given number of decimal places using integer arithmetic.
 * Avoids floating-point accumulation errors.
 *
 * @param {number} value
 * @param {number} decimals - must be a non-negative integer
 * @returns {number}
 */
export function roundTo(value, decimals) {
	if (!Number.isFinite(value)) throw new Error(`roundTo: value must be finite, got ${value}`);
	if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`roundTo: decimals must be a non-negative integer, got ${decimals}`);
	const factor = Math.pow(10, decimals);
	return Math.round(value * factor) / factor;
}

/**
 * Calculate days to expiration (DTE) from today (UTC) to an expiry string in YYYYMMDD format.
 * Returns 0 if expiry is today, negative if already expired.
 * Uses UTC midnight for both dates to avoid DST/timezone drift.
 *
 * @param {string} expiryYYYYMMDD - e.g. '20260401'
 * @param {Date} [now] - injectable for testing; defaults to current UTC date
 * @returns {number} integer days
 */
export function calcDTE(expiryYYYYMMDD, now = new Date()) {
	if (typeof expiryYYYYMMDD !== 'string' || !/^\d{8}$/.test(expiryYYYYMMDD)) {
		throw new Error(`calcDTE: expiryYYYYMMDD must be YYYYMMDD string, got ${expiryYYYYMMDD}`);
	}
	const year  = parseInt(expiryYYYYMMDD.slice(0, 4), 10);
	const month = parseInt(expiryYYYYMMDD.slice(4, 6), 10) - 1; // 0-indexed
	const day   = parseInt(expiryYYYYMMDD.slice(6, 8), 10);

	const expiryMs = Date.UTC(year, month, day);
	const todayMs  = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

	return Math.round((expiryMs - todayMs) / 86_400_000);
}

/**
 * Calculate the simple moving average of an array of numbers.
 * Requires exactly `period` data points.
 *
 * @param {number[]} prices - ordered oldest→newest
 * @param {number} period
 * @returns {number}
 */
export function sma(prices, period) {
	if (!Array.isArray(prices)) throw new Error('sma: prices must be an array');
	if (!Number.isInteger(period) || period < 1) throw new Error(`sma: period must be a positive integer, got ${period}`);
	if (prices.length < period) throw new Error(`sma: not enough data points (need ${period}, got ${prices.length})`);
	for (const p of prices) {
		if (!Number.isFinite(p)) throw new Error(`sma: all prices must be finite numbers, got ${p}`);
	}
	const slice = prices.slice(prices.length - period);
	const sum = slice.reduce((acc, p) => acc + p, 0);
	return sum / period;
}

/**
 * Calculate percentage change between two prices.
 * Returns a value like 0.05 for +5%, -0.10 for -10%.
 * Throws if entryPrice is zero (division by zero).
 *
 * @param {number} entryPrice
 * @param {number} currentPrice
 * @returns {number}
 */
export function pctChange(entryPrice, currentPrice) {
	if (!Number.isFinite(entryPrice) || !Number.isFinite(currentPrice)) {
		throw new Error(`pctChange: prices must be finite numbers, got entry=${entryPrice} current=${currentPrice}`);
	}
	if (entryPrice === 0) throw new Error('pctChange: entryPrice cannot be zero');
	return (currentPrice - entryPrice) / entryPrice;
}

/**
 * Calculate the mid-price from bid and ask.
 * Rejects invalid or crossed markets.
 *
 * @param {number} bid
 * @param {number} ask
 * @returns {number}
 */
export function midPrice(bid, ask) {
	if (!Number.isFinite(bid) || !Number.isFinite(ask)) {
		throw new Error(`midPrice: bid and ask must be finite numbers, got bid=${bid} ask=${ask}`);
	}
	if (bid < 0 || ask < 0) throw new Error(`midPrice: bid and ask must be non-negative, got bid=${bid} ask=${ask}`);
	if (bid > ask) throw new Error(`midPrice: crossed market — bid ${bid} > ask ${ask}`);
	return roundTo((bid + ask) / 2, 2);
}

/**
 * Calculate bid/ask spread as an absolute dollar amount.
 *
 * @param {number} bid
 * @param {number} ask
 * @returns {number}
 */
export function spreadWidth(bid, ask) {
	if (!Number.isFinite(bid) || !Number.isFinite(ask)) {
		throw new Error(`spreadWidth: bid and ask must be finite numbers, got bid=${bid} ask=${ask}`);
	}
	if (bid < 0 || ask < 0) throw new Error(`spreadWidth: bid and ask must be non-negative`);
	if (bid > ask) throw new Error(`spreadWidth: crossed market — bid ${bid} > ask ${ask}`);
	return roundTo(ask - bid, 2);
}
