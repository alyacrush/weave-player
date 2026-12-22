'use strict';

м_i18n.TranslateDocument(document);
document.getElementById('weave-version').textContent = chrome.runtime.getManifest().version;
