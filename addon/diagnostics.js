'use strict';
const WeaveDiagnostics = (() => {
    function createReport(version, userAgent, category) {
        const browser = /Firefox\/(\d+(?:\.\d+)*)/.exec(String(userAgent));
        return {
            schema: 1,
            extensionVersion: /^\d+(?:\.\d+){1,3}$/.test(String(version)) ? String(version) : 'unknown',
            firefoxVersion: browser ? browser[1] : 'unknown',
            category: category === 'feedback' ? 'feedback' : 'error'
        };
    }

    function renderReport(doc, report, {text, reload, close}) {
        const view = doc.defaultView;
        const svgNamespace = 'http://www.w3.org/2000/svg';

        function icon(outline) {
            const svg = doc.createElementNS(svgNamespace, 'svg');
            svg.setAttribute('class', 'report-icon');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('aria-hidden', 'true');
            const path = doc.createElementNS(svgNamespace, 'path');
            path.setAttribute('d', outline);
            svg.append(path);
            return svg;
        }

        const card = doc.createElement('main');
        card.className = 'report-card';
        const header = doc.createElement('header');
        header.className = 'report-header';
        const title = doc.createElement('h1');
        title.textContent = text('WeaveReportTitle');
        title.tabIndex = -1;
        header.append(icon('M2 12h5l3-7 4 14 3-7h5'), title);

        function onKeydown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
            }
        }

        let closeButton;
        if (close) {
            closeButton = doc.createElement('button');
            closeButton.className = 'report-close';
            closeButton.type = 'button';
            closeButton.setAttribute('aria-label', text('WeaveReportClose'));
            closeButton.append(icon('m6 6 12 12M18 6 6 18'));
            header.append(closeButton);
        }

        const notice = doc.createElement('p');
        notice.className = 'report-notice';
        notice.textContent = text('WeaveReportNotice');
        const details = doc.createElement('table');
        details.className = 'report-details';
        const rows = doc.createElement('tbody');
        const category = report.category === 'feedback' ? 'WeaveReportFeedback' : 'WeaveReportError';
        for (const [label, value] of [
            ['WeaveReportAddonVersion', report.extensionVersion],
            ['WeaveReportFirefoxVersion', report.firefoxVersion],
            ['WeaveReportType', text(category)],
            ['WeaveReportFormat', 'JSON']
        ]) {
            const row = doc.createElement('tr');
            const name = doc.createElement('th');
            name.scope = 'row';
            name.textContent = text(label);
            const cell = doc.createElement('td');
            cell.textContent = value;
            row.append(name, cell);
            rows.append(row);
        }
        details.append(rows);

        const actions = doc.createElement('div');
        actions.className = 'report-actions';
        const download = doc.createElement('a');
        download.className = 'report-download';
        download.download = 'weave-diagnostic.json';
        download.append(icon('M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'), text('WeaveReportDownload'));
        const reloadButton = doc.createElement('button');
        reloadButton.type = 'button';
        reloadButton.textContent = text('WeaveReportReload');
        actions.append(download, reloadButton);
        card.append(header, notice, details, actions);

        const data = new view.Blob([JSON.stringify(report, null, 2)], {type: 'application/json'});
        const url = view.URL.createObjectURL(data);
        download.href = url;

        let cleanedUp = false;
        function cleanup() {
            if (cleanedUp) return;
            cleanedUp = true;
            view.removeEventListener('pagehide', cleanup);
            reloadButton.removeEventListener('click', reload);
            if (closeButton) {
                closeButton.removeEventListener('click', close);
                doc.removeEventListener('keydown', onKeydown);
            }
            view.URL.revokeObjectURL(url);
            card.remove();
        }

        view.addEventListener('pagehide', cleanup);
        reloadButton.addEventListener('click', reload);
        if (closeButton) {
            closeButton.addEventListener('click', close);
            doc.addEventListener('keydown', onKeydown);
        }
        doc.body.append(card);
        (closeButton || title).focus();
        return cleanup;
    }

    return {createReport, renderReport};
})();
if (typeof module !== 'undefined') module.exports = WeaveDiagnostics;
