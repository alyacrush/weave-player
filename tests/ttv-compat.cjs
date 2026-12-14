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
const guest = intro + high + low;
const direct = intro + low;
const media = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,live\nchunk.m4s\n';
const prepare = {type:'weave-prepare-playback', login:'example'};
const get = {type:'weave-get-playback'};
const tab = {id: 71, url: channel};
const twitch = {id, frameId: 0, url: channel, tab};
const standalone = {id, frameId: 0, url: player, tab:{...tab, url:player}};
const embedded = {id, frameId: 5, url: player + '&embedded=1', tab};

async function testLaunch() {
	const source = read('content.js');
	const code = source.slice(source.indexOf('function livePlayerSurface'),source.indexOf('let closeEmbeddedPlayer'));
	const address = {сСтраница:'ВОЗМОЖНО_ПРЯМАЯ_ТРАНСЛЯЦИЯ',сКодКанала:'example'};
	let mode = 2, enabled = false, finish;
	const events = [];
	let video = false, poll, timeout;
	const ctx = vm.createContext({
		location:new URL(channel),launchGeneration:0, PLAYER_PAGE:2, PLAYER_EMBEDDED:1,
		cancelSurfaceWait:null,
		document:{querySelector:()=>({clientHeight:100,querySelector:()=>video})},
		window:{
			setInterval:fn=>{poll=fn;}, clearInterval:()=>{poll=null;},
			setTimeout:(fn,ms)=>{assert.equal(ms,1500);timeout=fn;},clearTimeout:()=>{timeout=null;}
		},
		playerMode:()=>mode, м_Настройки:{Получить:()=>enabled},
		browser:{runtime:{sendMessage:msg=>new Promise(resolve=>{events.push(msg.type);finish=resolve;})}},
		запретитьАвтоперенаправлениеЭтойСтраницы:noop,
		задатьАдресСтраницы:()=>events.push('open'),ПолучитьАдресНашегоПроигрывателя:noop,
		waitForEmbeddedPlayer:()=>events.push('embed')
	});
	const launch = vm.runInContext(code+'launchPlayer',ctx);
	await launch(address,true);
	enabled = true;
	mode = 1;
	await launch(address,true);
	assert.deepEqual(events.splice(0),['open','embed']);
	mode = 2;
	const early = launch(address,true);
	poll();
	assert.deepEqual(events,[]);
	video = true;
	poll();
	await Promise.resolve();
	assert.equal(poll,null);
	assert.equal(timeout,null);
	assert.deepEqual(events,['weave-prepare-playback']);
	finish();
	await early;
	assert.deepEqual(events.splice(0),['weave-prepare-playback','open']);
	video = false;
	const canceled = launch(address,true);
	ctx.launchGeneration++;
	ctx.cancelSurfaceWait();
	await canceled;
	assert.equal(poll,null);
	assert.deepEqual(events,[]);
	const unavailable = launch(address,true);
	timeout();
	await Promise.resolve();
	finish();
	await unavailable;
	assert.deepEqual(events.splice(0),['weave-prepare-playback','open']);
	video = true;
	const pending = launch(address,true);
	await Promise.resolve();
	assert.deepEqual(events.splice(0),['weave-prepare-playback']);
	ctx.location.pathname = '/other';
	finish();
	await pending;
	assert.deepEqual(events,[]);
	ctx.location.pathname = '/example';
	const ready = launch(address,true);
	await Promise.resolve();
	finish();
	await ready;
	assert.deepEqual(events,['weave-prepare-playback','open']);
}

