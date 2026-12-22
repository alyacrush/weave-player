'use strict';

const WeaveChannelMenu = (() => {
	function start({settings, events, text, reposition}) {
		const login = (new URLSearchParams(location.search).get('channel') || '').toLowerCase();
		if (!/^[a-z0-9_]{1,25}$/.test(login)) return;
		const player = document.getElementById('проигрыватель');
		const menu = document.getElementById('главноеменю');
		const menuItems = menu.querySelector('.weave-menu-items');
		const rail = document.getElementById('weave-channel-rail');
		const list = document.getElementById('weave-channel-list');
		const pin = document.getElementById('weave-pin-channel');
		const toggle = document.getElementById('weave-show-channels');
		const columnsControl = document.getElementById('weave-channel-columns');
		const clips = document.getElementById('weave-channel-clips');
		clips.href = `https://www.twitch.tv/${login}/clips?weave=0`;
		let records = [], metadata = {}, counted = false, sequence = 0, menuOpen = false;
		let renderedRecords, renderedCount = 0, resizeFrame = 0;
		const statuses = new Map(), statusPending = new Set();
		const statusBatchSize = 32;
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
			const now = Date.now();
			const logins = [...new Set([...list.children].map(item => item.dataset.login))].filter(login => {
				const value = statuses.get(login);
				return !statusPending.has(login) && (!value || value.expiresAt <= now);
			});
			for (let offset = 0; offset < logins.length; offset += statusBatchSize) {
				requestStatuses(logins.slice(offset, offset + statusBatchSize));
			}
		}
		function requestStatuses(logins) {
			for (const login of logins) statusPending.add(login);
			chrome.runtime.sendMessage({type: 'weave-channel-status', logins}, reply => {
				const error = chrome.runtime.lastError, now = Date.now();
				for (const login of logins) {
					statusPending.delete(login);
					if (statuses.get(login)?.expiresAt > now) continue;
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
		function channelCapacity() {
			if (!settings.Получить('showFrequentChannels') || !records.length) return {rows: 0, count: 0, columns: 0, extraWidth: 0};
			const style = getComputedStyle(menu);
			const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
			const length = name => Number.parseFloat(style.getPropertyValue(name)) * rem;
			const height = Number.parseFloat(getComputedStyle(menuItems).height) || 0;
			const rows = Math.floor(height / length('--weave-channel-row-size'));
			const track = length('--weave-channel-column-size');
			const bounds = player.getBoundingClientRect();
			const margin = menu.classList.contains('меню-у-курсора') ? 0 : length('--weave-menu-side-space');
			const width = Math.min(document.documentElement.clientWidth, bounds.right) - Math.max(0, bounds.left) - margin;
			// Extra columns use the space beyond the original menu width. On smaller
			// players, leave room for the menu actions beside a single column.
			const fitting = width >= track + 6 * rem ? Math.max(1, 1 + Math.floor((width - length('--weave-menu-width')) / track)) : 0;
			const limit = Math.min(settings.Получить('frequentChannelColumns'), fitting);
			const count = Math.min(records.length, rows * limit);
			const columns = count ? Math.ceil(count / rows) : 0;
			return {rows, count, columns, extraWidth: Math.max(0, columns - 1) * track};
		}
		function createItem(row) {
			const item = document.createElement('div');
			item.className = 'weave-channel-row';
			item.dataset.login = row.login;
			item.dataset.caption = `${row.name} · ${text('W_CHANNEL_VIEWS', String(row.views))}`;
			const link = document.createElement('a');
			link.className = 'weave-channel-link';
			link.href = window.top !== window ? 'https://www.twitch.tv/' + row.login : chrome.runtime.getURL('player.html') + '?channel=' + row.login;
			link.target = '_top';
			if (row.avatar) {
				const image = document.createElement('img'); image.src = row.avatar; image.alt = ''; image.referrerPolicy = 'no-referrer'; link.append(image);
			} else link.textContent = row.name.slice(0, 1).toUpperCase();
			const star = document.createElement('button');
			star.type = 'button'; star.className = 'weave-channel-star'; star.textContent = row.favorite ? '★' : '☆';
			star.title = text(row.favorite ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
			star.setAttribute('aria-label', `${row.name}: ${star.title}`); star.setAttribute('aria-pressed', String(row.favorite));
			star.addEventListener('click', event => { event.stopPropagation(); request('favorite', {login: row.login, favorite: !row.favorite}); });
			const badge = document.createElement('span'); badge.className = 'weave-channel-status'; badge.setAttribute('aria-hidden', 'true');
			item.append(link, star, badge);
			return item;
		}
		function render() {
			const current = records.find(row => row.login === login);
			const pinned = !!current?.favorite;
			pin.querySelector('.меню-текст').textContent = text(pinned ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
			pin.title = text(pinned ? 'W_CHANNEL_UNPIN' : 'W_CHANNEL_PIN');
			pin.setAttribute('aria-pressed', String(pinned));
			const {rows, count, columns, extraWidth} = channelCapacity();
			rail.hidden = columns === 0;
			menu.style.setProperty('--weave-channel-columns', String(columns));
			menu.style.setProperty('--weave-channel-extra-width', `${extraWidth}px`);
			list.style.setProperty('--weave-channel-rows', String(Math.max(1, Math.min(rows, count))));
			if (records !== renderedRecords || count !== renderedCount) {
				list.replaceChildren(...records.slice(0, count).map(createItem));
				renderedRecords = records;
				renderedCount = count;
			}
			updateStatuses();
			reposition();
			refreshStatuses();
		}
		pin.addEventListener('click', () => request('favorite', {favorite: !records.find(row => row.login === login)?.favorite}));
		toggle.checked = settings.Получить('showFrequentChannels');
		columnsControl.value = String(settings.Получить('frequentChannelColumns'));
		columnsControl.disabled = !toggle.checked;
		toggle.addEventListener('change', () => {
			settings.Изменить('showFrequentChannels', toggle.checked);
			columnsControl.disabled = !toggle.checked;
			render();
		});
		columnsControl.addEventListener('change', () => {
			settings.Изменить('frequentChannelColumns', Number(columnsControl.value));
			render();
		});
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
		const resize = new ResizeObserver(() => {
			if (resizeFrame) return;
			resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; render(); });
		});
		resize.observe(player);
		resize.observe(menuItems);
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && changes.weaveChannelHistory) request('list');
		});
		request('list');
	}
	return {start};
})();
