
import { getOpenPositions, updatePosition, PositionState } from '../state/positionsStore.js';
import exitRules from '../strategy/exitRules.js';
import { cancelOrder, submitLimitOrder, getActiveOrders } from '../broker/orders.js';
import { addOrder } from '../state/ordersStore.js';
import { logEvent } from '../state/journal.js';
import { fetchOptionQuotes } from '../broker/marketData.js';
import { midPrice } from '../utils/math.js';
import { logger } from '../utils/logger.js';
import { isKillSwitchActive } from '../risk/killSwitch.js';
import config from '../config.js';

/**
 * Check all open positions against exit rules and act on them.
 * - Fetches fresh quotes for each open position
 * - Evaluates exit conditions
 * - Submits SELL limit orders at mid-price for triggered exits
 * - Updates position state
 */
export async function manageOpenPositions() {
	if (isKillSwitchActive()) {
		logger.info('manageOpenPositions: kill switch active — skipping');
		return;
	}

	const positions = getOpenPositions();
	if (positions.length === 0) return;

	for (const pos of positions) {
		try {
			await evaluatePosition(pos);
		} catch (err) {
			logger.error('manageOpenPositions: error evaluating position', {
				positionId: pos.id,
				msg: err.message,
			});
			// Mark position ERROR so it doesn't silently loop
			updatePosition(pos.id, { state: PositionState.ERROR });
			logEvent({ event: 'POSITION_ERROR', positionId: pos.id, msg: err.message });
		}
	}
}

async function evaluatePosition(pos) {
	// Fetch fresh quote for this contract
	let quotes;
	try {
		quotes = await fetchOptionQuotes([pos.contract], config.QUOTE_FRESHNESS_SEC);
	} catch (err) {
		logger.warn('manageOpenPositions: could not fetch quote — skipping position', {
			positionId: pos.id, msg: err.message,
		});
		return;
	}

	if (quotes.length === 0 || quotes[0].bid == null || quotes[0].ask == null) {
		logger.warn('manageOpenPositions: incomplete quote — skipping position', { positionId: pos.id });
		return;
	}

	const quote = quotes[0];
	const currentPrice = midPrice(quote.bid, quote.ask);

	const exit = exitRules(pos, currentPrice, config);
	if (!exit) return;

	logger.info('manageOpenPositions: exit triggered', { positionId: pos.id, type: exit.type, reason: exit.reason });
	logEvent({ event: 'EXIT_TRIGGERED', positionId: pos.id, type: exit.type, reason: exit.reason, currentPrice });

	// Cancel any open entry order if still SUBMITTED (e.g. partial fill scenario)
	const activeOrders = getActiveOrders();
	const openEntryOrder = activeOrders.find(o => o.orderId === pos.orderId);
	if (openEntryOrder && ['SUBMITTED', 'PARTIALLY_FILLED'].includes(openEntryOrder.state)) {
		cancelOrder(openEntryOrder.orderId);
		logEvent({ event: 'ENTRY_ORDER_CANCELLED_ON_EXIT', orderId: openEntryOrder.orderId });
	}

	// Update position state to CLOSING
	updatePosition(pos.id, { state: PositionState.CLOSING });

	// Submit SELL limit order at mid-price
	const exitPrice = currentPrice;
	let exitOrder;
	try {
		exitOrder = submitLimitOrder(pos.contract, pos.size, exitPrice, 'SELL', true);
	} catch (err) {
		logger.error('manageOpenPositions: failed to submit exit order', { positionId: pos.id, msg: err.message });
		updatePosition(pos.id, { state: PositionState.ERROR });
		logEvent({ event: 'EXIT_ORDER_FAILED', positionId: pos.id, msg: err.message });
		return;
	}

	try {
		addOrder(exitOrder);
	} catch (err) {
		logger.warn('manageOpenPositions: exit order submitted but failed to persist', { msg: err.message });
	}

	updatePosition(pos.id, { exitOrderId: exitOrder.orderId, exitTrigger: exit.type });
	logEvent({
		event:        'EXIT_ORDER_SUBMITTED',
		positionId:   pos.id,
		exitOrderId:  exitOrder.orderId,
		exitTrigger:  exit.type,
		exitPrice,
		symbol:       pos.contract.symbol,
		strike:       pos.contract.strike,
		right:        pos.contract.right,
	});
}
