// Blog page: /blogs lists the posts, /blogs?post=<slug> shows one. The content is written in Notion
// and arrives as plain JSON from the blog worker. It is only ever inserted as text, never as HTML.
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const API = LOCAL ? 'http://127.0.0.1:8791' : 'https://portfolio-blog.isteyakislam12.workers.dev';
const NOTION = 'https://mica-typhoon-01f.notion.site/Isteyak-s-Tech-Blog-44279a22443081e28b2af927a431710b';
const SEARCH_FROM = 3; // fewer posts than this don't need a search box

const main = document.getElementById('main');

// el('p.lede', { id: 'x' }, 'text', node, ...)
function el(spec, props = {}, ...children) {
    const [tag, ...classes] = spec.split('.');
    const node = document.createElement(tag);
    if (classes.length) node.className = classes.join(' ');
    for (const [key, value] of Object.entries(props)) {
        if (value !== null && value !== undefined) node.setAttribute(key, value);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== ''));
    return node;
}

const safeUrl = (url) => (/^(https?:|mailto:)/i.test(url) ? url : null);
const linkTo = (slug) => `?post=${encodeURIComponent(slug)}`;

function link(url, ...children) {
    const href = safeUrl(url);
    return href ? el('a', { href, target: '_blank', rel: 'noopener' }, ...children) : el('span', {}, ...children);
}

