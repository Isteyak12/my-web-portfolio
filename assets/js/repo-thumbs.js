// Adds a LinkedIn-style GitHub preview thumbnail to every project card that
// links to a GitHub repository. Uses GitHub's public Open Graph image service,
// which renders the repo name, description, stats and language bar.
(function () {
    var REPO_RE = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;

    document.querySelectorAll('.project-card').forEach(function (card) {
        if (card.querySelector('.project-thumb')) return;

        var link = Array.prototype.find.call(
            card.querySelectorAll('.project-links a[href]'),
            function (a) { return REPO_RE.test(a.href); }
        );
        if (!link) return;

        var m = link.href.match(REPO_RE);
        var owner = m[1];
        var repo = m[2];

        var thumb = document.createElement('a');
        thumb.className = 'project-thumb';
        thumb.href = link.href;
        thumb.target = '_blank';
        thumb.rel = 'noopener';
        thumb.setAttribute('aria-label', 'Open ' + owner + '/' + repo + ' on GitHub');

        var img = document.createElement('img');
        img.src = 'https://opengraph.githubassets.com/1/' + owner + '/' + repo;
        img.alt = 'GitHub preview of ' + owner + '/' + repo;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.width = 1200;
        img.height = 600;
        img.addEventListener('error', function () { thumb.remove(); });

        var badge = document.createElement('span');
        badge.className = 'project-thumb-open';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML =
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';

        thumb.appendChild(img);
        thumb.appendChild(badge);
        card.insertBefore(thumb, card.firstChild);
        card.classList.add('has-thumb');
    });
})();
