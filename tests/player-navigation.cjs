'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium, firefox} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const playerMarkup = fs.readFileSync('addon/player.html', 'utf8');
const playerNavigation = fs.readFileSync('addon/player-navigation.js', 'utf8');
const playerCss = fs.readFileSync('addon/player.css', 'utf8');
const commonCss = fs.readFileSync('addon/common.css', 'utf8');

const hostUrl = 'https://twitch.example.test/channel';
const playerUrl = 'https://weave.example.test/player.html';
const embeddedUrl = playerUrl + '?embedded=1&channel=test';
const useChromium = process.env.WEAVE_TEST_BROWSER === 'chromium';

async function main() {
	const browser = useChromium
		? await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
		: await firefox.launch();
	try {
		const context = await browser.newContext();
		// Use the actual menu markup and navigation script. Stub playback and network
		// so this test can run without Twitch credentials, a live stream, or AMO.
		await context.route('**/*', async route => {
			const url = new URL(route.request().url());
			if (url.href === hostUrl) {
				await route.fulfill({contentType: 'text/html', body: `<iframe title="Weave Player" width="1100" height="700" src="${embeddedUrl}"></iframe>`});
			} else if (url.origin === new URL(playerUrl).origin && url.pathname === '/player.html') {
				await route.fulfill({contentType: 'text/html', body: playerMarkup.replace(/<link rel=(?:dns-prefetch|preconnect)[^>]*>/g, '')});
			} else if (url.href === new URL('player-navigation.js', playerUrl).href) {
				await route.fulfill({contentType: 'text/javascript', body: playerNavigation});
			} else if (url.href === new URL('player.css', playerUrl).href) {
				await route.fulfill({contentType: 'text/css', body: playerCss});
			} else if (url.href === new URL('common.css', playerUrl).href) {
				await route.fulfill({contentType: 'text/css', body: commonCss});
			} else if (route.request().isNavigationRequest()) {
				await route.fulfill({contentType: 'text/html', body: '<title>Linked page</title>'});
			} else {
				await route.abort();
			}
		});
		const page = await context.newPage();
		await page.goto(hostUrl);
		const frame = page.frames().find(candidate => candidate.url() === embeddedUrl);
		assert.ok(frame, 'embedded player frame loaded');
		await showMenu(frame);
		assert.equal(await frame.locator('base').getAttribute('target'), '_blank');

		const menu = frame.locator('#главноеменю');
		const menuLinks = menu.locator('a[href]');
		const destinations = await menuLinks.evaluateAll(links => links.map(link => link.href));
		assert.ok(destinations.includes('https://www.twitch.tv/directory/following'));
		for (const [index, destination] of destinations.entries()) {
			await showLinkPanel(menuLinks.nth(index));
			const [popup] = await Promise.all([
				page.waitForEvent('popup'),
				menuLinks.nth(index).click()
			]);
			await popup.waitForURL(destination);
			assert.equal(await popup.evaluate(() => window.opener === null), true);
			assert.equal(frame.url(), embeddedUrl, 'the link must leave the player frame intact');
			assert.equal(page.url(), hostUrl, 'the Twitch channel must stay open');
			await popup.close();
		}

		// Replay links receive their href dynamically after the menu is rendered.
		const replay = menu.locator('#адресзаписи');
		await showLinkPanel(replay);
		await replay.evaluate(link => {
			link.href = 'https://www.twitch.tv/videos/123?t=1m';
			link.tabIndex = 0;
		});
		const [popup] = await Promise.all([
			page.waitForEvent('popup'),
			replay.press('Enter')
		]);
		await popup.waitForURL('https://www.twitch.tv/videos/123?t=1m');
		assert.equal(frame.url(), embeddedUrl);
		await popup.close();

		const standalone = await context.newPage();
		await standalone.goto(playerUrl + '?channel=test');
		await showMenu(standalone);
		assert.equal(await standalone.locator('base[target]').count(), 0);
		await showLinkPanel(standalone.locator('#главноеменю a[href="https://www.twitch.tv/directory/following"]'));
		await standalone.locator('#главноеменю a[href="https://www.twitch.tv/directory/following"]').click();
		await standalone.waitForURL('https://www.twitch.tv/directory/following');
		console.log('PASS: embedded player menu links, keyboard replay link, and standalone navigation');
		await checkLocalization(browser);
		await checkGuestFetch(browser);
	} finally {
		await browser.close();
	}
}


