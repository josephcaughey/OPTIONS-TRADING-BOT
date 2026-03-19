
const VALID_RIGHT = new Set(['C', 'P']);
const EXPIRY_RE = /^\d{8}$/;

/**
 * Returns true if the string represents a valid calendar date in YYYYMMDD format.
 * Handles month/day range without Date parsing ambiguity.
 */
function isValidExpiryDate(str) {
	const year  = parseInt(str.slice(0, 4), 10);
	const month = parseInt(str.slice(4, 6), 10);
	const day   = parseInt(str.slice(6, 8), 10);
	if (month < 1 || month > 12) return false;
	if (day < 1 || day > 31) return false;
	// Use UTC to avoid local timezone shifting the date
	const d = new Date(Date.UTC(year, month - 1, day));
	return (
		d.getUTCFullYear() === year &&
		d.getUTCMonth() === month - 1 &&
		d.getUTCDate() === day
	);
}

/**
 * Round a number to 2 decimal places using integer arithmetic.
 * Avoids floating-point accumulation from repeated operations.
 */
function roundToTwoDecimalPlaces(n) {
	return Math.round(n * 100) / 100;
}

export function buildStockContract(symbol) {
	if (!symbol || typeof symbol !== 'string' || !symbol.trim()) {
		throw new Error('buildStockContract: symbol must be a non-empty string');
	}
	return {
		symbol: symbol.trim().toUpperCase(),
		secType: 'STK',
		exchange: 'SMART',
		currency: 'USD',
	};
}

export function buildOptionContract({ symbol, expiry, strike, right }) {
	if (!symbol || typeof symbol !== 'string' || !symbol.trim()) {
		throw new Error('buildOptionContract: symbol must be a non-empty string');
	}
	if (typeof expiry !== 'string' || !expiry || !EXPIRY_RE.test(expiry) || !isValidExpiryDate(expiry)) {
		throw new Error(`buildOptionContract: expiry must be a valid YYYYMMDD date, got: ${expiry}`);
	}
	if (!VALID_RIGHT.has(right)) {
		throw new Error(`buildOptionContract: right must be 'C' or 'P', got: ${right}`);
	}

	const strikeNum = Number(strike);
	if (!Number.isFinite(strikeNum) || strikeNum <= 0) {
		throw new Error(`buildOptionContract: strike must be a positive finite number, got: ${strike}`);
	}

	return {
		symbol: symbol.trim().toUpperCase(),
		secType: 'OPT',
		exchange: 'SMART',
		currency: 'USD',
		lastTradeDateOrContractMonth: expiry,
		strike: roundToTwoDecimalPlaces(strikeNum),
		right,
		multiplier: '100',
	};
}

/**
 * Validates that a contract object received from the broker has the minimum
 * required fields to be used safely. Does not build — only checks shape.
 * Returns { valid: true } or { valid: false, reason: string }.
 */
export function validateOptionContract(contract) {
	if (!contract || typeof contract !== 'object') {
		return { valid: false, reason: 'contract is null or not an object' };
	}
	if (!contract.symbol || typeof contract.symbol !== 'string') {
		return { valid: false, reason: 'contract.symbol is missing or invalid' };
	}
	if (contract.secType !== 'OPT') {
		return { valid: false, reason: `contract.secType must be 'OPT', got: ${contract.secType}` };
	}
	if (!contract.lastTradeDateOrContractMonth || !EXPIRY_RE.test(contract.lastTradeDateOrContractMonth)) {
		return { valid: false, reason: `contract.lastTradeDateOrContractMonth must be YYYYMMDD, got: ${contract.lastTradeDateOrContractMonth}` };
	}
	if (!VALID_RIGHT.has(contract.right)) {
		return { valid: false, reason: `contract.right must be 'C' or 'P', got: ${contract.right}` };
	}
	const strikeNum = Number(contract.strike);
	if (!Number.isFinite(strikeNum) || strikeNum <= 0) {
		return { valid: false, reason: `contract.strike must be a positive finite number, got: ${contract.strike}` };
	}
	return { valid: true };
}
