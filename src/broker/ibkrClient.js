
import IB from 'ib';
import MockIBKRClient from './mockIbkrClient.js';
import { EventEmitter } from 'events';
import config from '../config.js';
import { logger } from '../utils/logger.js';

export const SystemState = {
	DISCONNECTED:      'DISCONNECTED',
	CONNECTING:        'CONNECTING',
	CONNECTED:         'CONNECTED',
	READY:             'READY',
	TRADING_HALTED:    'TRADING_HALTED',
	KILL_SWITCH_ACTIVE: 'KILL_SWITCH_ACTIVE',
};

// Timeout for one-shot request/reply operations (ms)
const REQUEST_TIMEOUT_MS = 10_000;

class IBKRClient extends EventEmitter {
	constructor() {
		super();
		this.ib = new IB({
			host:     config.IB_HOST,
			port:     config.IB_PORT,
			clientId: parseInt(config.IB_CLIENT_ID, 10),
		});
		this._state        = SystemState.DISCONNECTED;
		this._nextValidId  = null;
		this._reconnecting = false;
		this._eventsRegistered = false;
		this._registerCoreEvents();
	}

	// -------------------------------------------------------------------------
	// State machine
	// -------------------------------------------------------------------------

	get state() { return this._state; }

	_setState(newState) {
		const prev = this._state;
		this._state = newState;
		logger.info('system state transition', { from: prev, to: newState });
		this.emit('stateChange', newState, prev);
	}

	// -------------------------------------------------------------------------
	// Core event wiring — called once; safe to call again on reconnect
	// -------------------------------------------------------------------------

	_registerCoreEvents() {
		if (this._eventsRegistered) return;
		this._eventsRegistered = true;

		this.ib.on('connected', () => {
			this._setState(SystemState.CONNECTED);
			this._reconnecting = false;
			// Request nextValidId immediately after connect so we're ready to trade
			this.ib.reqIds(1);
		});

		this.ib.on('disconnected', () => {
			this._setState(SystemState.DISCONNECTED);
			logger.warn('IBKR disconnected — scheduling reconnect');
			this._scheduleReconnect();
		});

		this.ib.on('nextValidId', (orderId) => {
			this._nextValidId = orderId;
			logger.info('nextValidId received', { orderId });
			if (this._state === SystemState.CONNECTED) {
				this._setState(SystemState.READY);
			}
			this.emit('nextValidId', orderId);
		});

		this.ib.on('error', (err, code, reqId) => {
			// IBKR passes code as either a number or an object {id, code}
			const numericCode = (typeof code === 'object' && code !== null) ? code.code : code;
			// IBKR sends informational "errors" with code 2xxx — don't treat as fatal
			const isInfo = numericCode >= 2100 && numericCode <= 2199;
			if (isInfo) {
				logger.info('IBKR info message', { code, reqId, msg: err?.message ?? err });
			} else {
				logger.error('IBKR error', { code, reqId, msg: err?.message ?? err });
				this.emit('ibkrError', { code, reqId, err });
			}
		});

		// Bubble order/execution events up so orders.js can subscribe
		this.ib.on('orderStatus', (...args) => this.emit('orderStatus', ...args));
		this.ib.on('openOrder',   (...args) => this.emit('openOrder',   ...args));
		this.ib.on('execDetails', (...args) => this.emit('execDetails', ...args));
	}

	// -------------------------------------------------------------------------
	// Connection management
	// -------------------------------------------------------------------------

	connect() {
		if (this._state !== SystemState.DISCONNECTED) {
			return Promise.resolve();
		}
		this._setState(SystemState.CONNECTING);
		return new Promise((resolve, reject) => {
			const timeout = setTimeout(() => {
				reject(new Error('IBKR connect timed out'));
			}, REQUEST_TIMEOUT_MS);

			this.ib.once('connected', () => {
				clearTimeout(timeout);
				resolve();
			});
			this.ib.once('error', (err) => {
				clearTimeout(timeout);
				reject(err);
			});

			this.ib.connect();
		});
	}

	disconnect() {
		this._eventsRegistered = false; // allow re-registration on next connect
		this.ib.disconnect();
	}

	_scheduleReconnect() {
		if (this._reconnecting) return;
		this._reconnecting = true;
		const delay = 5_000;
		logger.info(`reconnecting in ${delay}ms`);
		setTimeout(() => {
			this._reconnecting = false;
			this._setState(SystemState.DISCONNECTED);
			this.connect().catch((err) => {
				logger.error('reconnect attempt failed', { msg: err.message });
				this._scheduleReconnect();
			});
		}, delay);
	}