async function checkLocalization(browser) {
	const commonScript = fs.readFileSync('addon/common.js', 'utf8');
	const aboutMarkup = fs.readFileSync('addon/about.html', 'utf8');
	const aboutScript = fs.readFileSync('addon/about.js', 'utf8');
	const aboutUrl = new URL('about.html', playerUrl).href;
	const commonUrl = new URL('common.js', playerUrl).href;
	const aboutScriptUrl = new URL('about.js', playerUrl).href;
	const playerWithoutPrefetch = playerMarkup.replace(/<link rel=(?:dns-prefetch|preconnect)[^>]*>/g, '');

	for (const lang of ['en', 'ru']) {
		const catalog = JSON.parse(fs.readFileSync(`addon/_locales/${lang}/messages.json`, 'utf8'));
		const context = await browser.newContext({locale: lang});
		try {
			// Supply the selected catalog at the extension API boundary.
			await context.addInitScript(messages => {
				window.chrome = {runtime: {getManifest: () => ({version:'2026.1.2.3'})}, i18n: {getMessage: key => messages[key]?.message || ''}};
			}, catalog);
			await context.route('**/*', route => {
				switch (route.request().url()) {
				  case hostUrl:
					return route.fulfill({contentType: 'text/html', body: `<iframe src="${embeddedUrl}"></iframe>`});
				  case embeddedUrl:
				  case playerUrl:
					return route.fulfill({contentType: 'text/html', body: playerWithoutPrefetch});
				  case aboutUrl:
					return route.fulfill({contentType: 'text/html', body: aboutMarkup});
				  case commonUrl:
					return route.fulfill({contentType: 'text/javascript', body: commonScript});
				  case aboutScriptUrl:
					return route.fulfill({contentType: 'text/javascript', body: aboutScript});
				  case new URL('report.html', playerUrl).href:
					return route.fulfill({contentType:'text/html', path:'addon/report.html'});
				  case new URL('guide.js', playerUrl).href:
				  case new URL('diagnostics.js', playerUrl).href:
					return route.fulfill({contentType:'text/javascript', path:'addon' + new URL(route.request().url()).pathname});
				  case new URL('about.css', playerUrl).href:
				  case new URL('report.css', playerUrl).href:
				  case new URL('player.css', playerUrl).href:
				  case new URL('common.css', playerUrl).href:
				  case new URL('guide.css', playerUrl).href:
					return route.fulfill({contentType:'text/css', path:'addon' + new URL(route.request().url()).pathname});
				  default:
					return route.abort();
				}
			});
			const page = await context.newPage();
			await page.goto(hostUrl);
			const frame = page.frames().find(candidate => candidate.url() === embeddedUrl);
			assert.ok(frame);
			await checkPlayerLanguage(frame, lang, catalog);
			await page.goto(playerUrl);
			await checkPlayerLanguage(page, lang, catalog);
			await checkSupportWindows(page, catalog);
			await page.goto(aboutUrl);
			assert.equal(await page.title(), catalog.WeaveAboutTitle.message);
			assert.equal(await page.locator('#weave-version').textContent(), '2026.1.2.3');
			assert.equal(await page.locator('html').getAttribute('lang'), lang);
			assert.equal(await page.locator('[data-i18n=WeaveAboutData]').textContent(), catalog.WeaveAboutData.message);
			// Firefox includes the decorative external-link arrow in the accessible name.
			const policy = page.getByRole('link', {name: catalog.F0706.message});
			assert.ok(await policy.isVisible());
			assert.equal(await policy.textContent(), catalog.F0706.message);
			assert.equal(await policy.getAttribute('href'),'https://addons.mozilla.org/firefox/addon/weave-player-for-twitch/privacy/');
		} finally {
			await context.close();
		}
	}
	console.log('PASS: English and Russian player settings, statistics, and About page');
}

