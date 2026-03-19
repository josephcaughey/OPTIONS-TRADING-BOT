
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.js';
import { nowMs } from '../utils/time.js';

const DATA_PATH = path.resolve('data/journal.jsonl');

fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });

/**
 * Append a structured event to the journal (newline-delimited JSON).
 * JSONL format is append-only and survives partial writes better than a JSON array.
 * On write failure: logs fatal and activates kill switch (per spec).
 *
 * @param {Object} event - must have at minimum an `event` string field
 */
export function logEvent(event) {
	if (!event || typeof event.event !== 'string') {
		throw new Error('logEvent: event must be an object with an `event` string field');
	}
	const record = { ...event, timestampMs: nowMs(), timestamp: new Date().toISOString() };
	const line   = JSON.stringify(record) + '\n';
	try {
		fs.appendFileSync(DATA_PATH, line, 'utf8');
	} catch (err) {
		logger.fatal('journal write failed — activating kill switch', { msg: err.message });
		import('../risk/killSwitch.js').then(({ activateKillSwitch }) => {
			activateKillSwitch('journal persistence failure: ' + err.message);
		});
	}
}

/**
 * Read all journal entries (for diagnostics / smoke tests).
 * Returns an array of parsed objects.
 */
export function readJournal() {
	try {
		if (!fs.existsSync(DATA_PATH)) return [];
		return fs.readFileSync(DATA_PATH, 'utf8')
			.split('\n')
			.filter(line => line.trim())
			.map(line => JSON.parse(line));
	} catch (err) {
		logger.error('readJournal: failed to read journal', { msg: err.message });
		return [];
	}
}
