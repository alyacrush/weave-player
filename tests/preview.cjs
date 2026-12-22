'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('addon/player.js', 'utf8');
const {version} = require('../addon/manifest.json');
assert.match(source, /case 'weave-diagnostics':\s*м_Отладка\.ОткрытьДиагностику\(\)/);
const diagnostics = source.slice(source.indexOf('const м_Отладка ='), source.indexOf('class ОтменаОбещания'));
const dialogs = [], rendered = [];
let cleanups = 0, reloads = 0, shutdowns = 0;
class Node extends EventTarget {
	constructor(tag) {
		super();
		this.tag = tag;
		this.contentDocument = {documentElement: {classList: {add(name) { assert.equal(name, 'weave-preview'); }}}};
	}
	setAttribute(key, value) { this[key] = value; }
	append(frame) { this.frame = frame; }
	showModal() { this.open = true; }
	close() { this.open = false; this.dispatchEvent(new Event('close')); }
	remove() { this.removed = true; }
}
const context = {
	document: {
		createElement: tag => new Node(tag),
		body: {append(dialog) { dialogs.push(dialog); }, set textContent(_) { assert.fail('player was detached'); }}
	},
	window: Object.assign(new EventTarget(), {location: {reload() { reloads++; }}}),
	navigator: {userAgent: 'Firefox/144.0'},
	м_i18n: {TranslateDocument(doc) { doc.translated = true; }},
	Текст: key => key, ВЕРСИЯ_РАСШИРЕНИЯ: version,
	г_лРаботаЗавершена: false, ЗавершитьРаботу() { shutdowns++; },
	WeaveDiagnostics: {
		...require('../addon/diagnostics.js'),
		renderReport(doc, report, options) {
			assert.ok(doc.translated);
			rendered.push({doc, report, options});
			return () => { cleanups++; };
		}
	},
	console: {warn(...args) { assert.fail(args.join(' ')); }}
};
const preview = vm.runInNewContext(diagnostics + '\nм_Отладка.ОткрытьДиагностику', context);
for (const mode of ['dismiss', 'cancel', 'pagehide', 'before-load', 'frame-error']) {
	const count = dialogs.length;
	preview();
	preview();
	assert.equal(dialogs.length, count + 1);
	const dialog = dialogs.at(-1), frame = dialog.frame;
	assert.ok(dialog.open);
	assert.equal(frame.src, 'report.html');
	if (mode === 'before-load') dialog.dispatchEvent(new Event('cancel'));
	if (mode === 'frame-error') frame.dispatchEvent(new Event('error'));
	frame.dispatchEvent(new Event('load'));
	if (mode === 'dismiss') {
		assert.deepEqual(rendered[0].report, {category:'feedback', extensionVersion:version, firefoxVersion:'144.0', schema:1});
		rendered[0].options.close();
		rendered[0].options.close();
	}
	if (mode === 'cancel') dialog.dispatchEvent(new Event('cancel'));
	if (mode === 'pagehide') context.window.dispatchEvent(new Event('pagehide'));
	assert.ok(dialog.removed && !dialog.open);
}
context.г_лРаботаЗавершена = true;
preview();
assert.equal(dialogs.length, 5);
assert.equal(rendered.length, 3);
assert.equal(cleanups, 3);
assert.equal(shutdowns + reloads, 0);
console.log('PASS: manual diagnostics preserve playback, ignore duplicate opens and dispose late frames');
