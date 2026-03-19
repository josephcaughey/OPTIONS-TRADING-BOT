
import dotenv from 'dotenv';
dotenv.config();

const config = {
	IB_HOST: process.env.IB_HOST,
	IB_PORT: parseInt(process.env.IB_PORT, 10),
	IB_CLIENT_ID: process.env.IB_CLIENT_ID,
	IB_ACCOUNT: process.env.IB_ACCOUNT,
	TICKER: process.env.TICKER || 'SPY',
	MAX_RISK_PER_TRADE: parseFloat(process.env.MAX_RISK_PER_TRADE),
	MAX_DAILY_LOSS: parseFloat(process.env.MAX_DAILY_LOSS),
	MAX_SPREAD: parseFloat(process.env.MAX_SPREAD),
	MIN_VOLUME: parseInt(process.env.MIN_VOLUME, 10),
	MIN_OPEN_INTEREST: parseInt(process.env.MIN_OPEN_INTEREST, 10),
	QUOTE_FRESHNESS_SEC: parseInt(process.env.QUOTE_FRESHNESS_SEC, 10),
	SCAN_INTERVAL_SEC: parseInt(process.env.SCAN_INTERVAL_SEC, 10),
	TAKE_PROFIT_PCT: parseFloat(process.env.TAKE_PROFIT_PCT),
	STOP_LOSS_PCT: parseFloat(process.env.STOP_LOSS_PCT),
	EXPIRY_EXIT_DAYS: parseInt(process.env.EXPIRY_EXIT_DAYS, 10),
	MIN_DTE: parseInt(process.env.MIN_DTE, 10),
	MAX_DTE: parseInt(process.env.MAX_DTE, 10),
};

function validateConfig(cfg) {
	for (const [key, value] of Object.entries(cfg)) {
		if (value === undefined || value === null || (typeof value === 'number' && isNaN(value))) {
			throw new Error(`Config validation error: ${key} is missing or invalid`);
		}
	}
}

validateConfig(config);

export default config;