function dateLabel(date) {
    if (!date) return null;
    const text = new Date(`${date}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
    return el('time', { datetime: date }, text.replace('.', ''));
}

const tags = (topics) => topics.map((topic) => el('span.tag', {}, topic));

// ---------- Notion blocks ----------
function inline(spans = []) {
    return spans.map((span) => {
        let node = document.createTextNode(span.text);
        if (span.code) node = el('code', {}, node);
        if (span.bold) node = el('strong', {}, node);
        if (span.italic) node = el('em', {}, node);
        if (span.strike) node = el('s', {}, node);
        return span.link ? link(span.link, node) : node;
    });
}

function codeBlock({ code, language }) {
    const copy = el('button', { type: 'button' }, 'Copy');
    copy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(code);
            copy.textContent = 'Copied';
        } catch (_) {
            copy.textContent = 'Press Ctrl+C';
            getSelection().selectAllChildren(pre);
        }
        setTimeout(() => { copy.textContent = 'Copy'; }, 1600);
    });
    const pre = el('pre', { tabindex: 0 }, el('code', {}, code));
    return el('div.code', {}, el('div.code-bar', {}, el('span', {}, language || 'Code'), copy), pre);
}

function table({ rows, header }) {
    const row = (cells, tag) => el('tr', {}, cells.map((cell) => el(tag, tag === 'th' ? { scope: 'col' } : {}, inline(cell))));
    return el('div.table', { tabindex: 0, role: 'group', 'aria-label': 'Table' }, el('table', {},
        header && rows.length ? el('thead', {}, row(rows[0], 'th')) : null,
        el('tbody', {}, rows.slice(header ? 1 : 0).map((cells) => row(cells, 'td')))));
}

const RENDER = {
    text: (b) => (b.rich.length || b.children ? el('p', {}, inline(b.rich)) : null),
    h2: (b) => el('h2', {}, inline(b.rich)),
    h3: (b) => el('h3', {}, inline(b.rich)),
    quote: (b) => el('blockquote', {}, inline(b.rich), blocks(b.children)),
    callout: (b) => el('div.callout', {}, b.icon ? el('span', { 'aria-hidden': 'true' }, b.icon) : null, el('div', {}, inline(b.rich), blocks(b.children))),
    toggle: (b) => el('details.toggle', {}, el('summary', {}, inline(b.rich)), blocks(b.children)),
    code: codeBlock,
    divider: () => el('hr'),
    image: (b) => el('figure', {}, el('img', { src: safeUrl(b.src), alt: b.caption.map((s) => s.text).join(''), loading: 'lazy' }),
        b.caption.length ? el('figcaption', {}, inline(b.caption)) : null),
    table,
    link: (b) => el('p.card-link', {}, link(b.url, b.title)),
};
const OWN_CHILDREN = new Set(['quote', 'callout', 'toggle']);
const LISTS = { bullet: 'ul', number: 'ol', todo: 'ul.todo' };

function blocks(list = []) {
    const out = [];
    let open = null; // neighbouring list items share one list
    for (const block of list) {
        const listTag = LISTS[block.type];
        if (listTag) {
            if (open?.type !== block.type) {
                open = { type: block.type, node: el(listTag) };
                out.push(open.node);
            }
            const mark = block.type === 'todo' ? (block.done ? '☑ ' : '☐ ') : null;
            open.node.append(el('li', {}, mark, inline(block.rich), blocks(block.children)));
            continue;
        }
        open = null;
        out.push(RENDER[block.type]?.(block));
        if (block.children && !OWN_CHILDREN.has(block.type)) out.push(el('div.indent', {}, blocks(block.children)));
    }
    return out;
}

// ---------- views ----------
function postCard(post) {
    const visual = post.cover
        ? el('img.visual', { src: safeUrl(post.cover), alt: '', loading: 'lazy' })
        : el('div.visual', { 'aria-hidden': 'true' }, post.icon || '✍️');
    return el('article.card', {}, visual, el('div', {},
        el('p.meta', {}, dateLabel(post.date), tags(post.topics)),
        el('h3', {}, el('a', { href: linkTo(post.slug) }, post.title)),
        el('p.summary', {}, post.summary)));
}

function showList({ title, intro, posts }) {
    document.title = `${title} | Isteyak`;
    const cards = el('div.cards');
    const search = el('input', { type: 'search', placeholder: 'Search articles…', 'aria-label': 'Search articles' });
    const chips = [...new Set(posts.flatMap((p) => p.topics))].map((topic) => {
        const chip = el('button.tag', { type: 'button', 'aria-pressed': 'false' }, topic);
        chip.addEventListener('click', () => {
            const on = chip.getAttribute('aria-pressed') !== 'true';
            chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip && on)));
            update();
        });
        return chip;
    });
    function update() {
        const words = search.value.trim().toLowerCase();
        const topic = chips.find((c) => c.getAttribute('aria-pressed') === 'true')?.textContent;
        const found = posts.filter((p) => (!topic || p.topics.includes(topic))
            && `${p.title} ${p.summary} ${p.topics.join(' ')}`.toLowerCase().includes(words));
        cards.replaceChildren(...(found.length ? found.map(postCard)
            : [el('p.status', { role: 'status' }, posts.length ? 'No posts match that.' : 'No posts yet.')]));
    }
    search.addEventListener('input', update);
    update();
    main.replaceChildren(el('div.wrap', {},
        el('p.eyebrow', {}, 'Blog'),
        el('h1', {}, title),
        el('p.lede', {}, intro),
        posts.length >= SEARCH_FROM ? el('div.find', {}, search, el('p.chips', {}, chips)) : null,
        el('h2.section', {}, 'Latest posts'),
        cards));
}

function showPost(post) {
    document.title = `${post.title} | Isteyak`;
    document.querySelector('meta[name="description"]').content = post.summary;
    const body = el('div.prose', {}, blocks(post.blocks));
    const minutes = Math.max(1, Math.round(body.textContent.split(/\s+/).length / 220));
    const headings = [...body.querySelectorAll(':scope > h2, :scope > h3')];
    headings.forEach((h, i) => { h.id = `s${i + 1}`; });
    const contents = headings.length > 2 ? el('details.contents', {}, el('summary', {}, 'On this page'),
        el('ul', {}, headings.map((h) => el(h.tagName === 'H3' ? 'li.sub' : 'li', {}, el('a', { href: `#${h.id}` }, h.textContent))))) : null;

    main.replaceChildren(el('article.wrap.narrow', {},
        el('a.back', { href: location.pathname }, '← Blog'),
        el('h1', {}, post.title),
        el('p.lede', {}, post.summary),
        el('div.author', {}, el('img', { src: 'assets/images/linkedin_profile.jpg', alt: '', width: 36, height: 36 }),
            el('div', {}, el('strong', {}, 'Isteyak'), el('span', {}, 'Machine Vision Specialist'))),
        el('p.meta', {}, dateLabel(post.date), el('span', {}, `${minutes} min read`), tags(post.topics)),
        post.cover ? el('img.cover', { src: safeUrl(post.cover), alt: '' }) : null,
        contents,
        body,
        el('p.end', {}, post.code ? link(post.code, 'See the code ↗') : null, el('a', { href: location.pathname }, '← All posts'))));
    // the headings didn't exist when the browser first looked for the #section in the address
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

function showProblem(message) {
    main.replaceChildren(el('div.wrap', {}, el('p.status', { role: 'alert' }, message, ' ',
        el('a', { href: location.pathname }, 'All posts'), ' · ', link(NOTION, 'Read on Notion'))));
}

async function load() {
    const slug = new URLSearchParams(location.search).get('post');
    try {
        const res = await fetch(`${API}/posts${slug ? `/${encodeURIComponent(slug)}` : ''}`, { signal: AbortSignal.timeout(20000) });
        if (res.status === 404) showProblem('That post doesn’t exist (any more).');
        else if (!res.ok) throw new Error(`blog API: ${res.status}`);
        else (slug ? showPost : showList)(await res.json());
    } catch (err) {
        console.warn(err);
        showProblem('The posts couldn’t be loaded right now.');
    }
    main.removeAttribute('aria-busy');
}

document.getElementById('theme').addEventListener('click', () => {
    const root = document.documentElement;
    const light = root.dataset.theme !== 'light';
    if (light) root.dataset.theme = 'light';
    else delete root.dataset.theme;
    try { localStorage.setItem('blog-theme', light ? 'light' : 'dark'); } catch (_) { /* private mode */ }
});

load();
