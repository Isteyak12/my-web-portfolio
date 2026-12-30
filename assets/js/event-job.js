// An experience entry that the geo-api worker only hands out on certain dates.
// Outside those dates the worker answers "nothing" and the page stays as it is.
(() => {
    const section = document.querySelector('#professional-experience h2');
    if (!section) return;
    const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const url = new URL('/job', LOCAL ? 'http://127.0.0.1:8789' : 'https://portfolio-geo.isteyakislam12.workers.dev');
    // locally, index.html?now=2027-01-08T12:00:00Z previews that moment
    const now = LOCAL && new URLSearchParams(location.search).get('now');
    if (now) url.searchParams.set('now', now);

    async function load(triesLeft) {
        try {
            const res = await fetch(url);
            if (res.status === 204) return;
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const { html, words } = await res.json();
            document.dispatchEvent(new CustomEvent('site:words', { detail: words })); // translations for language.js
            section.insertAdjacentHTML('afterend', html);
        } catch (_) {
            if (triesLeft) setTimeout(load, 2500, triesLeft - 1); // busy conference Wi-Fi: try again
        }
    }
    load(3);
})();
