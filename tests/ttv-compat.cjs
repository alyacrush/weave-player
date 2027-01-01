'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync('addon/' + file, 'utf8');
const noop = () => {};
const channel = 'https://www.twitch.tv/example';
const directory = 'https://www.twitch.tv/directory';
const helperUrl = directory + '?weave=quality-check';
const legacyHelperUrl = directory + '?weave=0&weave-check=1#weave-quality-old';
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
const tab = {id:71, windowId:3, incognito:false, cookieStoreId:'firefox-default', status:'complete', url:channel};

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

function testSelector() {
	const source = read('player.js');
	const handler = source.slice(source.indexOf('const ОбработатьИзменениеВариантаТрансляции ='),
		source.indexOf('const ОбработатьИзменениеГромкостиКолесом ='));
	const render = source.slice(source.indexOf('function ОбновитьСписокВариантовТрансляции('),
		source.indexOf('function обработатьНачалоРекламы()',source.indexOf('function ОбновитьСписокВариантовТрансляции(')));
	let saved = 'CoolCmd';
	const choices = [], select = [];
	select.add = item => select.push(item);
	const api = vm.runInNewContext(handler + render + '({render:ОбновитьСписокВариантовТрансляции,change:ОбработатьИзменениеВариантаТрансляции})', {
		м_Журнал:{Окак:noop}, м_Настройки:{Получить:()=>saved}, ДобавитьОбработчикИсключений:fn=>fn,
		м_Список:{ИзменитьВариантТрансляции:index=>choices.push(index)},
		Узел:()=>select, Текст:k=>k, Option:class {constructor(text,value,defaultSelected,selected){Object.assign(this,{text,selected});}}
	});
	const variants = [{сНазвание:'1080p60 (source)'},{сНазвание:'720p'}];
	api.render([variants,variants[0]]);
	assert.equal(select[0].text,'W_BEST · 1080p');
	assert.deepEqual(select.map(item=>item.selected),[true,false,false]);
	saved='720p';
	api.render([variants,variants[1]]);
	assert.deepEqual(select.map(item=>item.selected),[false,false,true]);
	for (const selectedIndex of [2,1,0,-1]) api.change({target:{selectedIndex}});
	assert.deepEqual(choices,[1,0,-1]);
	api.render([null,null]);
	assert.equal(select.length,0);
	assert.ok(select.disabled);
}

