'use strict';

const WeaveGuide = (() => {
	// Only Weave releases belong here. The first entry covers the current build.
	const releases = [
		['2027.1.2.1', 'WeaveNewsRetry', 'WeaveNewsReopen', 'WeaveNewsRenew'],
		['2027.1.1.1', 'WeaveNewsTimeout', 'WeaveNewsReplayGaps', 'WeaveNewsSegments'],
		['2026.12.22.2', 'WeaveNewsColumns', 'WeaveNewsReport', 'WeaveNewsCheck'],
		['2026.12.15.3', 'WeaveNewsQuality', 'WeaveNewsDirectory'],
		['2026.12.11.5', 'WeaveNewsLive'],
		['2026.12.11.4', 'WeaveNewsMenu'],
		['2026.12.11.2', 'WeaveNewsChat'],
		['2026.12.11.1', 'WeaveNewsFavorites']
	];
	const topics = [
		['WeaveHelpModes', 'J0600', 'WeaveHelpModesBody'],
		['WeaveHelpChannels', 'WeaveHelpChannelsBody', 'WeaveHelpCustomize'],
		['WeaveHelpQuality', 'WeaveHelpQualityBody', 'WeaveHelpQualityCheck'],
		['WeaveHelpChat', 'WeaveHelpChatBody', 'WeaveHelpReplay'],
		['WeaveHelpIssues', 'WeaveHelpIssuesBody', 'WeaveHelpDiagnostics']
	];

	function create({text, settings, version, open}) {
		const panel = document.getElementById('новости');
		const content = document.getElementById('текстновостей');
		const title = document.getElementById('weave-guide-title');
		const close = document.getElementById('закрытьновости');
		const bell = document.getElementById('открытьновости');
		const previousKey = 'сПредыдущаяВерсия';

		function element(tag, value) {
			const node = document.createElement(tag);
			if (value !== undefined) node.textContent = value;
			return node;
		}
		function addHelp() {
			for (const [heading, ...paragraphs] of topics) {
				const group = element('details');
				group.open = heading === topics[0][0];
				group.append(element('summary', text(heading)));
				for (const key of paragraphs) group.append(element('p', text(key)));
				content.append(group);
			}
		}
		function addNews() {
			const dateFormat = new Intl.DateTimeFormat(text('M0010'), {
				day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
			});
			for (const [release, ...points] of releases) {
				const [y, m, d] = release.split('.').map(Number);
				const date = new Date(Date.UTC(y, m - 1, d));
				const section = element('section');
				const header = element('h3', release);
				const time = element('time', dateFormat.format(date));
				time.dateTime = date.toISOString().slice(0, 10);
				header.append(time);
				const list = element('ul');
				for (const key of points) list.append(element('li', text(key)));
				section.append(header, list);
				content.append(section);
			}
		}
		function show(help) {
			title.textContent = text(help ? 'W_MENU_HELP' : 'F0661');
			document.getElementById('weave-guide-help-icon').toggleAttribute('hidden', !help);
			document.getElementById('weave-guide-news-icon').toggleAttribute('hidden', help);
			document.getElementById('weave-guide-key').toggleAttribute('hidden', !help);
			content.replaceChildren();
			if (help) addHelp();
			else addNews();
			open('новости');
			content.scrollTop = 0;
			(help ? content.querySelector('summary') : close).focus({preventScroll: true});
		}
		function unread(value) {
			bell.hidden = !value;
			bell.classList.toggle('непрочитано', value);
		}
		// Native disclosure and scrolling keys must never seek, pause or toggle fullscreen.
		for (const type of ['keydown', 'keyup']) {
			panel.addEventListener(type, event => {
				if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
					event.stopPropagation();
				}
			});
		}
		return {
			Запустить() {
				unread(settings.Получить(previousKey) !== version);
				close.setAttribute('aria-label', text('F0663'));
			},
			ОткрытьСправку() { show(true); },
			ОткрытьНовости() {
				show(false);
				if (settings.Получить(previousKey) !== version) settings.Изменить(previousKey, version);
				unread(false);
			}
		};
	}
	return {create, releases, topics};
})();
if (typeof module !== 'undefined') module.exports = WeaveGuide;