async function checkPlayerLanguage(document, lang, catalog) {
	await document.evaluate(() => м_i18n.TranslateDocument(window.document));
	assert.equal(await document.locator('html').getAttribute('lang'), lang);
	assert.equal(await document.locator('[data-i18n="F0682^A0682"]').textContent(), catalog.F0682.message);
	assert.equal(await document.locator('label[for=weave-ttv]').textContent(), catalog.W_TTV_SETTING.message);
	assert.equal(await document.locator('[data-i18n=W_TTV_DIRECTORY]').textContent(), catalog.W_TTV_DIRECTORY.message);
	assert.equal(await document.locator('.weave-ttv-details a').getAttribute('href'), 'https://addons.mozilla.org/firefox/addon/ttv-lol-pro/');
	assert.equal(await document.locator('[data-i18n="^StatTip01"]').getAttribute('title'), catalog.StatTip01.message);
}

// Exercise the real support UI in Firefox without starting a stream or contacting Twitch.
async function checkSupportWindows(page, catalog) {
	const code = fs.readFileSync('addon/player.js', 'utf8');
	const preview = code.slice(code.indexOf('const м_Отладка ='), code.indexOf('class ОтменаОбещания'));
	await page.addScriptTag({content: `
		const ВЕРСИЯ_РАСШИРЕНИЯ = chrome.runtime.getManifest().version;
		const Текст = м_i18n.GetMessage;
		${preview}
	`});
	await page.evaluate(() => {
		document.body.hidden = false;
		window.originalVideo = document.getElementById('глаз');
		window.guide = WeaveGuide.create({
			text: Текст, settings: {Получить: () => '', Изменить() {}},
			version: ВЕРСИЯ_РАСШИРЕНИЯ,
			open: id => document.getElementById(id).classList.add('окнооткрыто')
		});
		guide.Запустить();
		guide.ОткрытьСправку();
	});
	assert.equal(await page.locator('#weave-guide-title').textContent(), catalog.W_MENU_HELP.message);
	assert.equal(await page.locator('#текстновостей details').count(), 5);
	await page.locator('#текстновостей summary').nth(1).press('Enter');
	assert.equal(await page.locator('#текстновостей details[open]').count(), 2);
	await page.evaluate(() => guide.ОткрытьНовости());
	assert.equal(await page.locator('#weave-guide-title').textContent(), catalog.F0661.message);
	assert.equal(await page.locator('#текстновостей details').count(), 0);
	await page.evaluate(() => document.getElementById('новости').classList.remove('окнооткрыто'));
	for (const width of [840, 320]) {
		await page.setViewportSize({width, height: 420});
		await page.evaluate(() => м_Отладка.ОткрытьДиагностику());
		const dialog = page.locator('dialog.weave-diagnostics[open]');
		const report = dialog.frameLocator('iframe');
		assert.equal(await report.locator('h1').textContent(), catalog.WeaveReportTitle.message);
		assert.equal(await report.locator('td').first().textContent(), '2026.1.2.3');
		assert.equal(await report.locator('html').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
		if (width === 840) await report.locator('.report-close').click();
		else await report.locator('.report-close').press('Escape');
		await dialog.waitFor({state:'detached'});
		assert.ok(await page.evaluate(() => originalVideo === document.getElementById('глаз') && originalVideo.isConnected));
	}
}

async function checkGuestFetch(browser) {
	const source = fs.readFileSync('addon/ttv-compat.js','utf8');
	const guest = source.slice(source.indexOf('async function guestPlaylist'), source.indexOf('// Treat MAIN'));
	const context = await browser.newContext();
	const calls = [];
	const channel = 'https://www.twitch.tv/test';
	try {
		await context.addCookies([{name:'test-only',value:'dummy',domain:'.twitch.tv',path:'/'}]);
		await context.route('**/*', async route => {
			const req = route.request(), url = new URL(req.url());
			if (req.url() === channel) return route.fulfill({contentType:'text/html',body:'<title>Test</title>'});
			const headers = {
				'access-control-allow-origin':'https://www.twitch.tv',
				'access-control-allow-headers':'client-id,x-device-id,content-type,cache-control,pragma',
				'access-control-allow-methods':'GET,POST,OPTIONS'
			};
			if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers});
			if (url.hostname === 'gql.twitch.tv') {
				calls.push(await req.allHeaders());
				return route.fulfill({headers,json:{data:{streamPlaybackAccessToken:{
					value:JSON.stringify({channel:'test',user_id:null}),signature:'test'
				}}}});
			}
			if (url.hostname === 'usher.ttvnw.net') {
				calls.push(await req.allHeaders());
				return route.fulfill({headers,body:'#EXTM3U\n'});
			}
			return route.abort();
		});
		const page = await context.newPage();
		await page.goto(channel);
		await page.addScriptTag({content:guest});
		const result = await page.evaluate(async () => {
			const fetch = window.fetch.bind(window);
			const seen = [];
			window.fetch = (url, init) => {
				seen.push(new URL(url).pathname);
				return fetch(url, init);
			};
			const channelPage = location.href;
			const body = await guestPlaylist('test','synthetic',1024,channelPage);
			history.replaceState(null,'','/directory/following/live');
			const directoryPage = location.href;
			const fromDirectory = await guestPlaylist('test','synthetic',1024,directoryPage);
			history.replaceState(null,'','/other');
			const stale = await guestPlaylist('test','synthetic',1024,channelPage);
			const staleDirectory = await guestPlaylist('test','synthetic',1024,directoryPage);
			return {body,fromDirectory,stale,staleDirectory,seen};
		});
		const pair = ['/gql','/api/channel/hls/test.m3u8'];
		assert.deepEqual(result,{body:'#EXTM3U\n',fromDirectory:'#EXTM3U\n',stale:null,staleDirectory:null,seen:[...pair,...pair]});
		assert.equal(calls.length,4);
		// A browser add-on can install its page hook while the original guest
		// token is in flight. Only the replacement token may reach the master.
		const cold = await page.evaluate(async () => {
			history.replaceState(null,'','/test');
			const seen = [];
			const token = signature => Response.json({data:{streamPlaybackAccessToken:{
				value: JSON.stringify({channel:'test'}), signature
			}}});
			window.fetch = async () => {
				seen.push('early');
				window.fetch = async url => {
					const request = new URL(url);
					if (request.pathname === '/gql') {
						seen.push('hook');
						return token('ready');
					}
					seen.push(request.searchParams.get('sig'));
					return new Response('#EXTM3U\n');
				};
				return token('stale');
			};
			await guestPlaylist('test','synthetic',1024,location.href);
			return seen;
		});
		assert.deepEqual(cold,['early','hook','ready']);
		for (const item of calls) {
			assert.ok(!item.cookie && !item.authorization && !item.referer);
		}
		console.log('PASS: Twitch channel and directory fetch hooks, guest credentials and navigation guards with offline responses');
	} finally {
		await context.close();
	}
}

function showLinkPanel(link) {
	return link.evaluate(element => {
		const selected = element.closest('[data-weave-menu-panel]');
		for (const panel of document.querySelectorAll('[data-weave-menu-panel]')) panel.hidden = panel !== selected;
	});
}

function showMenu(pageOrFrame) {
	return pageOrFrame.evaluate(() => {
		document.body.hidden = false;
		document.getElementById('главноеменю').classList.add('окнооткрыто');
	});
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
