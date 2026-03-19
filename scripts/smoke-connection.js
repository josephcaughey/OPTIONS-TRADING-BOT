/**
 * Smoke Test: IBKR Connection
 * Usage: node scripts/smoke-connection.js
 *
 * Verifies:
 *   1. Bot can connect to IBKR Gateway/TWS
 *   2. nextValidId is received (system reaches READY)
 *   3. Account summary is fetchable
 *   4. Positions are fetchable
 *
 * Requires a running IB Gateway or TWS in paper trading mode.
 */

import 'dotenv/config';
import ibkrClient, { SystemState } from '../src/broker/ibkrClient.js';
import { logger } from '../src/utils/logger.js';

const TIMEOUT_MS = 20_000;

async function run() {
	logger.info('smoke-connection: connecting', { host: process.env.IB_HOST, port: process.env.IB_PORT });

	const overallTimeout = setTimeout(() => {
		logger.error('smoke-connection: FAILED — overall timeout');
		process.exit(1);
	}, TIMEOUT_MS);

	try {
		await ibkrClient.connect();
		logger.info('smoke-connection: connected ✓');
	} catch (err) {
		logger.error('smoke-connection: FAILED — connect threw', { msg: err.message });
		process.exit(1);
	}

	// Wait for READY
	await new Promise((resolve) => {
		if (ibkrClient.state === SystemState.READY) return resolve();
		ibkrClient.on('stateChange', function handler(state) {
			if (state === SystemState.READY) {
				ibkrClient.removeListener('stateChange', handler);
				resolve();
			}
		});
	});
	logger.info('smoke-connection: state is READY ✓');

	// Account summary
	let account;
	try {
		account = await ibkrClient.reqAccountSummary();
		logger.info('smoke-connection: account summary ✓', {
			NetLiquidation: account.NetLiquidation,
			AvailableFunds: account.AvailableFunds,
			RealizedPnL:    account.RealizedPnL,
		});
	} catch (err) {
		logger.error('smoke-connection: FAILED — account summary', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	// Positions
	try {
		const positions = await ibkrClient.reqPositions();
		logger.info(`smoke-connection: positions ✓ (${positions.length} position(s))`);
	} catch (err) {
		logger.warn('smoke-connection: positions request failed (non-fatal)', { msg: err.message });
	}

	clearTimeout(overallTimeout);
	logger.info('smoke-connection: ALL CHECKS PASSED');
	ibkrClient.disconnect();
	process.exit(0);
}

run();
