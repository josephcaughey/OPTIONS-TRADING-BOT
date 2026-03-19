
import ibkrClient, { SystemState } from './broker/ibkrClient.js';
import { activateKillSwitch } from './risk/killSwitch.js';
import { logEvent } from './state/journal.js';
import { logger } from './utils/logger.js';
import config from './config.js';

const READY_TIMEOUT_MS = 30_000;

/**
 * Full startup sequence:
 * 1. Connect to IBKR
 * 2. Wait for READY state (nextValidId received)
 * 3. Fetch and validate account summary
 * 4. Fetch and log current positions
 *
 * Throws on any failure — caller (index.js) must exit.
 *
 * @returns {Promise<Object>} account - the account summary object
 */
export async function bootstrap() {
	logger.info('bootstrap: starting', { host: config.IB_HOST, port: config.IB_PORT });

	// 1. Connect
	try {
		await ibkrClient.connect();
	} catch (err) {
		logger.fatal('bootstrap: failed to connect to IBKR', { msg: err.message });
		throw err;
	}

	// 2. Wait for READY (nextValidId triggers the READY transition)
	await waitForReady();

	logger.info('bootstrap: IBKR connection ready');
	logEvent({ event: 'SYSTEM_STARTED', host: config.IB_HOST, port: config.IB_PORT });

	// 3. Fetch account summary
	let account;
	try {
		account = await ibkrClient.reqAccountSummary();
		logger.info('bootstrap: account summary received', {
			NetLiquidation: account.NetLiquidation,
			AvailableFunds: account.AvailableFunds,
			RealizedPnL:    account.RealizedPnL,
		});
		logEvent({ event: 'ACCOUNT_SUMMARY', ...account });
	} catch (err) {
		logger.fatal('bootstrap: failed to fetch account summary', { msg: err.message });
		throw err;
	}

	// 4. Validate account has positive net liquidation
	const netLiq = parseFloat(account.NetLiquidation ?? 0);
	if (!Number.isFinite(netLiq) || netLiq <= 0) {
		const msg = `bootstrap: NetLiquidation is ${account.NetLiquidation} — refusing to start`;
		logger.fatal(msg);
		throw new Error(msg);
	}

	// 5. Fetch current positions (resync on restart)
	try {
		const positions = await ibkrClient.reqPositions();
		logger.info('bootstrap: positions synced', { count: positions.length });
		logEvent({ event: 'POSITIONS_SYNCED', count: positions.length, positions });
	} catch (err) {
		// Non-fatal: positions may be empty on fresh start
		logger.warn('bootstrap: failed to fetch positions — proceeding with caution', { msg: err.message });
	}

	// 6. Wire kill switch triggers to repeated IBKR errors
	let consecutiveErrors = 0;
	ibkrClient.on('ibkrError', ({ code }) => {
		// Error codes 1xxx are typically connection-level
		if (code >= 1000 && code < 2000) {
			consecutiveErrors++;
			if (consecutiveErrors >= 3) {
				activateKillSwitch(`3 consecutive IBKR errors (code ${code})`);
				logEvent({ event: 'KILL_SWITCH_ACTIVATED', reason: `repeated IBKR errors (code ${code})` });
			}
		}
	});
	ibkrClient.on('orderUpdate', () => { consecutiveErrors = 0; }); // reset on success

	logger.info('bootstrap: complete — system is READY');
	return account;
}

function waitForReady() {
	return new Promise((resolve, reject) => {
		if (ibkrClient.state === SystemState.READY) {
			return resolve();
		}
		const timeout = setTimeout(() => {
			reject(new Error(`bootstrap: timed out waiting for READY state after ${READY_TIMEOUT_MS}ms`));
		}, READY_TIMEOUT_MS);

		ibkrClient.on('stateChange', function handler(newState) {
			if (newState === SystemState.READY) {
				clearTimeout(timeout);
				ibkrClient.removeListener('stateChange', handler);
				resolve();
			}
		});
	});
}
