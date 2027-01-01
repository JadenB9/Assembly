// The page around the 3D room: the listing, files and links, the manual entry for the
// picked line, and the readouts.

const $ = (id) => document.getElementById(id);

const SAMPLES = window.ASM_SAMPLES || [];
const MAX_FILE_BYTES = 512 * 1024;
const MAX_LINK_CHARS = 32 * 1024;      // longer than this and most apps cut the link off
const MAX_NUMBERED = 20000;            // line numbers; the room stops at 3,000 blocks anyway
const ASM_FILE = /\.(asm|s|inc|nasm|txt)$/i;

const FINGERS = matchMedia('(pointer: coarse)');

const root = document.documentElement;
const $view = $('viewport');
const $code = $('code');
const $gutter = $('gutter');
const $editor = $code.parentElement;
let viewer = null;                     // stays null when the browser can't draw 3D

/** Makes an element: el('td', { className: 'on' }, 'text', otherElement). */
function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

// ===== Theme, shared with the rest of j4den.com through localStorage.theme =====

const currentTheme = () => (root.dataset.theme === 'light' ? 'light' : 'dark');

function applyTheme(name) {
    root.dataset.theme = name;
    $('btnTheme').textContent = name === 'light' ? 'Dark' : 'Light';
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor;
    if (!viewer) return;
    viewer.setTheme(name);
    if (!viewer.nodes.length) return;
    paintLegend(viewer.nodes);
    if ($('stale').hidden) markGutter(viewer.nodes);
}
$('btnTheme').addEventListener('click', () => {
    const next = currentTheme() === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('theme', next); } catch (_) { /* private window */ }
    applyTheme(next);
});

// ===== The room, or a plain message when it can't be drawn =====

try {
    if (typeof THREE === 'undefined' || !window.AssemblyViewer) throw new Error('three.js did not load');
    viewer = new window.AssemblyViewer($view, { theme: currentTheme() });
    window.asmViewer = viewer;         // handy in the console
    $('boot').hidden = true;
} catch (err) {
    console.error(err);
    $view.classList.add('no-engine');
    for (const id of ['room', 'legend', 'stats']) $(id).hidden = true;
    $('boot').classList.add('error');
    $('boot').textContent = typeof THREE === 'undefined'
        ? 'The 3D part of this page did not load. Check your connection and reload.'
        : 'This browser could not start WebGL, which the 3D view needs. Try another browser, or turn on hardware acceleration in its settings. The listing still works.';
}
applyTheme(currentTheme());

let noticeTimer = null;
function notice(text, duration) {
    $('notice').textContent = text;
    $('notice').classList.add('visible');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => $('notice').classList.remove('visible'), duration || 1800);
}

// ===== The listing =====

let gutterCount = 0;
let marked = [];                       // the line numbers that carry a mark

function paintGutter() {
    const count = Math.min($code.value.split('\n').length, MAX_NUMBERED);
    for (; gutterCount > count; gutterCount--) $gutter.lastChild.remove();
    const more = document.createDocumentFragment();
    while (gutterCount < count) more.append(el('div', { className: 'ln' }, String(++gutterCount)));
    $gutter.append(more);
    syncScroll();
}

/** Marks each line number with the color of its block, and red where a jump leads nowhere. */
function markGutter(nodes) {
    const rows = $gutter.children;
    for (const row of marked) {
        row.classList.remove('warn');
        row.title = '';
        row.querySelector('i')?.remove();
    }
    marked = [];
    for (const node of nodes) {
        const row = rows[node.line];
        if (!row) continue;
        if (!row.querySelector('i')) {
            const swatch = el('i');
            swatch.style.background = window.AssemblyViewer.colorOf(node);
            row.append(swatch);
            marked.push(row);
        }
        if (node.unresolved) {
            row.classList.add('warn');
            row.title = `There is no label ${node.target} in this file`;
        }
    }
}

function syncScroll() {
    $gutter.scrollTop = $code.scrollTop;
}

/** Highlights a line, from 0, and scrolls to it. -1 for none. */
function showLine(line) {
    $editor.style.setProperty('--at', line < 0 ? -2 : line);
    if (line < 0) return;
    const lineHeight = parseFloat(getComputedStyle($code).lineHeight);
    const top = line * lineHeight;
    if (top < $code.scrollTop || top > $code.scrollTop + $code.clientHeight - lineHeight * 2) {
        $code.scrollTop = Math.max(0, top - $code.clientHeight / 2);
    }
    syncScroll();
}

