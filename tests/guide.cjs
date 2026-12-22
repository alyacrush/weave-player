'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const guide = require('../addon/guide.js');
const {version} = require('../addon/manifest.json');
const html = fs.readFileSync('addon/player.html', 'utf8');
const icons = [...html.matchAll(/<(?:button|a) [^>]*class=меню-пункт[^>]*><svg [^>]*><use xlink:href=#([\w-]+)/g)]
	.map(match => match[1]).filter(icon => icon !== 'svg-back');
assert.equal(new Set(icons).size, icons.length, 'only back buttons share an icon');
for (const suffix of ['mark', 'help', 'categories', 'channels', 'sections', 'news']) {
	assert.ok(icons.includes('svg-weave-' + suffix));
	assert.ok(html.includes('id="svg-weave-' + suffix + '"'));
}
assert.ok(!html.includes('расширениеустарело'));
assert.equal(guide.releases[0][0], version);
assert.equal(guide.topics.length, 5);

class Node extends EventTarget {
	constructor(tag) {
		super();
		this.tag = tag;
		this.children = [];
		this.classList = {toggle() {}};
	}
	setAttribute(name, value) { this[name] = value; }
	toggleAttribute(name, on) { this[name] = on; }
	append(...nodes) { this.children.push(...nodes); }
	replaceChildren(...nodes) { this.children = nodes; }
	querySelector(tag) { return this.children.flatMap(n => n.children).find(n => n.tag === tag); }
	focus() { this.focused = true; }
}
for (const lang of ['ru', 'en']) {
	const elements = new Map();
	const catalog = require('../addon/_locales/' + lang + '/messages.json');
	const text = key => {
		assert.ok(catalog[key]?.message, key);
		return catalog[key].message;
	};
	const find = id => {
		assert.ok(html.includes('id=' + id), id);
		if (!elements.has(id)) elements.set(id, new Node(id));
		return elements.get(id);
	};
	global.document = {getElementById:find, createElement: tag => new Node(tag)};
	let seen = '2026.12.15.3', writes = 0;
	const settings = {
		Получить(key) { assert.equal(key, 'сПредыдущаяВерсия'); return seen; },
		Изменить(key, value) { assert.equal(key, 'сПредыдущаяВерсия'); seen = value; writes++; }
	};
	const create = () => guide.create({text, settings, version, open:id => assert.equal(id, 'новости')});
	const panel = create(), list = find('текстновостей'), bell = find('открытьновости');
	panel.Запустить();
	assert.equal(bell.hidden, false);
	panel.ОткрытьСправку();
	assert.equal(writes, 0);
	assert.equal(bell.hidden, false);
	assert.deepEqual(list.children.map(n => n.open), [true,false,false,false,false]);
	assert.equal(list.querySelector('summary').focused, true);
	assert.equal(find('weave-guide-key').hidden, false);
	panel.ОткрытьНовости();
	assert.equal(seen, version);
	assert.equal(bell.hidden, true);
	assert.equal(find('weave-guide-key').hidden, true);
	assert.equal(list.children.length, guide.releases.length);
	assert.equal(list.children[0].children[0].textContent, version);
	for (const section of list.children) {
		const [heading, changes] = section.children;
		assert.match(heading.textContent, /^\d{4}\.\d{1,2}\.\d{1,2}\.\d+$/);
		assert.ok(heading.children[0].dateTime >= '2026-11-01');
		assert.equal(heading.children[0].dateTime, heading.textContent.split('.').slice(0,3).map(n => n.padStart(2, '0')).join('-'));
		for (const item of changes.children) assert.doesNotMatch(item.textContent, /CoolCmd|Alternate Player/i);
	}
	panel.ОткрытьНовости();
	create().Запустить();
	assert.equal(writes, 1);
	assert.equal(bell.hidden, true);
	delete global.document;
}
console.log('PASS: Weave-only news, bilingual help, read state and distinct menu icons');
