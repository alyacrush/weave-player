'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('addon/player.js', 'utf8');
const start = source.indexOf('const recentMedia =');
const end = source.indexOf('function СегментБылДобавлен(', start);
assert.ok(start > 0 && end > start);

function player() {
    let ms = 0, reserve = 0, recorded = 0;
    const element = {readyState: 3, played: {length: 1}};
    const context = vm.createContext({
        performance: {now: () => ms},
        ИСЧЕРПАНИЕ_БУФЕРА: 0.1,
        HTMLMediaElement: {HAVE_FUTURE_DATA: 3},
        _oMediaElement: element,
        ПолучитьЗаполненностьБуфера: () => ({чНеПросмотрено: reserve}),
        м_Статистика: {
            ПолучитьДлительностьКадраВСекундах: () => ({чМаксимальная: 0.04}),
            обновитьЗаполненностьБуфера: value => { assert.equal(value, reserve); recorded++; }
        },
        м_Журнал: {Ой() {}, F3: String}
    });
    vm.runInContext(source.slice(start, end), context);
    function ready(ahead, elapsed = 2000, seconds = 2, discontinuity = false) {
        ms += elapsed;
        reserve = ahead;
        const segment = {чДлительность: seconds, лРазрыв: discontinuity};
        const before = recorded;
        try {
            assert.equal(context.ПроверитьИсчерпаниеБуфера(segment), segment);
            assert.equal(recorded, before + 1);
            return true;
        } catch (reason) {
            if (reason !== 'ДОБАВЛЕНИЕ СЕГМЕНТА ОТЛОЖЕНО') throw reason;
            assert.equal(recorded, before);
            return false;
        }
    }
    function warm(interval = 2000) {
        for (let i=0; i<5; i++) assert.ok(ready(2, interval));
    }
    return {element, ready, warm, reset: context.resetDelivery};
}

// Cold players and sustained undersupply retain the release guard.
assert.equal(player().ready(0.5), false);
for (const interval of [2010, 2100]) {
    const p = player();
    p.warm(interval);
    assert.equal(p.ready(0.5, 3400), false);
    p.element.paused = true;
    assert.equal(p.ready(0, 500), true);
}

// One delayed segment can bridge short jitter. Falling below half of the
// original reserve must disarm the exception, including on a queued retry.
{
    const p = player();
    p.warm();
    assert.ok(p.ready(0.5, 3500));
    assert.ok(p.ready(0.33, 2170));
    assert.ok(p.ready(0.62, 1710));
    assert.equal(p.ready(0.24, 2380), false);
    assert.equal(p.ready(0.2, 40), false);
}
{
    const p = player();
    for (const duration of [1, 2, 1, 3, 1]) assert.ok(p.ready(2, duration*1000, duration));
    assert.ok(p.ready(0.5, 3500));
    p.reset();
    assert.equal(p.ready(0.5), false);
}
for (const state of [{seeking:true}, {paused:true}, {ended:true}, {readyState:2}]) {
    const p = player();
    p.warm();
    Object.assign(p.element, state);
    assert.ok(p.ready(0.2));
    Object.assign(p.element, {seeking:false, paused:false, ended:false, readyState:3});
    assert.equal(p.ready(0.5), false);
}
for (const args of [[0.08], [0.5, 2000, 2, true], [0.5, 2000, 0], [0.5, 2000, NaN]]) {
    const p = player();
    p.warm();
    assert.equal(p.ready(...args), false);
}
console.log('PASS: ready segment timing, limited reserve, sustained deficits, reset and discontinuities');
