
import { fetchUnderlyingQuote, fetchOptionQuotes } from '../broker/marketData.js';
import ibkrClient from '../broker/ibkrClient.js';
import { buildStockContract, buildOptionContract, validateOptionContract } from '../broker/contracts.js';
import { spreadWidth } from '../utils/math.js';
import entryRules from './entryRules.js';
import config from '../config.js';
import { logger } from '../utils/logger.js';

/**
 * Fetch the last 30 daily closing prices for the underlying from IBKR.
 * Returns closes ordered oldest→newest.
 * On any failure returns [] — entryRules will safely gate on insufficient length.
 *
 * @param {Object} stockContract
 * @returns {Promise<number[]>} ordered oldest→newest
 */
async function fetchPriceHistory(stockContract) {
	try {
		const bars = await ibkrClient.reqHistoricalData(stockContract, '30 D', '1 day', 'TRADES');
		if (!bars || bars.length === 0) {
			logger.warn('scanner: historical data returned no bars');
			return [];
		}
		const closes = bars.map(b => b.close).filter(c => Number.isFinite(c) && c > 0);
		logger.info('scanner: historical closes fetched', { count: closes.length, latest: closes[closes.length - 1] });
		return closes;
	} catch (err) {
		logger.warn('scanner: failed to fetch price history — no signal will be generated', { msg: err.message });
		return [];
	}
}

/**
 * Build all candidate option contracts for the configured DTE window.
 * Uses IBKR contract details to get real available expirations.
 *
 * For Phase 1: generates YYYYMMDD expiry strings for every Friday
 * in the configured DTE window [MIN_DTE, MAX_DTE] from today.
 * Returns contracts for both calls and puts at the ATM strike (±5 strikes).
 *
 * @param {string} symbol
 * @param {number} underlyingPrice
 * @param {Date} [now]
 * @returns {Object[]}
 */
function buildCandidateContracts(symbol, underlyingPrice, now = new Date()) {
	if (!Number.isFinite(underlyingPrice) || underlyingPrice <= 0) {
		throw new Error('buildCandidateContracts: underlyingPrice must be a positive finite number');
	}

	const MIN_DTE = config.MIN_DTE ?? 7;
	const MAX_DTE = config.MAX_DTE ?? 14;

	// Find all Fridays in the DTE window
	const expiryDates = [];
	for (let dte = MIN_DTE; dte <= MAX_DTE; dte++) {
		const d = new Date(now);
		d.setUTCDate(d.getUTCDate() + dte);
		if (d.getUTCDay() === 5) { // Friday
			const y = d.getUTCFullYear();
			const m = String(d.getUTCMonth() + 1).padStart(2, '0');
			const day = String(d.getUTCDate()).padStart(2, '0');
			expiryDates.push(`${y}${m}${day}`);
		}
	}

	if (expiryDates.length === 0) {
		logger.warn('scanner: no Friday expirations found in DTE window', { MIN_DTE, MAX_DTE });
		return [];
	}

	// Use the nearest expiry in the window
	const expiry = expiryDates[0];

	// ATM strike ± 2 strikes (SPY moves in $1 increments)
	const atmStrike = Math.round(underlyingPrice);
	const strikeOffsets = [-2, -1, 0, 1, 2];
	const rights = ['C', 'P'];
	const contracts = [];

	for (const right of rights) {
		for (const offset of strikeOffsets) {
			const strike = atmStrike + offset;
			if (strike <= 0) continue;
			try {
				contracts.push(buildOptionContract({ symbol, expiry, strike, right }));
			} catch (err) {
				logger.warn('scanner: skipping invalid contract', { symbol, expiry, strike, right, msg: err.message });
			}
		}
	}

	return contracts;
}

/**
 * Filter option quotes by liquidity requirements.
 *
 * @param {Object[]} quotes
 * @param {Object} cfg
 * @returns {Object[]}
 */
