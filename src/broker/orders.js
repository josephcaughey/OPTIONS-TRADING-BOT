
import ibkrClient from './ibkrClient.js';
import { logger } from '../utils/logger.js';
import { nowMs } from '../utils/time.js';

// Valid order states — exported so other modules can reference them
export const OrderState = {
	PENDING_APPROVAL:  'PENDING_APPROVAL',
	APPROVED:          'APPROVED',
	SUBMITTED:         'SUBMITTED',
	PARTIALLY_FILLED:  'PARTIALLY_FILLED',
	FILLED:            'FILLED',
	CANCELLED:         'CANCELLED',
	REJECTED:          'REJECTED',
};

// In-flight orders keyed by orderId — used to dedup and track lifecycle
// (ordersStore handles persistence; this is the hot in-memory map)
const _activeOrders = new Map();

// Wire IBKR order events once
ibkrClient.on('orderStatus', (orderId, status, filled, remaining, avgFillPrice) => {
	const order = _activeOrders.get(orderId);
	if (!order) return; // not our order

	const ibkrToState = {
		Submitted:        OrderState.SUBMITTED,
		PreSubmitted:     OrderState.SUBMITTED,
		PartiallyFilled:  OrderState.PARTIALLY_FILLED,
		Filled:           OrderState.FILLED,
		Cancelled:        OrderState.CANCELLED,
		ApiCancelled:     OrderState.CANCELLED,
		Inactive:         OrderState.REJECTED,
	};

	const newState = ibkrToState[status];
	if (newState && newState !== order.state) {
		order.state        = newState;
		order.filled       = filled;
		order.remaining    = remaining;
		order.avgFillPrice = avgFillPrice;
		order.updatedAt    = nowMs();
		logger.info('order state updated', { orderId, status: newState, filled, avgFillPrice });
		ibkrClient.emit('orderUpdate', { ...order });
	}
});

ibkrClient.on('execDetails', (reqId, contract, execution) => {
	const order = _activeOrders.get(execution.orderId);
	if (!order) return;
	order.executions = order.executions ?? [];
	order.executions.push(execution);
	order.updatedAt = nowMs();
	logger.info('execution received', { orderId: execution.orderId, shares: execution.shares, price: execution.price });
});

// -------------------------------------------------------------------------
// Public API
// -------------------------------------------------------------------------

/**
 * Submit a limit order. Requires prior risk approval.
 * Throws if riskApproved is not explicitly true.
 *
 * @param {Object} contract  - fully resolved contract from contracts.js
 * @param {number} quantity  - number of contracts (must be positive integer)
 * @param {number} limitPrice - limit price in dollars (must be positive finite)
 * @param {'BUY'|'SELL'} action
 * @param {boolean} riskApproved - must be explicitly true
 * @returns {{ orderId, contract, quantity, limitPrice, action, state, submittedAt }}
 */
export function submitLimitOrder(contract, quantity, limitPrice, action, riskApproved) {
	if (riskApproved !== true) {
		throw new Error('submitLimitOrder: riskApproved must be explicitly true — do not bypass the risk manager');
	}
	if (!contract || typeof contract !== 'object') {
		throw new Error('submitLimitOrder: contract is required');
	}
	if (!Number.isInteger(quantity) || quantity <= 0) {
		throw new Error(`submitLimitOrder: quantity must be a positive integer, got ${quantity}`);
	}
	if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
		throw new Error(`submitLimitOrder: limitPrice must be a positive finite number, got ${limitPrice}`);
	}
	if (action !== 'BUY' && action !== 'SELL') {
		throw new Error(`submitLimitOrder: action must be 'BUY' or 'SELL', got ${action}`);
	}

	const orderId = ibkrClient.getNextOrderId();

	// Dedup: reject if an identical active order already exists
	for (const existing of _activeOrders.values()) {
		const isActive = existing.state === OrderState.SUBMITTED || existing.state === OrderState.PARTIALLY_FILLED;
		const isSame   = (
			existing.contract.symbol  === contract.symbol &&
			existing.contract.strike  === contract.strike &&
			existing.contract.right   === contract.right  &&
			existing.contract.lastTradeDateOrContractMonth === contract.lastTradeDateOrContractMonth &&
			existing.action === action
		);
		if (isActive && isSame) {
			throw new Error(
				`submitLimitOrder: duplicate order blocked — ${action} ${contract.symbol} ${contract.right} ${contract.strike} already active (orderId ${existing.orderId})`
			);
		}
	}

	const ibkrOrder = {
		action,
		totalQuantity: quantity,
		orderType:     'LMT',
		lmtPrice:      limitPrice,
		transmit:      true,
		tif:           'DAY', // day order — cancel at close
	};

	ibkrClient.placeOrder(orderId, contract, ibkrOrder);

	const record = {
		orderId,
		contract,
		quantity,
		limitPrice,
		action,
		state:       OrderState.SUBMITTED,
		submittedAt: nowMs(),
		updatedAt:   nowMs(),
		filled:      0,
		remaining:   quantity,
		avgFillPrice: null,
		executions:  [],
	};

	_activeOrders.set(orderId, record);
	logger.info('limit order submitted', { orderId, action, symbol: contract.symbol, strike: contract.strike, right: contract.right, limitPrice, quantity });
	return { ...record };
}

/**
 * Cancel an order by ID.
 * No-ops if the order is already in a terminal state.
 *
 * @param {number} orderId
 */
export function cancelOrder(orderId) {
	const order = _activeOrders.get(orderId);
	if (!order) {
		logger.warn('cancelOrder: orderId not found in active orders', { orderId });
		return;
	}
	const terminal = [OrderState.FILLED, OrderState.CANCELLED, OrderState.REJECTED];
	if (terminal.includes(order.state)) {
		logger.info('cancelOrder: order already in terminal state — skipping', { orderId, state: order.state });
		return;
	}
	ibkrClient.cancelOrder(orderId);
	order.state     = OrderState.CANCELLED;
	order.updatedAt = nowMs();
	logger.info('cancel sent for order', { orderId });
}

/**
 * Cancel all non-terminal orders. Used by kill switch.
 */
export function cancelAllActiveOrders() {
	for (const [orderId, order] of _activeOrders.entries()) {
		const terminal = [OrderState.FILLED, OrderState.CANCELLED, OrderState.REJECTED];
		if (!terminal.includes(order.state)) {
			cancelOrder(orderId);
		}
	}
}

/**
 * Returns a copy of all tracked active orders.
 * @returns {Object[]}
 */
export function getActiveOrders() {
	return Array.from(_activeOrders.values()).map(o => ({ ...o }));
}
