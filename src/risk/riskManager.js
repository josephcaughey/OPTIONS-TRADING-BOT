
import { isKillSwitchActive, getKillSwitchReason } from './killSwitch.js';
import { openPositionCount } from '../state/positionsStore.js';
import { isStale } from '../utils/time.js';
import { spreadWidth } from '../utils/math.js';

/**
 * Evaluate a candidate trade signal against all risk rules.
 * Returns { approved: true } or { approved: false, reason: string }.
 * NEVER throws — a risk engine failure must return approved: false, not propagate.
 *
 * @param {Object} signal - { contract, type, bid, ask, timestampMs, ... }
 * @param {Object} account - { netLiquidation, realizedPnL, unrealizedPnL, ... }
 * @param {Object} cfg - the config object
 * @returns {{ approved: boolean, reason?: string }}
 */
export default function riskManager(signal, account, cfg) {
	try {
		return _evaluate(signal, account, cfg);
	} catch (err) {
		return { approved: false, reason: `riskManager internal error: ${err.message}` };
	}
}

function _evaluate(signal, account, cfg) {
	// 1. Kill switch — must be first check
	if (isKillSwitchActive()) {
		return { approved: false, reason: `kill switch active: ${getKillSwitchReason()}` };
	}

	// 2. Require all inputs
	if (!signal) {
		return { approved: false, reason: 'signal is null or undefined' };
	}
	if (!account) {
		return { approved: false, reason: 'account data is null or undefined' };
	}
	if (!cfg) {
		return { approved: false, reason: 'config is null or undefined' };
	}

	// 3. Ticker restriction — only the configured symbol
	if (!signal.contract) {
		return { approved: false, reason: 'signal has no contract' };
	}
	if (signal.contract.symbol !== cfg.TICKER) {
		return { approved: false, reason: `ticker ${signal.contract.symbol} is not the allowed symbol (${cfg.TICKER})` };
	}

	// 4. Only long options (BUY side)
	if (signal.action && signal.action !== 'BUY') {
		return { approved: false, reason: `only BUY (long) options are permitted — got action: ${signal.action}` };
	}

	// 5. Quote freshness — reject stale data
	if (!signal.timestampMs || !Number.isFinite(signal.timestampMs)) {
		return { approved: false, reason: 'signal has no valid timestampMs' };
	}
	if (isStale(signal.timestampMs, cfg.QUOTE_FRESHNESS_SEC)) {
		return { approved: false, reason: `quote is stale (age > ${cfg.QUOTE_FRESHNESS_SEC}s)` };
	}

	// 6. Bid/ask must be present and valid
	if (!Number.isFinite(signal.bid) || signal.bid <= 0) {
		return { approved: false, reason: `invalid bid: ${signal.bid}` };
	}
	if (!Number.isFinite(signal.ask) || signal.ask <= 0) {
		return { approved: false, reason: `invalid ask: ${signal.ask}` };
	}
	if (signal.bid > signal.ask) {
		return { approved: false, reason: `crossed market — bid ${signal.bid} > ask ${signal.ask}` };
	}

	// 7. Spread width
	const spread = spreadWidth(signal.bid, signal.ask);
	if (spread > cfg.MAX_SPREAD) {
		return { approved: false, reason: `spread ${spread} exceeds max allowed ${cfg.MAX_SPREAD}` };
	}

	// 8. Max open positions
	const openCount = openPositionCount();
	if (openCount >= 1) {
		return { approved: false, reason: `already have ${openCount} open position(s) — max is 1` };
	}

	// 9. Daily loss limit
	// account.realizedPnL is a string from IBKR API — parse it
	const dailyPnL = parseFloat(account.RealizedPnL ?? account.realizedPnL ?? 0);
	if (!Number.isFinite(dailyPnL)) {
		return { approved: false, reason: `cannot parse daily P&L from account data: ${account.RealizedPnL}` };
	}
	if (dailyPnL <= -Math.abs(cfg.MAX_DAILY_LOSS)) {
		return { approved: false, reason: `daily loss limit reached — P&L: ${dailyPnL}, limit: -${cfg.MAX_DAILY_LOSS}` };
	}

	// 10. Account net liquidation — must be positive and available
	const netLiq = parseFloat(account.NetLiquidation ?? account.netLiquidation ?? 0);
	if (!Number.isFinite(netLiq) || netLiq <= 0) {
		return { approved: false, reason: `invalid or zero net liquidation value: ${account.NetLiquidation}` };
	}

	// 11. Trade cost must not exceed MAX_RISK_PER_TRADE
	// Cost = ask price * 100 (one contract = 100 shares)
	const tradeCost = signal.ask * 100;
	if (tradeCost > cfg.MAX_RISK_PER_TRADE) {
		return { approved: false, reason: `trade cost $${tradeCost} exceeds MAX_RISK_PER_TRADE $${cfg.MAX_RISK_PER_TRADE}` };
	}

	// 12. Trade cost must not exceed available funds
	const availableFunds = parseFloat(account.AvailableFunds ?? account.availableFunds ?? 0);
	if (Number.isFinite(availableFunds) && availableFunds > 0 && tradeCost > availableFunds) {
		return { approved: false, reason: `trade cost $${tradeCost} exceeds available funds $${availableFunds}` };
	}

	return { approved: true };
}
