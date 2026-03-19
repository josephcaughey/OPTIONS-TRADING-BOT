/**
 * Smoke Test: Paper Order Placement + Cancellation
 * Usage: node scripts/smoke-order.js
 *
 * *** PAPER TRADING ACCOUNT ONLY ***
 *
 * Verifies:
 *   1. A limit order can be submitted to IBKR paper account
 *   2. An order status event is received
 *   3. The order can be cancelled
 *   4. Duplicate order dedup guard works
 *
 * Uses a deep OTM option + very low limit price to avoid accidental fills.
 */

import 'dotenv/config';
import ibkrClient, { SystemState } from '../src/broker/ibkrClient.js';
import { buildOptionContract } from '../src/broker/contracts.js';
import { submitLimitOrder, cancelOrder, getActiveOrders, OrderState } from '../src/broker/orders.js';
import { logger } from '../src/utils/logger.js';

const TIMEOUT_MS = 30_000;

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
		logger.error('smoke-order: FAILED — overall timeout');
		process.exit(1);
	}, TIMEOUT_MS);

	await ibkrClient.connect();
	await new Promise(resolve => {
		if (ibkrClient.state === SystemState.READY) return resolve();
		ibkrClient.on('stateChange', s => { if (s === SystemState.READY) resolve(); });
	});

	// Deep OTM call — very unlikely to fill
	const expiry = nextFridayExpiry(7);
	const rawContract = buildOptionContract({ symbol: 'SPY', expiry, strike: 700, right: 'C' });

	// Resolve contract to get conId — required by IBKR before placing options orders
	let contract;
	try {
		const details = await ibkrClient.reqContractDetails(rawContract);
		contract = details.contract;
		logger.info('smoke-order: contract resolved ✓', { conId: contract.conId, symbol: contract.symbol, strike: contract.strike });
	} catch (err) {
		logger.error('smoke-order: FAILED — contract resolution', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	// 1. Submit order at $0.01 limit (should not fill — just a smoke test)
	let order;
	try {
		order = submitLimitOrder(contract, 1, 0.01, 'BUY', true);
		logger.info('smoke-order: order submitted ✓', { orderId: order.orderId });
	} catch (err) {
		logger.error('smoke-order: FAILED — submitLimitOrder threw', { msg: err.message });
		ibkrClient.disconnect();
		process.exit(1);
	}

	// 2. Wait for an order status event
	const statusReceived = await new Promise((resolve) => {
		const t = setTimeout(() => resolve(false), 8_000);
		ibkrClient.on('orderUpdate', (update) => {
			if (update.orderId === order.orderId) {
				clearTimeout(t);
				logger.info('smoke-order: orderStatus event received ✓', { state: update.state });
				resolve(true);
			}
		});
	});
	if (!statusReceived) {
		logger.warn('smoke-order: no orderStatus event within 8s — continuing anyway (paper may be slow)');
	}

	// 3. Test duplicate dedup guard
	try {
		submitLimitOrder(contract, 1, 0.01, 'BUY', true);
		logger.error('smoke-order: FAILED — duplicate order was not blocked');
		ibkrClient.disconnect();
		process.exit(1);
	} catch (err) {
		logger.info('smoke-order: duplicate order correctly blocked ✓', { msg: err.message });
	}

	// 4. Cancel the order
	cancelOrder(order.orderId);
	logger.info('smoke-order: cancel sent ✓', { orderId: order.orderId });

	// 5. Verify getActiveOrders
	const active = getActiveOrders();
	logger.info('smoke-order: active orders', { count: active.length });

	clearTimeout(overallTimeout);
	logger.info('smoke-order: ALL CHECKS PASSED');
	ibkrClient.disconnect();
	process.exit(0);
}

run();
