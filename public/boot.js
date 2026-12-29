// Runs before the first paint. localStorage.theme is shared with the rest of j4den.com;
// with nothing saved it is dark. The attribute is always set, because the
// site's own stylesheets read it too.
(function () {
    var name = null;
    try { name = localStorage.getItem('theme'); } catch (_) { /* private window */ }
    document.documentElement.setAttribute('data-theme', name === 'light' ? 'light' : 'dark');
    try { if (localStorage.getItem('shade') === 'black') document.documentElement.setAttribute('data-shade', 'black'); } catch (_) { /* private window */ }
})();