async function testBridge() {
	let connect, changed, nextId = 100, peak = 0, enabled = false, allowed = true;
	let expires, privileged = false;
	let route = 'https', body = guest, user = null, mismatch = {}, fail = '', options, calls = [];
	let currentPage = channel, borrowedPage, delay, gates = [];
	const notifications = [];
	let useDirectory = false, candidate = null, mediaPresent = false, searches = 0, seq = 0;
	const activated = subscribersEvent();
	function subscribersEvent() {
		const listeners = new Set();
		return {addListener:fn=>listeners.add(fn), removeListener:fn=>listeners.delete(fn), fire:event=>listeners.forEach(fn=>fn(event))};
	}
	const timers = new Map(), helpers = new Map(), stores = new Set(), created = [], deleted = [], navigations = [];
	const subscribers = () => {
		const map = new Map();
		return {
			addListener(fn, filter) {map.set(fn,filter?.tabId);},
			removeListener(fn) {map.delete(fn);},
			fire(id, ...args) {
				let result;
				for (const [fn, filterId] of map) {
					if (filterId === id || filterId === undefined) result = fn(...args) ?? result;
				}
				return result;
			},
			get count() {return map.size;}
		};
	};
	const updates = subscribers(), responses = subscribers(), blocks = subscribers(), removed = subscribers();
	const manifest = JSON.parse(read('manifest.json'));
	assert.ok(manifest.optional_permissions.includes('tabHide'));
	assert.ok(manifest.permissions.includes('contextualIdentities'));
	assert.ok(![...manifest.permissions,...manifest.optional_permissions].includes('history'));
	for (const script of ['content.js','autoclaim.js']) {
		const {exclude_globs: globs} = manifest.content_scripts.find(entry=>entry.js.includes(script));
		assert.ok(globs.includes(helperUrl));
		assert.ok(globs.includes('https://www.twitch.tv/*?weave=0&weave-check=1*'));
	}
	const api = {
		cookies:{onChanged:subscribersEvent()},
		runtime: {id, getURL: () => player.split('?')[0], getManifest:()=>manifest, onConnect:{addListener: fn => connect = fn}},
		storage: {local:{get:async () => ({ttvLolPro:enabled,ttvUseDirectory:useDirectory})}, onChanged:{addListener: fn => changed = fn}},
		permissions: {onRemoved:subscribers(), remove:async()=>true, contains: async () => allowed},
		contextualIdentities: {
			async create({name}) {
				const cookieStoreId = 'firefox-container-' + nextId++;
				stores.add(cookieStoreId);
				created.push({cookieStoreId,name});
				peak = Math.max(peak,stores.size);
				if (fail === 'late-create') await delay.promise;
				return {cookieStoreId};
			},
			async remove(store) {
				assert.ok(stores.delete(store));
				assert.ok(![...helpers.values()].some(t=>t.cookieStoreId===store));
				deleted.push(store);
			}
		},
		tabs: {
			onUpdated:updates, onRemoved:removed, onActivated:activated,
			async create(args) {
				assert.ok(stores.has(args.cookieStoreId));
				assert.equal(args.url,'about:blank');
				assert.equal(args.active,false);
				assert.equal(args.muted,true);
				if (fail === 'create') throw new Error('test');
				const item = {...args, id:nextId++, hidden:false};
				helpers.set(item.id,item);
				return item;
			},
			async hide(id) {
				if (fail === 'hide') return [];
				helpers.get(id).hidden=true;
				return [id];
			},
			async update(id, {url,loadReplace}) {
				const current = helpers.get(id);
				assert.ok(current.hidden);
				assert.equal(url,helperUrl);
				assert.equal(loadReplace,true);
				navigations.push({id,url,store:current.cookieStoreId});
				const navigation = {tabId:id,type:'main_frame',method:'GET'};
				assert.equal(blocks.fire(id,{...navigation,url}),undefined);
				for (const blockedUrl of [directory,legacyHelperUrl,url+'&extra=1']) {
					assert.equal(blocks.fire(id,{...navigation,url:blockedUrl}).cancel,true);
				}
				for (const type of ['media','script','image','sub_frame','websocket']) {
					assert.equal(blocks.fire(id,{tabId:id,type,url:channel,method:'GET'}).cancel,true);
				}
				current.url=url;
				if (fail === 'update') throw new Error('test');
				if (fail === 'loading') return;
				if (fail === 'redirect') {
					current.url = channel + '/clips';
					updates.fire(id,id,{url:current.url},current);
					return;
				}
				if (fail === 'reveal') {
					current.hidden=false;
					updates.fire(id,id,{hidden:false},current);
					return;
				}
				current.status='complete';
				updates.fire(id,id,{status:'complete'},current);
			},
			async get(id) {return candidate?.id===id?candidate:helpers.get(id);},
			async remove(id) {assert.ok(helpers.delete(id));},
			async query({cookieStoreId,url}) {
				if (url) {searches++;return candidate?[candidate]:[];}
				assert.ok(stores.has(cookieStoreId));
				return [...helpers.values()].filter(item=>item.cookieStoreId===cookieStoreId);
			}
		},
		webRequest: {onBeforeRequest: blocks, onResponseStarted: responses},
		scripting: {async executeScript(args) {
			if (args.world==='ISOLATED') return [{frameId:0,result:!mediaPresent}];
			if (args.args.length===1) return [];
			options = args;
			const tabId = args.target.tabId;
			const helper = helpers.get(tabId);
			if (fail === 'timeout') return new Promise(() => {});
			if (fail === 'permission') throw new Error('Unavailable');
			if (fail === 'hold') {
				const wait = Promise.withResolvers();
				gates.push(wait);
				await wait.promise;
			}
			const location = new URL(helper?.url ?? (candidate?.id===tabId?borrowedPage ?? candidate.url:currentPage));
			const login=args.args[0];
			const requestId='mock-'+(++seq);
			const deadline = new AbortController();
			const page = {top: null, addEventListener:noop, removeEventListener:noop, fetch: async (target, init) => {
				calls.push({target, init, tabId, requestId});
				const outgoing={tabId,requestId,frameId:0,url:target,type:'xmlhttprequest',method:init.method || 'GET'};
				assert.equal(blocks.fire(tabId,outgoing),undefined);
				if (helper) {
					const event = outgoing;
					if (event.method==='GET') assert.ok(blocks.fire(tabId,{...event,url:target+'bad'}).cancel);
					assert.equal(blocks.fire(tabId,{...event,method:'OPTIONS'}),undefined);
				}
				if (fail === (init.method === 'POST' ? 'token-timeout' : 'playlist-timeout')) {
					deadline.abort(new DOMException('expired','TimeoutError'));
					init.signal.throwIfAborted();
				}
				if (target === 'https://gql.twitch.tv/gql') return Response.json({data:{
					streamPlaybackAccessToken:{value: JSON.stringify({channel:JSON.parse(init.body).variables.login,user_id:user,expires,chansub:{privileged}}),signature:'test'}
				}});
				if (fail === 'limited') return new Response('',{status:429,headers:{'retry-after':'60'}});
				if (fail === 'denied') return new Response('',{status:403});
				if (fail === 'fetch') throw {uncloneable:noop};
				const event = {url:target, requestId,tabId, frameId:0, method:'GET', statusCode:200, proxyInfo:{type:route}, ...mismatch};
				const notify = (changes={}) => responses.fire(tabId,{...event,...changes});
				if (fail === 'late-response') notifications.push(notify);
				else notify();
				return new Response(body.replaceAll('high.m3u8', login + '.m3u8'));
			}};
			page.top = page;
			const document = {hidden:true, title:'Twitch', querySelector:()=>mediaPresent};
			const signals = {any:signals=>AbortSignal.any(signals),timeout:()=>deadline.signal};
			const func = vm.runInNewContext('(' + args.func + ')', {window:page,location,URLSearchParams,crypto,AbortSignal:signals,AbortController,TextDecoder,document});
			const result = await func(...args.args);
			assert.equal(document.title,helper ? 'Weave – Quality check' : 'Twitch');
			return [{frameId:0, result}];
		}}
	};
	vm.runInNewContext(read('ttv-compat.js'), {
		browser:api, URL, crypto, AbortController, AbortSignal, clearTimeout:fn=>timers.delete(fn),
		setTimeout(fn,ms) {timers.set(fn,ms);return fn;}
	});
	function open(sender,name='weave-get-playback') {
		const result = Promise.withResolvers();
		let close = noop, message = noop;
		connect({sender:{...sender,tab:{...sender.tab}},name,onMessage:{addListener:fn=>message=fn},onDisconnect:{addListener:fn=>close=fn},
			postMessage:result.resolve,disconnect:()=>result.resolve(null)});
		return {promise:result.promise, done:()=>message('complete'), close:()=>{close();result.resolve(null);}};
	}
	async function receive(sender,name) {
		const session=open(sender,name);
		const value=await session.promise;
		session.done();
		session.close();
		await tick();
		return value;
	}
	function clean() {
		assert.equal(helpers.size,0);
		assert.equal(stores.size,0);
		assert.equal(updates.count+responses.count+blocks.count+removed.count,0);
		assert.equal(timers.size,0);
		assert.equal(created.length,deleted.length);
	}
	const expected = guest.replace('high.m3u8','example.m3u8');
	assert.equal(await receive(standalone),null);
	assert.equal(await receive(embedded),null);
	enabled = true;
	for (const sender of [twitch, {...embedded,id:'foreign'}, {...embedded,url:channel}, {...embedded,tab:{...tab,url:channel+'2'}},
		{...embedded,url:player.replace('example','other')+'&embedded=1'}, {...embedded,url:player.replace('player','report')},
		{...standalone,url:player+'&embedded=1'}]) {
		assert.equal(await receive(sender),null);
	}
	assert.equal((await receive({...standalone,tab:{...standalone.tab,incognito:true}})).status,'W_TTV_PRIVATE');
	allowed=false;
	assert.equal((await receive(standalone)).status,'W_TTV_DENIED');
	assert.equal(created.length,0);
	assert.equal(calls.length,0);
	allowed=true;
	assert.equal(await receive(embedded),expected);
	assert.equal(options.args[6],4500);
	assert.equal(options.world,'MAIN');
	assert.equal(options.target.frameIds.join(),'0');
	assert.equal(options.target.tabId,tab.id);
	assert.equal(created.length,0);
	assert.equal(await receive(standalone),expected);
	assert.equal(options.args[6],8000);
	assert.equal(created.length,1);
	assert.notEqual(options.target.tabId,tab.id);
	assert.equal(calls.length,4);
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
	assert.notEqual(calls[0].init.headers['X-Device-ID'],calls[2].init.headers['X-Device-ID']);
	route = 'direct';
	assert.equal((await receive(standalone)).status,'W_TTV_DIRECT');
	route = 'http';
	function expireConfirmation() {
		const pair = [...timers].find(([,ms])=>ms===500);
		assert.ok(pair, 'waiting for a matching response only');
		pair[0]();
	}
	for (mismatch of [{frameId:1},{tabId:32},{requestId:'old'},{method:'POST'},{fromCache:true},{statusCode:403},{url:calls[1].target}]) {
		const pending = receive(embedded);
		await tick();
		if ([...timers.values()].includes(500)) expireConfirmation();
		assert.equal((await pending).status,'W_TTV_DIRECT');
		clean();
	}
	mismatch = {};
	fail = 'late-response';
	for (const sender of [standalone, embedded]) {
		const pending = receive(sender);
		await tick();
		assert.equal(timers.size,2);
		assert.equal(responses.count,1);
		const notify = notifications.shift();
		notify({url:calls[1].target}); // stale nonce
		notify();
		assert.equal(await pending,expected);
		clean();
	}
	for (const end of ['timeout','direct','disconnect','disable','tab-closed']) {
		const pending = open(standalone);
		await tick();
		const notify = notifications.shift();
		if (end === 'timeout') expireConfirmation();
		if (end === 'direct') notify({proxyInfo:{type:'direct'}});
		if (end === 'disconnect') pending.close();
		if (end === 'disable') changed({ttvLolPro:{newValue:false}},'local');
		if (end === 'tab-closed') {
			const [id] = helpers.keys();
			helpers.delete(id);
			removed.fire(id,id);
		}
		notify(); // too late, cannot override a negative or cancelled decision
		assert.equal((await pending.promise)?.status,['timeout','direct'].includes(end)?'W_TTV_DIRECT':end==='tab-closed'?'W_TTV_HELPER':undefined);
		pending.close();
		await tick();
		clean();
	}
	fail = '';
	for (body of ['bad', guest.replace(url, 'https://example.invalid/'), guest.replace(url,'../'),
		guest.replace(url,'https://abc.playlist.live-video.net@evil.test/v1/playlist/'),
		guest.replace(url,url+'../'), guest.replace(url,url+'x\u2028https://evil.test/'),
		guest + '#EXT-X-KEY:METHOD=AES-128\n', guest + 'x'.repeat(131072)]) {
		assert.equal((await receive(embedded)).status,'W_TTV_GUEST');
	}
	body = guest.replaceAll('\n','\r\n');
	assert.equal(await receive(embedded),expected);
	calls = [];
	user = 21;
	assert.equal((await receive(standalone)).status,'W_TTV_GUEST');
	assert.equal(calls.length,1);
	currentPage = channel + '/clips';
	assert.equal((await receive(embedded)).status,'W_TTV_GUEST');
	assert.equal(calls.length,1);
	user=null;
	for (fail of ['token-timeout','playlist-timeout','fetch']) {
		const before = calls.length;
		assert.equal((await receive(standalone)).status,fail==='fetch'?'W_TTV_GUEST':'W_TTV_TIMEOUT');
		assert.equal(calls.length-before,fail==='token-timeout'?1:2);
		clean();
	}
	for (fail of ['permission','create','update','hide']) {
		const expectedError = fail === 'hide' ? 'W_TTV_HIDE' : 'W_TTV_HELPER';
		assert.equal((await receive(standalone))?.status,expectedError);
		clean();
	}
	for (fail of ['timeout','loading']) {
		const pending = receive(standalone);
		await tick();
		assert.equal(timers.size,1);
		assert.equal([...timers.values()][0],12000);
		[...timers.keys()][0]();
		assert.equal((await pending).status,'W_TTV_TIMEOUT');
		clean();
	}
	for (fail of ['timeout','loading','late-create']) {
		delay = Promise.withResolvers();
		const pending = open(standalone);
		await tick();
		pending.close();
		delay.resolve();
		await tick();
		clean();
	}

	const stream = i => {
		const url = player.replace('example','channel'+i);
		return {...standalone,url,tab:{...standalone.tab,id:500+i,url}};
	};
	// Three checks share one container and one listener, including same-channel players.
	const initial = created.length;
	fail='late-response';
	const group=Array.from({length:10},(_,i)=>open(stream(i)));
	for (let i=0;i<10;i+=3) {
		await tick();
		const n=Math.min(3,10-i);
		if (i===0) assert.equal(options.args[6],4500,'preserve the shorter timer with queued players');
		assert.equal(notifications.length,n);
		assert.equal(helpers.size,1);
		for (let j=0;j<n;j++) notifications.pop()();
		await tick();
		assert.equal(notifications.length,0,'preview still holds the slot');
		for (let j=i;j<i+n;j++) {
			assert.ok((await group[j].promise).includes('/channel'+j+'.m3u8'));
			group[j].done();
		}
	}
	await tick();
	assert.equal(created.length-initial,1);
	assert.equal(peak,1);
	assert.equal(helpers.size,1);
	assert.equal(blocks.count,1);
	const idle=[...timers].find(([,ms])=>ms===5000)[0];
	fail='';
	const warm=open(standalone);
	assert.equal(await warm.promise,expected);
	warm.done();
	await tick();
	assert.ok(!timers.has(idle),'reuse cancels stale timer');
	assert.equal(created.length-initial,1);
	group.forEach(x=>x.close());
	assert.equal(helpers.size,1);
	warm.close();
	await tick();
	clean();

	// Releasing a consumer cannot make a late page result belong to another stream.
	fail='hold';
	const holds=[0,1,2,3,4,5].map(i=>open(stream(i)));
	await tick();
	assert.equal(gates.length,3);
	assert.equal(await receive(stream(0)),null);
	holds[1].close();
	activated.fire({windowId:3,tabId:505});
	await tick();
	assert.equal(gates.length,3,'cancelled page call still occupies its slot');
	gates[1].resolve();
	await tick();
	assert.equal(gates.length,4);
	gates[3].resolve();
	await tick();
	assert.ok((await holds[5].promise).includes('channel5'));
	holds[5].done();
	await tick();
	assert.equal(gates.length,5);
	gates[4].resolve();
	assert.ok((await holds[3].promise).includes('channel3'));
	holds[3].done();
	await tick();
	gates[5].resolve();
	gates[0].resolve();
	gates[2].resolve();
	await tick();
	for(const i of [0,2,4]) assert.ok((await holds[i].promise).includes('channel'+i));
	holds.forEach(x=>x.close());
	gates=[];
	await tick();
	clean();

	fail='';
	const live=open(standalone);
	await live.promise;
	live.done();await tick();
	const firstHelper=navigations.at(-1);
	const firstRequest=calls.at(-1);
	const [timer]=timers.keys();
	timers.delete(timer);timer();
	await tick();
	assert.equal(helpers.size,0,'idle even while live');
	assert.ok(!stores.has(firstHelper.store));
	fail='late-response';
	const replacement=receive(standalone);
	await tick();
	const secondHelper=navigations.at(-1);
	assert.notEqual(firstHelper.id,secondHelper.id);
	assert.notEqual(firstHelper.store,secondHelper.store);
	assert.equal(firstHelper.url,secondHelper.url,'separate helpers navigate to one stable address');
	assert.notEqual(new URL(firstRequest.target).searchParams.get('weave_request'),
		new URL(calls.at(-1).target).searchParams.get('weave_request'));
	const secondResponse=notifications.shift();
	secondResponse({url:firstRequest.target,proxyInfo:{type:'direct'}});
	secondResponse();
	assert.equal(await replacement,expected,'completed session is released with the idle helper');
	live.close();clean();
	const a=open(standalone),b=open({...standalone,tab:{...standalone.tab,id:45}});
	await tick();
	const sent=calls.slice(-4).filter(({init})=>!init.method);
	assert.equal(sent.length,2);
	assert.equal(sent[0].tabId,sent[1].tabId);
	assert.notEqual(new URL(sent[0].target).searchParams.get('weave_request'),
		new URL(sent[1].target).searchParams.get('weave_request'));
	const [responseA,responseB]=notifications.splice(0);
	responseA({requestId:sent[1].requestId,proxyInfo:{type:'direct'}});
	responseB({requestId:sent[0].requestId,proxyInfo:{type:'direct'}});
	responseB();responseA();
	assert.deepEqual(await Promise.all([a.promise,b.promise]),[expected,expected],'each request requires its own Firefox request ID');
	a.close();b.close();await tick();clean();

	// The last pending guest call may hang after a different player has
	// finished its check. Its deadline must still release the shared tab.
	fail='';
	const watching=open(standalone);
	await watching.promise;
	watching.done();
	await tick();
	fail='timeout';
	const blocked=open(stream(7));
	await tick();
	const timeout=[...timers].find(([,ms])=>ms===12000)[0];
	timeout();
	assert.equal((await blocked.promise).status,'W_TTV_TIMEOUT');
	await tick();
	assert.equal(helpers.size,0,'hanging check must not pin the helper forever');
	watching.close();
	clean();
	fail='hold';
	const slow=[1,2,3,4].map(i=>open(stream(i)));
	await tick();
	assert.equal(gates.length,3);
	const queuedTimer=[...timers].filter(([,ms])=>ms===12000).at(-1)[0];
	queuedTimer();
	assert.equal((await slow[3].promise).status,'W_TTV_TIMEOUT');
	gates.forEach(g=>g.resolve());
	await tick();
	assert.equal(gates.length,3,'expired queue entry never starts');
	slow.forEach(job=>job.close());
	gates=[];
	await tick();
	clean();
	fail='';
	const other={...stream(1),tab:{...stream(1).tab,cookieStoreId:'firefox-container-other'}};
	const count=created.length;
	assert.ok((await Promise.all([receive(stream(2)),receive(other)])).every(Boolean));
	assert.equal(created.length-count,2);
	assert.equal(peak,1);
	clean();

	// The catalog is opt-in. Exclude active, private, playing and cross-store tabs.
	const safe={...tab,id:87,url:'https://www.twitch.tv/directory/following/live'};
	candidate=safe;
	assert.equal(searches,0);
	await receive(standalone);
	assert.equal(searches,0);
	useDirectory=true;
	const base=created.length;
	for (const url of [directory,safe.url+'?sort=VIEWER_COUNT#live']) {
		candidate={...safe,url};
		assert.equal(await receive(standalone),expected);
		assert.equal(options.target.tabId,87);
	}
	assert.equal(created.length,base);
	clean();
	for (const overrides of [{active:true},{audible:true},{sharingState:{screen:'Window'}},{discarded:true},
		{hidden:true},{incognito:true},{windowId:4},{cookieStoreId:'firefox-container-2'},
		{url:channel},{url:directory+'evil'},{url:helperUrl},{url:legacyHelperUrl},
		{url:safe.url+'?weave-check=1'},{url:safe.url+'#weave-quality-old'}]) {
		candidate={...safe,...overrides};
		assert.equal(await receive(standalone),expected);
		assert.notEqual(options.target.tabId,87);
		clean();
	}
	// Repeat the marker checks in MAIN if the page changed after eligibility was checked.
	candidate={...safe,url:directory};
	const fetchCount=calls.length;
	for (borrowedPage of [helperUrl,legacyHelperUrl,directory+'#weave-quality-old']) {
		assert.equal((await receive(standalone)).status,'W_TTV_GUEST');
		assert.equal(options.target.tabId,87);
		assert.equal(calls.length,fetchCount);
		clean();
	}
	borrowedPage=undefined;
	candidate=safe;
	mediaPresent=true;
	assert.equal(await receive(standalone),expected);
	assert.notEqual(options.target.tabId,87);
	mediaPresent=false;
	fail='late-response';
	const lost=receive(standalone);
	await tick();
	assert.equal(options.target.tabId,87);
	candidate=null;
	removed.fire(87,87);
	await tick();
	assert.equal(notifications.length,2);
	notifications.shift()();
	notifications.shift()();
	assert.equal(await lost,expected);
	clean();
	candidate=safe;
	const moved=receive(standalone);
	await tick();
	candidate={...safe,active:true};
	activated.fire({windowId:3,tabId:87});
	await tick();
	assert.equal(notifications.length,2,'user activated the catalog during a check');
	notifications.shift()();
	notifications.shift()();
	assert.equal(await moved,expected);
	clean();
	candidate=safe;
	const stoppedBorrow=open(standalone);
	await tick();
	const beforeRevoke=created.length;
	changed({ttvUseDirectory:{newValue:false}},'local');
	notifications.shift()();
	assert.equal(await stoppedBorrow.promise,null);
	await tick();
	assert.equal(created.length,beforeRevoke,'no replay after withdrawing consent');
	clean();
	candidate=safe;
	fail='';
	route='direct';
	const directCount=created.length;
	assert.equal((await receive(standalone)).status,'W_TTV_DIRECT');
	assert.equal(created.length,directCount);
	route='https';
	candidate=null;useDirectory=false;
	// A tab lost in the middle of a check only gets one recovery. No
	// direct answer or manual takeover may cause an automatic retry.
	fail='late-response';
	const recovered=receive(standalone);
	await tick();
	const [discarded]=helpers.values();
	const generation=created.length;
	discarded.discarded=true;
	updates.fire(discarded.id,discarded.id,{discarded:true},discarded);
	await tick();
	assert.equal(created.length,generation+1);
	assert.equal(notifications.length,2);
	notifications.shift()();
	notifications.shift()();
	assert.equal(await recovered,expected);
	clean();
	fail='loading';
	const stopped=Array.from({length:4},(_,i)=>receive(stream(i)));
	await tick();
	assert.equal(helpers.size,1);
	changed({ttvLolPro:{newValue:false}},'local');
	await Promise.all(stopped);
	await tick();
	clean();
	fail = '';
	useDirectory = false;
	expires = Math.floor(Date.now()/1000)+1200;
	const probe = async (count, sender=standalone, suffix='42') => {
		const before = calls.length;
		const reply = await receive(sender,'weave-get-playback:'+suffix);
		assert.equal(calls.length-before,count,suffix);
		return reply;
	};
	const ticket = await probe(2);
	assert.equal(ticket.playlist,expected);
	assert.equal(ticket.expiresAt,expires*1000);
	assert.ok([...timers.values()].some(ms=>ms>299000 && ms<=300000));
	assert.equal((await probe(1)).playlist,expected);
	assert.notEqual(calls.at(-1).target,calls.at(-3).target,'fresh nonce for each master');
	const expire = [...timers.keys()][0];
	expire();
	await probe(2);
	currentPage = channel;
	await probe(2,embedded);
	useDirectory=true;
	candidate=safe;
	await probe(2);
	assert.equal(options.target.tabId,87);
	assert.equal(options.args[8],null);
	candidate=null;
	useDirectory=false;
	await probe(2,{...standalone,tab:{...standalone.tab,cookieStoreId:'firefox-container-4'}});
	await probe(2,standalone,'43');
	await probe(2,standalone,'43'); // stale broadcast in the guest response
	await probe(2,standalone,'42:fresh');
	route='direct';
	assert.equal((await probe(1)).status,'W_TTV_DIRECT');
	route='http';
	fail='denied';
	assert.ok((await probe(1)).rejected);
	fail='';
	await probe(2);
	api.cookies.onChanged.fire({cookie:{name:'auth-token',domain:'.twitch.tv'}});
	await probe(2);
	changed({ttvLolPro:{newValue:false}},'local');
	await tick();
	clean();
	privileged=true;
	await probe(2);
	await probe(2);
	privileged=false;
	expires=Math.floor(Date.now()/1000)+30;
	await probe(2);
	await probe(2);
	expires-=60;
	assert.equal((await probe(1)).status,'W_TTV_GUEST');
	expires=undefined;
	clean();
	for(fail of ['reveal','redirect']) {
		const retained=helpers.size;
		assert.equal((await receive(standalone)).status,'W_TTV_HELPER');
		assert.equal(helpers.size,retained+1,'never close a tab the user took over');
		assert.equal(stores.size,retained+1);
		assert.equal(blocks.count,0);
	}
	fail='limited';
	assert.equal((await receive(embedded)).status,'W_TTV_GUEST');
	const blockedCount=calls.length;
	await receive(standalone);
	assert.equal(calls.length,blockedCount,'respect Retry-After across tabs');
}

