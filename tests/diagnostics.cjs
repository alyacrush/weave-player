const assert = require('node:assert/strict');
const {createReport, renderReport} = require('../addon/diagnostics.js');
const report = createReport('2026.11.14.1', 'Firefox/130.0 secret-token example.invalid', 'https://secret.invalid/?token=abc');
assert.deepEqual(report, {schema: 1, extensionVersion: '2026.11.14.1', firefoxVersion: '130.0', category: 'error'});
assert.deepEqual(createReport('secret', 'secret', 'feedback'), {schema: 1, extensionVersion: 'unknown', firefoxVersion: 'unknown', category: 'feedback'});
console.log('PASS: diagnostic allowlist excludes arbitrary strings, URLs and tokens');

const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync('addon/' + name, 'utf8');
const markup = read('report.html');
assert.doesNotMatch(markup, /<(?:input|textarea|script)\b|\s(?:action|formaction)=/i);
const player = read('player.js');
const start = player.indexOf('function ПоказатьФорму(');
const end = player.indexOf('function ЗавершитьРаботуИПоказатьСообщение(', start);
assert.ok(start !== -1 && end > start);

async function checkStartupMessage(lang) {
    const catalog = JSON.parse(read('_locales/' + lang + '/messages.json'));
    const nodes = new Map([...markup.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, {id, querySelector: () => null}]));
    const doc = {
        documentElement: {classList: {add() {}}},
        getElementById: id => nodes.get(id),
        forms: [nodes.get('отладка-сообщение')]
    };
    const ctx = vm.createContext({
        Текст: key => catalog[key].message,
        ПоказатьСтраницу: async () => doc,
        ПоказатьЭлемент: (element, visible) => { element.hidden = !visible; }
    });
    vm.runInContext(player.slice(start, end), ctx);
    ctx.ПоказатьСообщение('example', 'J0731', 'https://example.invalid/');
    await Promise.resolve();
    assert.equal(doc.forms[0].hidden, false);
    assert.equal(nodes.get('отладка-текстсообщения').textContent, 'example');
    assert.equal(nodes.get('отладка-ссылкасообщения').href, 'https://example.invalid/');
    assert.equal(nodes.get('отладка-ссылкасообщения').textContent, catalog.J0731.message);
}

class Element extends EventTarget {
    constructor(doc, tag) {
        super();
        this.doc = doc;
        this.tag = tag;
        this.children = [];
        this.attributes = new Map();
        this.text = '';
    }
    append(...children) {
        for (const child of children) {
            if (child instanceof Element) child.parent = this;
            this.children.push(child);
        }
    }
    get textContent() {
        return this.text + this.children.map(child => typeof child === 'string' ? child : child.textContent).join('');
    }
    set textContent(value) {
        this.text = value;
    }
    setAttribute(name, value) {
        this.attributes.set(name, value);
    }
    focus() {
        this.doc.activeElement = this;
    }
    remove() {
        const index = this.parent.children.indexOf(this);
        this.parent.children.splice(index, 1);
        this.parent = null;
    }
}

async function checkReport(lang, manual) {
    const catalog = JSON.parse(read('_locales/' + lang + '/messages.json'));
    const text = key => catalog[key].message;
    const testReport = createReport('2026.11.14.1', 'Firefox/130.0 secret-token', manual ? 'feedback' : 'error');
    let file;
    let closed = 0;
    let reloaded = 0;
    const revoked = [];
    const view = Object.assign(new EventTarget(), {
        Blob,
        URL: {
            createObjectURL(blob) { file = blob; return 'blob:test'; },
            revokeObjectURL(url) { revoked.push(url); }
        }
    });
    const doc = Object.assign(new EventTarget(), {
        defaultView: view,
        createElement(tag) { return new Element(this, tag); },
        createElementNS(namespace, tag) { return this.createElement(tag); }
    });
    doc.body = doc.createElement('body');
    const cleanup = renderReport(doc, testReport, {
        text,
        reload() { reloaded++; },
        close: manual ? () => { closed++; } : undefined
    });

    const [card] = doc.body.children;
    const [header, notice, table, actions] = card.children;
    const [, title, closeButton] = header.children;
    const [download, reloadButton] = actions.children;
    assert.equal(title.textContent, text('WeaveReportTitle'));
    assert.equal(notice.textContent, text('WeaveReportNotice'));
    assert.deepEqual(table.children[0].children.map(row => row.children.map(cell => cell.textContent)), [
        [text('WeaveReportAddonVersion'), testReport.extensionVersion],
        [text('WeaveReportFirefoxVersion'), testReport.firefoxVersion],
        [text('WeaveReportType'), text(manual ? 'WeaveReportFeedback' : 'WeaveReportError')],
        [text('WeaveReportFormat'), 'JSON']
    ]);
    assert.equal(download.tag, 'a');
    assert.equal(download.textContent, text('WeaveReportDownload'));
    assert.equal(download.download, 'weave-diagnostic.json');
    assert.equal(download.href, 'blob:test');
    assert.equal(file.type, 'application/json');
    assert.deepEqual(JSON.parse(await file.text()), testReport);
    assert.equal(reloadButton.textContent, text('WeaveReportReload'));
    reloadButton.dispatchEvent(new Event('click'));
    assert.equal(reloaded, 1);

    const escape = Object.assign(new Event('keydown', {cancelable: true}), {key: 'Escape'});
    assert.equal(doc.activeElement, manual ? closeButton : title);
    if (manual) {
        assert.equal(closeButton.attributes.get('aria-label'), text('WeaveReportClose'));
        closeButton.dispatchEvent(new Event('click'));
        assert.equal(closed, 1);
        doc.dispatchEvent(escape);
        assert.equal(escape.defaultPrevented, true);
        assert.equal(closed, 2);
        cleanup();
        closeButton.dispatchEvent(new Event('click'));
        doc.dispatchEvent(escape);
        assert.equal(closed, 2);
    } else {
        assert.equal(closeButton, undefined);
        doc.dispatchEvent(escape);
        assert.equal(escape.defaultPrevented, false);
        view.dispatchEvent(new Event('pagehide'));
    }

    assert.deepEqual(doc.body.children, []);
    assert.deepEqual(revoked, ['blob:test']);
    reloadButton.dispatchEvent(new Event('click'));
    view.dispatchEvent(new Event('pagehide'));
    cleanup();
    assert.equal(reloaded, 1);
    assert.deepEqual(revoked, ['blob:test']);
}
Promise.all(['en', 'ru'].flatMap(lang => [checkStartupMessage(lang), checkReport(lang, true), checkReport(lang, false)])).then(() => {
    console.log('PASS: standalone messages and local diagnostic preview, download, restart and cleanup in both locales');
}).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
