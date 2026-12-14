'use strict';

// Firefox only. No external messaging API or access to another add-on's storage.
(() => {
	const pending = new Map();
	const player = browser.runtime.getURL('player.html');
	const maxLength = 128 * 1024;

	// Serialized by Firefox. Everything in MAIN is visible to Twitch and other
	// page scripts. Never pass an account token, a real device ID or options here.
	async function guestPlaylist(login, nonce, limit) {
		const onChannel = () => window === window.top &&
			['https://www.twitch.tv', 'https://m.twitch.tv'].includes(location.origin) &&
			location.pathname.toLowerCase().replace(/\/$/, '') === '/' + login;
		if (!onChannel()) return null;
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
		if (!onChannel() || options.signal.aborted) return null;
		if (window.fetch !== initialFetch) token = await fetchToken();
		if (!token?.value || !token.signature || token.value.length > 16384 || token.signature.length > 256) return null;
		const claims = JSON.parse(token.value);
		if (claims.channel !== login || claims.ci_gb || (claims.user_id && claims.user_id !== '0') ||
			claims.login || options.signal.aborted || !onChannel()) return null;
		const params = new URLSearchParams({
			allow_audio_only: 'true', allow_source: 'true', platform: 'web', cdm: 'wv',
			player_backend: 'mediaplayer', reassignments_supported: 'true', supported_codecs: 'h264',
			transcode_mode: 'cbr_v1', play_session_id: crypto.randomUUID().replaceAll('-', ''),
			sig: token.signature, token: token.value, weave_request: nonce
		});
		const response = await window.fetch('https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8?' + params, options);
		if (!response.ok || Number(response.headers.get('content-length')) > limit) return null;
		const body = await response.text();
		return onChannel() && body.length <= limit ? body : null;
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

	async function request(tabId, login) {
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
					func: guestPlaylist, args: [login, nonce, maxLength]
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
		clearTimeout(pending.get(tabId)?.timer);
		pending.delete(tabId);
	}
	browser.tabs.onRemoved.addListener(clear);
	browser.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && changes.ttvLolPro && changes.ttvLolPro.newValue !== true) {
			for (const tabId of pending.keys()) clear(tabId);
		}
	});

	async function handle(message, sender) {
		const tabId = sender.tab?.id;
		if (sender.id !== browser.runtime.id || !Number.isInteger(tabId) || tabId < 0 || !sender.url) return null;
		const source = new URL(sender.url);
		if (message.type === 'weave-prepare-playback') {
			// A Twitch SPA navigation can change the active tab without creating a
			// new content script. Check its origin and the actual channel separately.
			const top = new URL(sender.tab.url || sender.url);
			const login = top.pathname.split('/')[1].toLowerCase();
			if (sender.frameId !== 0 || source.origin !== top.origin ||
				!['https://www.twitch.tv', 'https://m.twitch.tv'].includes(top.origin) ||
				!/^\/[a-z0-9_]{1,25}\/?$/i.test(top.pathname) || login !== message.login?.toLowerCase()) return null;
			clear(tabId);
			if ((await browser.storage.local.get('ttvLolPro')).ttvLolPro !== true) return null;
			const entry = {login, timer: setTimeout(() => clear(tabId), 15000)};
			pending.set(tabId, entry);
			try {
				const body = await request(tabId, login);
				if (pending.get(tabId) === entry) entry.body = body;
			} finally {
				if (pending.get(tabId) === entry && !entry.body) clear(tabId);
			}
			return null; // No playlist or proxy details go back to the content script.
		}

		if (sender.url.split(/[?#]/, 1)[0] !== player) return null;
		const login = source.searchParams.get('channel')?.toLowerCase();
		if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return null;
		const enabled = async () => (await browser.storage.local.get('ttvLolPro')).ttvLolPro === true;
		if (!await enabled()) return null;
		if (sender.frameId === 0) {
			const entry = pending.get(tabId);
			clear(tabId);
			return entry?.login === login ? entry.body ?? null : null;
		}
		if (source.searchParams.get('embedded') !== '1' || !sender.tab.url) return null;
		const top = new URL(sender.tab.url);
		if (!['https://www.twitch.tv', 'https://m.twitch.tv'].includes(top.origin) ||
			top.pathname.toLowerCase().replace(/\/$/, '') !== '/' + login) return null;
		const body = await request(tabId, login);
		return body && await enabled() ? body : null;
	}

	browser.runtime.onMessage.addListener((message, sender) => {
		if (message?.type === 'weave-prepare-playback' || message?.type === 'weave-get-playback') {
			return handle(message, sender).catch(() => null);
		}
	});
})();
