'use strict';

const WeaveChannelMenu = (() => {
	function start({settings, events, text, reposition}) {
		const login = (new URLSearchParams(location.search).get('channel') || '').toLowerCase();
		if (!/^[a-z0-9_]{1,25}$/.test(login)) return;
		const menu = document.getElementById('главноеменю');
		const rail = document.getElementById('weave-channel-rail');
		const list = document.getElementById('weave-channel-list');
		const pin = document.getElementById('weave-pin-channel');
		const toggle = document.getElementById('weave-show-channels');
		const clips = document.getElementById('weave-channel-clips');
		clips.href = `https://www.twitch.tv/${login}/clips?weave=0`;
		let records = [], metadata = {}, counted = false, sequence = 0, menuOpen = false;
		const statuses = new Map(), statusPending = new Set();
		function stateFor(login) {
			const value = statuses.get(login);
			return value && value.expiresAt > Date.now() ? value.state : 'unknown';
		}
		function updateStatuses() {
			for (const item of list.children) {
				const state = stateFor(item.dataset.login), link = item.querySelector('.weave-channel-link');
				item.querySelector('.weave-channel-status').dataset.state = state;
				const title = item.dataset.caption + ' · ' + text('W_CHANNEL_' + state.toUpperCase());
				link.title = title; link.setAttribute('aria-label', title);
			}
		}
		function refreshStatuses() {
			if (!menuOpen || rail.hidden) return;
			const logins = [...list.children].map(item => item.dataset.login).filter(login => {
				const value = statuses.get(login);
				return !statusPending.has(login) && (!value || value.expiresAt <= Date.now());
			}).slice(0, 32);
			if (!logins.length) return;
			for (const login of logins) statusPending.add(login);
			chrome.runtime.sendMessage({type: 'weave-channel-status', logins}, reply => {
				const error = chrome.runtime.lastError, now = Date.now();
				for (const login of logins) {
					statusPending.delete(login);
					const value = !error && reply?.statuses?.[login];
					statuses.delete(login);
					statuses.set(login, value && ['live', 'offline', 'unknown'].includes(value.state) && Number.isFinite(value.expiresAt)
						? value : {state: 'unknown', expiresAt: now + 30000});
				}
				while (statuses.size > 200) statuses.delete(statuses.keys().next().value);
				if (menuOpen) updateStatuses();
			});
		}
		function request(action, extra = {}) {
			const serial = ++sequence;
			return new Promise(resolve => chrome.runtime.sendMessage({type: 'weave-channel-history', action, login, ...(extra.login && extra.login !== login ? {} : metadata), ...extra}, reply => {
				const error = chrome.runtime.lastError;
				if (!error && reply && Array.isArray(reply.records) && serial === sequence) { records = reply.records; render(); }
				resolve(!error && !!reply && !reply.error);
			}));
		}
		function render() {
			const current = records.find(row => row.login === login);
			const pinned = !!current?.favorite;
			pin.querySelector('.меню-текст').textContent = text(pinned ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
			pin.title = text(pinned ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
			pin.setAttribute('aria-pressed', String(pinned));
			rail.hidden = !settings.Получить('showFrequentChannels') || !records.length;
			list.replaceChildren();
			if (!rail.hidden) {
				const rowHeight = Number.parseFloat(getComputedStyle(rail).getPropertyValue('--weave-channel-row-size')) || 52;
				const count = Math.max(0, Math.floor(rail.clientHeight / rowHeight));
				// The companion can prepare a standalone launch only on the channel page.
				const viaTwitch = window.top !== window || (settings.Получить('ttvLolPro') && settings.Получить('чРежимПлеера') === 2);
				for (const row of records.slice(0, count)) {
					const item = document.createElement('div');
					item.className = 'weave-channel-row';
					item.dataset.login = row.login;
					item.dataset.caption = `${row.name} · ${text('W_CHANNEL_VIEWS', String(row.views))}`;
					const link = document.createElement('a');
					link.className = 'weave-channel-link';
					link.href = viaTwitch ? 'https://www.twitch.tv/' + row.login : chrome.runtime.getURL('player.html') + '?channel=' + row.login;
					link.target = '_top';
					link.title = `${row.name} · ${text('W_CHANNEL_VIEWS', String(row.views))}`;
					link.setAttribute('aria-label', link.title);
					if (row.avatar) {
						const image = document.createElement('img'); image.src = row.avatar; image.alt = ''; image.referrerPolicy = 'no-referrer'; link.append(image);
					} else link.textContent = row.name.slice(0, 1).toUpperCase();
					const star = document.createElement('button');
					star.type = 'button'; star.className = 'weave-channel-star'; star.textContent = row.favorite ? '★' : '☆';
					star.title = text(row.favorite ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
					star.setAttribute('aria-label', `${row.name}: ${star.title}`); star.setAttribute('aria-pressed', String(row.favorite));
					star.addEventListener('click', event => { event.stopPropagation(); request('favorite', {login: row.login, favorite: !row.favorite}); });
					const badge = document.createElement('span'); badge.className = 'weave-channel-status'; badge.setAttribute('aria-hidden', 'true');
					item.append(link, star, badge); list.append(item);
				}
			}
			updateStatuses();
			reposition();
			refreshStatuses();
		}
		pin.addEventListener('click', () => request('favorite', {favorite: !records.find(row => row.login === login)?.favorite}));
		toggle.checked = settings.Получить('showFrequentChannels');
		toggle.addEventListener('change', () => { settings.Изменить('showFrequentChannels', toggle.checked); render(); });
		events.ДобавитьОбработчик('twitch-полученыметаданныеканала', data => {
			if (data.сИмя) metadata.name = data.сИмя;
			if (data.сАватар) metadata.avatar = data.сАватар;
			request('metadata');
		});
		document.getElementById('глаз').addEventListener('playing', () => {
			if (!counted) { counted = true; request('view').then(ok => { if (!ok) counted = false; }); }
		});
		events.ДобавитьОбработчик('окно-открыто-главноеменю', () => { menuOpen = true; request('list'); });
		events.ДобавитьОбработчик('окно-закрыто-главноеменю', () => { menuOpen = false; });
		events.ДобавитьОбработчик('twitch-полученыметаданныетрансляции', data => {
			if (data.сТипТрансляции !== 'прямая' && data.сТипТрансляции !== 'повтор') return;
			statuses.delete(login);
			statuses.set(login, {state: 'live', expiresAt: Date.now() + 180000});
			while (statuses.size > 200) statuses.delete(statuses.keys().next().value);
			if (menuOpen) updateStatuses();
		});
		new ResizeObserver(render).observe(rail);
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && changes.weaveChannelHistory) request('list');
		});
		request('list');
	}
	return {start};
})();