	// -------------------------------------------------------------------------
	// Order ID
	// -------------------------------------------------------------------------

	/**
	 * Returns the next valid order ID and increments the local counter.
	 * Throws if not yet received from the broker.
	 */
	getNextOrderId() {
		if (this._nextValidId === null) {
			throw new Error('getNextOrderId: nextValidId not yet received from broker');
		}
		const id = this._nextValidId;
		this._nextValidId += 1;
		return id;
	}

	// -------------------------------------------------------------------------
	// Account summary
	// -------------------------------------------------------------------------

	/**
	 * Fetches account summary tags and resolves with a plain object.
	 * Tags: NetLiquidation, AvailableFunds, DayTradesRemaining, UnrealizedPnL, RealizedPnL
	 *
	 * @returns {Promise<Object>}
	 */
	reqAccountSummary() {
		return new Promise((resolve, reject) => {
			const reqId = 1; // single-use request
			const result = {};
			const tags = 'NetLiquidation,AvailableFunds,UnrealizedPnL,RealizedPnL,DayTradesRemaining';

			const timeout = setTimeout(() => {
				this.ib.removeListener('accountSummary', onSummary);
				this.ib.removeListener('accountSummaryEnd', onEnd);
				reject(new Error('reqAccountSummary timed out'));
			}, REQUEST_TIMEOUT_MS);

			const onSummary = (rId, _account, tag, value) => {
				if (rId !== reqId) return;
				result[tag] = value;
			};
			const onEnd = (rId) => {
				if (rId !== reqId) return;
				clearTimeout(timeout);
				this.ib.removeListener('accountSummary', onSummary);
				this.ib.removeListener('accountSummaryEnd', onEnd);
				this.ib.cancelAccountSummary(reqId);
				resolve(result);
			};

			this.ib.on('accountSummary', onSummary);
			this.ib.on('accountSummaryEnd', onEnd);
			this.ib.reqAccountSummary(reqId, 'All', tags);
		});
	}

	// -------------------------------------------------------------------------
	// Positions
	// -------------------------------------------------------------------------

	/**
	 * Fetches all current positions and resolves with an array.
	 *
	 * @returns {Promise<Array>}
	 */
	reqPositions() {
		return new Promise((resolve, reject) => {
			const positions = [];

			const timeout = setTimeout(() => {
				this.ib.removeListener('position', onPosition);
				this.ib.removeListener('positionEnd', onEnd);
				reject(new Error('reqPositions timed out'));
			}, REQUEST_TIMEOUT_MS);

			const onPosition = (account, contract, pos, avgCost) => {
				positions.push({ account, contract, pos, avgCost });
			};
			const onEnd = () => {
				clearTimeout(timeout);
				this.ib.removeListener('position', onPosition);
				this.ib.removeListener('positionEnd', onEnd);
				this.ib.cancelPositions();
				resolve(positions);
			};

			this.ib.on('position', onPosition);
			this.ib.on('positionEnd', onEnd);
			this.ib.reqPositions();
		});
	}

	// -------------------------------------------------------------------------
	// Contract resolution
	// -------------------------------------------------------------------------

	/**
	 * Resolves a contract via reqContractDetails, returning the first match.
	 * Required before placing orders to obtain a valid conId.
	 *
	 * @param {Object} contract - built by contracts.js
	 * @returns {Promise<Object>} contractDetails
	 */
	reqContractDetails(contract) {
		return new Promise((resolve, reject) => {
			const reqId = Date.now() % 1_000_000; // unique enough for sequential calls
			let resolved = false;

			const timeout = setTimeout(() => {
				this.ib.removeListener('contractDetails', onDetails);
				this.ib.removeListener('contractDetailsEnd', onEnd);
				reject(new Error(`reqContractDetails timed out for ${contract.symbol} ${contract.right} ${contract.strike}`));
			}, REQUEST_TIMEOUT_MS);

			const onDetails = (rId, details) => {
				if (rId !== reqId) return;
				if (!resolved) {
					resolved = true;
					clearTimeout(timeout);
					this.ib.removeListener('contractDetails', onDetails);
					this.ib.removeListener('contractDetailsEnd', onEnd);
					// ib library nests the contract under details.summary
					resolve({ ...details, contract: details.summary });
				}
			};
			const onEnd = (rId) => {
				if (rId !== reqId) return;
				clearTimeout(timeout);
				this.ib.removeListener('contractDetails', onDetails);
				this.ib.removeListener('contractDetailsEnd', onEnd);
				if (!resolved) {
					reject(new Error(`No contract details found for ${contract.symbol} ${contract.right} ${contract.strike}`));
				}
			};

			this.ib.on('contractDetails', onDetails);
			this.ib.on('contractDetailsEnd', onEnd);
			this.ib.reqContractDetails(reqId, contract);
		});
	}

