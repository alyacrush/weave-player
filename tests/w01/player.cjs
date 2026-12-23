'use strict';
// Adapted from the W-01 release model. Inject the actual player closure into a fresh Firefox page.
const fs = require('node:fs');
const assert = require('node:assert/strict');

const read = path => fs.readFileSync(path, 'utf8');
const release = read('addon/player.js');
const candidate = read('tests/w01/candidate.js');
const guard = 'if (чНеПросмотрено < чПорог)';
const changed = release
    .replace('function ПроверитьИсчерпаниеБуфера(оСегмент) {', candidate.trimStart() + '\n\tfunction ПроверитьИсчерпаниеБуфера(оСегмент) {')
    .replace(guard + ' {', 'const canAppend = canBridgeDelay(оСегмент, чНеПросмотрено, чПорог);\n\t\t\tif (чНеПросмотрено < чПорог && !canAppend) {\n\t\t\t\tresetDelivery();')
    .replace('\n\t\t}\n\t\tif (_oMediaElement.played.length !== 0)', '\n\t\t} else {\n\t\t\tresetDelivery();\n\t\t}\n\t\tif (_oMediaElement.played.length !== 0)')
    .replace('function ПерезагрузитьПроигрыватель(чНовоеСостояние) {', 'function ПерезагрузитьПроигрыватель(чНовоеСостояние) {\n\t\tresetDelivery();');
if (require.main === module) process.stdout.write(changed);
module.exports = variant => {
const src = variant === 'C' ? changed : release;
function section(start, end) {
    const i = src.indexOf(start), j = src.indexOf(end, i);
    assert.ok(i >= 0 && j > i, 'Could not locate player section: ' + start);
    return src.slice(i, j);
}
const player = section('const м_Проигрыватель =', 'const м_Список =');
const condition = 'if (чНеПросмотрено < чПорог)';
assert.equal(player.split(condition).length, variant === 'C' ? 1 : 2);
const states = section('const ОБРАБОТКА_ЖДЕТ_ЗАГРУЗКИ', 'const ПОДПИСКА_ОБНОВЛЯЕТСЯ');
const startup = player.lastIndexOf('\n\treturn {');
assert.ok(startup > 0);
const duration = section('function ПолучитьДлительностьКадраВСекундах()', 'function ПолучитьДанныеДляОтчета()');
// Start after playback has begun, at the boundary where the worker delivers ready segments.
// Keep the original media handlers, buffer eviction, write chain and restart decision.
return `
function attach(video, ms, immediate, maxFrameMs=Infinity, target=8.5) {
    ${states}
    const _чМинДлительностьВидеосемпла = -Infinity, _чМаксДлительностьВидеосемпла = maxFrameMs;
    ${duration}
    const noop = () => {}, fail = e => { throw Error(String(e)); };
    let state = СОСТОЯНИЕ_ВОСПРОИЗВЕДЕНИЕ;
    const queue = [];
    queue.Удалить = s => queue.splice(typeof s === 'number' ? s : queue.indexOf(s), 1);
    queue.ПоказатьСостояние = noop;
    const Ограничить=(x,a,b)=>Math.max(a,Math.min(x,b)), г_моОчередь = queue, ЗАГЛУШКА = noop, Проверить = ok => {if (!ok) fail('player invariant');},
          ДобавитьОбработчикИсключений = f => f, ОтменаОбещания = {ПРИЧИНА: Symbol()},
          МИН_РАЗМЕР_БУФЕРА = 1.5, АВТОНАСТРОЙКА = Number.MIN_SAFE_INTEGER,
          ЭтоОбъект = value => value !== null && typeof value === 'object';
    const м_Настройки = {Получить: key => ({чДлительностьПовтора2:60, чМаксРазмерБуфера:target,
        чНачалоВоспроизведения:3, чРастягиваниеБуфера:20})[key]};
    const м_Статистика = {ОкноОткрыто:()=>false,ПолучитьДлительностьКадраВСекундах, ИсчерпанБуферПроигрывателя:noop,
        обновитьЗаполненностьБуфера: noop, ПолучитьTargetDuration: () => 2};
    const м_События = {ПослатьСобытие:noop}, м_Список = {onPlaying:noop};
    const м_Управление = {ИзменитьСостояние: s => state=s, ПолучитьСостояние: () => state};
    const м_Отладка = {ЗавершитьРаботуИПоказатьСообщение: fail, ПойманоИсключение: fail};
    const held = new Set();
    const м_Журнал = {Вот:noop, Окак:noop, Ой:s => {
        if (s.includes('Добавление отложено')) held.add(queue[0].чНомер);
    }, F0:String, F1:String, F2:String, F3:String};
    ${player.slice(0,startup).replace(condition, "if (!immediate && чНеПросмотрено < чПорог)")}
        _oMediaElement = video;
        _oMediaSource = ms;
        _oMediaSourceBuffer = ms.sourceBuffers[0];
        _лЕстьВидеодорожка = true;
        _чВоспроизведениеНачиналось = 2;
        _лПропуститьWaiting = false;
        return {event:СледитьЗаСобытиямиMediaElement, add:(id,bytes) => {
            queue.push({чНомер:id, чОбработка:ОБРАБОТКА_ПРЕОБРАЗОВАН, чДлительность:2, лРазрыв:false,
                format:'fMP4', пДанные:{лЕстьВидео:true, чПреобразованЗа:0, мбМедиасегмент:bytes}});
            ДобавитьСледующийСегмент();
        }, held, queue};
    })();
    return м_Проигрыватель;
}`;
};
