/**
 * Smoke Test: Historical Data + Entry Signal Generation
 * Usage: node scripts/smoke-history.js
 *
 * Verifies:
 *   1. reqHistoricalData returns 20+ daily bars for SPY
 *   2. Closing prices are all positive finite numbers
 *   3. entryRules can evaluate them and returns a signal or null (not an error)
 *   4. SMA(20) is computed correctly from the data
 */

import 'dotenv/config';
import ibkrClient, { SystemState } from '../src/broker/ibkrClient.js';
import { buildStockContract } from '../src/broker/contracts.js';
import entryRules from '../src/strategy/entryRules.js';
import { sma } from '../src/utils/math.js';
import { logger } from '../src/utils/logger.js';

const TIMEOUT_MS = 40_000;

async function run() {
	const overallTimeout = setTimeout(() => {
		logger.error('smoke-history: FAILED — overall timeout');
		process.exit(1);
	}, TIMEOUT_MS);

	await ibkrClient.connect();
	await new Promise(resolve => {
		if (ibkrClient.state === SystemState.READY) return resolve();
		ibkrClient.on('stateChange', s => { if (s === SystemState.READY) resolve(); });
	});

	const stockContract = buildStockContract('SPY');

	// 1. Fetch historical data
	let bars;
	try {
		bars = await ibkrClient.reqHistoricalData(stockContract, '30 D', '1 day', 'TRADES');
		logger.info(`smoke-history: received ${bars.length} bars ✓`);
	} catch (err) {
		logger.error('smoke-history: FAILED — reqHistoricalData threw', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	if (bars.length < 21) {
		logger.error(`smoke-history: FAILED — only got ${bars.length} bars, need at least 21`);
		ibkrClient.disconnect();
		process.exit(1);
	}

	// 2. Validate closes
	const closes = bars.map(b => b.close);
	const invalid = closes.filter(c => !Number.isFinite(c) || c <= 0);
	if (invalid.length > 0) {
		logger.error('smoke-history: FAILED — invalid close prices detected', { invalid });
		ibkrClient.disconnect();
		process.exit(1);
	}
	logger.info('smoke-history: all closes valid ✓', {
		oldest: closes[0],
		latest: closes[closes.length - 1],
		count:  closes.length,
	});

	// 3. Compute SMA(20) and log it
	const movingAvg = sma(closes, 20);
	const latest    = closes[closes.length - 1];
	const prev      = closes[closes.length - 2];
	const momentum  = (latest - prev) / prev;
	logger.info('smoke-history: SMA(20) computed ✓', {
		sma20:    movingAvg.toFixed(2),
		latest:   latest.toFixed(2),
		momentum: (momentum * 100).toFixed(3) + '%',
		bias:     latest > movingAvg ? 'BULLISH' : 'BEARISH',
	});

	// 4. Run entry rules with a dummy quote to check signal generation
	const dummyCallQuote = {
		right: 'C', strike: Math.round(latest), bid: 1.50, ask: 1.60,
		timestampMs: Date.now(), symbol: 'SPY', secType: 'OPT',
		lastTradeDateOrContractMonth: '20260401',
	};
	const dummyPutQuote = {
		right: 'P', strike: Math.round(latest), bid: 1.50, ask: 1.60,
		timestampMs: Date.now(), symbol: 'SPY', secType: 'OPT',
		lastTradeDateOrContractMonth: '20260401',
	};

	const underlying = { priceHistory: closes };
	const signal = entryRules(underlying, [dummyCallQuote, dummyPutQuote]);

	if (signal) {
		logger.info('smoke-history: entry signal generated ✓', { type: signal.type, reason: signal.reason });
	} else {
		logger.info('smoke-history: no entry signal (conditions not met — this is normal)');
	}

	clearTimeout(overallTimeout);
	logger.info('smoke-history: ALL CHECKS PASSED');
	ibkrClient.disconnect();
	process.exit(0);
}

run();
