
import { bootstrap } from './bootstrap.js';
import { scanLoop } from './jobs/scanLoop.js';
import { manageOpenPositions } from './jobs/manageOpenPositions.js';
import ibkrClient from './broker/ibkrClient.js';
import { activateKillSwitch } from './risk/killSwitch.js';
import { logEvent } from './state/journal.js';
import { logger } from './utils/logger.js';
import config from './config.js';

let account = null;

async function main() {
	// Unhandled rejections should activate kill switch, not silently fail
	process.on('unhandledRejection', (reason) => {
		logger.fatal('unhandledRejection', { reason: String(reason) });
		activateKillSwitch('unhandledRejection: ' + String(reason));
	});
	process.on('uncaughtException', (err) => {
		logger.fatal('uncaughtException', { msg: err.message });
		activateKillSwitch('uncaughtException: ' + err.message);
		process.exit(1);
	});

	// Graceful shutdown
	process.on('SIGINT',  () => shutdown('SIGINT'));
	process.on('SIGTERM', () => shutdown('SIGTERM'));

	try {
		account = await bootstrap();
	} catch (err) {
		logger.fatal('startup failed — exiting', { msg: err.message });
		process.exit(1);
	}

	// Refresh account summary periodically so risk checks use fresh data
	setInterval(async () => {
		try {
			account = await ibkrClient.reqAccountSummary();
		} catch (err) {
			logger.warn('account summary refresh failed', { msg: err.message });
		}
	}, 60_000);

	// Main scan loop
	const scanIntervalMs = config.SCAN_INTERVAL_SEC * 1000;
	setInterval(() => {
		scanLoop(account, ibkrClient.state).catch(err => {
			logger.error('scanLoop error', { msg: err.message });
		});
	}, scanIntervalMs);

	// Position management loop — runs every 30 seconds
	setInterval(() => {
		manageOpenPositions().catch(err => {
			logger.error('manageOpenPositions error', { msg: err.message });
		});
	}, 30_000);

	logger.info('bot running', { scanIntervalSec: config.SCAN_INTERVAL_SEC });
}

async function shutdown(signal) {
	logger.info('shutdown signal received', { signal });
	logEvent({ event: 'SYSTEM_SHUTDOWN', signal });
	ibkrClient.disconnect();
	process.exit(0);
}

main();
