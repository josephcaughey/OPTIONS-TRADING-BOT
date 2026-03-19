
import ibkrClient from './ibkrClient.js';
import { isStale } from '../utils/time.js';
import { logger } from '../utils/logger.js';

// IBKR tick type constants (subset used here)
const TickType = {
	BID:           1,
	ASK:           2,
	LAST:          4,
	VOLUME:        8,
	CLOSE:         9,
	OPEN_INTEREST: 22, // for options
};

// Unique ticker ID counter — IBKR requires distinct IDs per active subscription
let _tickerIdCounter = 100;
function nextTickerId() {
	return _tickerIdCounter++;
}

/**
 * Fetch a single snapshot quote by subscribing to market data and waiting
 * until we have bid, ask, and last — or timing out.
 *
 * @param {Object} contract - built by contracts.js
 * @param {number} timeoutMs
 * @returns {Promise<{ bid, ask, last, volume, openInterest, timestampMs }>}
 */
function fetchQuoteSnapshot(contract, timeoutMs = 5_000) {
	return new Promise((resolve, reject) => {
		const tickerId = nextTickerId();
		const quote = { bid: null, ask: null, last: null, volume: null, openInterest: null };

		let cancel;
		const done = (err) => {
			if (cancel) cancel();
			if (err) return reject(err);
			resolve({ ...quote, timestampMs: Date.now() });
		};

		const timeout = setTimeout(() => {
			done(new Error(`fetchQuoteSnapshot timed out for ${contract.symbol} ${contract.strike ?? ''} ${contract.right ?? ''}`));
		}, timeoutMs);

		cancel = ibkrClient.subscribeMktData(tickerId, contract, (type, tickType, value) => {
			if (type === 'price') {
				if (tickType === TickType.BID  && value > 0) quote.bid  = value;
				if (tickType === TickType.ASK  && value > 0) quote.ask  = value;
				if (tickType === TickType.LAST && value > 0) quote.last = value;
			}
			if (type === 'size') {
				if (tickType === TickType.VOLUME        && value >= 0) quote.volume        = value;
				if (tickType === TickType.OPEN_INTEREST && value >= 0) quote.openInterest  = value;
			}
			// Resolve as soon as we have a two-sided market
			if (quote.bid !== null && quote.ask !== null) {
				clearTimeout(timeout);
				done(null);
			}
		});
	});
}

/**
 * Fetch the underlying (stock) quote for a given symbol.
 * Rejects if quote is stale relative to maxAgeSeconds.
 *
 * @param {string} symbol
 * @param {Object} stockContract - built by contracts.buildStockContract
 * @param {number} maxAgeSeconds
 * @returns {Promise<{ symbol, bid, ask, last, volume, timestampMs }>}
 */
export async function fetchUnderlyingQuote(symbol, stockContract, maxAgeSeconds) {
	if (!symbol || !stockContract) {
		throw new Error('fetchUnderlyingQuote: symbol and stockContract are required');
	}
	if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) {
		throw new Error(`fetchUnderlyingQuote: maxAgeSeconds must be a positive number, got ${maxAgeSeconds}`);
	}

	const quote = await fetchQuoteSnapshot(stockContract);

	if (isStale(quote.timestampMs, maxAgeSeconds)) {
		throw new Error(`fetchUnderlyingQuote: quote for ${symbol} is stale (age > ${maxAgeSeconds}s)`);
	}
	if (quote.bid === null || quote.ask === null) {
		throw new Error(`fetchUnderlyingQuote: incomplete quote for ${symbol} — bid or ask missing`);
	}

	logger.info('underlying quote fetched', { symbol, bid: quote.bid, ask: quote.ask, last: quote.last });
	return { symbol, ...quote };
}

/**
 * Fetch quotes for a list of option contracts.
 * Skips and logs contracts where the quote is incomplete or stale.
 * Returns only valid quotes — caller must decide if an empty result is acceptable.
 *
 * @param {Object[]} contracts - array of option contracts
 * @param {number} maxAgeSeconds
 * @returns {Promise<Array>}
 */
export async function fetchOptionQuotes(contracts, maxAgeSeconds) {
	if (!Array.isArray(contracts)) {
		throw new Error('fetchOptionQuotes: contracts must be an array');
	}
	if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) {
		throw new Error(`fetchOptionQuotes: maxAgeSeconds must be a positive number, got ${maxAgeSeconds}`);
	}

	const results = [];

	for (const contract of contracts) {
		try {
			const quote = await fetchQuoteSnapshot(contract);
			if (isStale(quote.timestampMs, maxAgeSeconds)) {
				logger.warn('option quote stale — skipping', {
					symbol: contract.symbol, strike: contract.strike, right: contract.right,
				});
				continue;
			}
			if (quote.bid === null || quote.ask === null) {
				logger.warn('option quote incomplete — skipping', {
					symbol: contract.symbol, strike: contract.strike, right: contract.right,
				});
				continue;
			}
			results.push({ ...contract, ...quote });
		} catch (err) {
			logger.warn('failed to fetch option quote — skipping', {
				symbol: contract.symbol, strike: contract.strike, right: contract.right,
				msg: err.message,
			});
		}
	}

	return results;
}
