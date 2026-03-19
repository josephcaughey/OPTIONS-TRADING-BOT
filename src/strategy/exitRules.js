
import { pctChange } from '../utils/math.js';
import { calcDTE } from '../utils/math.js';

/**
 * Evaluate exit conditions for an open position.
 * Returns an exit signal object or null.
 * No side effects — pure function.
 *
 * @param {Object} position - { id, entryPrice, contract, state, openedAt, ... }
 *   position.contract.lastTradeDateOrContractMonth - YYYYMMDD expiry string
 * @param {number} currentPrice - current mid-price of the option
 * @param {Object} cfg - { TAKE_PROFIT_PCT, STOP_LOSS_PCT, EXPIRY_EXIT_DAYS }
 * @param {Date} [now] - injectable for testing
 * @returns {{ type, reason } | null}
 */
export default function exitRules(position, currentPrice, cfg, now = new Date()) {
	if (!position || !currentPrice || !cfg) return null;

	const { entryPrice, contract } = position;

	if (!Number.isFinite(entryPrice) || entryPrice <= 0) return null;
	if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null;

	// 1. Take profit
	const change = pctChange(entryPrice, currentPrice);
	if (change >= cfg.TAKE_PROFIT_PCT) {
		return {
			type:   'TAKE_PROFIT',
			reason: `take profit reached — entry ${entryPrice}, current ${currentPrice}, change ${(change * 100).toFixed(2)}%`,
		};
	}

	// 2. Stop loss
	if (change <= -Math.abs(cfg.STOP_LOSS_PCT)) {
		return {
			type:   'STOP_LOSS',
			reason: `stop loss reached — entry ${entryPrice}, current ${currentPrice}, change ${(change * 100).toFixed(2)}%`,
		};
	}

	// 3. Time exit — close before expiry threshold
	if (contract?.lastTradeDateOrContractMonth) {
		let dte;
		try {
			dte = calcDTE(contract.lastTradeDateOrContractMonth, now);
		} catch {
			// If DTE can't be calculated, exit to be safe
			return {
				type:   'TIME_EXIT_ERROR',
				reason: 'could not calculate DTE — exiting as precaution',
			};
		}

		if (dte <= cfg.EXPIRY_EXIT_DAYS) {
			return {
				type:   'TIME_EXIT',
				reason: `${dte} DTE at or below exit threshold of ${cfg.EXPIRY_EXIT_DAYS} days`,
			};
		}
	}

	return null;
}
