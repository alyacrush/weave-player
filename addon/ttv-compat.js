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
	async function guestPlaylist(login, nonce, limit, page, directory = false, retryToken = true, remaining = 4500, temporary = false, reuse = null) {
		const onPage = () => {
			if (window !== window.top || !['https://www.twitch.tv', 'https://m.twitch.tv'].includes(location.origin) ||
				(page !== location.href && page !== location.origin + location.pathname)) return false;
			if (!directory) return true;
			const params = new URLSearchParams(location.search);
			return !document.querySelector('video, audio, [data-a-target="video-player"]') &&
				!params.getAll('weave').includes('quality-check') && !params.has('weave-check') &&
				!location.hash.startsWith('#weave-quality-');
		};
		if (!onPage()) return null;
		// Only label our own hidden document. Never rename a user's Twitch tab.
		if (temporary && document.hidden && location.href === page) {
			document.title = 'Weave – Quality check';
		}
		const cancel = new AbortController();
		const timeout = AbortSignal.timeout(remaining);
		const name = 'weave-stop-' + nonce;
		const stop = () => cancel.abort();
		window.addEventListener(name, stop, {once: true});
		try {
			const options = {
				credentials: 'omit', cache: 'no-store', redirect: 'error',
				referrerPolicy: 'no-referrer', signal: AbortSignal.any([cancel.signal, timeout])
			};
			const limitedText = async response => {
				if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) return '';
				const reader = response.body.getReader();
				const decoder = new TextDecoder();
				let size = 0, text = '';
				for (;;) {
					const {done, value} = await reader.read();
					if (done) return text + decoder.decode();
					size += value.byteLength;
					if (size > limit || options.signal.aborted) {
						void reader.cancel().catch(() => {});
						return '';
					}
					text += decoder.decode(value, {stream: true});
				}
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
				if (gql.status === 429) return {limited: true, retry: gql.headers.get('retry-after')};
				return JSON.parse(await limitedText(gql))?.data?.streamPlaybackAccessToken;
			};
			// If a page hook came online during the first request, an earlier token
			// may carry different quality limits. Retry once, only on that transition.
			const initialFetch = window.fetch;
			let token = reuse || await fetchToken().catch(() => null);
			timeout.throwIfAborted();
			if (!onPage() || options.signal.aborted) return null;
			if (!reuse && retryToken && !token?.limited && window.fetch !== initialFetch) token = await fetchToken();
			if (token?.limited) return token;
			if (!token?.value || !token.signature || token.value.length > 16384 || token.signature.length > 256) return null;
			const claims = JSON.parse(token.value);
			if (claims.channel !== login || claims.ci_gb || (claims.user_id && claims.user_id !== '0') ||
				claims.login || claims.authorization?.forbidden || (Number.isFinite(claims.expires) && claims.expires * 1000 <= Date.now()) ||
				options.signal.aborted || !onPage()) return null;
			const params = new URLSearchParams({
				allow_audio_only: 'true', allow_source: 'true', platform: 'web', cdm: 'wv',
				player_backend: 'mediaplayer', reassignments_supported: 'true', supported_codecs: 'h264',
				transcode_mode: 'cbr_v1', play_session_id: crypto.randomUUID().replaceAll('-', ''),
				sig: token.signature, token: token.value, weave_request: nonce
			});
			const response = await window.fetch('https://usher.ttvnw.net/api/channel/hls/' + login + '.m3u8?' + params, options);
			if (reuse && [401, 403].includes(response.status)) return {rejected: true};
			if (response.status === 429) return {limited: true, retry: response.headers.get('retry-after')};
			const body = await limitedText(response);
			timeout.throwIfAborted();
			return onPage() && body.length <= limit ? body : null;
		} catch (_) {
			// Firefox can reject executeScript itself when an exception from MAIN
			// cannot be cloned. Never forward a page exception or its message.
			return timeout.aborted ? {timedOut: true} : null;
		} finally {
			window.removeEventListener(name, stop);
		}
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

	const limit = 3;
	const deadlineMs = 12000;
	const idleMs = 5000;
	// Reuse the navigation address across helpers. Guest requests keep their own nonces.
	const helperAddress = 'https://www.twitch.tv/directory?weave=quality-check';
	// The background page outlives player tabs. Only isolated guest requests
	// can use this short-lived memory cache. Never retain OAuth or a playlist.
	const tickets = new Map();
	let generation = 0;
	function forget(key) {
		const entry = tickets.get(key);
		if (entry) clearTimeout(entry.timer);
		tickets.delete(key);
	}
	function resetTickets() {
		generation++;
		for (const key of tickets.keys()) forget(key);
	}
	function guestTicket(url, login) {
		const args = new URL(url).searchParams;
		const value = args.get('token'), signature = args.get('sig');
		if (!value || value.length > 16384 || !signature || signature.length > 256 ||
			args.getAll('token').length !== 1 || args.getAll('sig').length !== 1) return null;
		try {
			const c = JSON.parse(value);
			if (c.channel !== login || c.login || ![null, 0, '0'].includes(c.user_id) ||
				c.ci_gb || c.authorization?.forbidden || c.chansub?.privileged ||
				!Number.isFinite(c.expires)) return null;
			const expiresAt = c.expires * 1000;
			if (expiresAt <= Date.now() || expiresAt > Date.now() + 86400000) return null;
			return {token: {value, signature}, expiresAt};
		} catch (_) { return null; }
	}
	function remember(key, ticket) {
		const until = Math.min(Date.now() + 300000, ticket.expiresAt - 60000);
		if (until <= Date.now()) return;
		forget(key);
		if (tickets.size >= 8) forget(tickets.keys().next().value);
		tickets.set(key, {token: ticket.token, until, timer: setTimeout(() => forget(key), until - Date.now())});
	}
	browser.cookies?.onChanged.addListener(({cookie}) => {
		if (['auth-token', 'twilight-user'].includes(cookie.name) &&
			/(^|\.)twitch\.tv$/.test(cookie.domain)) resetTickets();
	});

	const sessions = new Map();
	const waiting = [];
	const directorySearches = new Map();
	// At most three page calls can still be settling. A stuck call must
	// not attract further work to that user's document.
	const cancelling = new Set();
	let active = 0, prioritize = true, blockedUntil = 0;
	let helper = null;
	let changed = Promise.withResolvers();

	function wake() {
		changed.resolve();
		changed = Promise.withResolvers();
	}

	function untilCancelled(signal, task) {
		signal.throwIfAborted();
		return new Promise((resolve, reject) => {
			const stop = () => reject(signal.reason);
			signal.addEventListener('abort', stop, {once: true});
			task.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
		});
	}

	function pauseChecks(retry) {
		const seconds = Number(retry);
		const ms = seconds > 0 ? seconds * 1000 : Date.parse(retry) - Date.now();
		blockedUntil = Date.now() + Math.min(3600000, ms > 0 ? ms : 60000);
	}

	// A single filter belongs exclusively to our temporary tab. No filters,
	// navigation, focus, mute or visibility changes on a user's directory.
	function limitTraffic(h) {
		const requests = browser.webRequest.onBeforeRequest;
		const urls = browser.runtime.getManifest().permissions.filter(p => p.startsWith('https://'));
		function filter(event) {
			if (event.tabId !== h.tab.id) return;
			const url = event.url.split('#', 1)[0];
			if (event.type === 'main_frame' && event.method === 'GET' && url === helperAddress) return;
			if (event.frameId === 0 && h.paths.size &&
				(event.type === 'xmlhttprequest' || event.method === 'OPTIONS')) {
				if (url === 'https://gql.twitch.tv/gql' && ['POST', 'OPTIONS'].includes(event.method)) return;
				if (['GET', 'OPTIONS'].includes(event.method)) {
					const [nonce, ...extra] = new URL(url).searchParams.getAll('weave_request');
					const path = h.paths.get(nonce);
					if (path && !extra.length && url.startsWith(path + '?')) return;
				}
			}
			return {cancel: true};
		}
		requests.addListener(filter, {tabId: h.tab.id, urls}, ['blocking']);
		return () => requests.removeListener(filter);
	}

	function owns(h, tab) {
		return tab && tab.id === h.tab.id && !h.released && tab.cookieStoreId === h.store && !tab.active &&
			(tab.hidden && tab.url === helperAddress || ((!tab.url || tab.url === 'about:blank') && !h.loaded));
	}

	async function provision(h, windowId) {
		const {signal} = h.stop;
		// Keep ownership across async creation even if the last consumer stops.
		const identity = await browser.contextualIdentities.create({
			name: 'Weave ' + crypto.randomUUID().slice(0, 8), color: 'blue', icon: 'fingerprint'
		});
		h.store = identity.cookieStoreId;
		signal.throwIfAborted();
		h.tab = await browser.tabs.create({
			windowId, active: false, muted: true, cookieStoreId: h.store, url: 'about:blank'
		});
		signal.throwIfAborted();
		const id = h.tab.id;
		if (!owns(h, h.tab)) throw Error();
		const loaded = Promise.withResolvers();
		const removed = tabId => {
			if (tabId === id) {
				h.gone.abort();
				retire(h, 'removed');
			}
		};
		const updated = (tabId, change, current) => {
			if (tabId !== id) return;
			if (change.hidden === false || current.active ||
				(change.url && change.url !== helperAddress && (h.loaded || change.url !== 'about:blank'))) {
				h.released = true;
				h.unblock?.();
				retire(h, 'released');
			} else if (current.discarded || (h.loaded && change.status === 'loading')) {
				retire(h, 'discarded');
			} else if (current.url === helperAddress && change.status === 'complete') {
				h.loaded = true;
				loaded.resolve();
			}
		};
		browser.tabs.onRemoved.addListener(removed);
		browser.tabs.onUpdated.addListener(updated, {tabId: id});
		h.detach = () => {
			browser.tabs.onRemoved.removeListener(removed);
			browser.tabs.onUpdated.removeListener(updated);
		};
		const hidden = await browser.tabs.hide(id);
		if (!hidden.includes(id)) throw Error('hide');
		signal.throwIfAborted();
		const blank = await browser.tabs.get(id);
		if (!owns(h, blank) || !blank.hidden) throw Error();
		signal.throwIfAborted();
		h.unblock = limitTraffic(h);
		await browser.tabs.update(id, {url: helperAddress, loadReplace: true});
		await untilCancelled(signal, loaded.promise);
		if (!owns(h, await browser.tabs.get(id))) throw Error();
		signal.throwIfAborted();
	}

	function retire(h, reason) {
		if (h.closing) return h.closing;
		clearTimeout(h.timer);
		h.closing = (async () => {
			await h.ready.catch(() => {});
			try {
				if (h.tab && !h.released) {
					const tab = await browser.tabs.get(h.tab.id).catch(() => null);
					if (owns(h, tab)) await browser.tabs.remove(h.tab.id);
					if (!tab || owns(h, tab)) h.gone.abort();
				}
				if (h.store && !h.released) {
					const remaining = await browser.tabs.query({cookieStoreId: h.store});
					if (!remaining.length) await browser.contextualIdentities.remove(h.store);
				}
			} catch (_) {
				// A vanished window or revoked permission must not touch other tabs.
			} finally {
				h.unblock?.();
				h.detach?.();
				for (const job of h.clients) {
					if (job.complete) stop(job);
				}
				h.clients.clear();
				if (helper === h) helper = null;
				wake();
			}
		})();
		h.stop.abort(reason);
		return h.closing;
	}

	function idle(h) {
		if (!h || h.closing) return;
		if (!h.clients.size) return retire(h, 'stopped');
		// A previous viewer can still be watching after the only remaining
		// injection timed out. Destroy our document to settle that injection.
		if (h.busy.size && [...h.busy].every(job => job.controller.signal.aborted)) {
			return retire(h, 'cancelled');
		}
		if (h.busy.size || h.timer) return;
		const timer = h.timer = setTimeout(() => {
			if (helper === h && h.timer === timer && !h.busy.size) retire(h, 'idle');
		}, idleMs);
	}

	function newHelper(job) {
		const h = {
			key: job.tab.cookieStoreId,
			clients: new Set(), busy: new Set(), paths: new Map(),
			stop: new AbortController(), gone: new AbortController()
		};
		helper = h;
		h.ready = provision(h, job.tab.windowId);
		return h;
	}

	async function isolated(job) {
		const {signal} = job.controller;
		if (!await browser.permissions.contains({permissions: ['tabHide']})) return {status: 'W_TTV_DENIED'};
		// Don't share a temporary identity across Firefox cookie stores. A store
		// change skips the idle timer and waits for the old owner's cleanup.
		for (;;) {
			signal.throwIfAborted();
			if (!helper || (!helper.closing && helper.key === job.tab.cookieStoreId)) break;
			if (!helper.busy.size) retire(helper, 'switch');
			await untilCancelled(signal, helper.closing || changed.promise);
		}
		const h = helper || newHelper(job);
		clearTimeout(h.timer);
		h.timer = null;
		h.clients.add(job);
		h.busy.add(job);
		try {
			try {
				await untilCancelled(signal, h.ready);
			} catch (error) {
				if (!signal.aborted) retire(h, 'failed');
				if (error?.message === 'hide') return {status: 'W_TTV_HIDE'};
				throw error;
			}
			const tab = await browser.tabs.get(h.tab.id);
			if (!owns(h, tab) || !tab.hidden || tab.url !== helperAddress) {
				retire(h, 'released');
				return null;
			}
			return await request(job, tab, helperAddress, h);
		} catch (error) {
			if (h.stop.signal.reason === 'discarded' && !job.retried && !signal.aborted) {
				job.retried = true;
				return isolated(job);
			}
			throw error;
		} finally {
			h.busy.delete(job);
			wake();
			idle(h);
		}
	}

	function eligible(tab, owner) {
		if (!tab || tab.id === owner.id || tab.windowId !== owner.windowId ||
			tab.cookieStoreId !== owner.cookieStoreId || tab.incognito !== owner.incognito ||
			tab.active || tab.hidden || tab.discarded || tab.audible || tab.status !== 'complete' ||
			tab.sharingState?.camera || tab.sharingState?.microphone || tab.sharingState?.screen ||
			!tab.url || helper?.tab?.id === tab.id) return false;
		const url = new URL(tab.url);
		return url.origin === 'https://www.twitch.tv' &&
			(url.pathname === '/directory' || url.pathname.startsWith('/directory/')) &&
			!url.searchParams.getAll('weave').includes('quality-check') && !url.searchParams.has('weave-check') &&
			!url.hash.startsWith('#weave-quality-');
	}

	function findDirectory(owner) {
		const key = owner.windowId + ':' + owner.cookieStoreId;
		if (!directorySearches.has(key)) {
			const search = browser.tabs.query({
				windowId: owner.windowId, cookieStoreId: owner.cookieStoreId,
				url: ['https://www.twitch.tv/directory*']
			}).finally(() => directorySearches.delete(key));
			directorySearches.set(key, search);
		}
		return directorySearches.get(key);
	}

	async function directory(job) {
		const owner = job.tab;
		const candidates = (await findDirectory(owner)).filter(tab =>
			eligible(tab, owner) && ![...cancelling].some(call => call.tabId === tab.id));
		const tab = candidates.find(t => t.id === owner.openerTabId) || candidates[0];
		if (!tab) return null;
		job.controller.signal.throwIfAborted();
		// Check the DOM in an isolated world before passing a login to MAIN.
		const results = await browser.scripting.executeScript({
			target: {tabId: tab.id, frameIds: [0]}, world: 'ISOLATED',
			func: () => !document.querySelector('video, audio, [data-a-target="video-player"]')
		});
		const result = results?.[0];
		if (result?.result !== true || result.frameId !== 0) return null;
		const current = await browser.tabs.get(tab.id);
		if (!eligible(current, owner) || current.url !== tab.url) return null;
		return {...current, documentId: result.documentId};
	}

	async function request(job, tab, page, h = null) {
		const tabId = tab.id;
		const borrowed = !h && !job.page;
		const nonce = crypto.randomUUID();
		const path = 'https://usher.ttvnw.net/api/channel/hls/' + job.login + '.m3u8';
		const confirmation = Promise.withResolvers();
		const target = tab.documentId ? {tabId, documentIds: [tab.documentId]} : {tabId, frameIds: [0]};
		const lost = new AbortController();
		const gone = h?.gone || new AbortController();
		const signal = AbortSignal.any([job.controller.signal, h?.stop.signal || lost.signal]);
		let timer, requestId, ticket, fetching = false;
		const key = h && job.broadcast && job.generation === generation
			? JSON.stringify([job.tab.cookieStoreId, job.login, job.broadcast]) : null;
		const entry = key && tickets.get(key);
		if (entry && (job.fresh || entry.until <= Date.now())) forget(key);
		const reuse = key && tickets.get(key)?.token;
		const call = {tabId};
		const activated = info => {
			if (info.tabId === tabId) lost.abort();
		};
		const removed = id => {
			if (id === tabId) {
				lost.abort();
				gone.abort();
			}
		};
		const updated = (id, info, current) => {
			if (id !== tabId) return;
			if (info.discarded) gone.abort();
			if (info.status === 'loading' || (info.url && info.url !== tab.url) ||
				(borrowed && !eligible(current, job.tab))) lost.abort();
		};
		function matches(event) {
			if (event.tabId !== tabId || event.frameId !== 0 || event.method !== 'GET' ||
				!event.url.startsWith(path + '?') || (tab.documentId && event.documentId !== tab.documentId)) return false;
			const keys = new URL(event.url).searchParams.getAll('weave_request');
			return keys.length === 1 && keys[0] === nonce;
		}
		function sent(event) {
			if (matches(event) && !requestId) {
				requestId = event.requestId;
				if (job.broadcast) ticket = guestTicket(event.url, job.login);
			}
		}
		function observe(event) {
			if (!matches(event) || !requestId || requestId !== event.requestId) return;
			confirmation.resolve(event.statusCode === 200 && !event.fromCache &&
				['http', 'https', 'socks', 'socks4'].includes(event.proxyInfo?.type));
		}
		function cancelFetch() {
			h?.paths.delete(nonce);
			if (!fetching || gone.signal.aborted) return;
			if (borrowed) cancelling.add(call);
			void browser.scripting.executeScript({
				target, world: 'MAIN', args: [nonce],
				func: key => { window.dispatchEvent(new Event('weave-stop-' + key)); }
			}).catch(() => {});
		}
		const before = browser.webRequest.onBeforeRequest;
		const responses = browser.webRequest.onResponseStarted;
		const filter = {tabId, urls: [path + '*'], types: ['xmlhttprequest']};
		try {
			signal.throwIfAborted();
			if (Date.now() < blockedUntil) return null;
			if (!h) {
				browser.tabs.onRemoved.addListener(removed);
				browser.tabs.onUpdated.addListener(updated, {tabId});
				if (borrowed) browser.tabs.onActivated.addListener(activated);
			}
			h?.paths.set(nonce, path);
			before.addListener(sent, filter);
			responses.addListener(observe, filter);
			signal.addEventListener('abort', cancelFetch, {once: true});
			const budget = job.deadline - Date.now();
			let remaining = Math.min(4500, budget);
			// The token and playlist share a timer. Only extend it for our hidden
			// tab when nobody is queued. Leave 2 s for confirmation and preview.
			if (h && !waiting.length) remaining = Math.max(remaining, Math.min(8000, budget - 2000));
			if (remaining <= 0) return {status: 'W_TTV_TIMEOUT'};
			fetching = true;
			// Cancellation immediately suppresses the result, but retain the slot
			// until the page call returns or its document is actually destroyed.
			const results = await untilCancelled(gone.signal, browser.scripting.executeScript({
				target, world: 'MAIN', func: guestPlaylist,
				args: [job.login, nonce, maxLength, page, borrowed, !job.retried, remaining, !!h, reuse]
			}));
			fetching = false;
			signal.throwIfAborted();
			const result = results?.[0];
			if (result?.frameId !== 0 || result.error ||
				(tab.documentId && result.documentId !== tab.documentId)) return null;
			if (reuse && result.result?.rejected === true) {
				if (tickets.get(key) === entry) forget(key);
				return {status: 'W_TTV_GUEST', rejected: true};
			}
			if (result.result?.timedOut === true) return {status: 'W_TTV_TIMEOUT'};
			if (result.result?.limited === true) {
				pauseChecks(result.result.retry);
				return null;
			}
			if (typeof result.result !== 'string') return null;
			const body = validate(result.result.replaceAll('\r\n', '\n'));
			if (!body) return null;
			timer = setTimeout(() => confirmation.resolve(false), confirmationTimeout);
			const proxied = await untilCancelled(signal, confirmation.promise);
			if (borrowed) {
				const current = await browser.tabs.get(tabId);
				if (!eligible(current, job.tab) || current.url !== tab.url) lost.abort();
			}
			signal.throwIfAborted();
			if (!proxied) return {status: 'W_TTV_DIRECT'};
			if (job.generation !== generation && reuse) return null;
			const info = body.split('\n').filter(line => line.startsWith('#EXT-X-TWITCH-INFO:'));
			const ids = info.flatMap(line => line.slice(line.indexOf(':') + 1).split(',')
				.filter(field => field.startsWith('BROADCAST-ID=')));
			if (ticket && job.generation === generation && ids.length === 1 &&
				ids[0] === 'BROADCAST-ID="' + job.broadcast + '"') {
				if (key && !reuse) remember(key, ticket);
				return {playlist: body, expiresAt: ticket.expiresAt};
			}
			return body;
		} catch (error) {
			if (borrowed && lost.signal.aborted) job.lostDirectory = true;
			throw error;
		} finally {
			clearTimeout(timer);
			cancelling.delete(call);
			h?.paths.delete(nonce);
			signal.removeEventListener('abort', cancelFetch);
			before.removeListener(sent);
			responses.removeListener(observe);
			if (!h) {
				browser.tabs.onRemoved.removeListener(removed);
				browser.tabs.onUpdated.removeListener(updated);
				if (borrowed) browser.tabs.onActivated.removeListener(activated);
			}
		}
	}

	async function lookup(job) {
		if (Date.now() < blockedUntil) return null;
		if (job.page) return request(job, job.tab, job.page);
		if (job.directory) {
			const tab = await directory(job).catch(() => null);
			if (tab && job.directory) {
				job.borrowed = true;
				try {
					const url = new URL(tab.url);
					return await request(job, tab, url.origin + url.pathname);
				} catch (error) {
					if (job.controller.signal.aborted) throw error;
					if (!job.lostDirectory) return {status: 'W_TTV_GUEST'};
					job.retried = true;
				} finally {
					job.borrowed = false;
				}
			}
		}
		return isolated(job);
	}

	// The lifetime of the port is the live session. A player acknowledges
	// completion separately after it checks the media playlist, freeing a slot.
	function stop(job, status = null) {
		if (job.controller.signal.aborted) return;
		clearTimeout(job.timer);
		if (sessions.get(job.tab.id) === job) sessions.delete(job.tab.id);
		const index = waiting.indexOf(job);
		if (index !== -1) waiting.splice(index, 1);
		job.controller.abort();
		job.done.resolve();
		if (helper?.clients.delete(job)) idle(helper);
		try {
			if (status && !job.sent) job.port.postMessage({status});
			job.port.disconnect();
		} catch (_) { /* Already closed. */ }
	}

	async function run(job) {
		let result;
		try {
			result = await lookup(job);
		} catch (_) {
			result = {status: job.page ? 'W_TTV_GUEST' : 'W_TTV_HELPER'};
		}
		if (job.controller.signal.aborted) return;
		if (Date.now() >= job.deadline) return stop(job, 'W_TTV_TIMEOUT');
		try {
			job.sent = true;
			job.port.postMessage(result ?? {status: 'W_TTV_GUEST'});
			// Even an unsuccessful reply needs a delivery acknowledgement.
			// Only retain the session while it can shorten the idle timer.
			await job.done.promise;
			clearTimeout(job.timer);
			job.complete = true;
			if (!helper?.clients.has(job)) stop(job);
		} catch (_) {
			stop(job);
		}
	}

	function drain() {
		while (active < limit && waiting.length) {
			const focused = prioritize ? waiting.findIndex(job => job.foreground) : -1;
			const [job] = waiting.splice(Math.max(0, focused), 1);
			prioritize = focused < 0;
			if (job.controller.signal.aborted) continue;
			active++;
			run(job).finally(() => {
				active--;
				drain();
			});
		}
	}

	async function start(port, broadcast, fresh) {
		const {id, tab, frameId, url} = port.sender;
		if (id !== browser.runtime.id || !Number.isInteger(tab?.id) || tab.id < 0 ||
			url?.split(/[?#]/, 1)[0] !== player || sessions.has(tab.id)) return port.disconnect();
		const source = new URL(url);
		const login = source.searchParams.get('channel')?.toLowerCase();
		if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return port.disconnect();
		let page = null;
		if (frameId === 0) {
			if ((tab.url && tab.url !== url) || source.searchParams.has('embedded') ||
				!Number.isInteger(tab.windowId) || !tab.cookieStoreId) return port.disconnect();
			if (tab.incognito) return port.postMessage({status: 'W_TTV_PRIVATE'});
		} else {
			if (!(frameId > 0) || source.searchParams.get('embedded') !== '1' || !tab.url) return port.disconnect();
			const top = new URL(tab.url);
			if (!['https://www.twitch.tv', 'https://m.twitch.tv'].includes(top.origin) ||
				top.pathname.toLowerCase().replace(/\/$/, '') !== '/' + login) return port.disconnect();
			page = top.origin + top.pathname;
		}
		const job = {port, tab, login, page, broadcast, fresh, generation, foreground: tab.active, controller: new AbortController(),
			done: Promise.withResolvers(), deadline: Date.now() + deadlineMs};
		sessions.set(tab.id, job);
		job.timer = setTimeout(() => stop(job, 'W_TTV_TIMEOUT'), deadlineMs);
		port.onDisconnect.addListener(() => stop(job));
		port.onMessage.addListener(message => {
			if (job.sent && message === 'complete') job.done.resolve();
		});
		try {
			const settings = await browser.storage.local.get(['ttvLolPro', 'ttvUseDirectory']);
			if (settings.ttvLolPro !== true) return stop(job);
			job.directory = job.directory !== false && !page && settings.ttvUseDirectory === true;
			if (!await browser.permissions.contains({permissions: ['scripting']})) return stop(job, 'W_TTV_DENIED');
			if (job.controller.signal.aborted) return;
			waiting.push(job);
			drain();
		} catch (_) {
			stop(job);
		}
	}

	function stopAll() {
		resetTickets();
		for (const job of sessions.values()) stop(job);
		return helper ? retire(helper, 'disabled') : Promise.resolve();
	}

	browser.runtime.onConnect.addListener(port => {
		const match = /^weave-get-playback(?::([0-9]{1,24})(:fresh)?)?$/.exec(port.name);
		if (match) start(port, match[1], !!match[2]).catch(() => port.disconnect());
	});
	browser.tabs.onActivated.addListener(({tabId, windowId}) => {
		for (const job of waiting) {
			if (job.tab.windowId === windowId) job.foreground = job.tab.id === tabId;
		}
		if (helper?.tab?.id === tabId) {
			helper.released = true;
			helper.unblock?.();
			retire(helper, 'released');
		}
	});
	browser.permissions.onRemoved.addListener(({permissions}) => {
		if (permissions?.some(name => name === 'scripting' || name === 'tabHide')) void stopAll();
	});
	browser.storage.onChanged.addListener((changes, area) => {
		if (area !== 'local') return;
		if (changes.ttvUseDirectory) resetTickets();
		if (changes.ttvUseDirectory && changes.ttvUseDirectory.newValue !== true) {
			for (const job of sessions.values()) {
				job.directory = false;
				if (job.borrowed) stop(job);
			}
		}
		if (changes.ttvLolPro && changes.ttvLolPro.newValue !== true) {
			// Releasing tabHide first can reveal a hidden tab before cleanup.
			void stopAll().then(async () => {
				if ((await browser.storage.local.get('ttvLolPro')).ttvLolPro !== true) {
					await browser.permissions.remove({permissions: ['scripting', 'tabHide']});
				}
			}).catch(() => {});
		}
	});
})();
