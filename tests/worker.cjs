const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
function createWorker(clock=performance){
 const messages=[];
 const context=vm.createContext({performance:clock,console, navigator:{userAgent:'Firefox/130.0'},
  postMessage:m=>messages.push(structuredClone(m)),
  fetch:async path=>({arrayBuffer:async()=>ab(fs.readFileSync('addon/'+path))})});
 context.self=context;
 context.importScripts=path=>vm.runInContext(fs.readFileSync('addon/'+path,'utf8'),context,{filename:path});
 vm.runInContext(fs.readFileSync('addon/worker.js','utf8'),context,{filename:'worker.js'});
 return {messages,context};
}
const {messages,context}=createWorker();
async function waitFor(condition){
 const deadline=Date.now()+10000;
 while(!condition() && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
 assert.ok(condition(),'worker did not finish within 10 seconds');
}
const compiled=worker=>worker.context._мНеобработанныеСообщения===null;
function send(data) {context.onmessage({data})}
function fmp4(n,broken=false){send({чНомер:n,чДлительность:2,лРазрыв:broken,fmp4Init:ab(fs.readFileSync('tests/fixtures/init.mp4')),fmp4Codecs:'avc1.42c00d,mp4a.40.2',пДанные:ab(fs.readFileSync('tests/fixtures/live'+(n%3)+'.m4s'))})}
setTimeout(async()=>{
 try{
 send({чНомер:1,пДанные:2});
 fmp4(2); fmp4(3); fmp4(4,true);
 send({чНомер:5,пДанные:9});
 send({чНомер:6,чДлительность:6,лРазрыв:true,пДанные:ab(fs.readFileSync('tests/fixtures/legacy.ts'))});
 fmp4(7);
 const deadline=Date.now()+10000;
 while(messages.filter(m=>m[0]===1).length<7 && !messages.some(m=>m[0]===3||m[0]===4) && Date.now()<deadline) {
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 const errors=messages.filter(m=>m[0]===3||m[0]===4); assert.deepEqual(errors,[]);
 const results=messages.filter(m=>m[0]===1).map(m=>m[1]);
 assert.equal(results.length,7);
 assert.equal(results[1].лРазрыв,true); assert.equal(results[2].лРазрыв,false); assert.equal(results[3].лРазрыв,true);
 assert.ok(results[5].пДанные.мбМедиасегмент); assert.equal(results[6].лРазрыв,true);
 const first=results[1].пДанные;
 fs.writeFileSync('tests/fixtures/processed.mp4',Buffer.concat([Buffer.from(first.мбСегментИнициализации),Buffer.from(first.мбМедиасегмент)]));
 // Each message must carry its own processing time, even across a format switch.
 let tick=0, step=0;
 const timed=createWorker({now(){tick+=step;return tick}});
 await waitFor(()=>compiled(timed));
 const timings=[];
 for (const [index,delta] of [3,11,7,0,13].entries()) {
  step=delta;
  const input={чНомер:index+1,чДлительность:2,лРазрыв:true};
  if(index===1 || index===2){
   input.чДлительность=6;
   input.пДанные=ab(fs.readFileSync('tests/fixtures/legacy.ts'));
  }else{
   input.пДанные=ab(fs.readFileSync('tests/fixtures/live0.m4s'));
   input.fmp4Init=ab(fs.readFileSync('tests/fixtures/init.mp4'));
   input.fmp4Codecs='avc1.42c00d,mp4a.40.2';
  }
  timed.context.onmessage({data:input});
  const result=timed.messages.find(m=>m[0]===1 && m[1].чНомер===index+1);
  assert.ok(result?.[1].пДанные.мбМедиасегмент);
  timings.push(result[1].пДанные.чПреобразованЗа);
 }
 assert.deepEqual(timings,[3,11,7,0,13]);
 // Fail both during compilation's queued-message drain and after compilation.
 // A duplicate type-3 message would bypass the player's asynchronous offline check.
 for(const queued of [true,false]){
  const worker=createWorker();
  if(!queued) await waitFor(()=>compiled(worker));
  worker.context.onmessage({data:{чНомер:1,чДлительность:2,лРазрыв:true,
   fmp4Init:new ArrayBuffer(1),пДанные:new ArrayBuffer(1)}});
  await waitFor(()=>worker.context.onmessage===null);
  assert.deepEqual(worker.messages.filter(m=>m[0]===3||m[0]===4),[[4,'J_FMP4_UNSUPPORTED']]);
 }
 // Unexpected exceptions, including undefined, must still produce diagnostics.
 for(const unexpected of [new Error('unexpected worker failure'),undefined]){
  const worker=createWorker();
  await waitFor(()=>compiled(worker));
  let firstRead=true;
  const data={чНомер:1};
  Object.defineProperty(data,'пДанные',{get(){
   if(firstRead){firstRead=false;throw unexpected}
   return null;
  }});
  worker.context.onmessage({data});
  const failures=worker.messages.filter(m=>m[0]===3||m[0]===4);
  assert.equal(failures.length,1);
  assert.equal(failures[0][0],3);
  assert.match(failures[0][1],unexpected ? /unexpected worker failure/ : /\[typeof undefined\] undefined/);
  assert.equal(worker.context.onmessage,null);
 }
 console.log('PASS: actual worker compilation, fMP4 continuity/discontinuity, fMP4 → MPEG-TS → fMP4, original TS transmuxing');
 console.log('PASS: queued and immediate fMP4 failures report once; unexpected Error and undefined retain diagnostics');
 }catch(e){console.error(e);console.error(messages.filter(m=>m[0]===3||m[0]===4));process.exitCode=1}
},100);
