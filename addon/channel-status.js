'use strict';

const WeaveChannelStatus = (() => {
	const ttl = 180000, retryDelay = 30000, maxBatch = 32, maxCache = 200;
	const validLogin = value => typeof value === 'string' && /^[a-z0-9_]{1,25}$/.test(value);
	function create({fetchStatuses, now = Date.now}) {
		const cache = new Map(), pending = new Map();
		let active = false, scheduled = false, retryAt = 0;
		function save(login, state) {
			const checkedAt = now(), value = {state, checkedAt, expiresAt: checkedAt + (state === 'unknown' ? retryDelay : ttl)};
			cache.delete(login); cache.set(login, value);
			while (cache.size > maxCache) cache.delete(cache.keys().next().value);
			return value;
		}
		function schedule() {
			if (active || scheduled || !pending.size) return;
			scheduled = true;
			queueMicrotask(run);
		}
		async function run() {
			scheduled = false; active = true;
			const entries = [...pending].filter(([, item]) => !item.started).slice(0, maxBatch);
			for (const [, item] of entries) item.started = true;
			try {
				let response;
				const attempted = now() >= retryAt;
				try { response = !attempted ? {} : await fetchStatuses(entries.map(([login]) => login)); } catch (_) { response = {}; }
				if (attempted && !entries.some(([login]) => response?.[login] === 'live' || response?.[login] === 'offline')) retryAt = Math.max(retryAt, now() + retryDelay);
				for (const [login, item] of entries) {
					const state = response?.[login];
					const value = save(login, state === 'live' || state === 'offline' ? state : 'unknown');
					pending.delete(login); item.resolve(value);
				}
			} finally { active = false; schedule(); }
		}
		function get(logins) {
			if (!Array.isArray(logins) || logins.length > maxBatch || !logins.every(validLogin)) return Promise.reject(new Error('Invalid channel list'));
			const unique = [...new Set(logins)];
			const work = unique.map(login => {
				const value = cache.get(login);
				if (value && value.expiresAt > now()) return Promise.resolve([login, value]);
				if (!pending.has(login)) {
					let resolve;
					const promise = new Promise(done => { resolve = done; });
					pending.set(login, {promise, resolve, started: false});
				}
				return pending.get(login).promise.then(value => [login, value]);
			});
			schedule();
			return Promise.all(work).then(values => Object.fromEntries(values));
		}
		return {get};
	}
	function twitchFetch(fetchImpl = fetch) {
		return async logins => {
			if (!Array.isArray(logins) || logins.length > maxBatch || !logins.every(validLogin)) throw new Error('Invalid channel list');
			const query = 'query WeaveChannelStatus {' + logins.map((login, index) => `c${index}:user(login:"${login}"){stream{id}}`).join(' ') + '}';
			const controller = new AbortController();
			const timeout = setTimeout(() => controller.abort(), 6000);
			try {
				const response = await fetchImpl('https://gql.twitch.tv/gql', {
					method: 'POST', credentials: 'omit', cache: 'no-store', signal: controller.signal,
					headers: {'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko', 'Content-Type': 'text/plain; charset=UTF-8'},
					body: JSON.stringify({query})
				});
				if (!response.ok) throw new Error('Status unavailable');
				const result = await response.json(), states = {};
				for (let index = 0; index < logins.length; index++) {
					const alias = 'c' + index;
					if (result?.errors?.some(error => !Array.isArray(error.path) || error.path[0] === alias)) continue;
					const user = result?.data?.[alias];
					if (user && Object.hasOwn(user, 'stream')) {
						if (user.stream === null) states[logins[index]] = 'offline';
						else if (typeof user.stream?.id === 'string' && user.stream.id) states[logins[index]] = 'live';
					}
				}
				return states;
			} finally { clearTimeout(timeout); }
		};
	}
	return {create, twitchFetch, ttl, retryDelay, maxBatch, maxCache};
})();
if (typeof module !== 'undefined') module.exports = WeaveChannelStatus;
