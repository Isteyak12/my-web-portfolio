// Cloudflare Worker: the daily Portal Flight leaderboard.
// Stores only a display name, a score and a random per-browser id, and erases all of it
// at midnight Toronto time. IP addresses are used in memory for rate limiting, never saved.
import { DurableObject } from 'cloudflare:workers';

const ALLOWED_ORIGINS = new Set([
    'https://isteyak.com',
    'https://www.isteyak.com',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://localhost:5502',
    'http://127.0.0.1:5502',
]);

const TOP = 10;
const NAME_MAX = 16;
const RUN_LIFETIME_MS = 3 * 60 * 60 * 1000;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Portals are at least 46 m apart and the drone tops out at 44 m/s, so one per second at most,
// worth 8 points at best (gold + perfect, doubled). Anything faster was not played.
const maxScore = (ms) => 8 * (ms / 1000 + 1);

// ---------- names ----------
const BLOCKED = ['fuck', 'shit', 'cunt', 'nigg', 'faggot', 'bitch', 'whore', 'slut', 'rapist', 'hitler', 'nazi', 'penis', 'vagina', 'porn', 'asshole', 'retard'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };

function cleanName(raw) {
    if (typeof raw !== 'string') return { error: 'Enter a name.' };
    const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!name) return { error: 'Enter a name.' };
    if ([...name].length > NAME_MAX) return { error: `Keep it to ${NAME_MAX} characters.` };
    if (!/^[\p{L}\p{M}\p{N} _.'-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) return { error: 'Use letters and numbers only.' };
    const plain = name.toLowerCase().replace(/[013457]/g, (d) => LEET[d]).replace(/[^\p{L}]/gu, '');
    if (BLOCKED.some((w) => plain.includes(w))) return { error: 'Please pick another name.' };
    return { name };
}

// ---------- the day ----------
function toronto(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Toronto', hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(now);
    const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const sinceMidnight = (Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000;
    return { day: `${p.year}-${p.month}-${p.day}`, msLeft: 86400000 - sinceMidnight };
}

export class Board extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.hits = new Map();
        this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (player TEXT PRIMARY KEY, name TEXT NOT NULL, score INTEGER NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, started INTEGER NOT NULL)`);
    }

    // TEST_DAY is only ever set by local tests, to check that yesterday's scores disappear
    today() {
        return this.env.TEST_DAY || toronto().day;
    }

    purge() {
        this.sql.exec('DELETE FROM scores WHERE day <> ?', this.today());
        this.sql.exec('DELETE FROM runs WHERE started < ?', Date.now() - RUN_LIFETIME_MS);
    }

    // Wakes just after midnight so names are erased even if nobody visits.
    async alarm() {
        this.purge();
        const left = this.sql.exec('SELECT (SELECT COUNT(*) FROM scores) + (SELECT COUNT(*) FROM runs) AS n').one().n;
        if (left) await this.schedule();
    }

    async schedule() {
        if (await this.ctx.storage.getAlarm() === null) {
            await this.ctx.storage.setAlarm(Date.now() + toronto().msLeft + 1000);
        }
    }

    limited(ip) {
        const now = Date.now();
        if (this.hits.size > 5000) this.hits.clear();
        const recent = (this.hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
        recent.push(now);
        this.hits.set(ip, recent.slice(-RATE_LIMIT - 1));
        return recent.length > RATE_LIMIT;
    }

    list(player) {
        this.purge();
        const rows = this.sql.exec('SELECT player, name, score FROM scores ORDER BY score DESC, at ASC').toArray();
        const mine = player ? rows.findIndex((r) => r.player === player) : -1;
        return {
            scores: rows.slice(0, TOP).map(({ name, score }) => ({ name, score })),
            you: mine < 0 ? null : { rank: mine + 1, name: rows[mine].name, score: rows[mine].score },
        };
    }

    async startRun(ip) {
        if (this.limited(ip)) return { status: 429, body: { error: 'Too many flights. Try again in a few minutes.' } };
        this.purge();
        const run = crypto.randomUUID();
        this.sql.exec('INSERT INTO runs VALUES (?, ?)', run, Date.now());
        await this.schedule();
        return { status: 200, body: { run } };
    }

    async submit({ run, player, name, score }) {
        const now = Date.now();
        const found = this.sql.exec('SELECT started FROM runs WHERE id = ?', run).toArray()[0];
        if (!found) return { status: 409, body: { error: 'That flight was already saved or has expired.' } };
        this.sql.exec('DELETE FROM runs WHERE id = ?', run);
        if (score > maxScore(now - found.started)) return { status: 422, body: { error: 'That score could not be verified.' } };
        this.purge();
        // one row per browser: keeps the best score of the day and the latest name
        this.sql.exec(
            `INSERT INTO scores VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(player) DO UPDATE SET
                name = excluded.name,
                at = CASE WHEN excluded.score > score THEN excluded.at ELSE at END,
                score = MAX(score, excluded.score)`,
            player, name, score, now, this.today(),
        );
        await this.schedule();
        return { status: 200, body: this.list(player) };
    }
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const headers = {
            'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'null',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
            'Vary': 'Origin',
            'Content-Type': 'application/json',
            'Cache-Control': 'private, no-store',
        };
        const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

        const { pathname, searchParams } = new URL(request.url);
        const board = env.BOARD.getByName('portal-flight');
        try {
            if (request.method === 'GET' && pathname === '/scores') {
                const player = searchParams.get('player');
                return reply(200, await board.list(UUID.test(player) ? player : null));
            }
            if (request.method !== 'POST') return reply(404, { error: 'Not found' });
            if (!ALLOWED_ORIGINS.has(origin)) return reply(403, { error: 'Not allowed' });

            if (pathname === '/runs') {
                const { status, body } = await board.startRun(request.headers.get('CF-Connecting-IP') || 'local');
                return reply(status, body);
            }
            if (pathname === '/scores') {
                const text = await request.text();
                let data = null;
                try { data = text.length <= 1000 ? JSON.parse(text) : null; } catch { /* handled below */ }
                const valid = data && UUID.test(data.run) && UUID.test(data.player) && Number.isInteger(data.score) && data.score > 0;
                if (!valid) return reply(400, { error: 'Bad request' });
                const { name, error } = cleanName(data.name);
                if (error) return reply(400, { error });
                const { status, body } = await board.submit({ run: data.run, player: data.player, name, score: data.score });
                return reply(status, body);
            }
            return reply(404, { error: 'Not found' });
        } catch (err) {
            console.error(err);
            return reply(500, { error: 'Something went wrong.' });
        }
    },
};