$code.addEventListener('scroll', syncScroll);
let edited = false;                    // typed here, so it isn't replaced without asking
$code.addEventListener('input', () => {
    edited = true;
    // Edits move lines around, so the marks would point at the wrong ones.
    markGutter([]);
    showLine(-1);
    paintGutter();
    clearLinkHash();
    $('stale').hidden = false;
});
$code.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        assemble();
    }
});
$gutter.addEventListener('click', (e) => {
    const row = e.target.closest('.ln');
    if (!row || !viewer) return;
    const line = [...$gutter.children].indexOf(row);
    if (!$('stale').hidden) notice('The listing has changed. Assemble it first.');
    else if (!viewer.selectLine(line)) notice('There is no block for that line');
});

function assemble() {
    $('stale').hidden = true;
    paintGutter();
    closeEntry();
    if (viewer) viewer.load($code.value);
}

/** Asks before something else takes the place of a listing that was typed here. */
function mayReplace(name) {
    return !edited || !$code.value.trim() || confirm(`Replace your listing with ${name}? Your changes will be lost.`);
}

function setSource(text, name) {
    edited = false;
    $('offer').hidden = true;
    $code.value = text;
    $('sFile').textContent = name;
    $code.scrollTop = 0;
    assemble();
}

if (/Mac|iPhone|iPad/.test(navigator.platform)) $('compileKey').textContent = '⌘ Return';
$('btnCompile').addEventListener('click', () => {
    assemble();
    if (!FINGERS.matches) return;
    // on a phone the room may be a long way up, or under the keyboard
    $code.blur();
    setTimeout(() => $view.scrollIntoView({ block: 'nearest' }), 350);
});

// An iPhone's keyboard lies over the page instead of making it smaller. While the listing is being
// edited it fills just the part above, with Assemble under it (body.typing in style.css).
(function followKeyboard() {
    const seen = window.visualViewport;
    if (!seen || !FINGERS.matches) return;
    let width = 0, full = 0;
    const look = () => {
        if (seen.scale > 1.05) return;
        if (Math.round(seen.width) !== width) { width = Math.round(seen.width); full = 0; }
        full = Math.max(full, seen.height, root.clientHeight);
        const typing = full - seen.height > 140 && document.activeElement === $code;
        const was = document.body.classList.contains('typing');
        root.style.setProperty('--seen', `${seen.height}px`);
        root.style.setProperty('--seen-top', `${seen.offsetTop}px`);
        document.body.classList.toggle('typing', typing);
        if (!typing || was) return;
        const lineHeight = parseFloat(getComputedStyle($code).lineHeight);
        const y = $code.value.slice(0, $code.selectionStart).split('\n').length * lineHeight;
        if (y > $code.scrollTop + $code.clientHeight - 10 || y < $code.scrollTop + lineHeight) $code.scrollTop = Math.max(0, y - $code.clientHeight / 2);
        syncScroll();
    };
    for (const type of ['resize', 'scroll']) seen.addEventListener(type, look);
    for (const type of ['focusin', 'focusout']) document.addEventListener(type, () => setTimeout(look, 60));
})();

const LEGEND = [
    ['move', 'Move'], ['arith', 'Arithmetic'], ['logic', 'Logic'], ['cmp', 'Compare'], ['jump', 'Jump, call'],
    ['strop', 'String'], ['sys', 'System'], ['other', 'Other'], ['label', 'Label'], ['data', 'Data'], ['directive', 'Directive']
];
const categoryName = Object.fromEntries(LEGEND);
Object.assign(categoryName, { arith: 'Arithmetic', jump: 'Jump or call', strop: 'String instruction', sys: 'System', other: 'Instruction' });

/** Lists only the colors this program uses. */
function paintLegend(nodes) {
    const used = new Set(nodes.map((n) => (n.kind === 'instruction' ? n.category : n.kind)));
    $('legend').replaceChildren(...LEGEND.filter(([key]) => used.has(key)).map(([key, name]) => {
        const swatch = el('i');
        swatch.style.background = window.AssemblyViewer.colorFor(key);
        return el('li', {}, swatch, name);
    }));
}

// ===== The manual entry for the picked line =====

const FLAGS = [['O', 'Overflow'], ['S', 'Sign'], ['Z', 'Zero'], ['A', 'Auxiliary carry'], ['P', 'Parity'], ['C', 'Carry']];

function closeEntry() {
    $('details').hidden = true;
    showLine(-1);
    if (viewer) viewer.clearSelection();
}

/** "greater_than_100, line 23", as a button that goes there. */
function lineLink(node, text) {
    const button = el('button', { type: 'button', className: 'plain' }, text);
    button.addEventListener('click', () => viewer.goTo(node));
    return button;
}

