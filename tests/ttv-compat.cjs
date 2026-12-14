'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync('addon/' + file, 'utf8');
const noop = () => {};
const channel = 'https://www.twitch.tv/example';
const player = 'moz-extension://weave-test/player.html?channel=example';
const id = 'weave-player@alyacrush';
const url = 'https://abc.playlist.live-video.net/v1/playlist/';
const intro = '#EXTM3U\n#EXT-X-TWITCH-INFO:BROADCAST-ID="42",SERVER-TIME="1777777777.123"\n';
const low = '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720p",NAME="720p"\n' +
	'#EXT-X-STREAM-INF:BANDWIDTH=2000000,VIDEO="720p"\n' + url + 'low.m3u8\n';
const high = '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="chunked",NAME="1080p"\n' +
	'#EXT-X-STREAM-INF:BANDWIDTH=5000000,VIDEO="chunked"\n' + url + 'high.m3u8\n';
const small = low.replaceAll('720p','480p').replace('2000000','1000000').replace('low.m3u8','small.m3u8');
const direct = intro + low + small;
const guest = intro + high + (low + small).replaceAll('.m3u8','-guest.m3u8');
const media = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,live\nchunk.m4s\n';
const tick = () => new Promise(resolve => setImmediate(resolve));
const get = {type:'weave-get-playback'};
const tab = {id:71, windowId:3, incognito:false, cookieStoreId:'firefox-default', status:'complete', url:channel};
const catalog = {...tab,id:56,url:'https://www.twitch.tv/directory/following/live'};

const twitch = {id, frameId: 0, url: channel, tab};
const standalone = {id, frameId: 0, url: player, tab:{...tab, url:player}};
const embedded = {id, frameId: 5, url: player + '&embedded=1', tab};

function testLaunch() {
	const source = read('content.js');
	const code = source.slice(source.indexOf('function livePlayerSurface'),source.indexOf('let closeEmbeddedPlayer'));
	const address = {сСтраница:'ВОЗМОЖНО_ПРЯМАЯ_ТРАНСЛЯЦИЯ',сКодКанала:'example'};
	let mode = 2;
	const events = [];
	const launch = vm.runInNewContext(code+'launchPlayer',{
		PLAYER_PAGE:2, PLAYER_EMBEDDED:1, playerMode:()=>mode, м_Настройки:{Получить:()=>true},
		запретитьАвтоперенаправлениеЭтойСтраницы:noop,
		задатьАдресСтраницы:()=>events.push('open'),ПолучитьАдресНашегоПроигрывателя:noop,
		waitForEmbeddedPlayer:()=>events.push('embed')
	});
	launch(address,true);
	launch(address);
	mode = 1;
	launch(address,true);
	assert.deepEqual(events,['open','open','embed']);
}

