
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.js';
import { nowMs } from '../utils/time.js';

export const PositionState = {
	OPENING: 'OPENING',
	OPEN:    'OPEN',
	CLOSING: 'CLOSING',
	CLOSED:  'CLOSED',
	ERROR:   'ERROR',
};

const DATA_PATH = path.resolve('data/positions.json');

// Ensure data directory exists
fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });

function loadFromDisk() {
	try {
		if (!fs.existsSync(DATA_PATH)) return [];
		const raw = fs.readFileSync(DATA_PATH, 'utf8');
		return JSON.parse(raw);
	} catch (err) {
		logger.error('positionsStore: failed to load from disk', { msg: err.message });
		return [];
	}
}

function saveToDisk(positions) {
	try {
		fs.writeFileSync(DATA_PATH, JSON.stringify(positions, null, 2), 'utf8');
	} catch (err) {
		logger.error('positionsStore: failed to save to disk — activating kill switch', { msg: err.message });
		// Circular import avoided by dynamic import; persistence failure is fatal per spec
		import('../risk/killSwitch.js').then(({ activateKillSwitch }) => {
			activateKillSwitch('positionsStore persistence failure: ' + err.message);
		});
	}
}

let _positions = loadFromDisk();

/**
 * Add a new position record.
 * @param {Object} pos - must have a unique `id` field
 */
export function addPosition(pos) {
	if (!pos || !pos.id) throw new Error('addPosition: position must have an id');
	if (_positions.some(p => p.id === pos.id)) {
		throw new Error(`addPosition: position with id ${pos.id} already exists`);
	}
	const record = { ...pos, createdAt: nowMs(), updatedAt: nowMs() };
	_positions.push(record);
	saveToDisk(_positions);
	return { ...record };
}

/**
 * Get all positions in OPEN state.
 */
export function getOpenPositions() {
	return _positions.filter(p => p.state === PositionState.OPEN).map(p => ({ ...p }));
}

/**
 * Get all positions.
 */
export function getAllPositions() {
	return _positions.map(p => ({ ...p }));
}

/**
 * Update a position by id. Merges updates and bumps updatedAt.
 * Throws if id not found.
 */
export function updatePosition(id, updates) {
	const idx = _positions.findIndex(p => p.id === id);
	if (idx === -1) throw new Error(`updatePosition: position ${id} not found`);
	_positions[idx] = { ..._positions[idx], ...updates, updatedAt: nowMs() };
	saveToDisk(_positions);
	return { ..._positions[idx] };
}

/**
 * Returns count of currently open positions.
 */
export function openPositionCount() {
	return _positions.filter(p => p.state === PositionState.OPEN).length;
}
