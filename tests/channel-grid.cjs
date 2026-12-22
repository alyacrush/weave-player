'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('addon/channel-menu.js', 'utf8');

function node() {
	const listeners = new Map(), properties = new Map(), attributes = new Map();
	return {
		children: [], dataset: {}, hidden: false,
		addEventListener: (event, fn) => listeners.set(event, fn),
		dispatch: event => listeners.get(event)(),
		setAttribute: (name, value) => attributes.set(name, value),
		getAttribute: name => attributes.get(name),
		style: {
			setProperty: (name, value) => properties.set(name, value),
			getPropertyValue: name => properties.get(name)
		},
		append(...children) { this.children.push(...children); },
		replaceChildren(...children) { this.children = children; },
		querySelector(selector) { return this.children.find(child => `.${child.className}` === selector); }
	};
}

function fixture(columns) {
	const ids = ['проигрыватель', 'главноеменю', 'weave-channel-rail', 'weave-channel-list', 'weave-pin-channel',
		'weave-show-channels', 'weave-channel-columns', 'weave-channel-clips', 'глаз'];
	const nodes = Object.fromEntries(ids.map(id => [id, node()]));
	const root = node(), menu = nodes.главноеменю, items = node(), player = nodes.проигрыватель;
	const list = nodes['weave-channel-list'], rail = nodes['weave-channel-rail'];
	const select = nodes['weave-channel-columns'], toggle = nodes['weave-show-channels'];
	let resize, frame, historyChanged;
	const settings = {showFrequentChannels: true, frequentChannelColumns: columns};
	const layout = {width: 1280, height: 420, rem: 16, cursor: true};
	const history = Array.from({length: 60}, (_, i) => ({login: `channel${i}`, name: `Channel ${i}`, views: 60 - i, favorite: i < 2}));
	const events = new Map(), requests = [], replies = [];
	const document = {getElementById: id => nodes[id], createElement: node, documentElement: root};
	const window = {}; window.top = window;
	items.className = 'weave-menu-items'; menu.append(items);
	const caption = node(); caption.className = 'меню-текст'; nodes['weave-pin-channel'].append(caption);
	menu.classList = {contains: name => name === 'меню-у-курсора' && layout.cursor};
	player.getBoundingClientRect = () => ({left: 0, right: layout.width});
	root.clientWidth = 1280;
	const context = {
		document, window, URLSearchParams, location: {search: '?channel=channel0'},
		getComputedStyle(element) {
			if (element === root) return {fontSize: `${layout.rem}px`};
			if (element === items) return {height: `${layout.height}px`};
			assert.equal(element, menu);
			const props = {'--weave-menu-width': '19.8rem', '--weave-menu-side-space': '3.125rem', '--weave-channel-column-size': '3.08rem',
				'--weave-channel-row-size': '2.86rem'};
			return {getPropertyValue: name => props[name]};
		},
		ResizeObserver: class { constructor(fn) { resize = fn; } observe() {} },
		requestAnimationFrame: fn => { frame = fn; return 1; },
		chrome: {
			runtime: {
				getURL: path => `moz-extension://weave/${path}`,
				sendMessage(message, reply) {
					if (message.type === 'weave-channel-history') reply({records: history.slice()});
					else { requests.push(Array.from(message.logins)); replies.push(reply); }
				}
			},
			storage: {onChanged: {addListener: fn => { historyChanged = fn; }}}
		},
		options: {
			settings: {Получить: key => settings[key], Изменить: (key, value) => { settings[key] = value; }},
			events: {ДобавитьОбработчик: (name, fn) => events.set(name, fn)},
			text: key => key, reposition() {}
		}
	};
	vm.runInNewContext(source + '\nWeaveChannelMenu.start(options);', context);
	return {
		settings, select, toggle, layout, history, list, rail, requests,
		columns: () => Number(menu.style.getPropertyValue('--weave-channel-columns')),
		extraWidth: () => parseFloat(menu.style.getPropertyValue('--weave-channel-extra-width')),
		open: events.get('окно-открыто-главноеменю'), close: events.get('окно-закрыто-главноеменю'),
		resize: () => { resize(); frame(); },
		historyChanged: () => historyChanged({weaveChannelHistory: {}}, 'local'),
		receiveStatuses() {
			const expiresAt = Date.now() + 180000;
			for (const [index, reply] of replies.entries()) {
				reply({statuses: Object.fromEntries(requests[index].map(login => [login, {state: 'live', expiresAt}]))});
			}
		}
	};
}

const wide = fixture(4);
assert.equal(wide.select.value, '4');
assert.equal(wide.requests.length, 0, 'a closed menu does not request status');
wide.open();
assert.equal(wide.columns(), 4);
assert.equal(wide.list.children.length, 36);
assert.equal(wide.extraWidth(), 3 * 3.08 * 16);
assert.deepEqual(wide.requests.map(batch => batch.length), [32, 4]);
assert.deepEqual(wide.requests.flat(), wide.history.slice(0, 36).map(row => row.login));
assert.equal(wide.list.children[0].querySelector('.weave-channel-star').getAttribute('aria-pressed'), 'true');
wide.resize(); wide.open();
assert.equal(wide.requests.length, 2, 'pending statuses are deduplicated');
wide.receiveStatuses();
assert.ok(wide.list.children.every(row => row.querySelector('.weave-channel-status').dataset.state === 'live'));
wide.close(); wide.open();
assert.equal(wide.requests.length, 2, 'fresh statuses survive reopening');

wide.layout.width = 370;
wide.layout.cursor = false;
wide.resize();
assert.equal(wide.columns(), 1, 'narrowly docked menu removes extra columns');
assert.equal(wide.extraWidth(), 0);
assert.equal(wide.list.children.length, 9);
assert.equal(wide.select.value, '4');
wide.layout.width = 425;
wide.layout.height = 140;
wide.resize();
assert.equal(wide.columns(), 2);
assert.equal(wide.list.children.length, 6, 'compressed menu fits whole rows');
wide.layout.width = 1280;
wide.resize();
assert.equal(wide.columns(), 4, 'wide, short windows still fit the requested four columns');
assert.equal(wide.list.children.length, 12);
wide.layout.height = 45;
wide.resize();
assert.equal(wide.rail.hidden, true, 'a menu shorter than an avatar row hides the rail');

wide.layout.height = 420;
wide.history.splice(3);
wide.historyChanged();
assert.equal(wide.columns(), 1, 'sparse history uses a single populated column');
assert.equal(wide.list.children.length, 3);
assert.equal(wide.requests.length, 2);
wide.select.value = '2';
wide.select.dispatch('change');
assert.equal(wide.settings.frequentChannelColumns, 2);
wide.toggle.checked = false;
wide.toggle.dispatch('change');
assert.equal(wide.rail.hidden, true);
assert.equal(wide.select.disabled, true);
wide.toggle.checked = true;
wide.toggle.dispatch('change');
assert.equal(wide.rail.hidden, false);
assert.equal(wide.select.value, '2');
assert.equal(wide.select.disabled, false);

console.log('PASS: channel grid capacity, preferences, compact layout, and status batching for over 32 visible channels');
