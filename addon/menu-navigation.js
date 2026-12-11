'use strict';

const WeaveMenuNavigation = (() => {
	const links = [
		['recommended', 'menuLinkRecommended', 'F0640', 1],
		['allChannels', 'menuLinkAllChannels', 'W_MENU_ALL_CHANNELS', 2],
		['categories', 'menuLinkCategories', 'F0641', 1],
		['following', 'menuLinkFollowing', 'F0642', 1],
		['followedLive', 'menuLinkFollowedLive', 'F0643', 1],
		['followedGames', 'menuLinkFollowedGames', 'F0644', 1],
		['myClips', 'menuLinkMyClips', 'F0645', 1],
		['copyStream', 'menuLinkCopyStream', 'F0655', 1],
		['copyChannel', 'menuLinkCopyChannel', 'F0653', 1]
	];
	function start({settings, events, text, reposition}) {
		const nodes = new Map(links.map(([id]) => [id, document.querySelector(`[data-weave-navigation="${id}"]`)]));
		const selects = [];
		function refresh() {
			for (const [id, key] of links) {
				const value = settings.Получить(key), node = nodes.get(id);
				node.hidden = value === 0;
				document.getElementById(value === 2 ? 'weave-main-links' : 'weave-twitch-links').append(node);
			}
			for (const {select, key} of selects) select.value = String(settings.Получить(key));
			reposition();
		}
		for (const container of document.querySelectorAll('[data-weave-navigation-settings]')) {
			for (const [id, key, title] of links) {
				const row = document.createElement('label'); row.className = 'weave-navigation-setting';
				const caption = document.createElement('span'); caption.textContent = text(title);
				const select = document.createElement('select'); select.id = container.id + '-' + id;
				for (const [value, message] of [[2, 'W_MENU_PLACE_MAIN'], [1, 'W_MENU_PLACE_SUBMENU'], [0, 'W_MENU_PLACE_HIDDEN']]) {
					const option = document.createElement('option'); option.value = String(value); option.textContent = text(message); select.append(option);
				}
				select.addEventListener('change', () => { settings.Изменить(key, Number(select.value)); refresh(); });
				row.append(caption, select); container.append(row); selects.push({select, key});
			}
		}
		events.ДобавитьОбработчик('окно-открыто-главноеменю', refresh);
		events.ДобавитьОбработчик('окно-открыто-настройки', refresh);
		refresh();
	}
	return {links, start};
})();
