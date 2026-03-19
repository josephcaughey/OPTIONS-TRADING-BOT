
/**
 * Mock IBKR client — same interface as IBKRClient.
 * Activated via USE_MOCK=true in .env.
 * Scenario controlled by MOCK_SCENARIO=BEARISH|BULLISH|FLAT (default: BEARISH).
 *
 * Simulates:
 *   - Instant connect → READY
 *   - $100k paper account
 *   - 30 days of SPY historical closes matching the scenario
 *   - Realistic SPY option bid/ask quotes (spread < MAX_SPREAD, volume/OI above minimums)
 *   - Order submission acknowledgement (Submitted status, no fills)
 *   - Order cancellation
 */

import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';

// Duplicate SystemState to avoid circular import with ibkrClient.js
export const SystemState = {
	DISCONNECTED:       'DISCONNECTED',
	CONNECTING:         'CONNECTING',
	CONNECTED:          'CONNECTED',
	READY:              'READY',
	TRADING_HALTED:     'TRADING_HALTED',
	KILL_SWITCH_ACTIVE: 'KILL_SWITCH_ACTIVE',
};

const SCENARIO   = (process.env.MOCK_SCENARIO || 'BEARISH').toUpperCase();
const BASE_PRICE = parseFloat(process.env.MOCK_BASE_PRICE || '560');

// IBKR tick type constants (subset)
const TickType = { BID: 1, ASK: 2, LAST: 4, VOLUME: 8, OPEN_INTEREST: 22 };

// ---------------------------------------------------------------------------
// Price history generation
// ---------------------------------------------------------------------------

/**
 * Generate 30 daily closing prices matching the scenario.
 * Ensures the last price and momentum satisfy entryRules conditions.
 */
function generateCloses(scenario, base) {
	const closes = [];
	let price = base;

	// Shape the drift so SMA(20) vs latest matches the scenario
	const drift = scenario === 'BULLISH' ? 0.40
		: scenario === 'BEARISH' ? -0.40
		: 0;

	for (let i = 0; i < 30; i++) {
		const noise = (seededRandom(i) - 0.5) * 1.5; // ±$0.75 noise
		price = Math.max(price + drift + noise, 1);
		closes.push(parseFloat(price.toFixed(2)));
	}

	// For FLAT, guarantee momentum is zero by making last two prices identical
	if (scenario === 'FLAT') {
		closes[closes.length - 1] = closes[closes.length - 2];
	}

	return closes;
}

// Deterministic pseudo-random (LCG) so tests are reproducible
function seededRandom(seed) {
	const x = Math.sin(seed + 1) * 10000;
	return x - Math.floor(x);
}

// ---------------------------------------------------------------------------
// Option quote generation
// ---------------------------------------------------------------------------

/**
 * Generate a realistic bid/ask for an option contract.
 * Prices are higher for ATM, lower for OTM. Spread stays under 0.15.
 */
function generateOptionQuote(contract, underlyingPrice) {
	const distance = Math.abs(contract.strike - underlyingPrice);
	const isCall = contract.right === 'C';

	// Base premium by distance from ATM (rough approximation)
	let mid;
	if (distance <= 1)      mid = 3.00;
	else if (distance <= 2) mid = 2.00;
	else if (distance <= 3) mid = 1.20;
	else if (distance <= 5) mid = 0.60;
	else                    mid = 0.25;

	// Scenario bias: make the "right" side more expensive
	if (SCENARIO === 'BEARISH' && !isCall) mid *= 1.3;
	if (SCENARIO === 'BULLISH' && isCall)  mid *= 1.3;

	const halfSpread = 0.06;
	const bid = parseFloat((mid - halfSpread).toFixed(2));
	const ask = parseFloat((mid + halfSpread).toFixed(2));

	return { bid, ask, last: mid, volume: 500, openInterest: 8000 };
}

// ---------------------------------------------------------------------------
// MockIBKRClient
// ---------------------------------------------------------------------------

export default class MockIBKRClient extends EventEmitter {
	constructor() {
		super();
		this._state       = SystemState.DISCONNECTED;
		this._nextValidId = 1;
		this._closes      = generateCloses(SCENARIO, BASE_PRICE);
		this._currentPrice = this._closes[this._closes.length - 1];
		logger.info('MockIBKRClient: initialized', { scenario: SCENARIO, basePrice: BASE_PRICE, currentPrice: this._currentPrice });
	}

	// -------------------------------------------------------------------------
	// State
	// -------------------------------------------------------------------------

	get state() { return this._state; }

	_setState(s) {
		const prev = this._state;
		this._state = s;
		logger.info('system state transition', { from: prev, to: s });
		this.emit('stateChange', s, prev);
	}

	// -------------------------------------------------------------------------
	// Connection
	// -------------------------------------------------------------------------

