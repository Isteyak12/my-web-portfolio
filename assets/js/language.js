// Language switch above the cat. Translations live in assets/i18n/<code>.json as
// { "English text on the page": "translation" }. Anything missing there simply stays English,
// so after editing English text on the page, update its key in those files too.
(() => {
    const box = document.getElementById('lang');
    if (!box) return;

    const LANGS = {
        en: ['En', 'English'],
        fr: ['Fr', 'Français'],
        ar: ['ع', 'العربية'],
        bn: ['অ', 'বাংলা'],
        tr: ['Tr', 'Türkçe'],
        es: ['Es', 'Español'],
    };
    const FONTS = { ar: 'Noto+Sans+Arabic', bn: 'Noto+Sans+Bengali' }; // downloaded only when chosen
    const KEY = 'portfolio-lang';
    const root = document.documentElement;
    const loaded = { en: {} };
    let extra = {}; // translations that arrive together with late content (event-job.js)
    let lang = 'en';
    let wanted = 'en';

    // ---------- the button, its list, and the EN | FR toggle used at the CUSEC venue ----------
    const option = (code, label) => `<button type="button" data-lang="${code}" lang="${code}" aria-pressed="${code === 'en'}">${label}</button>`;
    box.innerHTML = `
        <div class="lang-list" id="lang-list" role="group" aria-label="Languages" hidden>
            ${Object.entries(LANGS).map(([code, [icon, name]]) => option(code, `<span class="lang-icon" aria-hidden="true">${icon}</span>${name}`)).join('')}
        </div>
        <button type="button" class="lang-open" aria-expanded="false" aria-controls="lang-list" aria-label="Change language">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>
            <span class="lang-now">EN</span>
        </button>
        <div class="lang-toggle" role="group" aria-label="Language / Langue" hidden>${option('en', 'EN')}${option('fr', 'FR')}</div>`;
    const list = box.querySelector('.lang-list');
    const open = box.querySelector('.lang-open');
    const show = (on) => {
        list.hidden = !on;
        open.setAttribute('aria-expanded', String(on));
    };
    open.addEventListener('click', () => show(list.hidden));
    document.addEventListener('click', (e) => { if (!box.contains(e.target)) show(false); });
    box.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || list.hidden) return;
        show(false);
        open.focus();
    });
    box.addEventListener('click', (e) => {
        const code = e.target.closest('[data-lang]')?.dataset.lang;
        if (!code) return;
        if (!list.hidden) {
            show(false);
            open.focus();
        }
        try { localStorage.setItem(KEY, code); } catch (_) { /* private mode: just not remembered */ }
        use(code);
    });

    // ---------- swapping the text ----------
    const SKIP = 'script, style, noscript, svg, canvas, .tech-tag, .chat-msg:not(:first-child), [translate="no"]';
    const INLINE = /^(STRONG|EM|B|I|BR)$/;
    const DATE = /\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})\b/g;
    const seen = new WeakMap(); // element or text node -> { source, shown }
    const attributes = new WeakMap();
    const tidy = (text) => text.replace(/\s+/g, ' ').trim();

    function translated(source) {
        if (lang === 'en') return source;
        const words = { ...loaded[lang], ...extra[lang] };
        const key = tidy(source);
        if (!key) return source;
        const month = new Intl.DateTimeFormat(`${lang}-u-nu-latn-ca-gregory`, { month: 'long' });
        const out = (words[key] ?? key).replace(DATE, (_, name, year) => `${month.format(new Date(`${name} 1, 2024`))} ${year}`)
            .replace(/\bPresent$/, words.Present);
        return source.match(/^\s*/)[0] + out + source.match(/\s*$/)[0];
    }

    function swap(node, prop) {
        let record = seen.get(node);
        if (!record || record.shown !== node[prop]) record = { source: node[prop] }; // new text written by another script
        const out = translated(record.source);
        if (out !== node[prop]) node[prop] = out;
        record.shown = node[prop];
        seen.set(node, record);
    }

    function walk(el) {
        if (el.closest(SKIP)) return;
        const kids = [...el.children];
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
        if (seen.has(el) || (hasText && kids.every((k) => INLINE.test(k.tagName) && !k.className))) {
            swap(el, 'innerHTML');
            return;
        }
        for (const n of [...el.childNodes]) {
            if (n.nodeType === 3 && n.data.trim()) swap(n, 'data');
            else if (n.nodeType === 1) walk(n);
        }
    }

    // some scripts write text later (Read more, meows, form messages): translate that as it appears
    const watcher = new MutationObserver((changes) => {
        if (lang === 'en') return;
        const changed = new Set(changes.map(({ target }) => (target.nodeType === 1 ? target : target.parentElement)));
        changed.forEach((el) => { if (el?.isConnected) walk(el); });
        watcher.takeRecords();
    });
    watcher.observe(document.body, { childList: true, characterData: true, subtree: true });

    const typed = document.querySelector('.terminal-typed');
    function settle() { // things that depend on how long the text is
        if (typed) {
            if (lang === 'en') typed.style.removeProperty('--typed');
            else typed.style.setProperty('--typed', `${typed.scrollWidth + 4}px`);
        }
        window.dispatchEvent(new Event('resize'));
    }

    function render(code) {
        lang = code;
        root.lang = code;
        document.querySelectorAll('.content, .navbar, .chatbot-window').forEach((el) => {
            if (code === 'ar') el.dir = 'rtl';
            else el.removeAttribute('dir');
        });
        walk(document.body);
        document.querySelectorAll('[placeholder], [title]').forEach((el) => {
            const name = el.placeholder ? 'placeholder' : 'title';
            if (!attributes.has(el)) attributes.set(el, el.getAttribute(name));
            el.setAttribute(name, translated(attributes.get(el)));
        });
        watcher.takeRecords();
        open.querySelector('.lang-now').textContent = LANGS[code][0].toUpperCase();
        box.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === code)));
        settle();
        document.fonts?.ready.then(settle);
    }

    async function use(code) {
        if (!LANGS[code]) return;
        wanted = code;
        try {
            if (!loaded[code]) {
                const res = await fetch(`assets/i18n/${code}.json?v=2`);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                loaded[code] = await res.json();
            }
        } catch (_) {
            return; // keep the language that is already showing
        }
        if (wanted !== code) return; // another language was picked meanwhile
        if (FONTS[code] && !document.getElementById(`font-${code}`)) {
            const link = document.createElement('link');
            link.id = `font-${code}`;
            link.rel = 'stylesheet';
            link.href = `https://fonts.googleapis.com/css2?family=${FONTS[code]}:wght@400;600;700&display=swap`;
            link.addEventListener('load', () => document.fonts?.ready.then(settle));
            document.head.append(link);
        }
        render(code);
    }

    document.addEventListener('site:words', (e) => { extra = e.detail; });

    // geo-title.js announces the CUSEC venue: only English and French there
    document.addEventListener('site:venue', () => {
        show(false);
        list.remove();
        open.remove();
        box.querySelector('.lang-toggle').hidden = false;
        if (wanted !== 'en' && wanted !== 'fr') use('en');
    });

    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (_) { /* private mode */ }
    if (saved && saved !== 'en') use(saved);
})();
