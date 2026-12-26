// Cloudflare Worker: reads the public Notion blog and hands it to /blogs as plain JSON.
// It uses the same public endpoints a visitor's browser uses on notion.site, so there is no key to
// keep. Those endpoints are undocumented: if they change, /blogs falls back to a link to Notion.
//   GET /posts         -> { title, intro, posts: [...] }
//   GET /posts/<slug>  -> { ...post, blocks: [...] }

const NOTION = 'https://mica-typhoon-01f.notion.site';
const BLOG_PAGE = '44279a22-4430-81e2-8b2a-f927a431710b';
const FRESH_FOR = 60 * 1000;
const MAX_CHUNKS = 10; // 100 blocks each

const ALLOWED_ORIGINS = new Set([
    'https://isteyak.com',
    'https://www.isteyak.com',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://localhost:5502',
    'http://127.0.0.1:5502',
]);

// ---------- Notion ----------
async function notion(endpoint, body) {
    const res = await fetch(`${NOTION}/api/v3/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Notion ${endpoint}: ${res.status}`);
    return res.json();
}

const unwrap = (record) => record?.value?.value ?? record?.value;

async function loadPage(pageId) {
    const records = { block: {}, collection: {} };
    let cursor = { stack: [] };
    for (let i = 0; i < MAX_CHUNKS; i++) {
        const chunk = await notion('loadPageChunk', { pageId, limit: 100, cursor, chunkNumber: i, verticalColumns: false });
        for (const table of ['block', 'collection']) {
            for (const [id, record] of Object.entries(chunk.recordMap[table] ?? {})) records[table][id] = unwrap(record);
        }
        cursor = chunk.cursor;
        if (!cursor?.stack?.length) break;
    }
    return records;
}

// ---------- conversion ----------
const plain = (value) => (value ?? []).map(([text]) => text).join('');

// Notion text is [text, [[mark, value], ...]]; the page gets { text, bold, italic, strike, code, link }.
function rich(value) {
    return (value ?? []).map(([text, marks = []]) => {
        const has = Object.fromEntries(marks.map(([mark, v]) => [mark, v ?? true]));
        if (text === '‣') return has.d ? { text: has.d.start_date } : null; // dates kept, other mentions dropped
        const span = { text: has.e || text };
        if (has.b) span.bold = true;
        if (has.i) span.italic = true;
        if (has.s) span.strike = true;
        if (has.c || has.e) span.code = true;
        if (has.a) span.link = has.a.startsWith('/') ? NOTION + has.a : has.a;
        return span;
    }).filter(Boolean);
}

function imageUrl(source, blockId) {
    if (!source) return null;
    if (source.startsWith('/')) return NOTION + source;
    return `${NOTION}/image/${encodeURIComponent(source)}?table=block&id=${blockId}&cache=v2`;
}

const TYPES = {
    text: 'text',
    header: 'h2',
    sub_header: 'h2',
    sub_sub_header: 'h3',
    bulleted_list: 'bullet',
    numbered_list: 'number',
    to_do: 'todo',
    toggle: 'toggle',
    quote: 'quote',
    callout: 'callout',
    code: 'code',
    equation: 'code',
    divider: 'divider',
    image: 'image',
    table: 'table',
    bookmark: 'link',
    embed: 'link',
    video: 'link',
    file: 'link',
    pdf: 'link',
};

