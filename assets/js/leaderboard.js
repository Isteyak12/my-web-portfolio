// Daily leaderboard client for Portal Flight. Guests never send anything when they play.
// After `npx wrangler deploy` in leaderboard-api/, the live address below must match what it prints.
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    ? 'http://127.0.0.1:8790'
    : 'https://portfolio-leaderboard.isteyakislam12.workers.dev';

const $ = (id) => document.getElementById(id);

async function call(path, body) {
    const res = await fetch(API + path, {
        signal: AbortSignal.timeout(6000),
        ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error), { shown: data.error });
    return data;
}

export function createLeaderboard({ store }) {
    const NAME_KEY = 'portal-flight-name';
    const PLAY_KEY = 'portal-flight-play-as';
    const PLAYER_KEY = 'portal-flight-player';
    const inputs = [...document.querySelectorAll('input[name="play-as"]')];
    const nameInput = $('player-name');
    const nameError = $('name-error');
    const list = $('board-list');
    const note = $('board-note');
    let flight = null;
    let latest = 0; // ignore replies that arrive after a newer request

    let player = store.get(PLAYER_KEY);
    if (!player) {
        player = crypto.randomUUID?.() || '';
        store.set(PLAYER_KEY, player);
    }

    const ranked = () => inputs.some((i) => i.checked && i.value === 'board');

    function setPlayAs(value) {
        inputs.forEach((i) => { i.checked = i.value === value; });
        document.body.classList.toggle('board-mode', value === 'board');
        nameError.textContent = '';
        store.set(PLAY_KEY, value);
    }

    function render({ scores, you }, message = '') {
        list.replaceChildren(...scores.map(({ name, score }, i) => {
            const row = document.createElement('li');
            const who = document.createElement('span');
            const points = document.createElement('b');
            who.textContent = name;
            points.textContent = score;
            row.classList.toggle('you', you?.rank === i + 1);
            row.append(who, points);
            return row;
        }));
        const rank = you ? `You're #${you.rank} today with ${you.score}.` : '';
        note.textContent = message || rank || (scores.length ? '' : 'No scores yet today. Be the first!');
    }

    async function show(request, failure) {
        const id = ++latest;
        try {
            const data = await request;
            if (id === latest) render(data);
        } catch (err) {
            if (id === latest) note.textContent = err.shown || failure;
        }
    }

    const refresh = () => show(call(`/scores?player=${player}`), 'The leaderboard is offline right now.');

    inputs.forEach((i) => i.addEventListener('change', () => {
        setPlayAs(i.value);
        if (i.value === 'board') nameInput.focus();
    }));
    nameInput.addEventListener('input', () => { nameError.textContent = ''; });
    nameInput.value = store.get(NAME_KEY) || '';
    setPlayAs(store.get(PLAY_KEY) === 'board' ? 'board' : 'guest');
    refresh();

    return {
        // False if the player chose the leaderboard but hasn't given a name yet.
        check() {
            if (!ranked()) return true;
            nameInput.value = nameInput.value.replace(/\s+/g, ' ').trim();
            if (!nameInput.value) {
                nameError.textContent = 'Enter a name, or play as a guest.';
                nameInput.focus();
                return false;
            }
            store.set(NAME_KEY, nameInput.value);
            return true;
        },
        begin() {
            flight = null;
            if (!ranked()) return;
            const run = call('/runs', {});
            run.catch(() => {}); // reported when the flight ends
            flight = { name: nameInput.value, run };
        },
        finish(score) {
            const done = flight;
            flight = null;
            if (!done || !score) {
                refresh();
                return;
            }
            note.textContent = 'Saving your score…';
            show(done.run.then(({ run }) => call('/scores', { run, player, name: done.name, score })), 'Your score couldn’t be saved: the leaderboard is offline.');
        },
    };
}