async function testBridge() {
	let receive, observer, removed, changed, timeout, expire, filterId;
	let tabs = [], queries = 0;
	let enabled = false, calls = [], route = 'https', body = guest, user = null;
	let location = new URL(channel), mismatch = {}, fail = '', options;
	const api = {
		runtime: {id, getURL: () => player.split('?')[0], onMessage:{addListener: fn => receive = fn}},
		storage: {local:{get:async () => ({ttvLolPro:enabled})}, onChanged:{addListener: fn => changed = fn}},
		tabs: {onRemoved:{addListener: fn => removed = fn},get:async () => tab,
			query: async filter => {
				queries++;
				assert.equal(filter.windowId,tab.windowId);
				assert.ok(filter.url.every(url=>url.includes('/directory')));
				return tabs;
			}},
		webRequest: {onResponseStarted: {
			addListener(fn, filter) {filterId = filter.tabId; observer = fn;},
			removeListener(fn) {assert.equal(fn, observer); observer = null;}
		}},
		scripting: {async executeScript(args) {
			options = args;
			if (fail === 'timeout') return new Promise(() => {});
			if (fail === 'permission') throw new Error('Unavailable');
			const page = {top: null, fetch: async (target, init) => {
				calls.push({target, init});
				if (target === 'https://gql.twitch.tv/gql') return Response.json({data:{
					streamPlaybackAccessToken:{value: JSON.stringify({channel:'example',user_id:user}),signature:'test'}
				}});
				observer({url:target, tabId:filterId, frameId:0, method:'GET', statusCode:200, proxyInfo:{type:route}, ...mismatch});
				return new Response(body);
			}};
			page.top = page;
			const func = vm.runInNewContext('(' + args.func + ')', {window:page,location,URLSearchParams,crypto,AbortSignal});
			return [{frameId:0, result:await func(...args.args)}];
		}}
	};
	vm.runInNewContext(read('ttv-compat.js'), {
		browser:api, URL, crypto, clearTimeout:noop, setTimeout(fn, ms) {
			if (ms === 5000) timeout = fn;
			if (ms === 15000) expire = fn;
		}
	});
	assert.equal(receive({type:'unrelated'},twitch), undefined);
	assert.equal(await receive(get,standalone),null);
	assert.equal(await receive(get,embedded), null);
	assert.equal(calls.length, 0);
	enabled = true;
	for (const sender of [{...embedded,id:'foreign'}, {...embedded,url:channel}, {...embedded,tab:{...tab,url:channel+'2'}},
		{...embedded,url:player.replace('example','other')+'&embedded=1'}, {...embedded,url:player.replace('player','report')}]) {
		assert.equal(await receive(get,sender), null);
	}
	assert.equal(queries,0);
	assert.equal(receive({type:'weave-prepare-playback'},twitch),undefined);
	assert.equal(calls.length, 0);
	assert.equal(await receive(get,embedded), guest);
	assert.equal(observer, null);
	assert.equal(options.world, 'MAIN');
	assert.equal(options.target.frameIds.join(), '0');
	assert.equal(options.target.tabId, tab.id);
	assert.equal(calls.length, 2);
	const query = JSON.parse(calls[0].init.body);
	assert.match(query.operationName, /PlaybackAccessToken/);
	assert.equal(query.variables.login, 'example');
	assert.equal(query.variables.playerType, 'site');
	assert.equal(new URL(calls[1].target).pathname, '/api/channel/hls/example.m3u8');
	for (const {init} of calls) {
		assert.equal(init.credentials, 'omit');
		assert.equal(init.referrerPolicy, 'no-referrer');
		assert.equal(init.redirect, 'error');
		assert.doesNotMatch(JSON.stringify(init), /authorization|cookie|oauth/i);
	}
	const device = calls[0].init.headers['X-Device-ID'];
	// Only the matching tab and channel get a single, short-lived handoff.
	assert.ok((await receive(get,{...standalone,tab:{...standalone.tab,id:99}})).noDirectory);
	assert.equal(await receive(get,standalone),guest);
	assert.ok((await receive(get,standalone)).noDirectory);
	assert.equal(calls.length,2);
	for (const invalidate of [() => expire(), () => removed(tab.id), () => changed({ttvLolPro:{newValue:false}},'local')]) {
		await receive(get,embedded);
		invalidate();
		assert.ok((await receive(get,standalone)).noDirectory);
	}
	assert.notEqual(calls[2].init.headers['X-Device-ID'],device);
	await receive(get,embedded);
	assert.ok((await receive(get,{...standalone,url:player+'2',tab:{...standalone.tab,url:player+'2'}})).noDirectory);

	calls = [];
	tabs = [{discarded:true}, {hidden:true}, {status:'loading'}, {windowId:4}, {incognito:true},
		{cookieStoreId:'firefox-container-1'}, {url:channel}, {url:'https://www.twitch.tv/directory_fake'},
		{url:'https://www.twitch.tv.example.org/directory'}].map(item=>({...catalog,...item}));
	assert.ok((await receive(get,standalone)).noDirectory);
	assert.equal(calls.length,0);
	location = new URL(catalog.url);
	tabs.push({...catalog,id:57},catalog);
	assert.equal(await receive(get,{...standalone,tab:{...standalone.tab,openerTabId:56}}),guest);
	assert.equal(options.target.tabId,56);
	assert.equal(filterId,56);
	assert.equal(calls.length,2);
	assert.equal(JSON.parse(calls[0].init.body).variables.login,'example');
	assert.equal(calls[0].init.credentials,'omit');
	assert.equal(calls[1].init.credentials,'omit');
	location = new URL(channel); // The directory navigated away before injection.
	assert.equal(await receive(get,standalone),null);
	assert.equal(calls.length,2);
	route = 'direct';
	assert.equal(await receive(get,embedded),null);
	route = 'http';
	for (mismatch of [{frameId:1},{tabId:32},{method:'POST'},{fromCache:true},{statusCode:403},{url:calls[1].target}]) {
		assert.equal(await receive(get,embedded),null);
	}
	mismatch = {};
	for (body of ['bad', guest.replace(url, 'https://example.invalid/'), guest.replace(url,'../'),
		guest.replace(url,'https://abc.playlist.live-video.net@evil.test/v1/playlist/'),
		guest.replace(url,url+'../'), guest.replace(url,url+'x\u2028https://evil.test/'),
		guest + '#EXT-X-KEY:METHOD=AES-128\n', guest + 'x'.repeat(131072)]) {
		assert.equal(await receive(get,embedded),null);
	}
	body = guest.replaceAll('\n','\r\n');
	assert.equal(await receive(get,embedded),guest);
	calls = [];
	user = 21;
	assert.equal(await receive(get,embedded),null);
	assert.equal(calls.length,1);
	location = new URL(channel + '/clips');
	assert.equal(await receive(get,embedded),null);
	assert.equal(calls.length,1);
	fail = 'permission';
	assert.equal(await receive(get,embedded),null);
	fail = 'timeout';
	const blocked = receive(get,embedded);
	await new Promise(resolve => setImmediate(resolve));
	timeout();
	assert.equal(await blocked,null);
	assert.equal(observer,null);
	enabled = false;
	const before = queries;
	assert.equal(await receive(get,standalone),null);
	assert.equal(queries,before);
}

