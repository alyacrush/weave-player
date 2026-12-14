'use strict';

const WeaveMenuNavigation = (() => {
	const links = [
		['recommended', 'menuLinkRecommended', 'F0640', 1],
		['allChannels', 'menuLinkAllChannels', 'W_MENU_ALL_CHANNELS', 1],
		['categories', 'menuLinkCategories', 'F0641', 2],
		['following', 'menuLinkFollowing', 'F0642', 1],
		['followedLive', 'menuLinkFollowedLive', 'F0643', 1],
		['followedGames', 'menuLinkFollowedGames', 'F0644', 1],
		['myClips', 'menuLinkMyClips', 'F0645', 1],
		['copyStream', 'menuLinkCopyStream', 'F0655', 1],
		['copyChannel', 'menuLinkCopyChannel', 'F0653', 1]
	];
	const placements = [
		[2, 'W_MENU_PLACE_MAIN'],
		[1, 'W_MENU_PLACE_SUBMENU'],
		[0, 'W_MENU_PLACE_HIDDEN']
	];

	function createEditor(text, onChange) {
		const editor = document.createElement('div');
		editor.className = 'weave-navigation-editor';
		const heading = document.createElement('div');
		heading.className = 'weave-navigation-heading';
		heading.setAttribute('aria-hidden', 'true');
		for (const message of ['W_MENU_ITEM', ...placements.map(([, message]) => message)]) {
			const label = document.createElement('span');
			label.textContent = text(message);
			heading.append(label);
		}

		const rows = document.createElement('div');
		rows.className = 'weave-navigation-rows';
		for (const [id, key, title] of links) {
			const row = document.createElement('div');
			row.className = 'weave-navigation-setting';
			row.setAttribute('role', 'radiogroup');
			const caption = document.createElement('span');
			caption.id = 'weave-placement-' + id;
			caption.textContent = text(title);
			row.setAttribute('aria-labelledby', caption.id);
			row.append(caption);
			for (const [value, message] of placements) {
				const choice = document.createElement('label');
				const input = document.createElement('input');
				input.type = 'radio';
				input.name = key;
				input.value = String(value);
				const label = document.createElement('span');
				label.textContent = text(message);
				choice.title = label.textContent;
				input.setAttribute('aria-label', label.textContent);
				choice.append(input, label);
				row.append(choice);
			}
			rows.append(row);
		}
		rows.addEventListener('change', ({target}) => onChange(target.name, Number(target.value)));
		// Native radio navigation must not seek, change volume or leave the submenu.
		for (const type of ['keydown', 'keyup']) {
			rows.addEventListener(type, event => {
				if (event.key !== 'Escape') event.stopPropagation();
			});
		}
		editor.append(heading, rows);
		return editor;
	}

	function start({settings, events, text, reposition}) {
		const nodes = new Map(links.map(([id]) => [id, document.querySelector(`[data-weave-navigation="${id}"]`)]));
		const editor = createEditor(text, (key, value) => {
			settings.Изменить(key, value);
			refresh();
		});
		const open = document.getElementById('weave-settings-customize');
		const back = document.getElementById('weave-settings-back');
		const panel = document.getElementById('weave-settings-editor');

		function refresh() {
			for (const [id, key] of links) {
				const value = settings.Получить(key), node = nodes.get(id);
				node.hidden = value === 0;
				document.getElementById(value === 2 ? 'weave-main-links' : 'weave-twitch-links').append(node);
			}
			for (const input of editor.querySelectorAll('input')) {
				input.checked = settings.Получить(input.name) === Number(input.value);
			}
			reposition();
		}

		function showSettingsEditor(visible) {
			panel.hidden = !visible;
			open.setAttribute('aria-expanded', String(visible));
			if (visible) document.getElementById('weave-settings-navigation-settings').append(editor);
			(visible ? back : open).focus();
		}
		open.addEventListener('click', () => showSettingsEditor(true));
		back.addEventListener('click', () => showSettingsEditor(false));
		panel.addEventListener('keydown', event => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				showSettingsEditor(false);
			}
		});
		for (const button of [open, back]) {
			for (const type of ['keydown', 'keyup']) {
				button.addEventListener(type, event => {
					if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
				});
			}
		}
		events.ДобавитьОбработчик('окно-открыто-главноеменю', () => {
			document.getElementById('weave-popup-navigation-settings').append(editor);
			refresh();
		});
		events.ДобавитьОбработчик('окно-открыто-настройки', () => {
			panel.hidden = true;
			open.setAttribute('aria-expanded', 'false');
			refresh();
		});
		refresh();
	}
	return {links, start};
})();
