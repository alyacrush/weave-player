'use strict';

// Firefox only. No external messaging API or access to another add-on's storage.
(() => {
	const player = browser.runtime.getURL('player.html');
	const maxLength = 128 * 1024;
	// Firefox may deliver onResponseStarted after the page returns the body.
	// This is an upper bound for missing events, never a delay before playback.
	const confirmationTimeout = 500;

	// Serialized by Firefox. Everything in MAIN is visible to Twitch and other
	// page scripts. Never pass an account token, a real device ID or options here.
	async function guestPlaylist(login, nonce, limit, page) {
		const onPage = () => window === window.top &&
			['https://www.twitch.tv', 'https://m.twitch.tv'].includes(location.origin) &&
			location.origin + location.pathname === page;
		if (!onPage()) return null;
		const options = {
			credentials: 'omit', cache: 'no-store', redirect: 'error',
			referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(4500)
		};
		const operationName = 'WeavePlaybackAccessToken';
		const fetchToken = async () => {
			const gql = await window.fetch('https://gql.twitch.tv/gql', {
				...options, method: 'POST',
				headers: {
					'Content-Type': 'text/plain;charset=UTF-8',
					'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
					'X-Device-ID': crypto.randomUUID().replaceAll('-', '')
				},
				body: JSON.stringify({
					operationName, variables: {login, playerType: 'site'},
					query: 'query WeavePlaybackAccessToken($login: String!, $playerType: String!) {' +
						' streamPlaybackAccessToken(channelName: $login, params: {platform: "web",' +
						' playerBackend: "mediaplayer", playerType: $playerType, disableHTTPS: false}) { value signature } }'
				})
			});
			return gql.ok ? (await gql.json())?.data?.streamPlaybackAccessToken : null;
		};
		// If a page hook came online during the first request, an earlier token
		// may carry different quality limits. Retry once, only on that transition.
		const initialFetch = window.fetch;
		let token = await fetchToken().catch(() => null);
		if (!onPage() || options.signal.aborted) return null;
		if (window.fetch !== initialFetch) token = await fetchToken();
		if (!token?.value || !token.signature || token.value.length > 16384 || token.signature.length > 256) return null;
		const claims = JSON.parse(token.value);
		if (claims.channel !== login || claims.ci_gb || (claims.user_id && claims.user_id !== '0') ||
			claims.login || options.signal.aborted || !onPage()) return null;
		const params = new URLSearchParams({
			allow_audio_only: 'true', allow_source: 'true', platform: 'web', cdm: 'wv',
			player_backend: 'mediaplayer', reassignments_supported: 'true', supported_codecs: 'h264',
			transcode_mode: 'cbr_v1', play_session_id: crypto.randomUUID().replaceAll('-', ''),
			sig: token.signature, token: token.value, weave_request: nonce
		});
		const response = await window.fetch('https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8?' + params, options);
		if (!response.ok || Number(response.headers.get('content-length')) > limit) return null;
		const body = await response.text();
		return onPage() && body.length <= limit ? body : null;
	}

	// Treat MAIN as untrusted. Only forward known master tags and absolute
	// Twitch playlist URLs. No relative URLs, alternate origins or media keys.
	function validate(body) {
		if (typeof body !== 'string' || body.length > maxLength || !body.startsWith('#EXTM3U\n') ||
			body.includes('shelblock.proxy') || /[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/.test(body)) return null;
		let variants = 0, needsUrl = false;
		const lines = ['#EXTM3U'];
		for (const line of body.split('\n').slice(1)) {
			if (!line) continue;
			if (line.length > 8192) return null;
			if (needsUrl) {
				if (!/^https:\/\/(?:[a-z0-9-]+\.playlist\.(?:live-video|ttvnw)\.net|video-weaver\.[a-z0-9-]+\.hls\.ttvnw\.net)\/v1\/playlist\/[A-Za-z0-9_+=%-]+\.m3u8$/.test(line)) return null;
				if (++variants > 32) return null;
				needsUrl = false;
			} else if (line.startsWith('#EXT-X-STREAM-INF:')) {
				needsUrl = true;
			} else if (!/^#EXT-X-(?:MEDIA|TWITCH-INFO|VERSION):/.test(line)) {
				if (line.startsWith('#EXT-X-SESSION-DATA:') || line.startsWith('#EXT-X-INDEPENDENT-SEGMENTS')) continue;
				return null;
			}
			lines.push(line);
		}
		return variants && !needsUrl ? lines.join('\n') + '\n' : null;
	}

	async function request(tabId, login, page, signal) {
		const nonce = crypto.randomUUID();
		const path = 'https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8';
		const confirmation = Promise.withResolvers();
		let timer;
		function observe(event) {
			if (event.tabId !== tabId || event.frameId !== 0 || event.method !== 'GET' ||
				!event.url.startsWith(path + '?') || new URL(event.url).searchParams.get('weave_request') !== nonce) return;
			confirmation.resolve(event.statusCode === 200 && !event.fromCache &&
				['http', 'https', 'socks', 'socks4'].includes(event.proxyInfo?.type));
		}
		const responses = browser.webRequest.onResponseStarted;
		responses.addListener(observe, {tabId, urls: [path + '*'], types: ['xmlhttprequest']});
		try {
			const results = await untilCancelled(signal, browser.scripting.executeScript({
				target: {tabId, frameIds: [0]}, world: 'MAIN',
				func: guestPlaylist, args: [login, nonce, maxLength, page]
			}));
			const result = results?.[0];
			if (result?.frameId !== 0 || result.error || typeof result.result !== 'string') return null;
			const body = validate(result.result.replaceAll('\r\n', '\n'));
			if (!body) return null;
			// A matching direct response is final too. Never infer proxy use from
			// the playlist alone or from a different request for this channel.
			timer = setTimeout(() => confirmation.resolve(false), confirmationTimeout);
			const proxied = await untilCancelled(signal, confirmation.promise);
			return proxied ? body : {status: 'W_TTV_DIRECT'};
		} finally {
			clearTimeout(timer);
			responses.removeListener(observe);
		}
	}

	// Each port is tied to one player document. Closing or navigating that
	// document disconnects the port, even when the owner tab ID is reused.
	const jobs = new Map();
	const waiting = [];
	let active = 0;
	const limit = 2;

	function untilCancelled(signal, task) {
		return new Promise((resolve, reject) => {
			const stop = () => reject(signal.reason);
			if (signal.aborted) stop();
			else signal.addEventListener('abort', stop, {once: true});
			task.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
		});
	}

	// Do not let the helper download a second copy of the stream. This filter
	// is installed before navigation, only for the tab created by this job.
	function limitTraffic(id, page, login) {
		const playlist = 'https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8';
		const requests = browser.webRequest.onBeforeRequest;
		const urls = browser.runtime.getManifest().permissions.filter(p => p.startsWith('https://'));
		function filter(event) {
			if (event.tabId !== id) return;
			const url = event.url.split('#', 1)[0];
			if (event.type === 'main_frame' && event.method === 'GET' && url === page) return;
			if (event.frameId === 0 && (event.type === 'xmlhttprequest' || event.method === 'OPTIONS')) {
				if (url === 'https://gql.twitch.tv/gql' && ['POST', 'OPTIONS'].includes(event.method)) return;
				if (url.startsWith(playlist + '?') && ['GET', 'OPTIONS'].includes(event.method)) return;
			}
			return {cancel: true};
		}
		requests.addListener(filter, {tabId: id, urls}, ['blocking']);
		return () => requests.removeListener(filter);
	}

	async function isolated(job) {
		const {tab, login, controller} = job;
		const {signal} = controller;
		const page = 'https://www.twitch.tv/' + login;
		const address = page + '?weave=0&weave-check=1';
		const url = address + '#weave-quality-' + crypto.randomUUID();
		const {cookieStoreId} = await browser.contextualIdentities.create({
			name: 'Weave ' + crypto.randomUUID().slice(0, 8), color: 'blue', icon: 'fingerprint'
		});
		let helper, unblock, updated;
		const removed = id => {
			if (id === helper.id) controller.abort();
		};
		let navigated = false, released = false;
		try {
			// Never race creation against cancellation. Keep ownership of resources
			// that Firefox may finish creating after the player has stopped.
			signal.throwIfAborted();
			helper = await browser.tabs.create({
				windowId: tab.windowId, active: false, muted: true, cookieStoreId, url: 'about:blank'
			});
			signal.throwIfAborted();
			if (helper.cookieStoreId !== cookieStoreId || helper.active) return null;
			browser.tabs.onRemoved.addListener(removed);
			const hidden = await browser.tabs.hide(helper.id);
			if (!hidden.includes(helper.id)) return {status: 'W_TTV_HIDE'};
			signal.throwIfAborted();
			const ready = Promise.withResolvers();
			updated = (id, change, current) => {
				if (id !== helper.id) return;
				if (change.hidden === false || current.active) {
					released = true;
					controller.abort();
				} else if (change.url && change.url !== url && change.url !== 'about:blank') {
					controller.abort();
				} else if (current.url === url && change.status === 'complete') {
					ready.resolve();
				}
			};
			browser.tabs.onUpdated.addListener(updated, {tabId: helper.id});
			unblock = limitTraffic(helper.id, address, login);
			const blank = await browser.tabs.get(helper.id);
			if (blank.active || !blank.hidden || blank.cookieStoreId !== cookieStoreId ||
				(blank.url && blank.url !== 'about:blank')) {
				released = true;
				return null;
			}
			signal.throwIfAborted();
			navigated = true;
			await browser.tabs.update(helper.id, {url, loadReplace: true});
			await untilCancelled(signal, ready.promise);
			const current = await browser.tabs.get(helper.id);
			if (current.active || !current.hidden || current.cookieStoreId !== cookieStoreId || current.url !== url) return null;
			signal.throwIfAborted();
			return await request(helper.id, login, page, signal);
		} finally {
			browser.tabs.onRemoved.removeListener(removed);
			if (updated) browser.tabs.onUpdated.removeListener(updated);
			unblock?.();
			// Never close a tab the user has taken over, or remove a container
			// that has another tab. Only act on the freshly created identity.
			if (helper && !released) {
				const current = await browser.tabs.get(helper.id).catch(() => null);
				if (current?.cookieStoreId === cookieStoreId && !current.active &&
					(navigated ? current.hidden : !current.url || current.url === 'about:blank')) {
					await browser.tabs.remove(helper.id).catch(() => {});
				}
			}
			const remaining = await browser.tabs.query({cookieStoreId});
			if (!remaining.length) await browser.contextualIdentities.remove(cookieStoreId);
		}
	}

	function drain() {
		while (active < limit && waiting.length) {
			const job = waiting.shift();
			if (job.controller.signal.aborted) continue;
			active++;
			run(job).finally(() => {
				active--;
				drain();
			});
		}
	}

	function finish(job, value) {
		if (jobs.get(job.tab.id) !== job) return;
		jobs.delete(job.tab.id);
		// The player disconnects after receiving the response.
		try { job.port.postMessage(value); } catch (_) { /* Player closed. */ }
	}

	async function run(job) {
		const timer = setTimeout(() => job.controller.abort('timeout'), 8000);
		let result;
		try {
			result = job.page
				? await request(job.tab.id, job.login, job.page, job.controller.signal)
				: await isolated(job);
		} catch (_) {
			// No request data or error strings are sent back to the UI.
			result = {status: job.page ? 'W_TTV_GUEST' : 'W_TTV_HELPER'};
		} finally {
			clearTimeout(timer);
			const {signal} = job.controller;
			if (!result) result = {status: 'W_TTV_GUEST'};
			if (signal.aborted) result = signal.reason === 'timeout' ? {status: 'W_TTV_TIMEOUT'} : null;
			finish(job, result);
		}
	}

	async function start(port) {
		const {id, tab, frameId, url} = port.sender;
		if (id !== browser.runtime.id || !Number.isInteger(tab?.id) || tab.id < 0 ||
			url?.split(/[?#]/, 1)[0] !== player || jobs.has(tab.id)) return port.disconnect();
		const source = new URL(url);
		const login = source.searchParams.get('channel')?.toLowerCase();
		if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return port.disconnect();
		let page = null;
		if (frameId === 0) {
			if ((tab.url && tab.url !== url) || source.searchParams.has('embedded') ||
				!Number.isInteger(tab.windowId)) return port.disconnect();
			if (tab.incognito) return port.postMessage({status: 'W_TTV_PRIVATE'});
		} else {
			if (!(frameId > 0) || source.searchParams.get('embedded') !== '1' || !tab.url) return port.disconnect();
			const top = new URL(tab.url);
			if (!['https://www.twitch.tv', 'https://m.twitch.tv'].includes(top.origin) ||
				top.pathname.toLowerCase().replace(/\/$/, '') !== '/' + login) return port.disconnect();
			page = top.origin + top.pathname;
		}
		const job = {port, tab, login, page, controller: new AbortController()};
		jobs.set(tab.id, job);
		port.onDisconnect.addListener(() => {
			job.controller.abort();
			const index = waiting.indexOf(job);
			if (index !== -1) waiting.splice(index, 1);
			if (jobs.get(tab.id) === job) jobs.delete(tab.id);
		});
		try {
			const enabled = (await browser.storage.local.get('ttvLolPro')).ttvLolPro === true;
			if (!enabled || job.controller.signal.aborted) return finish(job, null);
			const permissions = page ? ['scripting'] : ['scripting', 'tabHide'];
			if (!await browser.permissions.contains({permissions})) return finish(job, {status: 'W_TTV_DENIED'});
			if (job.controller.signal.aborted) return finish(job, null);
			if (page) return run(job);
			waiting.push(job);
			drain();
		} catch (_) {
			finish(job, null);
		}
	}

	browser.runtime.onConnect.addListener(port => {
		if (port.name === 'weave-get-playback') start(port).catch(() => port.disconnect());
	});
	browser.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && changes.ttvLolPro && changes.ttvLolPro.newValue !== true) {
			for (const job of jobs.values()) {
				job.controller.abort();
				finish(job, null);
			}
			waiting.length = 0;
		}
	});
})();
