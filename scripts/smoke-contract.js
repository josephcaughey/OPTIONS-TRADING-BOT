/**
 * Smoke Test: Contract Resolution
 * Usage: node scripts/smoke-contract.js
 *
 * Verifies:
 *   1. SPY stock contract resolves via reqContractDetails
 *   2. A sample SPY option contract resolves
 *   3. buildOptionContract validation works end-to-end
 */

import 'dotenv/config';
import ibkrClient, { SystemState } from '../src/broker/ibkrClient.js';
import { buildStockContract, buildOptionContract } from '../src/broker/contracts.js';
import { calcDTE } from '../src/utils/math.js';
import { logger } from '../src/utils/logger.js';

const TIMEOUT_MS = 30_000;

// Find next Friday at least 7 days out
function nextFridayExpiry(minDTE = 7) {
	const now = new Date();
	for (let i = minDTE; i <= minDTE + 7; i++) {
		const d = new Date(now);
		d.setUTCDate(d.getUTCDate() + i);
		if (d.getUTCDay() === 5) {
			const y = d.getUTCFullYear();
			const m = String(d.getUTCMonth() + 1).padStart(2, '0');
			const day = String(d.getUTCDate()).padStart(2, '0');
			return `${y}${m}${day}`;
		}
	}
	throw new Error('could not find Friday in window');
}

async function run() {
	const overallTimeout = setTimeout(() => {
		logger.error('smoke-contract: FAILED — overall timeout');
		process.exit(1);
	}, TIMEOUT_MS);

	await ibkrClient.connect();
	await new Promise(resolve => {
		if (ibkrClient.state === SystemState.READY) return resolve();
		ibkrClient.on('stateChange', s => { if (s === SystemState.READY) resolve(); });
	});

	// 1. Resolve SPY stock
	const stockContract = buildStockContract('SPY');
	try {
		const details = await ibkrClient.reqContractDetails(stockContract);
		logger.info('smoke-contract: SPY stock resolved ✓', {
			conId:    details.contract?.conId,
			symbol:   details.contract?.symbol,
			exchange: details.contract?.primaryExch,
		});
	} catch (err) {
		logger.error('smoke-contract: FAILED — SPY stock resolution', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	// 2. Resolve a sample SPY option
	const expiry = nextFridayExpiry(7);
	logger.info(`smoke-contract: using expiry ${expiry} (${calcDTE(expiry)} DTE)`);

	const optionContract = buildOptionContract({ symbol: 'SPY', expiry, strike: 500, right: 'C' });
	try {
		const details = await ibkrClient.reqContractDetails(optionContract);
		logger.info('smoke-contract: SPY option resolved ✓', {
			conId:       details.contract?.conId,
			strike:      details.contract?.strike,
			right:       details.contract?.right,
			lastTrade:   details.contract?.lastTradeDateOrContractMonth,
			multiplier:  details.contract?.multiplier,
		});
	} catch (err) {
		logger.error('smoke-contract: FAILED — SPY option resolution', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	clearTimeout(overallTimeout);
	logger.info('smoke-contract: ALL CHECKS PASSED');
	ibkrClient.disconnect();
	process.exit(0);
}

run();
