// Cloudflare Worker: tells the portfolio whether a visitor is in the Greater Toronto Area,
// and whether to show the drone game's CUSEC edition (around the conference venue, until it ends).
// Cloudflare attaches an approximate location to every request (request.cf); only
// yes/no answers are returned, and nothing is stored.

import job from './private-job.json'; // { html, words }, kept out of this public repo

const ALLOWED_ORIGINS = new Set([
    'https://isteyak.com',
    'https://www.isteyak.com',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://localhost:5502',
    'http://127.0.0.1:5502',
]);

// ---------- GTA check ----------
// The Greater Toronto Area spans many municipalities, so match on distance from
// downtown Toronto (within Ontario) instead of a list of city names.
const GTA = { region: 'ON', lat: 43.6532, lon: -79.3832, km: 55 };

function within(area, cf) {
    if (!cf || cf.country !== 'CA' || cf.regionCode !== area.region) return false;
    const lat = Number(cf.latitude);
    const lon = Number(cf.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    const rad = Math.PI / 180;
    const dLat = (lat - area.lat) * rad;
    const dLon = (lon - area.lon) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(area.lat * rad) * Math.cos(lat * rad) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a)) <= area.km;
}

// ---------- CUSEC edition ----------
// Shown to visitors whose connection is placed within 2 km of Centre Mont-Royal (2200 Mansfield
// Street, Montréal) through 10 January 2027. IP locations are estimates, so this means "downtown",
// not the exact building.
const VENUE = { region: 'QC', lat: 45.5029, lon: -73.5747, km: 2 };
const EDITION_ENDS = Date.parse('2027-01-11T00:00:00-05:00');

// Extra connections that also get it, e.g. the owner's. EDITION_IPS is a Cloudflare secret (never in
// this repo): comma-separated IPv4 addresses and IPv6 prefixes ending in ":". Set it with
// `npx wrangler secret put EDITION_IPS`.
function listed(ip, env) {
    return Boolean(ip) && (env.EDITION_IPS || '').split(',').map((s) => s.trim()).filter(Boolean)
        .some((known) => (known.endsWith(':') ? ip.startsWith(known) : ip === known));
}

// ---------- date-limited experience entry ----------
// Everyone gets it from 7 to 9 January 2027 (Montréal time), nobody before or after.
const JOB_FROM = Date.parse('2027-01-07T00:00:00-05:00');
const JOB_UNTIL = Date.parse('2027-01-10T00:00:00-05:00');

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const headers = {
            'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'null',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Vary': 'Origin',
            'Content-Type': 'application/json',
            // the answer depends on the visitor, so it must never be cached and shared
            'Cache-Control': 'private, no-store',
        };
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

        const url = new URL(request.url);
        if (request.method === 'GET' && url.pathname === '/job') {
            // ?now=2027-01-08T12:00:00Z previews another moment, but only when running locally
            const preview = env.DEV_MODE === '1' && url.searchParams.get('now');
            const now = preview ? Date.parse(preview) : Date.now();
            const open = now >= JOB_FROM && now < JOB_UNTIL;
            return new Response(open ? JSON.stringify(job) : null, { status: open ? 200 : 204, headers });
        }
        if (request.method !== 'GET' || url.pathname !== '/geo') {
            return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers });
        }
        // ?gta=1 / ?gta=0 lets you preview both titles, but only when running locally
        const forced = env.DEV_MODE === '1' && url.searchParams.get('gta');
        const gta = forced ? forced === '1' : within(GTA, request.cf);
        // venue: really around the conference. cusec: that, or one of the extra connections.
        const running = Date.now() < EDITION_ENDS;
        const venue = running && within(VENUE, request.cf);
        const cusec = venue || (running && listed(request.headers.get('CF-Connecting-IP'), env));
        return new Response(JSON.stringify({ gta, venue, cusec }), { status: 200, headers });
    },
};