// Exercise the complete playlist loop, including selection, cancellation,
// the segment queue and the quality selector, without making network calls.
async function play({enabled = true, saved = 'CoolCmd', first = media, normal = direct} = {}) {
	const source = read('player.js');
	const code = source.slice(source.indexOf('const м_Список ='), source.indexOf('const м_Преобразователь ='));
	const signal = source.slice(source.indexOf('class ОтменаОбещания'),source.indexOf('function Ждать('));
	const settings = {ttvLolPro:enabled,сНазваниеВарианта:saved,чБитрейтВарианта:1e9,чРазмерБуфера:2};
	const loaded = [], queue = [], status = {}, events = [], writes = [], requests = [];
	let companion = Promise.withResolvers(), preview = Promise.withResolvers();
	const timers = new Map(), names = [];
	let now = Date.now();
	let probes = 0, closed = 0, refresh, failed = false, acknowledgements = 0;
	const ctx = vm.createContext({
		URL, performance, AbortController, AbortSignal, Date:{now:()=>now}, КОД_ОТВЕТА:'HTTP ',
		setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout:fn=>timers.delete(fn),
		МАКС_ЗНАЧЕНИЕ_НАСТРОЙКИ:1e9,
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
		browser:{runtime:{connect({name}){
			names.push(name);
			probes++;
			return {postMessage:msg=>{assert.equal(msg,'complete'); acknowledgements++;},onMessage:{addListener:fn=>companion.promise.then(fn)},onDisconnect:{addListener:noop},disconnect:()=>closed++};
		}}},
		fetch:(uri,options)=>{requests.push([uri,options]);return preview.promise;},
		м_Загрузчик:{ЗагрузитьСледующийСегмент:noop,async Загрузить(_,method,location) {
			if (location==='https://usher.ttvnw.net/') return normal;
			loaded.push(location.split('/').pop());
			if (failed && location.includes('high.m3u8')) throw 'ОТКАЗАНО_В_ДОСТУПЕ';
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
	return {loaded, queue, events, writes, status, settings, requests, player:ctx.player, names, timers,
		advance:ms=>{now+=ms;},
		retry:()=>{const [[fn,ms]]=timers; assert.equal(ms,2500);timers.delete(fn);fn();},
		refresh:async(fail=false)=>{failed=fail;refresh();await tick();},closed:()=>closed,acknowledgements:()=>acknowledgements,
		reply:async(body=guest)=>{companion.resolve(body);companion=Promise.withResolvers();await tick();},
		ready:async(body=media)=>{preview.resolve(new Response(body,{status:body===null?403:200}));preview=Promise.withResolvers();await tick();}};
}

async function testPlayer() {
	const timeout = {status:'W_TTV_TIMEOUT'};
	for (const first of [timeout,{status:'W_TTV_GUEST',rejected:true}]) {
		const p=await play();
		await p.reply(first);
		assert.equal(p.status.textContent,'W_TTV_RETRY');
		await p.refresh();
		p.retry();
		assert.deepEqual(p.names,['weave-get-playback:42','weave-get-playback:42:fresh']);
		await p.reply();
		await p.ready();
		assert.equal(p.status.textContent,'W_TTV_PROXY');
	}
	const manualRetry=await play();
	await manualRetry.reply(timeout);
	manualRetry.player.ИзменитьВариантТрансляции(1);
	await tick();
	manualRetry.retry();
	await manualRetry.reply();
	await manualRetry.ready();
	assert.deepEqual(manualRetry.events.at(-1),[3,'480p']);
	const limited=await play();
	await limited.reply({status:'W_TTV_GUEST'});
	assert.equal(limited.timers.size,0);
	const twice=await play();
	await twice.reply(timeout);
	twice.retry();
	await twice.reply(timeout);
	assert.equal(twice.timers.size,0);
	assert.equal(twice.status.textContent,'W_TTV_TIMEOUT');
	const cancel=await play();
	await cancel.reply(timeout);
	cancel.player.Остановить();
	assert.equal(cancel.timers.size,0);
	const playNow = await play();
	await playNow.refresh(); // even a slow companion does not block ordinary playlist refresh
	assert.deepEqual(playNow.loaded,['low.m3u8','low.m3u8']);
	await playNow.reply();
	assert.equal(playNow.requests[0][0],url+'high.m3u8');
	assert.equal(playNow.requests[0][1].credentials,'omit');
	assert.ok(!playNow.queue.includes(9));
	assert.equal(playNow.acknowledgements(),0);
	await playNow.ready();
	assert.equal(playNow.acknowledgements(),1);
	assert.equal(playNow.closed(),0);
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
	const partial = await play();
	await partial.reply(intro + high);
	await partial.ready();
	assert.deepEqual(partial.events.at(-1),[3,'chunked']);
	await partial.refresh(true);
	assert.equal(partial.loaded.at(-1),'low.m3u8','fall back if updated playlist expires');
	assert.deepEqual(partial.events.at(-1),[2,'720p']);
	partial.retry();
	await partial.reply();
	await partial.ready();
	await partial.refresh(true);
	assert.equal(partial.timers.size,0,'bound recovery on repeated expiry');
	const collision = await play({normal:direct.replaceAll('720p"','chunked"').replace('NAME="chunked"','NAME="720p"')});
	await collision.reply(intro+high);
	await collision.ready();
	assert.deepEqual(collision.events.at(-1),[3,'weave-1080p']);
	const manual = await play({saved:'chunked', normal:direct.replaceAll('720p"','chunked"').replace('NAME="chunked"','NAME="720p"')});
	await manual.reply(intro+high);
	await manual.ready();
	assert.deepEqual(manual.events.at(-1),[3,'chunked']);
	manual.player.ИзменитьВариантТрансляции(-1);
	await tick();
	assert.equal(manual.settings.сНазваниеВарианта,'CoolCmd');
	assert.equal(manual.loaded.at(-1),'high.m3u8');
	const numbered = media.replace('#EXTINF:', '#EXT-X-TWITCH-LIVE-SEQUENCE:500\n#EXTINF:');
	for (const mode of ['aligned','wrong','manual','late','lost']) {
		const p=await play({first:numbered});
		const expiresAt=Date.now()+1200000;
		await p.reply({playlist:guest,expiresAt});
		await p.ready(numbered);
		p.advance(1100000);
		await p.refresh();
		assert.equal(p.names.length,1);
		p.advance(50000);
		await p.refresh();
		assert.equal(p.names.at(1),'weave-get-playback:42:fresh');
		const replacement=guest.replace('high.m3u8','fresh.m3u8');
		await p.reply({playlist:mode==='wrong'?replacement.replace('"42"','"44"'):replacement,expiresAt:expiresAt+1100000});
		if(mode==='manual') p.player.ИзменитьВариантТрансляции(1);
		await p.ready(mode==='lost'?null:mode==='late'?numbered.replace('500','510'):numbered+'#EXTINF:2,live\nnext.m4s\n');
		await p.refresh();
		assert.equal(p.loaded.at(-1),mode==='aligned'?'fresh.m3u8':mode==='manual'?'low.m3u8':'high.m3u8',mode);
		if(mode==='aligned') assert.deepEqual(p.queue,[1,url+'chunk.m4s',url+'next.m4s']);
		assert.equal(p.names.length,2);
	}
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
	assert.equal(stopped.closed(),1);
	assert.equal(stopped.acknowledgements(),0);
	const alone = await play();
	await alone.reply({status:'W_TTV_DIRECT'});
	assert.equal(alone.status.textContent,'W_TTV_DIRECT');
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
	for (const master of [null,'bad',guest.replace('"42"','"43"'),direct,guest.replaceAll('1080p','720p')]) {
		const p=await play();
		await p.reply(master);
		assert.equal(p.requests.length,0);
		assert.equal(p.status.textContent,master ? 'W_TTV_SAME' : 'W_TTV_NORMAL');
	}
	for (const first of [null,'invalid',media+'#EXT-X-ENDLIST\n','#EXTM3U\n#EXT-X-TARGETDURATION:2\n']) {
		const p=await play();
		await p.reply(); await p.ready(first);
		assert.equal(p.status.textContent,'W_TTV_MEDIA');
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

async function testDirectExpiry() {
	const source=read('player.js');
	const part=source.slice(source.indexOf('ПолучитьАбсолютныйАдресСпискаВариантов._чПротухнетПосле = -1;'),
		source.indexOf('function получитьУникальныйИдентификаторУстройства()'));
	let now=1700000000000, elapsed=0, ttl=1200, requests=0;
	const load=vm.runInNewContext(part+';ПолучитьАбсолютныйАдресСпискаВариантов',{
		Date:{now:()=>now}, performance:{now:()=>elapsed}, м_Журнал:{Вот:noop,F0:noop},
		_сКодКанала:'example', _сИдКанала:'42', _playSessionId:'', создатьУникальныйИдентификатор:()=> 'fixture',
		Проверить:assert.ok, ЭтоНепустаяСтрока:x=>!!x, цепочка:(obj,k,k2)=>obj[k][k2],
		отправитьЗапросGql:async()=>{
			requests++;
			const value=JSON.stringify({channel:'example',channel_id:'42',expires:ttl?now/1000+ttl:undefined});
			return {data:{streamPlaybackAccessToken:{value,signature:'fixture'}}};
		}
	});
	await load(null,false);
	await load(null,false);
	assert.equal(requests,1);
	elapsed+=900000;
	ttl=90;
	await load(null,false);
	assert.equal(requests,2,'15 minute upper bound');
	now+=29000;
	await load(null,false);
	assert.equal(requests,2);
	now+=1000;
	ttl=0;
	await load(null,false);
	assert.equal(requests,3,'stop one minute before expiry, even after sleep');
	await load(null,false);
	assert.equal(requests,4,'no reuse without expiry');
}

const watchdog = setTimeout(()=>{throw Error('Unresolved compatibility test');},15000);
(async () => {
	testLaunch();
	testSelector();
	await testDirectExpiry();
	await testBridge();
	await testPlayer();
	console.log('PASS: immediate playback, 10 streams, one shared helper, three checks, optional directory, guest requests, cancellation, auto upgrade, manual choice, fallback, bounded retries, expiry, scoped cache and renewal');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>clearTimeout(watchdog));
