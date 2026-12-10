const assert = require('node:assert/strict');
const H = require('../addon/channel-history.js');
(async () => {
 let data = {}, fail = false;
 const storage = {get: async () => structuredClone(data), set: async value => {
  await new Promise(resolve => setTimeout(resolve, 1));
  if (fail) throw Error('storage full');
  Object.assign(data, structuredClone(value));
 }};
 const history = H.create(storage);
 await Promise.all(Array.from({length: 15}, () => history.request({action:'view', login:'alice'})));
 let rows = await history.request({action:'view', login:'bob'});
 assert.equal(rows[0].login,'alice'); assert.equal(rows[0].views,15);
 rows = await history.request({action:'favorite',login:'bob',favorite:true});
 assert.equal(rows[0].login,'bob');
 rows = await history.request({action:'metadata',login:'bob',name:'Bob',avatar:'https://static-cdn.jtvnw.net/avatar.png'});
 assert.equal(rows[0].name,'Bob'); assert.match(rows[0].avatar,/jtvnw/);
 const count = rows[0].views;
 rows = await history.request({action:'metadata',login:'bob',avatar:'https://evil.invalid/a'});
 assert.equal(rows[0].views,count); assert.match(rows[0].avatar,/jtvnw/);
 await assert.rejects(history.request({action:'view',login:'../not-a-channel'}));
 await assert.rejects(history.request({action:'delete',login:'bob'}));
 await history.request({action:'metadata',login:'unwatched',name:'no entry'});
 assert.equal((await history.request({action:'list'})).length,2);
 // A failed write must not poison the serialization queue.
 fail = true; await assert.rejects(history.request({action:'view',login:'alice'}));
 fail = false; assert.equal((await history.request({action:'list'}))[1].views,15);
 // Bound storage while retaining pinned channels and a newly watched channel.
 data[H.key] = Array.from({length:H.limit},(_,i)=>({login:'c'+i,views:i,lastViewed:i,favorite:i===0}));
 rows = await history.request({action:'view',login:'newchannel'});
 assert.equal(rows.length,H.limit); assert.ok(rows.some(row=>row.login==='c0' && row.favorite));
 assert.ok(rows.some(row=>row.login==='newchannel')); assert.ok(!rows.some(row=>row.login==='c1'));
 data[H.key] = [{login:'bob',views:3},{login:'bob',views:4},{login:'https://evil.invalid'}];
 assert.equal((await history.request({action:'list'})).length,1);
 assert.equal(H.clean([{login:'x',avatar:'https://jtvnw.net.evil.invalid/a'}])[0].avatar,'');
 assert.equal(H.clean([{login:'x',avatar:'https://user:password@jtvnw.net/a'}])[0].avatar,'');
 console.log('PASS: serialized local history, ranking, pinning, metadata, validation, storage errors, bounded retention');
})().catch(error=>{console.error(error);process.exitCode=1});
