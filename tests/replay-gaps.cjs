'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
function inject(src) {
    const start = src.indexOf('const _оПовтор = {');
    const end = src.indexOf('let _оПоведение =',start);
    assert.ok(start>0 && end>start);
    return `function attach(video) {
        const ПРОВЕРИТЬ_НАЧАЛО_ВОСПРОИЗВЕДЕНИЯ = -2, ПРОВЕРИТЬ_ВОСПРОИЗВЕДЕНИЕ = -3;
        const _oMediaElement=video, ЗАГЛУШКА=()=>{}, ПоказатьСостояние=()=>{};
        const Проверить=x=>{if(!x)throw Error('Replay invariant')};
        const м_Шкала={ЗадатьПросмотрено:ЗАГЛУШКА,ПолучитьНачало:()=>video.buffered.start(0),
            ПолучитьКонец:()=>video.buffered.end(video.buffered.length-1)};
        const м_Статистика={ПолучитьДлительностьКадраВСекундах:()=>({чМинимальная:1/30,чМаксимальная:1/25})};
        ${src.slice(start,end)}
        return _оПовтор;
    }`;
}
const source = fs.readFileSync('addon/player.js','utf8');
const attach = new Function(inject(source)+';return attach;')();

function replay(time,paused=true,ranges=[[1,3],[6,7],[8,11]]) {
    const seeks = [];
    const video = {
        get currentTime(){ return time; },
        set currentTime(t){ time=t; seeks.push(t); },
        buffered:{length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]}
    };
    const handler = attach(video);
    handler.лПауза=paused;
    return {video,handler,seeks};
}
for(const [current,target,expected] of [
    [1,2.999,2.999], [1,3,6], [1,5,6], [1,6,6], [9,5,2.96],
    [6,7,8], [9,7.99,6.96], [1,8,8], [9,6.5,6.5], [1,11,11]
]) {
    const r = replay(current);
    r.handler.ПроверитьПозициюВоспроизведения(target);
    assert.deepEqual(r.seeks,[expected]);
    assert.ok(r.handler.лПауза);
}
const tiny = replay(8,true,[[1,1.005],[6,11]]);
tiny.handler.ПроверитьПозициюВоспроизведения(3);
assert.deepEqual(tiny.seeks,[1]);
for (const state of [{seeking:true},{ended:true}]) {
    const r=replay(2.99,false);
    Object.assign(r.video,state);
    r.handler.ОбработатьWaiting();
    assert.deepEqual(r.seeks,[]);
}
for(const [current,paused,expected] of [[2.99,false,[6]],[2.99,true,[]],[2.5,false,[]],[6.99,false,[8]],[10.99,false,[]]]) {
    const r=replay(current,paused);
    r.handler.ОбработатьWaiting();
    r.handler.ОбработатьWaiting();
    assert.deepEqual(r.seeks,expected);
}
const play=replay(3.1,false);
play.handler.ОбработатьTimeUpdate();
play.handler.ОбработатьTimeUpdate();
assert.deepEqual(play.seeks,[6]);
const loop=replay(11,false);
loop.handler.ОбработатьTimeUpdate();
assert.deepEqual(loop.seeks,[1]);
console.log('PASS: replay gaps, small ranges, both directions, wait guards, replay loop');
