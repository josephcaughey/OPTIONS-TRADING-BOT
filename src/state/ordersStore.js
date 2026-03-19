
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.js';
import { nowMs } from '../utils/time.js';

export const OrderState = {
	PENDING_APPROVAL:  'PENDING_APPROVAL',
	APPROVED:          'APPROVED',
	SUBMITTED:         'SUBMITTED',
	PARTIALLY_FILLED:  'PARTIALLY_FILLED',
	FILLED:            'FILLED',
	CANCELLED:         'CANCELLED',
	REJECTED:          'REJECTED',
};

const DATA_PATH = path.resolve('data/orders.json');

fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });

function loadFromDisk() {
	try {
		if (!fs.existsSync(DATA_PATH)) return [];
		const raw = fs.readFileSync(DATA_PATH, 'utf8');
		return JSON.parse(raw);
	} catch (err) {
		logger.error('ordersStore: failed to load from disk', { msg: err.message });
		return [];
	}
}

function saveToDisk(orders) {
	try {
		fs.writeFileSync(DATA_PATH, JSON.stringify(orders, null, 2), 'utf8');
	} catch (err) {
		logger.error('ordersStore: failed to save to disk — activating kill switch', { msg: err.message });
		import('../risk/killSwitch.js').then(({ activateKillSwitch }) => {
			activateKillSwitch('ordersStore persistence failure: ' + err.message);
		});
	}
}

let _orders = loadFromDisk();

/**
 * Add a new order record.
 */
export function addOrder(order) {
	if (!order || !order.orderId) throw new Error('addOrder: order must have an orderId');
	if (_orders.some(o => o.orderId === order.orderId)) {
		throw new Error(`addOrder: order with orderId ${order.orderId} already exists`);
	}
	const record = { ...order, createdAt: nowMs(), updatedAt: nowMs() };
	_orders.push(record);
	saveToDisk(_orders);
	return { ...record };
}

/**
 * Get orders filtered by state.
 */
export function getOrdersByState(state) {
	return _orders.filter(o => o.state === state).map(o => ({ ...o }));
}

/**
 * Get all orders.
 */
export function getAllOrders() {
	return _orders.map(o => ({ ...o }));
}

/**
 * Update an order by orderId. Throws if not found.
 */
export function updateOrder(orderId, updates) {
	const idx = _orders.findIndex(o => o.orderId === orderId);
	if (idx === -1) throw new Error(`updateOrder: order ${orderId} not found`);
	_orders[idx] = { ..._orders[idx], ...updates, updatedAt: nowMs() };
	saveToDisk(_orders);
	return { ..._orders[idx] };
}
