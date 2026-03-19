
function log(level, msg, meta) {
	const entry = { level, msg, ...(meta || {}), timestamp: new Date().toISOString() };
	console.log(JSON.stringify(entry));
}

export const logger = {
	info: (msg, meta) => log('info', msg, meta),
	warn: (msg, meta) => log('warn', msg, meta),
	error: (msg, meta) => log('error', msg, meta),
	fatal: (msg, meta) => log('fatal', msg, meta),
};
