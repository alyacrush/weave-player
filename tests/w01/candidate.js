	// Keep only arrival times and durations, never media bytes. A low-buffer
	// episode may start with a single late segment after a healthy run.
	const recentMedia = [];
	let reserveFloor = 0;
	function resetDelivery() {
		recentMedia.length = 0;
		reserveFloor = 0;
	}
	function canBridgeDelay(segment, ahead, threshold) {
		const seconds = segment.чДлительность;
		if (segment.лРазрыв || !Number.isFinite(seconds) || seconds <= 0) {
			resetDelivery();
			return false;
		}
		const now = performance.now();
		if (ahead >= threshold) {
			reserveFloor = 0;
		} else if (!reserveFloor && recentMedia.length === 5) {
			// Compare four complete intervals preceding the late arrival. A small
			// tolerance covers timer rounding. Never use a future delivery time.
			const elapsed = recentMedia[4].now - recentMedia[0].now;
			const mediaMs = recentMedia.slice(1).reduce((sum, item) => sum + item.seconds * 1000, 0);
			if (elapsed <= mediaMs + 20) {
				// Don't count the initiating delay against each following segment.
				// Fall back if reserve keeps draining or falls below the player’s exhaustion margin.
				reserveFloor = Math.max(ИСЧЕРПАНИЕ_БУФЕРА, ahead * .5);
			}
		}
		if (recentMedia.length === 5) recentMedia.shift();
		recentMedia.push({now, seconds});
		return reserveFloor > 0 && ahead >= reserveFloor;
	}
