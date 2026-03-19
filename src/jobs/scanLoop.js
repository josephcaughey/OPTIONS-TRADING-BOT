
import { scan } from '../strategy/scanner.js';
import riskManager from '../risk/riskManager.js';
import { isKillSwitchActive, activateKillSwitch } from '../risk/killSwitch.js';
import { submitLimitOrder } from '../broker/orders.js';
import { addOrder } from '../state/ordersStore.js';
import { addPosition, PositionState } from '../state/positionsStore.js';
import { logEvent } from '../state/journal.js';
import { logger } from '../utils/logger.js';
import { isMarketOpen, isNearMarketClose, nowMs } from '../utils/time.js';
import { midPrice } from '../utils/math.js';
import { SystemState } from '../broker/ibkrClient.js';
import config from '../config.js';
import crypto from 'crypto';

const MINUTES_BEFORE_CLOSE_BLOCK = 15; // do not enter new positions in last 15 min

/**
 * Execute one scan cycle. Called on interval by index.js.
 *
 * @param {Object} account - current account summary from ibkrClient.reqAccountSummary()
 * @param {string} systemState - current SystemState
 * @param {number[]} [priceHistory] - injectable price history for testing
 */
export async function scanLoop(account, systemState, priceHistory) {
	// 1. System state gate — only run when READY
	if (systemState !== SystemState.READY) {
		logger.info('scanLoop: skipping — system not READY', { state: systemState });
		return;
	}

	// 2. Kill switch gate
	if (isKillSwitchActive()) {
		logger.info('scanLoop: skipping — kill switch active');
		return;
	}

	// 3. Market hours gate
	if (!isMarketOpen()) {
		logger.info('scanLoop: skipping — market closed');
		return;
	}

	// 4. Near-close gate — don't open new positions in last 15 minutes
	if (isNearMarketClose(MINUTES_BEFORE_CLOSE_BLOCK)) {
		logger.info('scanLoop: skipping — within 15 minutes of market close');
		return;
	}

	// 5. Scan for signal
	let signal;
	try {
		signal = await scan(priceHistory);
	} catch (err) {
		logger.error('scanLoop: scan threw unexpectedly', { msg: err.message });
		return;
	}

	if (!signal) {
		logger.info('scanLoop: no signal this cycle');
		return;
	}

	logEvent({ event: 'SIGNAL_GENERATED', type: signal.type, strike: signal.contract.strike, reason: signal.reason });

	// 6. Risk approval
	const risk = riskManager(signal, account, config);
	if (!risk.approved) {
		logger.warn('scanLoop: trade rejected by risk manager', { reason: risk.reason });
		logEvent({ event: 'TRADE_REJECTED', reason: risk.reason });
		return;
	}

	// 7. Determine limit price — use ask (paying up for a fill on long options)
	const limitPrice = signal.ask;
	if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
		logger.error('scanLoop: invalid limit price derived from signal', { limitPrice });
		return;
	}

	// 8. Submit order
	let orderRecord;
	try {
		orderRecord = submitLimitOrder(signal.contract, 1, limitPrice, 'BUY', true);
	} catch (err) {
		logger.error('scanLoop: order submission failed', { msg: err.message });
		logEvent({ event: 'ORDER_SUBMISSION_FAILED', msg: err.message });
		// Check if this is a repeated API failure — could warrant kill switch
		return;
	}

	// 9. Persist order
	try {
		addOrder(orderRecord);
	} catch (err) {
		// Order is already submitted — log but don't abort
		logger.warn('scanLoop: order submitted but failed to persist to ordersStore', { msg: err.message, orderId: orderRecord.orderId });
	}

	// 10. Create position record in OPENING state
	const positionId = crypto.randomUUID();
	try {
		addPosition({
			id:          positionId,
			orderId:     orderRecord.orderId,
			state:       PositionState.OPENING,
			contract:    signal.contract,
			entryPrice:  limitPrice,
			size:        1,
			openedAt:    nowMs(),
		});
	} catch (err) {
		logger.error('scanLoop: failed to persist position', { msg: err.message });
	}

	logEvent({
		event:      'ORDER_SUBMITTED',
		orderId:    orderRecord.orderId,
		positionId,
		type:       signal.type,
		action:     'BUY',
		symbol:     signal.contract.symbol,
		strike:     signal.contract.strike,
		right:      signal.contract.right,
		expiry:     signal.contract.lastTradeDateOrContractMonth,
		limitPrice,
		reason:     signal.reason,
	});

	logger.info('scanLoop: order submitted', {
		orderId: orderRecord.orderId,
		symbol:  signal.contract.symbol,
		type:    signal.type,
		strike:  signal.contract.strike,
		expiry:  signal.contract.lastTradeDateOrContractMonth,
		limitPrice,
	});
}
