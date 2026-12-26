// Decides whether Portal Flight shows its winter "CUSEC edition" (around the conference
// venue, until it ends). The location worker estimates this from the connection, so the browser never asks for permission.
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const GEO_API = LOCAL ? 'http://127.0.0.1:8789' : 'https://portfolio-geo.isteyakislam12.workers.dev';

async function check() {
    // ?edition=cusec / ?edition=none previews either version, but only when running locally
    const forced = LOCAL && new URLSearchParams(location.search).get('edition');
    if (forced) return forced === 'cusec';
    try {
        const res = await fetch(`${GEO_API}/geo`, { signal: AbortSignal.timeout(1500) });
        return (await res.json()).cusec === true;
    } catch (_) {
        return false; // slow or offline: everyone gets the normal game
    }
}

export const CUSEC = await check();

if (CUSEC) {
    document.documentElement.classList.add('cusec');
    document.querySelectorAll('[data-cusec]').forEach((el) => { el.textContent = el.dataset.cusec; });
    document.getElementById('edition-tag').hidden = false;
}