function openEntry(node) {
    const { about, sets, reads } = window.describeLine(node);
    const kind = node.kind;
    $('detName').textContent = kind === 'instruction' ? node.raw.replace(/\s+/g, ' ') : node.name || node.raw.split(/\s/)[0];
    $('detCat').textContent = kind === 'instruction' ? categoryName[node.category] : { label: 'Label', data: 'Data', section: 'Section', directive: 'Directive' }[kind];
    $('detAbout').textContent = about;

    $('detFlags').hidden = !sets && !reads;
    $('detFlags').tHead.rows[0].replaceChildren(el('th', {}, 'Flags'), ...FLAGS.map(([f, name]) => el('th', { title: name, scope: 'col' }, f)));
    $('detFlags').tBodies[0].rows[0].replaceChildren(el('td'), ...FLAGS.map(([f]) => {
        const text = sets.includes(f) && reads.includes(f) ? 'both' : sets.includes(f) ? 'set' : reads.includes(f) ? 'read' : '';
        return el('td', { className: text && 'on' }, text);
    }));

    const rows = [['Line', `${node.line + 1}${node.section && kind !== 'section' ? `, section ${node.section}` : ''}`]];
    if (kind === 'data' || kind === 'directive') rows.push(['Code', node.raw]);
    if (node.targetIndex != null) {
        const target = viewer.nodes[node.targetIndex];
        rows.push(['Goes to', target ? lineLink(target, `${target.name}, line ${target.line + 1}`) : node.target]);
    } else if (node.unresolved) {
        rows.push(['Goes to', `${node.target}, which is not in this file`, 'warn']);
    } else if (node.target) {
        rows.push(['Goes to', `${node.target}, in another file`]);
    }
    if (kind === 'label') {
        const from = viewer.nodes.filter((n) => n.targetIndex === node.index);
        const links = from.slice(0, 12).flatMap((n, i) => [i ? ', ' : '', lineLink(n, String(n.line + 1))]);
        if (from.length > 12) links.push(` and ${from.length - 12} more`);
        rows.push([from.length === 1 ? 'Used by line' : 'Used by lines', ...(from.length ? [el('span', {}, ...links)] : ['none in this file'])]);
    }
    $('detList').replaceChildren(...rows.flatMap(([name, value, className]) => [
        el('dt', {}, name),
        el('dd', { className: className || '' }, value)
    ]));

    $('details').hidden = false;
    $('details').scrollTop = 0;
    showLine(node.line);
}

$('btnCloseDetails').addEventListener('click', closeEntry);

// ===== Controls help: H toggles it, and the choice is kept =====

function setHelp(open) {
    $('hint').hidden = !open;
    $('btnHelp').setAttribute('aria-expanded', String(open));
}
function toggleHelp() {
    const open = $('hint').hidden;
    setHelp(open);
    try { localStorage.setItem('asm3d.help', open ? '1' : '0'); } catch (_) { /* private window */ }
}
let helpPref = null;
try { helpPref = localStorage.getItem('asm3d.help'); } catch (_) { /* private window */ }
const smallView = $view.clientWidth < 700;
setHelp(helpPref === '1' || (helpPref !== '0' && !smallView));
$('btnHelp').addEventListener('click', toggleHelp);
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input:not([type="file"]), textarea, select')) return;
    if (e.code === 'KeyH' || e.key === '?') toggleHelp();
});

// ===== Readouts and the room =====

/** Lights one cell per unit, the first `on` of them. */
function paintCells(box, count, on) {
    while (box.children.length < count) box.append(el('i'));
    [...box.children].forEach((cell, i) => cell.classList.toggle('on', i < on));
}

function paintHealth(hp, max) {
    paintCells($('healthCells'), 20, Math.ceil(hp / max * 20));
    $('healthCells').classList.toggle('low', hp <= 30);
    $('healthVal').textContent = hp;
}

function paintAmmo(ammo, max) {
    paintCells($('ammoCells'), max, ammo);
    $('ammoCells').classList.toggle('low', ammo <= 3);
    $('ammoVal').textContent = ammo;
}

const STATUS = {
    connecting: 'Connecting',
    online: 'Online',
    'single-player': 'Playing alone',
    reconnecting: 'Reconnecting',
    disconnected: 'Disconnected'
};

function paintRoom() {
    const users = viewer._rosterSnapshot();
    const online = viewer.status === 'online';
    $('statusText').textContent = STATUS[viewer.status];
    $('userCount').textContent = online ? `, ${users.length} ${users.length === 1 ? 'player' : 'players'}` : '';
    $('userList').replaceChildren(...users.map((u) => {
        const swatch = el('i');
        swatch.style.background = window.AssemblyViewer.safeColor(u.color);
        return el('li', {}, swatch, el('span', {}, `${u.name || 'guest'}${u.self ? ' (you)' : ''}`));
    }));
}