	// -------------------------------------------------------------------------
	// Historical data
	// -------------------------------------------------------------------------

	/**
	 * Fetch historical daily closing prices for a contract.
	 * Returns bars ordered oldest→newest.
	 *
	 * @param {Object} contract
	 * @param {string} durationStr  - e.g. '30 D', '3 M'
	 * @param {string} barSize      - e.g. '1 day'
	 * @param {string} whatToShow   - e.g. 'TRADES', 'MIDPOINT'
	 * @returns {Promise<Array<{ date, open, high, low, close, volume }>>}
	 */
	reqHistoricalData(contract, durationStr = '30 D', barSize = '1 day', whatToShow = 'TRADES') {
		return new Promise((resolve, reject) => {
			const reqId = Date.now() % 1_000_000;
			const bars = [];
			const HIST_TIMEOUT_MS = 30_000;

			const timeout = setTimeout(() => {
				this.ib.removeListener('historicalData', onBar);
				reject(new Error(`reqHistoricalData timed out for ${contract.symbol}`));
			}, HIST_TIMEOUT_MS);

			const onBar = (rId, date, open, high, low, close, volume) => {
				if (rId !== reqId) return;
				// Terminal marker — date starts with 'finished'
				if (typeof date === 'string' && date.startsWith('finished')) {
					clearTimeout(timeout);
					this.ib.removeListener('historicalData', onBar);
					resolve(bars);
					return;
				}
				// Only include valid bars (close > 0)
				if (Number.isFinite(close) && close > 0) {
					bars.push({ date, open, high, low, close, volume });
				}
			};

			this.ib.on('historicalData', onBar);
			// endDateTime = '' means now; useRTH = 1; formatDate = 1; keepUpToDate = false
			this.ib.reqHistoricalData(reqId, contract, '', durationStr, barSize, whatToShow, 1, 1, false);
		});
	}

	// -------------------------------------------------------------------------
	// Market data subscription
	// -------------------------------------------------------------------------

	/**
	 * Subscribe to market data ticks for a contract.
	 * Returns a function to cancel the subscription.
	 *
	 * @param {number} tickerId - unique ID for this subscription
	 * @param {Object} contract
	 * @param {Function} onTick - called with (field, value, attrib)
	 * @returns {Function} cancel
	 */
	subscribeMktData(tickerId, contract, onTick) {
		const onTickPrice = (tId, tickType, price, attrib) => {
			if (tId !== tickerId) return;
			onTick('price', tickType, price, attrib);
		};
		const onTickSize = (tId, tickType, size) => {
			if (tId !== tickerId) return;
			onTick('size', tickType, size);
		};

		this.ib.on('tickPrice', onTickPrice);
		this.ib.on('tickSize',  onTickSize);

		// snapshot=false for streaming; regulatorySnapshot=false for paper
		this.ib.reqMktData(tickerId, contract, '', false, false);

		return () => {
			this.ib.removeListener('tickPrice', onTickPrice);
			this.ib.removeListener('tickSize',  onTickSize);
			this.ib.cancelMktData(tickerId);
		};
	}

	// -------------------------------------------------------------------------
	// Order submission / cancellation
	// -------------------------------------------------------------------------

	/**
	 * Place an order. Caller must supply the orderId from getNextOrderId().
	 *
	 * @param {number} orderId
	 * @param {Object} contract
	 * @param {Object} order - { action, totalQuantity, orderType, lmtPrice, ... }
	 */
	placeOrder(orderId, contract, order) {
		this.ib.placeOrder(orderId, contract, order);
	}

	/**
	 * Cancel an open order by ID.
	 *
	 * @param {number} orderId
	 */
	cancelOrder(orderId) {
		this.ib.cancelOrder(orderId);
	}
}

const ibkrClient = process.env.USE_MOCK === 'true' ? new MockIBKRClient() : new IBKRClient();
export default ibkrClient;