	connect() {
		this._setState(SystemState.CONNECTING);
		return new Promise(resolve => {
			setTimeout(() => {
				this._setState(SystemState.CONNECTED);
				// Simulate nextValidId arriving
				setTimeout(() => {
					this._nextValidId = 1;
					logger.info('nextValidId received', { orderId: this._nextValidId });
					this._setState(SystemState.READY);
					this.emit('nextValidId', this._nextValidId);
					resolve();
				}, 50);
			}, 50);
		});
	}

	disconnect() {
		this._setState(SystemState.DISCONNECTED);
	}

	// -------------------------------------------------------------------------
	// Order ID
	// -------------------------------------------------------------------------

	getNextOrderId() {
		if (this._nextValidId === null) throw new Error('getNextOrderId: nextValidId not yet received');
		return this._nextValidId++;
	}

	// -------------------------------------------------------------------------
	// Account
	// -------------------------------------------------------------------------

	reqAccountSummary() {
		return Promise.resolve({
			NetLiquidation:    '100000.00',
			AvailableFunds:    '100000.00',
			RealizedPnL:       '0.00',
			UnrealizedPnL:     '0.00',
			DayTradesRemaining: '3',
		});
	}

	// -------------------------------------------------------------------------
	// Positions
	// -------------------------------------------------------------------------

	reqPositions() {
		return Promise.resolve([]);
	}

	// -------------------------------------------------------------------------
	// Contract resolution
	// -------------------------------------------------------------------------

	reqContractDetails(contract) {
		return new Promise(resolve => {
			setTimeout(() => {
				resolve({
					contract: {
						...contract,
						conId:       Math.floor(Math.random() * 1_000_000_000),
						localSymbol: `${contract.symbol}${contract.lastTradeDateOrContractMonth || ''}${contract.right || ''}${contract.strike || ''}`,
						primaryExch: 'ARCA',
					},
				});
			}, 100);
		});
	}

	// -------------------------------------------------------------------------
	// Historical data
	// -------------------------------------------------------------------------

	reqHistoricalData(contract, _durationStr, _barSize, _whatToShow) {
		return new Promise(resolve => {
			setTimeout(() => {
				const bars = this._closes.map((close, i) => {
					const d = new Date();
					d.setUTCDate(d.getUTCDate() - (this._closes.length - i));
					const y = d.getUTCFullYear();
					const m = String(d.getUTCMonth() + 1).padStart(2, '0');
					const day = String(d.getUTCDate()).padStart(2, '0');
					return {
						date:   `${y}${m}${day}`,
						open:   close - 0.5,
						high:   close + 1.0,
						low:    close - 1.0,
						close,
						volume: 80_000_000,
					};
				});
				logger.info('MockIBKRClient: historical data returned', { bars: bars.length, scenario: SCENARIO });
				resolve(bars);
			}, 200);
		});
	}

	// -------------------------------------------------------------------------
	// Market data (streaming ticks)
	// -------------------------------------------------------------------------

	subscribeMktData(tickerId, contract, onTick) {
		const isOption = contract.secType === 'OPT';
		let cancelled = false;

		setTimeout(() => {
			if (cancelled) return;

			if (isOption) {
				const q = generateOptionQuote(contract, this._currentPrice);
				onTick('price', TickType.BID,  q.bid,  {});
				onTick('price', TickType.ASK,  q.ask,  {});
				onTick('price', TickType.LAST, q.last, {});
				onTick('size',  TickType.VOLUME,        q.volume);
				onTick('size',  TickType.OPEN_INTEREST, q.openInterest);
			} else {
				// Underlying (SPY stock) quote
				const price = this._currentPrice;
				onTick('price', TickType.BID,  parseFloat((price - 0.01).toFixed(2)), {});
				onTick('price', TickType.ASK,  parseFloat((price + 0.01).toFixed(2)), {});
				onTick('price', TickType.LAST, price, {});
				onTick('size',  TickType.VOLUME, 80_000_000);
			}
		}, 100);

		return () => { cancelled = true; };
	}

	// -------------------------------------------------------------------------
	// Orders
	// -------------------------------------------------------------------------

	placeOrder(orderId, contract, order) {
		// Simulate order acknowledgement after 300ms
		setTimeout(() => {
			logger.info('MockIBKRClient: order acknowledged', { orderId, action: order.action });
			this.emit('orderStatus', orderId, 'Submitted', 0, order.totalQuantity, order.lmtPrice, 0, 0, 0, '', '');
			this.emit('orderUpdate', {
				orderId,
				state:       'SUBMITTED',
				filled:      0,
				remaining:   order.totalQuantity,
				avgFillPrice: null,
				updatedAt:   Date.now(),
			});
		}, 300);
	}

	cancelOrder(orderId) {
		setTimeout(() => {
			logger.info('MockIBKRClient: order cancelled', { orderId });
			this.emit('orderStatus', orderId, 'Cancelled', 0, 0, 0, 0, 0, 0, '', '');
		}, 100);
	}

	// -------------------------------------------------------------------------
	// Stubs for unused methods
	// -------------------------------------------------------------------------

	on(event, listener)             { return super.on(event, listener); }
	removeListener(event, listener) { return super.removeListener(event, listener); }
}
