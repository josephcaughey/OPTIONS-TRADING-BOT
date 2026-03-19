
let active = false;
let reason = null;

export function activateKillSwitch(msg) {
	active = true;
	reason = msg || 'Manual activation';
}

export function isKillSwitchActive() {
	return active;
}

export function getKillSwitchReason() {
	return reason;
}
