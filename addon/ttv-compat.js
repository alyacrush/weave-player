'use strict';

// Firefox only. No external messaging API or access to another add-on's storage.
(() => {
	const handoffs = new Map();
	let generation = 0;
	const player = browser.runtime.getURL('player.html');
	const maxLength = 128 * 1024;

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

	async function request(tabId, login, page) {
		const nonce = crypto.randomUUID();
		const path = 'https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8';
		let timer, proxied = false;
		function observe(event) {
			if (event.tabId !== tabId || event.frameId !== 0 || event.method !== 'GET' ||
				!event.url.startsWith(path + '?') || new URL(event.url).searchParams.get('weave_request') !== nonce) return;
			proxied = event.statusCode === 200 && !event.fromCache &&
				['http', 'https', 'socks', 'socks4'].includes(event.proxyInfo?.type);
		}
		const responses = browser.webRequest.onResponseStarted;
		responses.addListener(observe, {tabId, urls: [path + '*'], types: ['xmlhttprequest']});
		try {
			const results = await Promise.race([
				browser.scripting.executeScript({
					target: {tabId, frameIds: [0]}, world: 'MAIN',
					func: guestPlaylist, args: [login, nonce, maxLength, page]
				}),
				new Promise(resolve => { timer = setTimeout(resolve, 5000); })
			]);
			const result = results?.[0];
			if (!proxied || result?.frameId !== 0 || result.error || typeof result.result !== 'string') return null;
			return validate(result.result.replaceAll('\r\n', '\n'));
		} finally {
			clearTimeout(timer);
			responses.removeListener(observe);
		}
	}

	function clear(tabId) {
		clearTimeout(handoffs.get(tabId)?.timer);
		handoffs.delete(tabId);
	}
	browser.tabs.onRemoved.addListener(clear);
	browser.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && changes.ttvLolPro && changes.ttvLolPro.newValue !== true) {
			generation++;
			for (const tabId of handoffs.keys()) clear(tabId);
		}
	});

	// Limit standalone playback to one already-open directory in the same
	// Firefox window and cookie store. Never wake, create or navigate a tab.
	async function directory(tab) {
		if (!Number.isInteger(tab.windowId) || !tab.cookieStoreId) return null;
		const tabs = await browser.tabs.query({
			windowId: tab.windowId,
			url: ['https://www.twitch.tv/directory*', 'https://m.twitch.tv/directory*']
		});
		const candidates = tabs.filter(other => other.windowId === tab.windowId &&
			other.id !== tab.id && other.cookieStoreId === tab.cookieStoreId &&
			other.incognito === tab.incognito && other.status === 'complete' &&
			!other.discarded && !other.hidden && /^https:\/\/(www|m)\.twitch\.tv\/directory(?:[/?#]|$)/.test(other.url));
		return candidates.find(other => other.id === tab.openerTabId) ?? candidates[0];
	}

	async function handle(sender) {
		const tab = sender.tab;
		if (sender.id !== browser.runtime.id || !Number.isInteger(tab?.id) || tab.id < 0 ||
			sender.url?.split(/[?#]/, 1)[0] !== player) return null;
		const source = new URL(sender.url);
		const login = source.searchParams.get('channel')?.toLowerCase();
		if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return null;
		const start = generation;
		const enabled = async () => (await browser.storage.local.get('ttvLolPro')).ttvLolPro === true && start === generation;
		if (!await enabled()) return null;

		let target;
		const standalone = sender.frameId === 0;
		if (standalone) {
			if (tab.url !== sender.url || source.searchParams.has('embedded')) return null;
			const entry = handoffs.get(tab.id);
			clear(tab.id);
			if (entry?.login === login && entry.expires > Date.now()) return entry.body;
			target = await directory(tab);
			if (!target) return {noDirectory: true};
		} else {
			if (!(sender.frameId > 0) || source.searchParams.get('embedded') !== '1' || !tab.url) return null;
			const top = new URL(tab.url);
			if (!['https://www.twitch.tv', 'https://m.twitch.tv'].includes(top.origin) ||
				top.pathname.toLowerCase().replace(/\/$/, '') !== '/' + login) return null;
			target = tab;
			clear(tab.id);
		}
		if (start !== generation) return null;
		const page = new URL(target.url);
		const body = await request(target.id, login, page.origin + page.pathname);
		if (!body || !await enabled()) return null;
		if (!standalone) {
			// A quick switch from embedded to standalone can reuse this result
			// once, even when the channel was the only Twitch page.
			const current = await browser.tabs.get(tab.id);
			if (current.url !== tab.url || start !== generation) return null;
			clear(tab.id);
			handoffs.set(tab.id, {login, body, expires: Date.now() + 15000,
				timer: setTimeout(() => clear(tab.id), 15000)});
		}
		return body;
	}

	browser.runtime.onMessage.addListener((message, sender) => {
		if (message?.type === 'weave-get-playback') return handle(sender).catch(() => null);
	});
})();