// Exercise the complete playlist loop, including selection, cancellation,
// the segment queue and the quality selector, without making network calls.
async function play({enabled = true, saved = 'CoolCmd', first = media, normal = direct} = {}) {
	const source = read('player.js');
	const code = source.slice(source.indexOf('const м_Список ='), source.indexOf('const м_Преобразователь ='));
	const signal = source.slice(source.indexOf('class ОтменаОбещания'),source.indexOf('function Ждать('));
	const settings = {ttvLolPro:enabled,сНазваниеВарианта:saved,чБитрейтВарианта:1e9,чРазмерБуфера:2};
	const loaded = [], queue = [], status = {}, events = [], writes = [], requests = [];
	const companion = Promise.withResolvers(), preview = Promise.withResolvers();
	let probes = 0, refresh;
	const ctx = vm.createContext({
		URL, performance, AbortController, AbortSignal,
		СОСТОЯНИЕ_ОСТАНОВКА:0, СОСТОЯНИЕ_НАЧАЛО_ТРАНСЛЯЦИИ:1, СОСТОЯНИЕ_СМЕНА_ВАРИАНТА:9,
		СОСТОЯНИЕ_ЗАВЕРШЕНИЕ_ТРАНСЛЯЦИИ:3, ОБРАБОТКА_ЗАГРУЖЕН:2, ОБРАБОТКА_ЖДЕТ_ЗАГРУЗКИ:0,
		ЗАГРУЖАТЬ_СПИСОК_ВАРИАНТОВ_НЕ_ДОЛЬШЕ:1, ЗАГРУЖАТЬ_СПИСОК_СЕГМЕНТОВ_НЕ_ДОЛЬШЕ:1,
		г_чТочноеВремя:0, Узел:()=>status, Текст:k=>k, ЭтоЧисло:()=>true, Проверить:assert.ok,
		Ждать:(_,ms)=>ms===-Infinity ? Promise.resolve() : new Promise(resolve=>refresh=resolve),
		ДобавитьОбработчикИсключений:fn=>fn, м_Журнал:new Proxy({},{get:()=>noop}),
		м_Статистика:{РазобранСписокСегментов:noop,ДобавленыСегментыВОчередь:noop},
		м_События:{ПослатьСобытие:(_, [variants,selected])=>events.push([variants?.length,selected?.сИдентификатор])},
		г_моОчередь:{Добавить:item=>{queue.push(item.data);return item;}},
		Сегмент:class {constructor(stage,data){this.data=data;}},
		ResolveRelativeUrl:(ref,base)=>new URL(ref,base).href,
		м_Настройки:{Получить:key=>settings[key],Изменить:(k,v)=>{writes.push(k);settings[k]=v;}},
		м_Twitch:{ПолучитьАбсолютныйАдресСпискаВариантов:()=> 'https://usher.ttvnw.net/',
			сортироватьСписокВариантов:x=>x, этоРекламныйСегмент:()=>false},
		browser:{runtime:{sendMessage(){probes++;return companion.promise;}}},
		fetch:(uri,options)=>{requests.push([uri,options]);return preview.promise;},
		м_Загрузчик:{ЗагрузитьСледующийСегмент:noop,async Загрузить(_,method,location) {
			if (location==='https://usher.ttvnw.net/') return normal;
			loaded.push(location.split('/').pop());
			return first;
		}}
	});
	vm.runInContext(signal+code+';this.player=м_Список;',ctx);
	ctx.player.Запустить();
	await tick();
	assert.deepEqual(loaded,[saved==='480p'?'small.m3u8':'low.m3u8']);
	assert.ok(queue.includes(url+'chunk.m4s'),'regular video queued before the companion resolves');
	assert.equal(probes,0,'wait for first playback, never block it');
	ctx.player.onPlaying();
	ctx.player.onPlaying();
	assert.equal(probes,Number(enabled));
	return {loaded, queue, events, writes, status, settings, requests, player:ctx.player,
		refresh:async()=>{refresh();await tick();},
		reply:async(body=guest)=>{companion.resolve(body);await tick();},
		ready:async(body=media)=>{preview.resolve(new Response(body,{status:body===null?403:200}));await tick();}};
}

