// Runs before the first paint. localStorage.theme is shared with the rest of j4den.com;
// with nothing saved the page follows the device. The attribute is always set, because the
// site's own stylesheets read it too.
(function () {
    var name = null;
    try { name = localStorage.getItem('theme'); } catch (_) { /* private window */ }
    if (name !== 'light' && name !== 'dark') {
        name = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', name);
})();