function paintCount(id, n, word) {
    $(id).textContent = n;
    $(id).nextSibling.data = ` ${word}${n === 1 ? '' : 's'}`;
}

if (viewer) {
    viewer.onStats = (counts) => {
        paintCount('sInsn', counts.instruction, 'instruction');
        paintCount('sLab', counts.label, 'label');
        paintCount('sSec', counts.section, 'section');
        $('sData').textContent = counts.data;
        $('sWarn').textContent = counts.unresolved;
        $('sWarnItem').hidden = !counts.unresolved;
        markGutter(viewer.nodes);
        paintLegend(viewer.nodes);
    };
    viewer.onSelect = openEntry;
    viewer.onHealth = paintHealth;
    viewer.onAmmo = paintAmmo;
    viewer.onNotice = notice;
    viewer.onStatus = paintRoom;
    viewer.onRoster = paintRoom;
    let offered = null;
    viewer.onShared = (data) => {
        const name = String(data.filename || 'shared.asm').slice(0, 64);
        // Anyone in the room can share at any time, so what was typed here stays until the reader opens theirs.
        if (edited && $code.value.trim() && $code.value !== data.source) {
            offered = { source: data.source, name };
            $('offerText').textContent = `${data.by} shared ${name}. `;
            $('offer').hidden = false;
            return;
        }
        clearLinkHash();
        setSource(data.source, name);
        notice(`${data.by} shared ${name}`, 2500);
    };
    $('btnOffer').addEventListener('click', () => {
        if (!offered || !mayReplace(offered.name)) return;
        clearLinkHash();
        setSource(offered.source, offered.name);
        offered = null;
    });
    viewer.onLock = (locked) => {
        if (locked) notice('Press Esc to get the mouse back');
    };

    paintHealth(viewer.health, 100);
    paintAmmo(viewer.ammo, 50);
    paintRoom();

    $('btnPrev').addEventListener('click', () => viewer.stepSelect(-1));
    $('btnNext').addEventListener('click', () => viewer.stepSelect(1));
    $('btnFlyTo').addEventListener('click', () => viewer.flyTo(viewer.selected));
    $('btnReset').addEventListener('click', () => viewer.resetView());
    $('btnFire').addEventListener('click', () => viewer.shoot());
    $('btnReload').addEventListener('click', () => viewer.reload());

    // Touch pad: hold a button to keep moving.
    for (const button of document.querySelectorAll('#touchpad [data-key]')) {
        const hold = (down) => (e) => {
            e.preventDefault();
            button.classList.toggle('held', down);
            viewer.setKey(button.dataset.key, down);
        };
        button.addEventListener('pointerdown', hold(true));
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, hold(false));
    }
    for (const button of document.querySelectorAll('#touchpad [data-act]')) {
        button.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (button.dataset.act === 'fire') viewer.shoot();
            else viewer.reload();
        });
    }
    $('touchpad').addEventListener('contextmenu', (e) => e.preventDefault());
}

$('nameForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    if (!name || !viewer) return;
    viewer.setName(name);
    notice(`Your name is now ${name}`);
    $('nameInput').value = '';
    $('nameInput').blur();
});

$('btnShare').addEventListener('click', () => {
    if (!viewer || !viewer.multiplayerOnline) notice('You are not connected to the room, so there is nobody to share with', 2600);
    else if (!$code.value.trim()) notice('There is nothing in the listing to share');
    else {
        viewer.shareCode($code.value, $('sFile').textContent);
        notice('Shared with everyone in the room');
    }
});

// ===== Files =====

SAMPLES.forEach((s, i) => $('sampleSelect').append(el('option', { value: i }, `${s.name}: ${s.title}`)));

function loadSample() {
    const s = SAMPLES[Number($('sampleSelect').value)] || SAMPLES[0];
    if (!s || !mayReplace(s.name)) return;
    clearLinkHash();
    setSource(s.source, s.name);
}
$('btnExample').addEventListener('click', loadSample);

/** Read on this computer; nothing is uploaded. */
function loadFile(file) {
    if (!file) return;
    if (!ASM_FILE.test(file.name)) {
        notice('Pick an .asm, .s, .inc, .nasm or .txt file', 2600);
        return;
    }
    if (file.size > MAX_FILE_BYTES) {
        notice('That file is too big. The limit is 512 KB.', 2600);
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        if (!mayReplace(file.name)) return;
        clearLinkHash();
        setSource(reader.result, file.name);
    };
    reader.onerror = () => notice('The browser could not read that file', 2600);
    reader.readAsText(file);
}

