'use strict';

// One background queue owns all history writes, including simultaneous players.
const WeaveChannelHistory = (() => {
	const key = 'weaveChannelHistory';
	const limit = 200;
	const validLogin = login => typeof login === 'string' && /^[a-z0-9_]{1,25}$/.test(login);
	function avatar(value) {
		try {
			const url = new URL(value);
			return url.protocol === 'https:' && /(^|\.)jtvnw\.net$/.test(url.hostname) && !url.username && !url.password ? url.href : '';
		} catch (_) { return ''; }
	}
	function sort(records) {
		return records.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.views - a.views || b.lastViewed - a.lastViewed || a.login.localeCompare(b.login));
	}
	function clean(input) {
		const seen = new Set();
		return sort((Array.isArray(input) ? input : []).filter(row => row && validLogin(row.login) && !seen.has(row.login) && seen.add(row.login)).map(row => ({
			login: row.login, name: typeof row.name === 'string' ? row.name.slice(0, 100) : row.login,
			avatar: avatar(row.avatar), favorite: row.favorite === true,
			views: Number.isSafeInteger(row.views) && row.views > 0 ? row.views : 0,
			lastViewed: Number.isSafeInteger(row.lastViewed) && row.lastViewed > 0 ? row.lastViewed : 0
		}))).slice(0, limit);
	}
	function create(storage) {
		let queue = Promise.resolve();
		function request(message) {
			const work = queue.then(async () => {
				const records = clean((await storage.get(key))[key]);
				if (message.action === 'list') return records;
				if (!['view', 'metadata', 'favorite'].includes(message.action) || !validLogin(message.login)) throw new Error('Invalid history request');
				let row = records.find(item => item.login === message.login);
				if (!row) {
					if (message.action === 'metadata') return records;
					if (records.length >= limit) {
						// Pinned channels are retained. Refuse a new entry if every slot is pinned.
						const index = records.findLastIndex(item => !item.favorite);
						if (index < 0) return records;
						records.splice(index, 1);
					}
					row = {login: message.login, name: message.login, avatar: '', favorite: false, views: 0, lastViewed: 0};
					records.push(row);
				}
				if (message.action === 'view') { row.views = Math.min(Number.MAX_SAFE_INTEGER, row.views + 1); row.lastViewed = Date.now(); }
				if (message.action === 'favorite') row.favorite = message.favorite === true;
				if (typeof message.name === 'string' && message.name.trim()) row.name = message.name.trim().slice(0, 100);
				if (avatar(message.avatar)) row.avatar = avatar(message.avatar);
				sort(records);
				await storage.set({[key]: records});
				return records;
			});
			queue = work.catch(() => {});
			return work;
		}
		return {request};
	}
	return {key, limit, clean, create};
})();
if (typeof module !== 'undefined') module.exports = WeaveChannelHistory;
