'use strict';

(() => {
	// The ordinary Twitch website and independent popout windows keep their own settings.
	if (window.top === window || new URLSearchParams(location.search).get('weave-chat') !== '1') return;
	let themeObserver, discoveryObserver, timer, lastTheme, themeRoot;
	function remember(root) {
		const dark = root.classList.contains('tw-root--theme-dark');
		const light = root.classList.contains('tw-root--theme-light');
		if (dark === light || lastTheme === dark) return;
		lastTheme = dark;
		chrome.runtime.sendMessage({type: 'weave-chat-theme', dark}, () => { chrome.runtime.lastError; });
	}
	function report(root) {
		clearTimeout(timer);
		timer = setTimeout(() => remember(root), 400);
	}
	function discover() {
		const root = document.querySelector('.tw-root--theme-dark, .tw-root--theme-light');
		if (!root) return;
		themeRoot = root;
		discoveryObserver?.disconnect();
		themeObserver = new MutationObserver(() => report(root));
		themeObserver.observe(root, {attributes: true, attributeFilter: ['class']});
		report(root);
	}
	// Stop observing the page tree as soon as Twitch creates the theme root.
	discoveryObserver = new MutationObserver(discover);
	discoveryObserver.observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
	discover();
	window.addEventListener('pagehide', () => {
		clearTimeout(timer);
		if (themeRoot) remember(themeRoot);
		themeObserver?.disconnect(); discoveryObserver.disconnect();
	}, {once: true});
})();
