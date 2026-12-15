'use strict';
// The extension is temporary. Its only allowed network origin is the local fixture.
const diagnostics = new Map();
// No URLs or tokens in the log. Only timings for our loopback playlist.
function mark(nonce,step,event){
 const trace=diagnostics.get(nonce) || {};
 trace[step]=Date.now();
 if(event) {
  trace.status=event.statusCode;
  trace.proxy=event.proxyInfo?.type==='http';
  trace.cached=!!event.fromCache;
 }
 diagnostics.set(nonce,trace);
}
browser.webRequest.onResponseStarted.addListener(e=>{
 const url=new URL(e.url);
 if(url.pathname.startsWith('/api/channel/hls/'))mark(url.searchParams.get('weave_request'),'seen',e);
},{urls:['http://127.0.0.1/*','http://media.weave.invalid/*'],types:['xmlhttprequest']});
const clients = new Set(), ready = [], results = [], after = [], errors = [];
let peakHelpers = 0, helpers = 0, created = 0;
const note = e => errors.push(String(e).slice(0,200));
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const observe = (phase, details={}) => fetch(originURL + '/sample', {
 method:'POST', body:JSON.stringify({phase,at:Date.now(),...details})
});
async function waitFor(test) {
 const end=Date.now()+16500;
 while(!test()) {
  if(errors.length || Date.now()>end) throw Error('phase failed '+JSON.stringify({errors,clients:clients.size,ready,results}));
  await delay(20);
 }
}
browser.contextualIdentities.onCreated.addListener(()=>{
 created++;
 peakHelpers=Math.max(peakHelpers,++helpers);
});
browser.contextualIdentities.onRemoved.addListener(()=>helpers--);
browser.runtime.onConnect.addListener(port=>{
 if(port.name!=='quality-test')return;
 clients.add(port);
 port.onMessage.addListener(m=>{
  if(m.error) note(m.error);
  if(m.ready) ready.push(m);
  if(m.done) results.push(m);
  if(m.after) after.push(m);
 });
});
async function measure(){
 await browser.storage.local.set({ttvLolPro:true,ttvUseDirectory:useDirectory});
 if(withDirectory) {
  const d=await browser.tabs.create({active:false,url:originURL+'/directory'});
  for(let i=0;i<100;i++){
   const t=await browser.tabs.get(d.id);
   if(t.status==='complete' && t.url===originURL+'/directory')break;
   await delay(30);
  }
 }
 const ids=async()=> (await browser.contextualIdentities.query({})).map(x=>x.cookieStoreId);
 const initial=await ids();
 const start=Date.now();
 for(let i=0;i<count;i++)await browser.tabs.create({active:i===0,url:browser.runtime.getURL('player.html?channel=stream'+i)});
 await waitFor(()=>ready.length===count);
 await observe('playing',{startup:Math.max(...ready.map(x=>x.ready))-start});
 const before=(await browser.tabs.query({})).map(t=>t.id);
 await delay(7100);
 await observe('baseline');
 await delay(1500);
 await observe('check');
 const t0=Date.now();
 for(const port of clients)port.postMessage('go');
 await waitFor(()=>results.length===count);
 const last=Math.max(...results.map(x=>x.done))-t0;
 const first=Math.min(...results.map(x=>x.done))-t0;
 await observe('done',{first,last,results,created,peakHelpers});
 await delay(Math.max(5500,8200-(Date.now()-t0)));
 await observe('steady');
 await delay(2000);
 for(const port of clients)port.postMessage('after');
 await waitFor(()=>after.length===count);
 const tabsLeft=(await browser.tabs.query({})).filter(t=>!before.includes(t.id)).length;
 const storesLeft=(await ids()).filter(s=>!initial.includes(s)).length;
 await observe('end',{tabsLeft,storesLeft,after,traces:[...diagnostics.values()]});
}
measure().catch(e=>observe('error',{message:String(e).slice(0,1000)}));