async function testPlayer() {
	const playNow = await play();
	await playNow.refresh(); // even a slow companion does not block ordinary playlist refresh
	assert.deepEqual(playNow.loaded,['low.m3u8','low.m3u8']);
	await playNow.reply();
	assert.equal(playNow.requests[0][0],url+'high.m3u8');
	assert.equal(playNow.requests[0][1].credentials,'omit');
	assert.ok(!playNow.queue.includes(9));
	await playNow.ready();
	assert.deepEqual(playNow.events,[[2,'720p'],[3,'chunked']]);
	assert.equal(playNow.status.textContent,'W_TTV_PROXY');
	assert.deepEqual(playNow.writes,[]);
	await playNow.refresh();
	assert.equal(playNow.loaded.at(-1),'high.m3u8');
	playNow.player.ИзменитьВариантТрансляции(1);
	await tick();
	assert.equal(playNow.loaded.at(-1),'low.m3u8','direct URL kept');
	// Prefer a higher resolution even when its advertised bitrate is lower.
	const res = await play({normal:direct.replace('VIDEO="720p"', 'RESOLUTION=1280x720,VIDEO="720p"')});
	await res.reply(guest.replace('5000000', '1900000,RESOLUTION=1920x1080'));
	await res.ready();
	assert.deepEqual(res.events.at(-1),[3,'chunked']);
	const numbered = media.replace('#EXTINF:', '#EXT-X-TWITCH-LIVE-SEQUENCE:500\n#EXTINF:');
	const aligned = await play({first:numbered});
	await aligned.reply();
	await aligned.ready(numbered+'#EXTINF:2,live\nnext.m4s\n');
	assert.deepEqual(aligned.queue,[1,url+'chunk.m4s',url+'next.m4s']);
	const stale = await play({first:numbered});
	await stale.reply();
	await stale.ready(numbered.replace('SEQUENCE:500','SEQUENCE:495'));
	assert.deepEqual(stale.events,[[2,'720p']]);
	const off = await play({enabled:false});
	await off.reply();
	assert.equal(off.requests.length,0);
	assert.equal(off.status.textContent,undefined);
	const stopped = await play();
	stopped.player.Остановить();
	await stopped.reply();
	assert.equal(stopped.requests.length,0);
	const alone = await play();
	await alone.reply({noDirectory:true});
	assert.equal(alone.status.textContent,'W_TTV_DIRECTORY');
	assert.equal(alone.requests.length,0);
	for (const when of ['saved','before-list','before-media']) {
		const p = await play({saved:when==='saved'?'480p':'CoolCmd'});
		if (when==='before-list') p.player.ИзменитьВариантТрансляции(1);
		await p.reply();
		if (when==='before-media') p.player.ИзменитьВариантТрансляции(1);
		await p.ready();
		assert.deepEqual(p.events.at(-1),[3,'480p']);
		assert.equal(p.settings.сНазваниеВарианта,'480p');
		assert.equal(p.loaded.at(-1),'small.m3u8');
		assert.equal(p.queue.filter(x=>x===9).length,Number(when!=='saved'));
	}
	for (const master of [null,'bad',guest.replace('"42"','"43"'),intro+high,direct,guest.replace('5000000','1000000')]) {
		const p=await play();
		await p.reply(master);
		assert.equal(p.requests.length,0);
		assert.equal(p.status.textContent,'W_TTV_NORMAL');
	}
	for (const first of [null,'invalid',media+'#EXT-X-ENDLIST\n','#EXTM3U\n#EXT-X-TARGETDURATION:2\n']) {
		const p=await play();
		await p.reply(); await p.ready(first);
		assert.equal(p.status.textContent,'W_TTV_NORMAL');
		assert.ok(!p.queue.includes(9));
		await p.refresh();
		assert.equal(p.loaded.at(-1),'low.m3u8');
	}
	for (const cancel of [p=>p.player.Остановить(),p=>p.player.cancelCheck(),p=>p.settings.ttvLolPro=false]) {
		const p = await play();
		await p.reply(); cancel(p); await p.ready();
		assert.ok(!p.queue.includes(9));
		assert.deepEqual(p.events,[[2,'720p']]);
	}
}

(async () => {
	testLaunch();
	await testBridge();
	await testPlayer();
	console.log('PASS: immediate playback, directory isolation, guest requests, handoff, auto upgrade, manual choice and fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});