function applyLiquidityFilters(quotes, cfg) {
	return quotes.filter(q => {
		if (Number.isFinite(q.volume) && q.volume < cfg.MIN_VOLUME) {
			logger.info('scanner: filtered out — insufficient volume', { strike: q.strike, right: q.right, volume: q.volume });
			return false;
		}
		if (Number.isFinite(q.openInterest) && q.openInterest < cfg.MIN_OPEN_INTEREST) {
			logger.info('scanner: filtered out — insufficient open interest', { strike: q.strike, right: q.right, oi: q.openInterest });
			return false;
		}
		try {
			const spread = spreadWidth(q.bid, q.ask);
			if (spread > cfg.MAX_SPREAD) {
				logger.info('scanner: filtered out — spread too wide', { strike: q.strike, right: q.right, spread });
				return false;
			}
		} catch {
			logger.warn('scanner: filtered out — could not compute spread', { strike: q.strike, right: q.right });
			return false;
		}
		return true;
	});
}

/**
 * Main scan function.
 * Returns at most one valid signal, or null.
 *
 * @param {number[]} [priceHistory] - optional: inject historical closes for testing
 * @returns {Promise<Object|null>}
 */
export async function scan(priceHistory) {
	const stockContract = buildStockContract(config.TICKER);

	// 1. Fetch underlying quote
	let underlying;
	try {
		underlying = await fetchUnderlyingQuote(config.TICKER, stockContract, config.QUOTE_FRESHNESS_SEC);
	} catch (err) {
		logger.warn('scanner: failed to fetch underlying quote — skipping scan', { msg: err.message });
		return null;
	}

	const currentPrice = underlying.last ?? ((underlying.bid + underlying.ask) / 2);
	if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
		logger.warn('scanner: could not determine underlying price — skipping scan');
		return null;
	}

	// 2. Attach price history (injected or fetched)
	const history = priceHistory ?? await fetchPriceHistory(stockContract);
	underlying.priceHistory = [...history, currentPrice];

	// 3. Build candidate contracts
	let candidates;
	try {
		candidates = buildCandidateContracts(config.TICKER, currentPrice);
	} catch (err) {
		logger.warn('scanner: failed to build candidate contracts', { msg: err.message });
		return null;
	}

	if (candidates.length === 0) {
		logger.info('scanner: no candidates in DTE window');
		return null;
	}

	// 4. Validate each candidate
	const validCandidates = candidates.filter(c => {
		const { valid, reason } = validateOptionContract(c);
		if (!valid) logger.warn('scanner: invalid candidate contract', { reason });
		return valid;
	});

	// 5. Fetch option quotes
	let optionQuotes;
	try {
		optionQuotes = await fetchOptionQuotes(validCandidates, config.QUOTE_FRESHNESS_SEC);
	} catch (err) {
		logger.warn('scanner: failed to fetch option quotes — skipping scan', { msg: err.message });
		return null;
	}

	if (optionQuotes.length === 0) {
		logger.info('scanner: no option quotes returned');
		return null;
	}

	// 6. Apply liquidity filters
	const liquidQuotes = applyLiquidityFilters(optionQuotes, config);
	if (liquidQuotes.length === 0) {
		logger.info('scanner: all candidates failed liquidity filters');
		return null;
	}

	// 7. Evaluate entry rules — returns null or exactly one signal
	const signal = entryRules(underlying, liquidQuotes);

	if (!signal) {
		logger.info('scanner: no entry signal');
		return null;
	}

	// 8. Resolve the selected contract to get conId — required before placing orders
	let resolvedContract;
	try {
		const details = await ibkrClient.reqContractDetails(signal.contract);
		resolvedContract = details.contract;
		logger.info('scanner: contract resolved', { conId: resolvedContract.conId, strike: resolvedContract.strike, right: resolvedContract.right });
	} catch (err) {
		logger.warn('scanner: failed to resolve contract — discarding signal', { msg: err.message });
		return null;
	}

	logger.info('scanner: signal generated', { type: signal.type, strike: resolvedContract.strike, reason: signal.reason });
	return { ...signal, contract: resolvedContract };
}
