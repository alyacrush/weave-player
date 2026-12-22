'use strict';
// Controlled A/B fixture: real menu/background scripts, mocked extension boundary
// and Twitch HTTP response, with identical synthetic video in both builds.
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const {execFileSync}=require('child_process');
const {firefox}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const baseline=path.resolve(process.env.WEAVE_BENCH_BASELINE||'performance-baseline');
const current=process.cwd(),BASE='bb7562880ba41cd04f3e6680794333d9126b5a73';
const read=(root,file)=>fs.readFileSync(path.join(root,file),'utf8');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const p95=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];
const ticks=Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'}).trim());
function processSample(root) {
 const rows=execFileSync('ps',['-eo','pid=,ppid='],{encoding:'utf8'}).trim().split('\n').map(line=>line.trim().split(/\s+/).map(Number));
 const selected=new Set([root]);let changed=true;
 while(changed){changed=false;for(const [pid,parent]of rows)if(selected.has(parent)&&!selected.has(pid)){selected.add(pid);changed=true}}
 let rss=0;const cpu={};
 for(const pid of selected)try{
  const stat=fs.readFileSync('/proc/'+pid+'/stat','utf8').split(') ').slice(1).join(') ').split(' ');
  cpu[pid]=(Number(stat[11])+Number(stat[12]))*1000/ticks;
  const status=fs.readFileSync('/proc/'+pid+'/status','utf8').match(/^VmRSS:\s+(\d+)/m);if(status)rss+=Number(status[1])*1024;
 }catch(_){}
 return{cpu,rss};
}
const cpuDelta=(before,after)=>Object.entries(after.cpu).reduce((sum,[pid,value])=>sum+Math.max(0,value-(before.cpu[pid]||0)),0);
fs.mkdirSync('dist',{recursive:true});
const input=Buffer.concat(['init.mp4','live0.m4s','live1.m4s','live2.m4s'].map(file=>fs.readFileSync('tests/fixtures/'+file)));
fs.writeFileSync('dist/bench-input.mp4',input);
execFileSync('ffmpeg',['-loglevel','error','-y','-i','dist/bench-input.mp4','-c','copy','-movflags','+faststart','dist/bench-video.mp4']);
const video=fs.readFileSync('dist/bench-video.mp4');
async function sample(root,label,round) {
 const server=await firefox.launchServer();const browser=await firefox.connect(server.wsEndpoint());
 const pid=server.process().pid;assert.ok(Number.isInteger(pid));const context=await browser.newContext({viewport:{width:1280,height:900}});
 let network={requests:0,requestBytes:0,responseBytes:0},bg;
 const markup=read(root,'addon/player.html').replace(/<script[^>]*>.*?<\/script>/g,'').replace(/<link[^>]+>/g,'');
 try {
  await context.route('**/*',async route=>{
   const url=route.request().url();
   if(url==='https://gql.twitch.tv/gql') {
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'client-id,content-type','access-control-allow-methods':'POST, OPTIONS'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const body=route.request().postData()||'',query=JSON.parse(body).query;
    const names=[...query.matchAll(/c(\d+):user\(login:"([a-z0-9_]+)"\)/g)];
    const data=Object.fromEntries(names.map((match,index)=>['c'+match[1],{stream:index%2?null:{id:'synthetic-stream'}}]));
    const response=JSON.stringify({data});network.requests++;network.requestBytes+=Buffer.byteLength(body);network.responseBytes+=Buffer.byteLength(response);
    await pause(40);return route.fulfill({contentType:'application/json',headers,body:response});
   }
   if(url.endsWith('/video.mp4'))return route.fulfill({contentType:'video/mp4',body:video});
   if(url.endsWith('/background.html'))return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Background fixture</title>'});
   return route.fulfill({contentType:'text/html',body:markup});
  });
  bg=await context.newPage();await bg.goto('https://weave-bench.test/background.html');
  await bg.evaluate(()=>{
   const actualNow=Date.now;window.BG={offset:0,listeners:[],writes:0,storage:{weaveChannelHistory:Array.from({length:200},(_,i)=>({login:'channel'+i,name:'Channel '+i,views:200-i,lastViewed:200-i,favorite:i<2,avatar:''}))}};
   Date.now=()=>actualNow()+BG.offset;
   window.chrome={runtime:{getURL:file=>'https://weave-bench.test/'+file,getManifest:()=>({permissions:[]}),onMessage:{addListener:fn=>BG.listeners.push(fn)}},
    webRequest:{OnBeforeSendHeadersOptions:{},onBeforeSendHeaders:{addListener:()=>{}},onHeadersReceived:{addListener:()=>{}}},tabs:{update:()=>{}},
    storage:{local:{get:(key,reply)=>setTimeout(()=>reply(structuredClone(BG.storage)),0),set:(value,reply)=>{BG.writes++;Object.assign(BG.storage,structuredClone(value));setTimeout(reply,0)}}}};
  });
  await bg.addScriptTag({content:read(root,'addon/channel-history.js')});
  if(fs.existsSync(path.join(root,'addon/channel-status.js')))await bg.addScriptTag({content:read(root,'addon/channel-status.js')});
  await bg.addScriptTag({content:read(root,'addon/background.js')});
  await context.exposeBinding('__weaveMessage',async(_,message)=>bg.evaluate(message=>new Promise(resolve=>{
   let handled=false;
   const sender={url:'https://weave-bench.test/player.html?channel=channel0',frameId:0,tab:{id:1,url:'https://weave-bench.test/player.html?channel=channel0'}};
   for(const fn of BG.listeners)if(fn(message,sender,resolve)===true)handled=true;
   if(!handled)resolve(undefined);
  }),message));
  const catalog=JSON.parse(read(root,'addon/_locales/en/messages.json'));
  async function player() {
   const page=await context.newPage();await page.goto('https://weave-bench.test/player.html?channel=channel0');
   await page.addStyleTag({content:read(root,'addon/common.css')+'\n'+read(root,'addon/player.css')});
   await page.evaluate(catalog=>{
    const actualNow=Date.now;window.Bench={events:{},settings:{showFrequentChannels:true,frequentChannelColumns:2},offset:0,statusReplies:0};Date.now=()=>actualNow()+Bench.offset;
    window.chrome={runtime:{getURL:file=>'https://weave-bench.test/'+file,sendMessage:(message,reply)=>window.__weaveMessage(message).then(value=>{if(message.type==='weave-channel-status')Bench.statusReplies++;reply(value)})},storage:{onChanged:{addListener:()=>{}}}};
    window.Узел=id=>document.getElementById(id);window.м_События={ДобавитьОбработчик:(name,fn)=>(Bench.events[name]||=[]).push(fn)};
    window.м_Окно={открыть:()=>{Узел('главноеменю').classList.add('окнооткрыто');for(const fn of Bench.events['окно-открыто-главноеменю']||[])fn()},закрыть:()=>{Узел('главноеменю').classList.remove('окнооткрыто');for(const fn of Bench.events['окно-закрыто-главноеменю']||[])fn()},переключить:()=>{}};
    window.Текст=(key,value)=>catalog[key]?.message.replace('$1',value)||key;
    document.body.hidden=false;document.body.dataset['состояние']='6';
    for(const [key,value]of Object.entries({'--сЦветФона':'24,24,27','--сЦветГрадиента':'255,255,255','--сЦветКнопок':'235,235,235','--сЦветЗаголовка':'210,210,210','--сЦветВыделения':'100,230,190','--чНепрозрачностьОкна':'.65'}))document.documentElement.style.setProperty(key,value);
    for(const node of document.querySelectorAll('[data-i18n]')){const key=node.getAttribute('data-i18n').split('^')[0];if(key&&catalog[key])node.textContent=catalog[key].message}
   },catalog);
   await page.evaluate(offset=>Bench.offset=offset,await bg.evaluate(()=>BG.offset));
   const src=read(root,'addon/player.js');await page.addScriptTag({content:src.slice(src.indexOf('const м_Меню ='),src.indexOf('const м_ПолноэкранныйРежим ='))});
   await page.addScriptTag({content:read(root,'addon/menu-navigation.js')});await page.addScriptTag({content:read(root,'addon/channel-menu.js')});
   await page.evaluate(()=>{
    for(const [,key,,value]of WeaveMenuNavigation.links)Bench.settings[key]=value;
    const options={settings:{Получить:key=>Bench.settings[key],Изменить:(key,value)=>Bench.settings[key]=value},events:м_События,text:Текст,reposition:м_Меню.расположитьМеню};
    WeaveMenuNavigation.start(options);WeaveChannelMenu.start(options);
   });
   await page.waitForFunction(()=>document.querySelectorAll('.weave-channel-row').length>0);
   await page.evaluate(async()=>{const video=document.getElementById('глаз');video.muted=true;video.loop=true;video.src='https://weave-bench.test/video.mp4';await video.play()});
   await page.waitForFunction(()=>document.getElementById('глаз').currentTime>.2);
   return page;
  }
  const page=await player();await pause(700);
  assert.equal(network.requests,0,'startup and closed menu must not query status');
  const coldStart=performance.now();
  const open=()=>page.evaluate(()=>new Promise(resolve=>{
   const start=performance.now();document.getElementById('глаз').dispatchEvent(new MouseEvent('contextmenu',{button:2,clientX:300,clientY:100,cancelable:true}));
   requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()-start)));
  }));
  const close=()=>page.evaluate(()=>м_Окно.закрыть());
  const coldPaintMs=await open();let badgeReadyMs=null;
  if(label==='after'){await page.waitForFunction(()=>Bench.statusReplies>=1);await page.waitForFunction(()=>[...document.querySelectorAll('.weave-channel-status')].every(node=>node.dataset.state!=='unknown'));badgeReadyMs=performance.now()-coldStart;assert.equal(network.requests,1)}
  const coldNetwork={...network};
  await close();
  const beforeIdle=processSample(pid),idleRss=[];const idleStart=performance.now(),idleRequests=network.requests;
  for(let i=0;i<20;i++){await pause(250);idleRss.push(processSample(pid).rss)}
  const afterIdle=processSample(pid),idleWallMs=performance.now()-idleStart,idleCpuMs=cpuDelta(beforeIdle,afterIdle);
  assert.equal(network.requests,idleRequests,'closed menu must not poll');
  const beforeBurst=processSample(pid),burstStart=performance.now(),warm=[];
  for(let i=0;i<40;i++){warm.push(await open());await close()}
  const burstWallMs=performance.now()-burstStart,burstCpuMs=cpuDelta(beforeBurst,processSample(pid));
  assert.equal(network.requests,idleRequests,'cached opens must not make HTTP requests');
  const domNodes=await page.evaluate(()=>document.querySelectorAll('#главноеменю *').length);
  // Advance logical cache time. No polling may occur until the next open.
  await bg.evaluate(()=>BG.offset+=180001);await page.evaluate(()=>Bench.offset+=180001);await pause(100);
  assert.equal(network.requests,idleRequests);
  await open();if(label==='after'){await page.waitForFunction(()=>Bench.statusReplies>=2);await page.waitForFunction(()=>[...document.querySelectorAll('.weave-channel-status')].every(node=>node.dataset.state!=='unknown'));}
  if(label==='after')assert.equal(network.requests,idleRequests+1);await close();
  // Fresh players share the same background cache, even if opened concurrently.
  const second=await player(),third=await player();await bg.evaluate(()=>BG.offset+=180001);
  const beforeConcurrent=network.requests;
  await Promise.all([second,third].map(tab=>tab.evaluate(()=>document.getElementById('глаз').dispatchEvent(new MouseEvent('contextmenu',{button:2,clientX:300,clientY:100,cancelable:true})))));
  if(label==='after')await Promise.all([second,third].map(tab=>tab.waitForFunction(()=>Bench.statusReplies>=1&&[...document.querySelectorAll('.weave-channel-status')].every(node=>node.dataset.state!=='unknown'),undefined,{polling:50})));
  const concurrentRequests=network.requests-beforeConcurrent;if(label==='after')assert.equal(concurrentRequests,1);
  const result={label,round,browser:browser.version(),coldPaintMs,badgeReadyMs,warmMedianMs:median(warm),warmP95Ms:p95(warm),idleCpuMs,idleWallMs,idleCpuOneCorePercent:idleCpuMs/idleWallMs*100,idleRssMedianBytes:median(idleRss),idleRssPeakBytes:Math.max(...idleRss),burstCpuMs,burstWallMs,domNodes,coldNetwork,closedRequests:network.requests-idleRequests-(label==='after'?2:0),warmRequests:0,concurrentRequests,visibleAvatars:await page.locator('.weave-channel-row').count()};
  console.log('PERF_SAMPLE '+JSON.stringify(result));return result;
 } finally {await browser.close();await server.close()}
}
(async()=>{
 const samples=[];
 for(let round=1;round<=3;round++)for(const label of round%2?['before','after']:['after','before'])samples.push(await sample(label==='before'?baseline:current,label,round));
 const summary={};for(const label of ['before','after']){const items=samples.filter(row=>row.label===label);summary[label]=Object.fromEntries(['coldPaintMs','badgeReadyMs','warmMedianMs','warmP95Ms','idleCpuMs','idleCpuOneCorePercent','idleRssMedianBytes','idleRssPeakBytes','burstCpuMs','domNodes','concurrentRequests','visibleAvatars'].map(key=>[key,items[0][key]===null?null:median(items.map(row=>row[key]))]));summary[label].coldNetwork=items[0].coldNetwork}
 const report={baselineCommit:BASE,candidateCommit:process.env.GITHUB_SHA||'working-tree',method:'Six isolated Firefox process trees, three alternating paired samples; each has the same 200-channel synthetic history, muted looping 320x180 video, 5-second closed-menu interval and 40 warm opens. Actual menu/history/status/background scripts; extension messaging and storage boundary mocked. Twitch HTTP is a controlled 40ms fixture. RSS sums process resident sets and can double-count shared pages. CPU percent is percent of one core, not the whole machine. No full Twitch React page or user profile is measured. Timings use contextmenu to double requestAnimationFrame, not animation completion. Payload bytes exclude HTTP/TLS overhead.',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0].model,logicalCores:os.cpus().length,totalRamBytes:os.totalmem(),firefox:samples[0].browser},summary,samples};
 fs.writeFileSync('dist/channel-status-benchmark.json',JSON.stringify(report,null,2));console.log('WEAVE_PERF_RESULT '+JSON.stringify(report));
})().catch(error=>{console.error(error);process.exitCode=1});