$('fileInput').addEventListener('change', (e) => {
    loadFile(e.target.files[0]);
    e.target.value = '';               // so picking the same file again still counts as a change
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
    if (!e.dataTransfer.files.length) return;      // dragged text goes where it was dropped
    e.preventDefault();
    loadFile(e.dataTransfer.files[0]);
});

$('btnSave').addEventListener('click', () => {
    const text = $code.value;
    if (!text.trim()) {
        notice('There is nothing in the listing to download');
        return;
    }
    const name = $('sFile').textContent.trim();
    const link = el('a', {
        href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })),
        download: ASM_FILE.test(name) ? name : 'program.asm'
    });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// ===== Links that carry the program =====
// #src=<base64url of deflate-raw>&name=file   or, in browsers that can't compress,
// #raw=<base64url>&name=file

const TOO_BIG = 'The program in that link is too big';

function toBase64Url(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(text) {
    return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
/** Stops at `limit` bytes: a short link could otherwise unpack to gigabytes. */
async function pipeBytes(bytes, stream, limit = Infinity) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        size += value.length;
        if (size > limit) {
            reader.cancel().catch(() => {});
            throw new Error(TOO_BIG);
        }
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
}
async function encodeLink(text, name) {
    const bytes = new TextEncoder().encode(text);
    const packed = window.CompressionStream
        ? `src=${toBase64Url(await pipeBytes(bytes, new CompressionStream('deflate-raw')))}`
        : `raw=${toBase64Url(bytes)}`;
    return `#${packed}&name=${encodeURIComponent(name)}`;
}
async function decodeLink(hash) {
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const name = (params.get('name') || 'shared.asm').slice(0, 64);
    let bytes;
    if (params.get('src')) {
        if (!window.DecompressionStream) throw new Error('This browser is too old to open the link');
        bytes = await pipeBytes(fromBase64Url(params.get('src')), new DecompressionStream('deflate-raw'), MAX_FILE_BYTES);
    } else if (params.get('raw')) {
        bytes = fromBase64Url(params.get('raw'));
    } else {
        return null;
    }
    if (bytes.length > MAX_FILE_BYTES) throw new Error(TOO_BIG);
    return { text: new TextDecoder().decode(bytes), name };
}
function clearLinkHash() {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}
async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (_) {
        // No permission, or no https: select it and copy the old way.
        const box = el('textarea', { value: text, readOnly: true });
        box.style.cssText = 'position:fixed;opacity:0';
        document.body.append(box);
        box.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (_) { /* reported by the return value */ }
        box.remove();
        return ok;
    }
}

// Safari only lets a page copy inside the tap itself, so a link that is still being made goes in as a promise.
async function copyLater(text) {
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
        return true;
    } catch (_) {
        return copyText(await text);
    }
}

$('btnLink').addEventListener('click', async () => {
    const text = $code.value;
    if (!text.trim()) {
        notice('There is nothing in the listing to link to');
        return;
    }
    try {
        const tooLong = new Error('too long');
        const making = encodeLink(text, $('sFile').textContent.trim() || 'shared.asm');
        const copied = copyLater(making.then((hash) => {
            if (hash.length > MAX_LINK_CHARS) throw tooLong;
            return location.origin + location.pathname + location.search + hash;
        }));
        copied.catch(() => { /* said below */ });
        const hash = await making;
        if (hash.length > MAX_LINK_CHARS) {
            notice('This program is too long to fit in a link. Download it instead.', 2600);
            return;
        }
        history.replaceState(null, '', location.pathname + location.search + hash);
        notice(await copied ? 'Link copied' : 'The link is in the address bar');
    } catch (err) {
        console.error(err);
        notice('The link could not be made', 2600);
    }
});

/** Opens the program in the address, if there is one. */
async function openLink() {
    if (!location.hash) return false;
    try {
        const shared = await decodeLink(location.hash);
        if (!shared) return false;
        if ($code.value !== shared.text && !mayReplace(shared.name)) {
            clearLinkHash();
            return true;
        }
        setSource(shared.text, shared.name);
        return true;
    } catch (err) {
        console.error(err);
        notice(/^(This|The) /.test(err.message) ? err.message : 'That link is damaged, so its program could not be opened', 3500);
        return false;
    }
}
window.addEventListener('hashchange', openLink);

openLink().then((opened) => { if (!opened) loadSample(); });

if (location.pathname.startsWith('/assembly')) $('backLink').href = '/';