async function testBridge() {
	let receive, observer, removed, changed, timeout, expire;
	let enabled = false, calls = [], route = 'https', body = guest, user = null;
	let location = new URL(channel), mismatch = {}, fail = '', options;
	const api = {
		runtime: {id, getURL: () => player.split('?')[0], onMessage:{addListener: fn => receive = fn}},
		storage: {local:{get:async () => ({ttvLolPro:enabled})}, onChanged:{addListener: fn => changed = fn}},
		tabs: {onRemoved:{addListener: fn => removed = fn}},
		webRequest: {onResponseStarted: {
			addListener(fn, filter) {assert.equal(filter.tabId, tab.id); observer = fn;},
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
				observer({url:target, tabId:tab.id, frameId:0, method:'GET', statusCode:200, proxyInfo:{type:route}, ...mismatch});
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
	await receive(prepare,twitch);
	assert.equal(await receive(get,embedded), null);
	assert.equal(calls.length, 0);
	enabled = true;
	for (const sender of [{...embedded,id:'foreign'}, {...embedded,url:channel}, {...embedded,tab:{...tab,url:channel+'2'}},
		{...embedded,url:player.replace('example','other')+'&embedded=1'}, {...embedded,url:player.replace('player','report')}]) {
		assert.equal(await receive(get,sender), null);
	}
	for (const sender of [{...twitch,frameId:1}, {...twitch,tab:{...tab,url:channel+'/clips'}}, {...twitch,url:channel.replace('www','bad')}]) {
		assert.equal(await receive(prepare,sender), null);
	}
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
	assert.equal(await receive(prepare,twitch), null);
	assert.notEqual(calls[2].init.headers['X-Device-ID'],device);
	assert.equal(await receive(get,{...standalone,tab:{id:99}}),null);
	assert.equal(await receive(get,standalone),guest);
	assert.equal(await receive(get,standalone),null);
	// Twitch can navigate from the directory in the same document.
	await receive(prepare,{...twitch,url:'https://www.twitch.tv/directory'});
	assert.equal(await receive(get,standalone),guest);
	await receive(prepare,{...twitch,tab:{...tab,url:channel+'2'}});
	assert.equal(await receive(get,standalone),null);
	for (const invalidate of [() => expire(), () => removed(tab.id), () => changed({ttvLolPro:{newValue:false}},'local')]) {
		await receive(prepare,twitch);
		invalidate();
		assert.equal(await receive(get,standalone),null);
	}
	await receive(prepare,twitch);
	assert.equal(await receive(get,{...standalone,url:player+'2'}),null);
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
}

async function testPlayer() {
	const source = read('player.js');
	const part = source.slice(source.indexOf('const м_Список ='), source.indexOf('function задатьСостояниеРекламы('));
	async function play({master = guest, enabled = true, first = media, cancel = false} = {}) {
		const loaded = [], status = {};
		let probes = 0, error;
		const signal = {лОтменено:false};
		const ctx = vm.createContext({
			URL, performance, СОСТОЯНИЕ_ОСТАНОВКА:0, ЗАГРУЖАТЬ_СПИСОК_ВАРИАНТОВ_НЕ_ДОЛЬШЕ:1, ЗАГРУЖАТЬ_СПИСОК_СЕГМЕНТОВ_НЕ_ДОЛЬШЕ:1,
			г_чТочноеВремя:0, Узел:()=>status, Текст:k=>k, ЭтоЧисло:()=>true, Проверить:assert.ok,
			Ждать:()=>Promise.resolve(), ОтменаОбещания:{ПРИЧИНА:Error('cancel')}, ДобавитьОбработчикИсключений:fn=>fn,
			м_Журнал:new Proxy({},{get:()=>noop}), м_Статистика:{РазобранСписокСегментов:noop},
			ResolveRelativeUrl:(ref,base)=>new URL(ref,base).href,
			м_Настройки:{Получить:key=>key==='ttvLolPro'?enabled:'chunked'},
			м_Twitch:{ПолучитьАбсолютныйАдресСпискаВариантов:()=> 'https://usher.ttvnw.net/',
				сортироватьСписокВариантов:x=>x, этоРекламныйСегмент:()=>false},
			browser:{runtime:{async sendMessage(){ probes++; return master; }}},
			м_Загрузчик:{ЗагрузитьСледующийСегмент:noop,async Загрузить(_,method,location) {
				if (location==='https://usher.ttvnw.net/') return direct;
				loaded.push(location);
				if (location.includes('high')) {
					if (cancel) signal.лОтменено = true;
					if (first === null) throw cancel ? ctx.ОтменаОбещания.ПРИЧИНА : '403';
					return first;
				}
				return media;
			}}
		});
		vm.runInContext(part + 'return new ОбновлениеСписков(false);})();this.list=м_Список;',ctx);
		const list = ctx.list;
		list._обновленСписокСегментов = () => 1000;
		list._списокНеОбновлен = (_,reason) => {error = reason;};
		list._обновить(signal,-Infinity);
		list._обновить = noop;
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(error, undefined);
		assert.equal(probes, Number(enabled));
		return [loaded.map(item=>item.split('/').pop()).join(), status.textContent];
	}
	assert.deepEqual(await play(),['high.m3u8','W_TTV_PROXY']);
	assert.deepEqual(await play({enabled:false}), ['low.m3u8',undefined]);
	for (const master of [null,'bad',guest.replace('"42"','"43"'),intro+high,direct.replace('2000000','1000000')]) {
		assert.deepEqual(await play({master}), ['low.m3u8','W_TTV_NORMAL']);
	}
	for (const first of [null,'invalid',media+'#EXT-X-ENDLIST\n','#EXTM3U\n#EXT-X-TARGETDURATION:2\n']) {
		assert.deepEqual(await play({first}),['high.m3u8,low.m3u8','W_TTV_NORMAL']);
	}
	assert.deepEqual(await play({first:null,cancel:true}),['high.m3u8',undefined]);
}

(async () => {
	await testLaunch();
	await testBridge();
	await testPlayer();
	console.log('PASS: guest playback, verified proxy, scoped handoff, timeout, playlist safety, quality and media fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});
