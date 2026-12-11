const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const code=fs.readFileSync('addon/chat-theme.js','utf8');
function harness({embedded=true,marked=true,theme='dark'}={}) {
 const observers=[],messages=[],timers=new Map();let next=0,hide;
 const root={classList:{contains:name=>name==='tw-root--theme-'+theme}};
 const window={addEventListener:(name,fn)=>hide=fn};window.top=embedded?{}:window;
 const context=vm.createContext({window,location:{search:marked?'?weave-chat=1':''},URLSearchParams,
  document:{documentElement:{},querySelector:()=>root},
  MutationObserver:class {constructor(fn){this.fn=fn;observers.push(this)}observe(node,options){this.node=node;this.options=options}disconnect(){this.disconnected=true}},
  setTimeout:fn=>{timers.set(++next,fn);return next},clearTimeout:id=>timers.delete(id),
  chrome:{runtime:{sendMessage:(m,cb)=>{messages.push(m);cb()}}}});
 vm.runInContext(code,context);
 return {observers,messages,timers,flush:()=>{for(const [id,fn] of timers){timers.delete(id);fn()}},theme:value=>theme=value,hide:()=>hide?.()};
}
const h=harness();h.flush();assert.equal(h.messages[0].dark,true);
assert.ok(h.observers[0].disconnected);assert.deepEqual(JSON.parse(JSON.stringify(h.observers[1].options)),{attributes:true,attributeFilter:['class']});
h.theme('light');h.observers[1].fn();h.flush();assert.equal(h.messages.at(-1).dark,false);
h.observers[1].fn();h.flush();assert.equal(h.messages.length,2);
h.theme('dark');h.observers[1].fn();h.hide();assert.equal(h.messages.at(-1).dark,true);assert.ok(h.observers[1].disconnected);
assert.equal(harness({marked:false}).observers.length,0);assert.equal(harness({embedded:false}).observers.length,0);
// Use the actual chat controller to verify restore and rapid open/close behavior.
const player=fs.readFileSync('addon/player.js','utf8');
const controller=player.slice(player.indexOf('const м_Чат ='),player.indexOf('const м_Проигрыватель ='));
let frame,callback;
const context=vm.createContext({URL,embeddedPrototype:false,
 м_Twitch:{открытьЧат:()=> 'https://www.twitch.tv/popout/alice/chat?popout='},Текст:()=> 'Chat',
 document:{getElementById:()=>frame?.isConnected?frame:null,createElement:()=>({isConnected:false,remove(){this.isConnected=false}})},
 Узел:()=>({appendChild:value=>{frame=value;frame.isConnected=true}}),
 chrome:{storage:{local:{get:(key,fn)=>callback=fn}},runtime:{}}});
vm.runInContext(controller+';this.chat=м_Чат',context);
context.chat.ПереключитьСостояниеПанели();callback({'лЗатемнитьЧат':true});
assert.ok(new URL(frame.src).searchParams.has('darkpopout'));assert.equal(new URL(frame.src).searchParams.get('weave-chat'),'1');
context.chat.ПереключитьСостояниеПанели();assert.equal(frame.isConnected,false);
context.chat.ПереключитьСостояниеПанели();callback({'лЗатемнитьЧат':false});assert.ok(!new URL(frame.src).searchParams.has('darkpopout'));
context.chat.ПереключитьСостояниеПанели();context.chat.ПереключитьСостояниеПанели();context.chat.ПереключитьСостояниеПанели();
callback({'лЗатемнитьЧат':true});assert.equal(frame.isConnected,false);
// Only owned standalone chat frames can write the setting.
const listeners=[],writes=[];
const bg=vm.createContext({URL,WeaveChannelHistory:require('../addon/channel-history.js'),WeaveChannelStatus:require('../addon/channel-status.js'),fetch:()=>{throw Error('unexpected fetch')},
 chrome:{webRequest:{OnBeforeSendHeadersOptions:{},onBeforeSendHeaders:{addListener:()=>{}},onHeadersReceived:{addListener:()=>{}}},
 runtime:{getURL:path=>'moz-extension://weave/'+path,getManifest:()=>({permissions:[]}),onMessage:{addListener:fn=>listeners.push(fn)}},
 storage:{local:{set:(value,fn)=>{writes.push(value);fn()}}}}});
vm.runInContext(fs.readFileSync('addon/background.js','utf8'),bg);
const listener=(message,sender)=>listeners.forEach(fn=>fn(message,sender,()=>{})),message={type:'weave-chat-theme',dark:true};
const sender={frameId:1,tab:{url:'moz-extension://weave/player.html?channel=alice'},url:'https://www.twitch.tv/popout/alice/chat?weave-chat=1'};
listener(message,sender);assert.equal(writes.length,1);assert.equal(writes[0].лЗатемнитьЧат,true);
for(const bad of [{...sender,frameId:0},{...sender,tab:{url:'https://www.twitch.tv/alice'}},{...sender,url:'https://www.twitch.tv/popout/alice/chat'},{...sender,url:'https://evil.invalid/popout/alice/chat?weave-chat=1'}])listener(message,bad);
assert.equal(writes.length,1);
console.log('PASS: chat theme capture, light/dark restore, frame cleanup, rapid toggling and sender validation');
