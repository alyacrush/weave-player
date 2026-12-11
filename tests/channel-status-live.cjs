'use strict';
const fs=require('fs'),S=require('../addon/channel-status.js');
(async()=>{
 const report={checkedAt:new Date().toISOString(),supported:false,requestBytes:0,responseBytes:0};
 const adapter=S.twitchFetch(async(url,options)=>{
  report.requestBytes=Buffer.byteLength(options.body);const start=performance.now();
  try {const response=await fetch(url,options);report.httpStatus=response.status;report.responseBytes=(await response.clone().arrayBuffer()).byteLength;return response}
  finally {report.elapsedMs=performance.now()-start}
 });
 try {const states=await adapter(['twitch','monstercat']);report.supported=['live','offline'].includes(states.twitch);report.validStates=Object.keys(states).length}
 catch(error){report.error=error.name==='AbortError'?'timeout':'network_or_http_error'}
 fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/channel-status-live.json',JSON.stringify(report,null,2));
 console.log('WEAVE_STATUS_LIVE '+JSON.stringify(report));
 // External availability is recorded rather than treated as a deterministic regression.
})().catch(error=>{console.error(error);process.exitCode=1});