function convert(ids, blocks) {
    return (ids ?? []).flatMap((id) => {
        const block = blocks[id];
        if (!block?.alive) return [];
        const { properties: props = {}, format = {} } = block;
        // columns are flattened: their contents simply follow one another
        if (block.type === 'column_list' || block.type === 'column') return convert(block.content, blocks);
        const type = TYPES[block.type];
        if (!type) return [];
        const out = { type };
        if (type === 'code') {
            out.code = plain(props.title);
            out.language = plain(props.language);
        } else if (type === 'image') {
            out.src = imageUrl(format.display_source || plain(props.source), id);
            out.caption = rich(props.caption);
            if (!out.src) return [];
        } else if (type === 'table') {
            out.header = Boolean(format.table_block_column_header);
            out.rows = (block.content ?? []).map((row) => (format.table_block_column_order ?? [])
                .map((column) => rich(blocks[row]?.properties?.[column])));
            return [out];
        } else if (type === 'link') {
            // uploaded files need a signed address, so only ordinary web links are passed on
            out.url = plain(props.link) || plain(props.source);
            if (!/^https?:\/\//.test(out.url) || out.url.includes('secure.notion-static.com')) return [];
            out.title = plain(props.title) || out.url;
        } else {
            out.rich = rich(props.title);
            if (type === 'todo') out.done = plain(props.checked) === 'Yes';
            if (type === 'callout' && !/[/.]/.test(format.page_icon ?? '/')) out.icon = format.page_icon;
        }
        const children = convert(block.content, blocks);
        if (children.length) out.children = children;
        return [out];
    });
}

const shortId = (id) => id.replaceAll('-', '').slice(-8);

// Ends in part of the Notion id, so a shared link keeps working after the title changes.
const slugOf = (title, id) => `${title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 70).replace(/^-+|-+$/g, '')}-${shortId(id)}`.replace(/^-/, '');

async function loadIndex() {
    const { block, collection } = await loadPage(BLOG_PAGE);
    const page = block[BLOG_PAGE];
    const list = Object.values(block).find((b) => b.type === 'collection_view' && b.parent_id === BLOG_PAGE);
    const pointer = list.format.collection_pointer;
    const schema = Object.entries(collection[pointer.id].schema);
    const column = (name) => schema.find(([, field]) => field.name === name)?.[0];

    const { result, recordMap } = await notion('queryCollection?src=initial_load', {
        source: { type: 'collection', id: pointer.id, spaceId: pointer.spaceId },
        collectionView: { id: list.view_ids[0], spaceId: pointer.spaceId },
        loader: {
            type: 'reducer',
            reducers: { collection_group_results: { type: 'results', limit: 200 } },
            sort: [],
            searchQuery: '',
            userTimeZone: 'America/Toronto',
        },
    });
    const posts = result.reducerResults.collection_group_results.blockIds.flatMap((id) => {
        const post = unwrap(recordMap.block[id]);
        const props = post?.properties;
        const title = plain(props?.title).trim();
        if (!post?.alive || !title) return []; // untitled rows are treated as drafts
        const icon = post.format?.page_icon;
        return [{
            id,
            slug: slugOf(title, id),
            title,
            summary: plain(props[column('Summary')]),
            topics: plain(props[column('Topics')]).split(',').filter(Boolean),
            date: props[column('Date')]?.[0]?.[1]?.[0]?.[1]?.start_date ?? null,
            code: plain(props[column('Code')]) || null,
            icon: icon && !/[/.]/.test(icon) ? icon : null,
            cover: imageUrl(post.format?.page_cover, id),
        }];
    });
    posts.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    const intro = page.content.map((id) => block[id]).find((b) => b?.type === 'text');
    return { title: plain(page.properties.title), intro: plain(intro?.properties?.title), posts };
}

// ---------- cache ----------
// Kept in memory for a minute. If Notion is down, the last good copy is served instead.
const cache = new Map();

async function cached(key, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < FRESH_FOR) return hit.value;
    try {
        const value = await load();
        cache.set(key, { value, at: Date.now() });
        return value;
    } catch (err) {
        if (hit) return hit.value;
        throw err;
    }
}

const withoutId = ({ id, ...post }) => post;

async function route(pathname) {
    if (pathname !== '/posts' && !pathname.startsWith('/posts/')) return null;
    const index = await cached('index', loadIndex);
    if (pathname === '/posts') return { ...index, posts: index.posts.map(withoutId) };
    const wanted = pathname.slice('/posts/'.length).split('-').pop();
    const post = index.posts.find((p) => shortId(p.id) === wanted);
    if (!post) return null;
    const blocks = await cached(post.id, async () => {
        const { block } = await loadPage(post.id);
        return convert(block[post.id].content, block);
    });
    return { ...withoutId(post), blocks };
}

export default {
    async fetch(request) {
        const origin = request.headers.get('Origin') || '';
        const headers = {
            'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'null',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Vary': 'Origin',
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
        };
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
        const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
        if (request.method !== 'GET') return reply(405, { error: 'Method not allowed' });
        try {
            const body = await route(new URL(request.url).pathname);
            if (!body) return reply(404, { error: 'Not found' });
            headers['Cache-Control'] = 'public, max-age=60';
            return reply(200, body);
        } catch (err) {
            console.error(err);
            return reply(502, { error: 'Notion could not be reached' });
        }
    },
};
