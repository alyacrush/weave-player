'use strict';

const beforeSendHeadersOptions = [ 'requestHeaders', 'blocking' ];

for (const option of Object.keys(chrome.webRequest.OnBeforeSendHeadersOptions)) {
	if (chrome.webRequest.OnBeforeSendHeadersOptions[option] === 'extraHeaders') {
		beforeSendHeadersOptions.push('extraHeaders');
		break;
	}
}

chrome.webRequest.onBeforeSendHeaders.addListener(request => {
	if (request.frameId !== 0 || request.parentFrameId !== -1) {
		return;
	}
	const initiator = request.initiator || request.originUrl || request.documentUrl;
	if (!initiator || !initiator.startsWith(chrome.runtime.getURL('').slice(0, -1))) {
		return;
	}
	const remove = [ 'origin', 'referer' ];
	const requestHeaders = request.requestHeaders.filter(({name}) => !remove.includes(name.toLowerCase()));
	requestHeaders.push({
		name: 'Origin',
		value: 'https://www.twitch.tv'
	}, {
		name: 'Referer',
		value: 'https://www.twitch.tv/'
	});
	return {
		requestHeaders
	};
}, {
	urls: chrome.runtime.getManifest().permissions.filter(permission => permission.includes(':')),
	types: [ 'xmlhttprequest' ]
}, beforeSendHeadersOptions);

// Review disclosure: this deliberately relaxes framing only for the Weave chat.
chrome.webRequest.onHeadersReceived.addListener(details => {
	if (details.parentFrameId !== 0 || details.frameId <= 0 ||
		!/^https:\/\/www\.twitch\.tv\/popout\/[a-z0-9_]+\/chat(?:\?|$)/i.test(details.url)) {
		return;
	}
	const player = chrome.runtime.getURL('player.html');
	const parent = details.documentUrl;
	if (!parent || parent.split(/[?#]/, 1)[0] !== player) {
		return;
	}
	const responseHeaders = [];
	for (const header of details.responseHeaders) {
		const name = header.name.toLowerCase();
		if (name === 'x-frame-options') {
			continue;
		}
		if (name === 'content-security-policy' && typeof header.value === 'string') {
			const policies = header.value.split(',').map(policy =>
				policy.split(';').map(directive => directive.trim()).filter(directive =>
					directive && !/^frame-ancestors(?:\s|$)/i.test(directive)
				).join('; ')
			).filter(Boolean);
			if (policies.length) {
				responseHeaders.push({...header, value: policies.join(', ')});
			}
		} else {
			responseHeaders.push(header);
		}
	}
	return {responseHeaders};
}, {
	urls: ['https://www.twitch.tv/popout/*/chat*'],
	types: ['sub_frame']
}, ['blocking', 'responseHeaders']);

chrome.runtime.onMessage.addListener((оСообщение, оОтправитель, фОтветить) => {
	if (оСообщение.сЗапрос === 'ЗапуститьПроигрыватель' && оОтправитель.frameId === 0) {
		const оПараметры = {
			url: `${chrome.runtime.getURL('player.html')}${оСообщение.сАдрес}`
		};
		if (оСообщение.лЗаменить) {
			оПараметры.loadReplace = true;
		}
		chrome.tabs.update(оОтправитель.tab.id, оПараметры);
	}
});

const channelHistory = WeaveChannelHistory.create({
	get: key => new Promise((resolve, reject) => chrome.storage.local.get(key, result => {
		if (chrome.runtime.lastError) reject(new Error('History unavailable')); else resolve(result);
	})),
	set: value => new Promise((resolve, reject) => chrome.storage.local.set(value, () => {
		if (chrome.runtime.lastError) reject(new Error('History unavailable')); else resolve();
	}))
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
	if (!message || message.type !== 'weave-channel-history') return;
	if (!sender.url || sender.url.split(/[?#]/, 1)[0] !== chrome.runtime.getURL('player.html')) return;
	channelHistory.request(message).then(records => reply({records}), () => reply({error: true}));
	return true;
});


chrome.runtime.onMessage.addListener((message, sender) => {
	if (!message || message.type !== 'weave-chat-theme' || typeof message.dark !== 'boolean') return;
	// Only a chat frame inside a standalone Weave tab can change this preference.
	const player = chrome.runtime.getURL('player.html');
	if (!sender.tab || sender.tab.url?.split(/[?#]/, 1)[0] !== player || sender.frameId <= 0) return;
	let address;
	try { address = new URL(sender.url); } catch (_) { return; }
	if (address.origin !== 'https://www.twitch.tv' ||
		!/^\/popout\/[a-z0-9_]+\/chat$/.test(address.pathname) || address.searchParams.get('weave-chat') !== '1') return;
	chrome.storage.local.set({'лЗатемнитьЧат': message.dark}, () => { chrome.runtime.lastError; });
});


// Shared, bounded RAM cache. It has no interval or persistent storage writes.
const channelStatus = WeaveChannelStatus.create({fetchStatuses: WeaveChannelStatus.twitchFetch()});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
	if (!message || message.type !== 'weave-channel-status') return;
	if (!sender.url || sender.url.split(/[?#]/, 1)[0] !== chrome.runtime.getURL('player.html')) return;
	channelStatus.get(message.logins).then(statuses => reply({statuses}), () => reply({error: true}));
	return true;
});
