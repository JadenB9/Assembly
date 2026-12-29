// The 3D room: one block for every line of the program, on a staircase that winds up
// around a column, with jumps drawn as arcs to their labels. Also the shooting, and the
// other people in the room when a server can be reached.
//
// Files can run to thousands of lines, so all blocks share one instanced mesh, all lettering
// is one mesh cut from a single sheet of characters, and all arcs are one mesh. A frame is
// only drawn when something in it has changed.

// What a line is, by the color of its lettering, as an editor would show it. The page uses
// the same list for its legend and line numbers. The first color is for a black page.
const COLORS = {
    move:  ['#e4e4e4', '#1d1d1d'],
    arith: ['#8fc97c', '#2c6e20'],
    logic: ['#74c5ba', '#0f6a60'],
    cmp:   ['#86b4ea', '#1c559c'],
    jump:  ['#f0897a', '#b0301c'],
    sys:   ['#c79fe4', '#76409b'],
    strop: ['#ddc76a', '#765a00'],
    other: ['#a8a8a8', '#5a5a5a'],
    label: ['#ffffff', '#000000'],
    data:  ['#9fb4c0', '#46606e'],
    directive: ['#8c8c8c', '#666666']
};

// Blocks are plain boxes with colored lettering. Labels and sections are the other way
// round, so the places a program jumps to stand out.
const THEMES = {
    light: { bg: 0xffffff, ground: 0xffffff, grid: 0xe4e4e4, ring: 0xa3a3a3, arc: 0xb0301c, picked: 0x0a0a0a, block: 0xf1f1f1, hover: 0xd9d9d9, solid: 0x1d1d1d, onSolid: 0xffffff },
    dark:  { bg: 0x181a1b, ground: 0x181a1b, grid: 0x2a2e30, ring: 0x575e61, arc: 0xf0897a, picked: 0xffffff, block: 0x2c3133, hover: 0x464d50, solid: 0xe8e5e1, onSolid: 0x181a1b },
    black: { bg: 0x0a0a0a, ground: 0x0a0a0a, grid: 0x1f1f1f, ring: 0x454545, arc: 0xf0897a, picked: 0xffffff, block: 0x242424, hover: 0x3d3d3d, solid: 0xf2f2f2, onSolid: 0x0a0a0a }
};
const themeOf = (name) => (name !== 'light' && document.documentElement.dataset.shade === 'black' ? THEMES.black : THEMES[name]);
const isSolid = (node) => node.kind === 'section' || node.kind === 'label';
const pageTheme = () => (document.documentElement.dataset.theme === 'light' ? 1 : 0);

// Layout
const RADIUS   = 11;
const TURN     = 0.46;             // radians from one step to the next
const STEP     = 1.35;             // height of a step
const SECTION_GAP = 3;
const BLOCK_H  = 1;
const BLOCK_D  = 0.9;
const LETTER   = 0.36;             // width of a character on a block
const MAX_CHARS = 34;
const MAX_NODES = 3000;
const FLY_SECS = 0.6;

const EYE_HEIGHT = 1.2;
const MOUSE_LOOK = 0.0022;
const DRAG_LOOK  = 0.005;          // drag to look when the mouse can't be locked (touch, Brave)
const KEY_LOOK   = 1.8;            // radians per second for the arrow keys
const DRAG_START = 6;              // px before a press counts as a drag instead of a click

const MAX_HEALTH       = 100;
const MAX_AMMO         = 50;
const START_AMMO       = 10;
const SHOT_COOLDOWN_MS = 180;
const RESPAWN_MS       = 5000;
const PROJECTILE_SPEED = 0.9;      // world units per simulation step
const PROJECTILE_LIFE  = 180;      // simulation steps
const HIT_RADIUS       = 1.4;
const DAMAGE_PER_HIT   = 25;
const MOVE_TICK_MS     = 60;       // how often a moving player reports in
const MAX_PROJECTILES  = 64;       // a spamming remote player can't fill the scene

const MY_SHOT = 0xddc76a;
const THEIR_SHOT = 0xf0705f;
const AVATAR_COLORS = ['#d4a050', '#6a9955', '#569cd6', '#d16969', '#c586c0', '#4ec9b0', '#dcdcaa', '#9cdcfe'];

// The sheet of characters: a 16 x 8 grid on a 1024 px square
const CELL_W = 64;
const CELL_H = 128;
const FONT_PX = 92;

const colorKey = (node) => (node.kind === 'instruction' ? node.category : node.kind);

class AssemblyViewer {
    constructor(host, opts) {
        this.host = host;
        this.theme = opts && opts.theme === 'light' ? 'light' : 'dark';
        this.nodes = [];
        this.selected = null;      // node
        this.hovered = null;       // node
        this.status = 'connecting';

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color();
        this.scene.fog = new THREE.Fog(0, 45, 190);
        this.camera = new THREE.PerspectiveCamera(60, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 1200);

        // Capped at 2, and lowered if frames keep coming in slow (a phone with a 3x screen).
        this.dprCap = 2;
        this.slowFrames = 0;
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(this._pixelRatio());
        this.renderer.setSize(host.clientWidth, host.clientHeight);
        const dom = this.renderer.domElement;
        dom.tabIndex = 0;
        dom.setAttribute('role', 'application');
        dom.setAttribute('aria-label', '3D view of the program. W A S D to walk, arrow keys to look, N and P for the next and previous block.');
        host.prepend(dom);

        this.geo = {
            box:    new THREE.BoxGeometry(1, 1, 1),
            bullet: new THREE.SphereGeometry(0.1, 8, 8),
            trail:  new THREE.CylinderGeometry(0.04, 0.16, 0.8, 8),
            flash:  new THREE.SphereGeometry(0.25, 8, 8),
            spark:  new THREE.SphereGeometry(0.06, 4, 4)
        };

        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        this.clock = new THREE.Clock();
        this.reducedMotion = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

        this.keys = { w:false, a:false, s:false, d:false, space:false, ctrl:false, shift:false,
                      left:false, right:false, up:false, down:false };
        this.drag = null;          // { x, y, moved } while a press on the canvas is held
        this.suppressClick = false;
        this.lastPointerType = 'mouse';
        this._forward = new THREE.Vector3();
        this._right = new THREE.Vector3();
        this._tmp = new THREE.Vector3();
        this._seenPos = new THREE.Vector3();
        this._seenTurn = new THREE.Quaternion();
        this._dirty = true;
        this.lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
        this.pointerLocked = false;
        this.homePos = new THREE.Vector3(25, 6, 25);
        this.homeLook = new THREE.Vector3(0, 2, 0);
        this.flight = null;        // { from, to, qFrom, qTo, t } while gliding to a block

        this.health = MAX_HEALTH;
        this.ammo = START_AMMO;
        this.isDead = false;
        this.lastShotAt = -Infinity;
        this.projectiles = [];
        this.effects = [];         // { mesh, drift, life, span }
        this.respawnTimer = null;

        this.socket = null;
        this.self = null;
        this.multiplayerOnline = false;
        this.everOnline = false;
        this.remote = new Map();   // id -> { data, group, label, target }
        this._lastMoveEmit = 0;

        // The page fills these in.
        this.onSelect = () => {};
        this.onStats = () => {};
        this.onHealth = () => {};
        this.onAmmo = () => {};
        this.onRoster = () => {};
        this.onStatus = () => {};
        this.onNotice = () => {};
        this.onShared = () => {};
        this.onLock = () => {};

        this._setupRoom();
        this._setupLettering();
        this._paintRoom();
        this._bindEvents();
        this._initMultiplayer();
        this._loop();
    }

    // ===== The room =====

    _setupRoom() {
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0xc8c8c8, 0.92));
        const sun = new THREE.DirectionalLight(0xffffff, 0.2);
        sun.position.set(30, 60, 45);
        this.scene.add(sun);

        this.ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial());
        this.ground.rotation.x = -Math.PI / 2;
        this.ground.position.y = -1.06;
        this.scene.add(this.ground);

        this.ringMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        this.arcMat = new THREE.MeshBasicMaterial();
        this.pickedMat = new THREE.MeshBasicMaterial();
        this.blockMat = new THREE.MeshLambertMaterial();

        // A frame around the picked block: a slightly bigger box, seen from the inside.
        this.frame = new THREE.Mesh(this.geo.box, new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
        this.frame.visible = false;
        this.scene.add(this.frame);
    }

    _paintRoom() {
        const t = themeOf(this.theme);
        this.scene.background.setHex(t.bg);
        this.scene.fog.color.setHex(t.bg);
        this.ground.material.color.setHex(t.ground);
        this.ringMat.color.setHex(t.ring);
        this.arcMat.color.setHex(t.arc);
        this.pickedMat.color.setHex(t.picked);
        this.frame.material.color.setHex(t.picked);

        if (this.grid) {
            this.grid.geometry.dispose();
            this.grid.material.dispose();
            this.scene.remove(this.grid);
        }
        this.grid = new THREE.GridHelper(400, 80, t.grid, t.grid);
        this.grid.position.y = -1;
        this.scene.add(this.grid);
        this._dirty = true;
    }

    /** Everything drawn in a theme color is redrawn in place, so the camera stays put. */
    setTheme(name) {
        name = name === 'light' ? 'light' : 'dark';
        if (name === this.theme) return;
        this.theme = name;
        this._paintRoom();
        this._paintBlocks();
        this._letterBlocks();
    }

    // ===== Lettering =====

    _setupLettering() {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1024;
        this.sheet = { canvas, chars: new Map() };
        this.sheetTex = new THREE.CanvasTexture(canvas);
        this.sheetTex.flipY = false;
        this.sheetTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.letterMat = new THREE.MeshBasicMaterial({
            map: this.sheetTex, vertexColors: true, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
        });
        this.letters = null;

        if (document.fonts && document.fonts.load) {
            document.fonts.load(`600 ${FONT_PX}px "JetBrains Mono"`).then(() => {
                this._drawSheet();
                for (const [, entry] of this.remote) this._relabelAvatar(entry);
            }).catch(() => {});
        }
    }

    _drawSheet() {
        const { canvas, chars } = this.sheet;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.font = `600 ${FONT_PX}px "JetBrains Mono", Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#ffffff';     // the color comes from the vertices
        for (const [ch, i] of chars) {
            ctx.save();
            ctx.beginPath();
            ctx.rect((i % 16) * CELL_W, Math.floor(i / 16) * CELL_H, CELL_W, CELL_H);
            ctx.clip();
            ctx.fillText(ch, (i % 16 + 0.5) * CELL_W, Math.floor(i / 16) * CELL_H + 92);
            ctx.restore();
        }
        this.sheetTex.needsUpdate = true;
        this._dirty = true;
    }

    /** Cell number of a character, or of "?" when the sheet is full. */
    _cell(ch) {
        const { chars } = this.sheet;
        if (!chars.has(ch) && chars.size < 128) chars.set(ch, chars.size);
        return chars.has(ch) ? chars.get(ch) : chars.get('?');
    }

    /** Prints every block's line on its outer and inner side, as one mesh. */
    _letterBlocks() {
        if (this.letters) {
            this.letters.geometry.dispose();
            this.scene.remove(this.letters);
            this.letters = null;
        }
        const nodes = this.nodes;
        if (!nodes.length) return;

        this._cell('?');
        const total = nodes.reduce((sum, n) => sum + n.text.length, 0) * 2;
        const position = new Float32Array(total * 12);
        const uv = new Float32Array(total * 8);
        const color = new Float32Array(total * 12);
        const index = new Uint32Array(total * 6);
        const ink = new THREE.Color();
        let q = 0;

        for (const node of nodes) {
            const { x, y, z } = node.pos;
            const sin = Math.sin(node.angle);
            const cos = Math.cos(node.angle);
            const w = LETTER * node.scale;
            const h = w * (CELL_H / CELL_W);
            if (isSolid(node)) ink.setHex(themeOf(this.theme).onSolid);
            else ink.set((COLORS[colorKey(node)] || COLORS.other)[this.theme === 'light' ? 1 : 0]);

            for (const side of [1, -1]) {
                // "right" for someone facing this side of the block
                const rx = sin * side;
                const rz = -cos * side;
                const px = x + cos * side * (BLOCK_D / 2 + 0.012);
                const pz = z + sin * side * (BLOCK_D / 2 + 0.012);
                let along = -(node.text.length * w) / 2;
                for (const ch of node.text) {
                    const cell = this._cell(ch);
                    const u = (cell % 16) / 16;
                    const v = Math.floor(cell / 16) / 8;
                    for (let k = 0; k < 4; k++) {
                        const s = along + (k === 1 || k === 2 ? w : 0);
                        const top = k > 1;
                        position.set([px + rx * s, y + (top ? h / 2 : -h / 2), pz + rz * s], q * 12 + k * 3);
                        uv.set([u + (k === 1 || k === 2 ? 1 / 16 : 0), v + (top ? 0 : 1 / 8)], q * 8 + k * 2);
                        color.set([ink.r, ink.g, ink.b], q * 12 + k * 3);
                    }
                    index.set([0, 1, 2, 0, 2, 3].map((i) => q * 4 + i), q * 6);
                    along += w;
                    q++;
                }
            }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        this.letters = new THREE.Mesh(geo, this.letterMat);
        this.letters.renderOrder = 1;
        this.scene.add(this.letters);
        this._drawSheet();
    }

    // ===== Input =====

    _bindEvents() {
        // ResizeObserver catches layout changes that don't resize the window.
        if (window.ResizeObserver) {
            new ResizeObserver(() => this._resize()).observe(this.host);
        } else {
            window.addEventListener('resize', () => this._resize());
        }
        this._watchDpr();

        const dom = this.renderer.domElement;
        dom.addEventListener('pointerdown', (e) => this._onPointerDown(e));
        dom.addEventListener('pointermove', (e) => this._onPointerMove(e));
        dom.addEventListener('pointerup', (e) => this._onPointerUp(e));
        dom.addEventListener('pointercancel', (e) => this._onPointerUp(e));
        dom.addEventListener('pointerleave', () => this._hover(null));
        dom.addEventListener('click', (e) => this._onClick(e));
        dom.addEventListener('contextmenu', (e) => e.preventDefault());

        document.addEventListener('pointerlockchange', () => {
            this.pointerLocked = document.pointerLockElement === dom;
            this._setCrosshair(this.pointerLocked);
            if (this.pointerLocked) this._hover(null);
            else this._releaseKeys();
            this.onLock(this.pointerLocked);
        });
        document.addEventListener('pointerlockerror', () => {
            this.onNotice('The browser kept the mouse. Drag the scene to look around.', 2600);
        });

        document.addEventListener('mousemove', (e) => {
            if (!this.pointerLocked || this.isDead) return;
            // Chrome sometimes reports one huge delta right after locking.
            const dx = Math.max(-150, Math.min(150, e.movementX));
            const dy = Math.max(-150, Math.min(150, e.movementY));
            this._look(dx * MOUSE_LOOK, dy * MOUSE_LOOK);
        });

        // While locked, the left button picks whatever is under the crosshair, or fires.
        // Handled here and not in 'click' so one press can't count twice.
        document.addEventListener('mousedown', (e) => {
            if (!this.pointerLocked || e.button !== 0) return;
            const node = this._nodeAt(0, 0);
            if (node) this._select(node);
            else this.shoot();
        });

        document.addEventListener('keydown', (e) => this._onKey(e, true));
        document.addEventListener('keyup', (e) => this._onKey(e, false));
        // Alt-tabbing away mid-keypress never sends the keyup.
        window.addEventListener('blur', () => this._releaseKeys());
    }

    /** True when a key press belongs to the page instead: typing, or working a control. */
    _keyIsForPage(e) {
        const el = e.target;
        if (this.pointerLocked || !el || !el.closest) return false;
        if (el.closest('button, a, summary, input[type="file"]')) return /^(Space|Enter)$/.test(e.code);
        return !!el.closest('input, textarea, select, [contenteditable]');
    }

    _onKey(e, down) {
        // Key-ups always go through, so nothing gets stuck held down.
        if (down && (this._keyIsForPage(e) || e.metaKey || e.altKey)) return;

        // Ctrl is also the run key: keep Ctrl+S, Ctrl+D and Ctrl+A from saving, bookmarking or
        // selecting the page while someone is running through the room.
        const inRoom = this.pointerLocked || e.target === this.renderer.domElement;
        if (inRoom && e.ctrlKey && /^Key[ASD]$/.test(e.code)) e.preventDefault();

        switch (e.code) {
            case 'KeyW': this.keys.w = down; break;
            case 'KeyA': this.keys.a = down; break;
            case 'KeyS': this.keys.s = down; break;
            case 'KeyD': this.keys.d = down; break;
            case 'ArrowLeft':  e.preventDefault(); this.keys.left = down; break;
            case 'ArrowRight': e.preventDefault(); this.keys.right = down; break;
            case 'ArrowUp':    e.preventDefault(); this.keys.up = down; break;
            case 'ArrowDown':  e.preventDefault(); this.keys.down = down; break;
            case 'Space':
                if (!this._keyIsForPage(e)) e.preventDefault();
                this.keys.space = down;
                break;
            case 'ControlLeft':
            case 'ControlRight':
                if (this.pointerLocked) e.preventDefault();
                this.keys.ctrl = down;
                break;
            case 'KeyE':
                // The other run key: on Windows and Linux, Ctrl+W closes the tab.
                this.keys.ctrl = down;
                break;
            case 'ShiftLeft':
            case 'ShiftRight':
                this.keys.shift = down;
                break;
            case 'KeyR':
                if (down && !e.ctrlKey) this.reload();
                break;
            case 'KeyF':
                if (down && !e.ctrlKey) this.shoot();
                break;
            case 'KeyN':
                if (down && !e.ctrlKey) this.stepSelect(1);
                break;
            case 'KeyP':
                if (down && !e.ctrlKey) this.stepSelect(-1);
                break;
            case 'Enter':
                if (down && e.target === this.renderer.domElement) this.lockPointer();
                break;
            case 'Escape':
                if (down && this.pointerLocked) document.exitPointerLock();
                break;
        }
    }

    _releaseKeys() {
        for (const k in this.keys) this.keys[k] = false;
    }

    setKey(name, down) {
        if (name in this.keys) this.keys[name] = down;
    }

    lockPointer() {
        const dom = this.renderer.domElement;
        if (!dom.requestPointerLock) {
            this.onNotice('Drag the scene to look around.', 1800);
            return;
        }
        try {
            // Newer browsers return a promise that rejects when the lock is refused.
            const p = dom.requestPointerLock();
            if (p && p.catch) p.catch(() => {});
        } catch (_) { /* pointerlockerror already told the player */ }
    }

    _setCrosshair(on) {
        const el = document.getElementById('crosshair');
        if (el) el.style.opacity = on ? '1' : '';
    }

    _look(dx, dy) {
        this.flight = null;
        this.lookEuler.setFromQuaternion(this.camera.quaternion);
        this.lookEuler.y -= dx;
        this.lookEuler.x -= dy;
        this.lookEuler.x = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.lookEuler.x));
        this.camera.quaternion.setFromEuler(this.lookEuler);
    }

    _flyStep(dt) {
        if (this.isDead) return;

        const turnX = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
        const turnY = (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0);
        if (turnX || turnY) this._look(turnX * KEY_LOOK * dt, turnY * KEY_LOOK * dt);

        const ahead = (this.keys.w ? 1 : 0) - (this.keys.s ? 1 : 0);
        const aside = (this.keys.d ? 1 : 0) - (this.keys.a ? 1 : 0);
        const rise = (this.keys.space ? 1 : 0) - (this.keys.shift ? 1 : 0);
        if (!ahead && !aside && !rise) return;

        this.flight = null;
        const speed = (this.keys.ctrl ? 28 : 12) * dt;
        const forward = this.camera.getWorldDirection(this._forward);
        forward.y = 0;
        if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
        forward.normalize();
        const right = this._right.crossVectors(forward, this.camera.up).normalize();

        const pos = this.camera.position;
        pos.addScaledVector(forward, ahead * speed).addScaledVector(right, aside * speed);
        pos.y = Math.max(EYE_HEIGHT, pos.y + rise * speed);

        const now = performance.now();
        if (now - this._lastMoveEmit >= MOVE_TICK_MS) {
            this._lastMoveEmit = now;
            this._sendPosition();
        }
    }

    _nodeAt(x, y) {
        if (!this.blocks) return null;
        this.pointer.set(x, y);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const [hit] = this.raycaster.intersectObject(this.blocks, false);
        return hit ? this.nodes[hit.instanceId] : null;
    }

    _nodeUnder(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        return this._nodeAt(((event.clientX - rect.left) / rect.width) * 2 - 1,
                            1 - ((event.clientY - rect.top) / rect.height) * 2);
    }

    _onPointerDown(event) {
        this.lastPointerType = event.pointerType;
        // A touch drag doesn't always end in a click, so the flag from the
        // last one would otherwise eat the next tap.
        this.suppressClick = false;
        if (this.pointerLocked) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.drag = { x: event.clientX, y: event.clientY, moved: false };
        try { this.renderer.domElement.setPointerCapture(event.pointerId); } catch (_) { /* pointer already gone */ }
    }

    _onPointerUp(event) {
        if (!this.drag) return;
        // A drag shouldn't also count as a click on whatever it ended over.
        this.suppressClick = this.drag.moved;
        if (this.drag.moved) this._sendPosition();
        this.drag = null;
        try { this.renderer.domElement.releasePointerCapture(event.pointerId); } catch (_) { /* pointer already gone */ }
    }

    _onPointerMove(event) {
        if (this.pointerLocked) return;

        if (this.drag) {
            const dx = event.clientX - this.drag.x;
            const dy = event.clientY - this.drag.y;
            if (!this.drag.moved && Math.hypot(dx, dy) < DRAG_START) return;
            this.drag.moved = true;
            this.drag.x = event.clientX;
            this.drag.y = event.clientY;
            if (!this.isDead) this._look(dx * DRAG_LOOK, dy * DRAG_LOOK);
            return;
        }

        if (event.pointerType === 'mouse') this._hover(this._nodeUnder(event));
    }

    _hover(node) {
        if (node === this.hovered) return;
        const before = this.hovered;
        this.hovered = node;
        this._paintBlock(before);
        this._paintBlock(node);
        this.renderer.domElement.style.cursor = node ? 'pointer' : '';
    }

    _onClick(event) {
        if (this.pointerLocked) return;   // mousedown handles these
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }

        const node = this._nodeUnder(event);
        if (node) {
            this._select(node);
            return;
        }

        // Touch has its own fire button and no mouse to lock.
        if (this.lastPointerType === 'touch') return;

        // One click both fires and asks for the mouse: some browsers (Brave with strict
        // shields) refuse the lock, and shooting has to work there too.
        this.shoot();
        this.lockPointer();
    }

    // ===== Picking and moving between blocks =====

    _select(node) {
        const before = this.selected;
        this.selected = node;
        this._paintBlock(before);
        this._paintBlock(node);
        this._frameBlock(node);
        this._drawPickedArcs(node);
        this.onSelect(node);
    }

    clearSelection() {
        const before = this.selected;
        this.selected = null;
        this._paintBlock(before);
        this._frameBlock(null);
        this._drawPickedArcs(null);
    }

    _frameBlock(node) {
        this.frame.visible = !!node;
        this._dirty = true;
        if (!node) return;
        this.frame.position.copy(node.pos);
        this.frame.rotation.y = -node.angle;
        this.frame.scale.set(BLOCK_D + 0.16, node.height + 0.16, node.width + 0.16);
    }

    /** dir 1 is the next line of the program, -1 the one before. */
    stepSelect(dir) {
        const n = this.nodes.length;
        if (!n) return;
        const at = this.selected ? this.selected.index : (dir > 0 ? -1 : n);
        this.goTo(this.nodes[(at + dir + n) % n]);
    }

    goTo(node) {
        this._select(node);
        this.flyTo(node);
    }

    /** Picks the first block of a source line (from 0). False if that line has none. */
    selectLine(line) {
        const node = this.nodes.find((n) => n.line === line);
        if (!node) return false;
        this.goTo(node);
        return true;
    }

    resetView() {
        if (this.pointerLocked) document.exitPointerLock();
        this.flight = null;
        this._goHome();
        this._sendPosition();
    }

    _goHome() {
        this.camera.position.copy(this.homePos);
        this.camera.lookAt(this.homeLook);
        this.lookEuler.setFromQuaternion(this.camera.quaternion);
    }

    /** How far back to stand to see something this wide. */
    _distanceFor(width) {
        const half = Math.tan((this.camera.fov / 2) * Math.PI / 180) * this.camera.aspect;
        return Math.max(7, (width * 0.6) / half);
    }

    flyTo(node) {
        if (!node || !node.pos) return;
        const back = this._distanceFor(node.width);
        const to = new THREE.Vector3(
            node.pos.x + Math.cos(node.angle) * back,
            Math.max(EYE_HEIGHT, node.pos.y + 1.2),
            node.pos.z + Math.sin(node.angle) * back
        );

        // Park the camera there for a moment to learn which way it ends up facing.
        const from = this.camera.position.clone();
        const qFrom = this.camera.quaternion.clone();
        this.camera.position.copy(to);
        this.camera.lookAt(node.pos);
        const qTo = this.camera.quaternion.clone();
        if (this.reducedMotion.matches) {
            this.flight = null;
            this.lookEuler.setFromQuaternion(qTo);
            this._sendPosition();
            return;
        }
        this.camera.position.copy(from);
        this.camera.quaternion.copy(qFrom);
        this.flight = { from, to, qFrom, qTo, t: 0 };
    }

    _flightStep(dt) {
        const f = this.flight;
        if (!f) return;
        f.t = Math.min(1, f.t + dt / FLY_SECS);
        const k = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2;
        this.camera.position.lerpVectors(f.from, f.to, k);
        this.camera.quaternion.slerpQuaternions(f.qFrom, f.qTo, k);
        if (f.t >= 1) {
            this.flight = null;
            this.lookEuler.setFromQuaternion(this.camera.quaternion);
            this._sendPosition();
        }
    }

    // ===== Building the program =====

    load(source) {
        this._clear();
        let { nodes } = new window.AssemblyParser().parse(source);
        if (nodes.length > MAX_NODES) {
            this.onNotice(`This is a long file. The room shows the first ${MAX_NODES.toLocaleString('en-US')} of ${nodes.length.toLocaleString('en-US')} blocks.`, 4000);
            nodes = nodes.slice(0, MAX_NODES);
        }
        this.nodes = nodes;

        let y = 0;
        nodes.forEach((node, i) => {
            if (node.kind === 'section' && i) y += SECTION_GAP;
            node.scale = { section: 1.7, label: 1.25, directive: 0.8 }[node.kind] || 1;
            const line = node.kind === 'section' ? node.name : node.raw.replace(/\s+/g, ' ');
            node.text = line.length > MAX_CHARS ? line.slice(0, MAX_CHARS - 1) + '…' : line;
            node.width = Math.max(1.6, (node.text.length + 1.6) * LETTER * node.scale);
            node.height = BLOCK_H * node.scale;
            node.angle = -i * TURN;     // so that the next line is up and to the right
            node.pos = new THREE.Vector3(Math.cos(node.angle) * RADIUS, y, Math.sin(node.angle) * RADIUS);
            y += STEP * Math.max(1, node.scale);
        });

        this._buildBlocks();
        this._buildRings();
        this._letterBlocks();
        this._buildArcs();

        // Stand in front of the first label, where a program starts to do things.
        const anchor = nodes.find((n) => n.kind === 'label') || nodes.find((n) => n.kind === 'instruction') || nodes[0];
        if (anchor) {
            const angle = anchor.angle;
            const back = RADIUS + Math.max(13, this._distanceFor(14));
            this.homePos.set(Math.cos(angle) * back, anchor.pos.y + 4, Math.sin(angle) * back);
            this.homeLook.set(0, anchor.pos.y + 2.6, 0);
        }
        this._goHome();
        this._sendPosition();
        this._emitStats();
    }

    _buildBlocks() {
        if (!this.nodes.length) return;
        const mesh = new THREE.InstancedMesh(this.geo.box, this.blockMat, this.nodes.length);
        mesh.frustumCulled = false;     // its bounds would be those of a single box
        const matrix = new THREE.Matrix4();
        const turn = new THREE.Quaternion();
        const up = new THREE.Vector3(0, 1, 0);
        const size = new THREE.Vector3();
        this.nodes.forEach((node, i) => {
            turn.setFromAxisAngle(up, -node.angle);
            size.set(BLOCK_D, node.height, node.width);
            mesh.setMatrixAt(i, matrix.compose(node.pos, turn, size));
        });
        this.blocks = mesh;
        this._paintBlocks();
        this.scene.add(mesh);
    }

    _paintBlocks() {
        for (const node of this.nodes) this._paintBlock(node);
    }

    _paintBlock(node) {
        if (!node || !this.blocks) return;
        const t = themeOf(this.theme), color = new THREE.Color(isSolid(node) ? t.solid : t.block);
        if (node === this.hovered && node !== this.selected) color.lerp(new THREE.Color(t.hover), isSolid(node) ? 0.35 : 1);
        this.blocks.setColorAt(node.index, color);
        this.blocks.instanceColor.needsUpdate = true;
        this._dirty = true;
    }

    /** A thin ring around the staircase where each section starts. */
    _buildRings() {
        const parts = [];
        for (const node of this.nodes) {
            if (node.kind !== 'section') continue;
            const ring = new THREE.CylinderGeometry(RADIUS + 1.4, RADIUS + 1.4, 0.16, 72, 1, true);
            ring.translate(0, node.pos.y - node.height / 2 - 0.2, 0);
            parts.push(ring);
        }
        this.rings = this._merge(parts, this.ringMat);
    }

    /**
     * A jump leaves the right end of its block, swings through the middle of the staircase
     * where it covers no lettering, and points at the left end of the label.
     */
    _arcParts(node, thickness) {
        const target = this.nodes[node.targetIndex];
        if (!target) return [];
        const end = (n, side) => {
            const reach = side * (n.width / 2 + 0.1);
            const x = n.pos.x + Math.sin(n.angle) * reach;
            const z = n.pos.z - Math.cos(n.angle) * reach;
            return { angle: Math.atan2(z, x), radius: Math.hypot(x, z), y: n.pos.y };
        };
        const a = end(node, 1);
        const b = end(target, -1);
        let sweep = b.angle - a.angle;
        sweep -= Math.round(sweep / (2 * Math.PI)) * 2 * Math.PI;
        const swing = Math.min(8, 2.5 + Math.abs(b.y - a.y) * 0.16);

        const points = [];
        const steps = 28;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const angle = a.angle + sweep * t;
            const radius = a.radius + (b.radius - a.radius) * t - swing * Math.sin(Math.PI * t);
            points.push(new THREE.Vector3(Math.cos(angle) * radius, a.y + (b.y - a.y) * t, Math.sin(angle) * radius));
        }
        const line = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps * 2, thickness, 5, false);

        const headLength = 0.45 + thickness * 3;
        const head = new THREE.ConeGeometry(thickness * 3.4, headLength, 8);
        const tip = points[steps];
        const dir = tip.clone().sub(points[steps - 1]).normalize();
        head.translate(0, -headLength / 2, 0);
        head.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)));
        head.translate(tip.x, tip.y, tip.z);
        return [line, head];
    }

    _buildArcs() {
        const jumps = this.nodes.filter((n) => n.targetIndex != null);
        this.arcs = this._merge(jumps.flatMap((n) => this._arcParts(n, 0.045)), this.arcMat);
    }

    /** The picked block's own jump, or every jump that comes to it. */
    _drawPickedArcs(node) {
        this._drop('pickedArcs');
        if (!node) return;
        const jumps = this.nodes.filter((n) => n.targetIndex != null && (n === node || n.targetIndex === node.index));
        this.pickedArcs = this._merge(jumps.flatMap((n) => this._arcParts(n, 0.1)), this.pickedMat);
    }

    /** Joins shapes into one mesh of plain triangles and adds it to the room. */
    _merge(parts, material) {
        if (!parts.length) return null;
        let vertices = 0;
        let corners = 0;
        for (const p of parts) {
            vertices += p.attributes.position.count;
            corners += p.index.count;
        }
        const position = new Float32Array(vertices * 3);
        const index = new Uint32Array(corners);
        let v = 0;
        let c = 0;
        for (const p of parts) {
            position.set(p.attributes.position.array, v * 3);
            for (const i of p.index.array) index[c++] = i + v;
            v += p.attributes.position.count;
            p.dispose();
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        const mesh = new THREE.Mesh(geo, material);
        this.scene.add(mesh);
        this._dirty = true;
        return mesh;
    }

    _drop(name) {
        const mesh = this[name];
        if (!mesh) return;
        this.scene.remove(mesh);
        if (mesh.isInstancedMesh) mesh.dispose();
        else mesh.geometry.dispose();
        this[name] = null;
        this._dirty = true;
    }

    _clear() {
        for (const name of ['blocks', 'letters', 'rings', 'arcs', 'pickedArcs']) this._drop(name);
        this.flight = null;
        this.selected = null;
        this.hovered = null;
        this.frame.visible = false;
        this.nodes = [];
    }

    _emitStats() {
        const counts = { instruction: 0, label: 0, section: 0, data: 0, directive: 0, unresolved: 0 };
        for (const n of this.nodes) {
            counts[n.kind]++;
            if (n.unresolved) counts.unresolved++;
        }
        this.onStats(counts);
    }

    // ===== Shooting =====

    shoot() {
        if (this.isDead) return;
        const now = performance.now();
        if (now - this.lastShotAt < SHOT_COOLDOWN_MS) return;
        if (this.ammo <= 0) {
            this.onNotice('Out of ammo. Press R or Reload.', 1500);
            return;
        }
        this.lastShotAt = now;
        this.ammo--;
        this.onAmmo(this.ammo, MAX_AMMO);

        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        const origin = this.camera.position.clone().addScaledVector(dir, 0.6);
        this._spawnProjectile(origin, dir, true);
        this._addEffect(this.geo.flash, 0xffd68a, origin, null, 6);

        this._send({
            type: 'shot',
            origin: { x: origin.x, y: origin.y, z: origin.z },
            direction: { x: dir.x, y: dir.y, z: dir.z }
        });
    }

    reload() {
        if (this.isDead || this.ammo >= MAX_AMMO) return;
        this.ammo = MAX_AMMO;
        this.onAmmo(this.ammo, MAX_AMMO);
        this.onNotice('Reloaded', 800);
    }

    _spawnProjectile(origin, direction, isMine) {
        const color = isMine ? MY_SHOT : THEIR_SHOT;
        const mesh = new THREE.Mesh(this.geo.bullet, new THREE.MeshBasicMaterial({ color }));
        mesh.position.copy(origin);

        const trail = new THREE.Mesh(this.geo.trail, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35 }));
        trail.rotation.x = Math.PI / 2;
        trail.position.z = 0.4;
        mesh.add(trail);
        mesh.lookAt(origin.clone().add(direction));

        mesh.userData = { dir: direction.clone().normalize(), life: PROJECTILE_LIFE, mine: !!isMine };

        while (this.projectiles.length >= MAX_PROJECTILES) this._killProjectile(0);
        this.scene.add(mesh);
        this.projectiles.push(mesh);
    }

    _killProjectile(i) {
        const p = this.projectiles[i];
        p.material.dispose();
        for (const child of p.children) child.material.dispose();
        this.scene.remove(p);
        this.projectiles.splice(i, 1);
        this._dirty = true;
    }

    // Speeds and lifetimes are in 60 fps frames; "step" keeps them the same on
    // 120 Hz screens and when a frame runs long.
    _updateProjectiles(step) {
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            p.position.addScaledVector(p.userData.dir, PROJECTILE_SPEED * step);
            p.userData.life -= step;

            let consumed = false;
            if (p.userData.mine) {
                // The server decides about damage; this only reports the hit.
                for (const [id, entry] of this.remote) {
                    if (p.position.distanceTo(entry.group.position) >= HIT_RADIUS) continue;
                    this._hitBurst(entry.group.position, MY_SHOT);
                    this._send({ type: 'hit', target: id });
                    consumed = true;
                    break;
                }
            } else if (!this.isDead && p.position.distanceTo(this.camera.position) < HIT_RADIUS) {
                // Only for show: the damage comes with the server's 'hit' message.
                this._hitBurst(this.camera.position, THEIR_SHOT);
                consumed = true;
            }

            if (consumed || p.userData.life <= 0) this._killProjectile(i);
        }
    }

    _hitBurst(position, color) {
        const spread = () => Math.random() - 0.5;
        for (let i = 0; i < 10; i++) {
            const drift = new THREE.Vector3(spread(), spread(), spread()).normalize().multiplyScalar(0.15 + Math.random() * 0.2);
            this._addEffect(this.geo.spark, color, position, drift, 25);
        }
    }

    /** A small shape that fades out over a number of frames. */
    _addEffect(geometry, color, position, drift, frames) {
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true }));
        mesh.position.copy(position);
        this.scene.add(mesh);
        this.effects.push({ mesh, drift, life: frames, frames });
    }

    _updateEffects(step) {
        this.effects = this.effects.filter((fx) => {
            fx.life -= step;
            if (fx.drift) fx.mesh.position.addScaledVector(fx.drift, step);
            fx.mesh.material.opacity = Math.max(0, fx.life / fx.frames);
            if (fx.life > 0) return true;
            fx.mesh.material.dispose();
            this.scene.remove(fx.mesh);
            this._dirty = true;
            return false;
        });
    }

    takeDamage(amount) {
        if (this.isDead) return;
        this.health = Math.max(0, this.health - amount);
        this.onHealth(this.health, MAX_HEALTH);
        this._damageFlash();
        if (this.health <= 0) this._die();
    }

    _damageFlash() {
        const el = document.getElementById('damageOverlay');
        if (!el) return;
        el.classList.remove('now');
        void el.offsetWidth;            // restarts the animation
        el.classList.add('now');
    }

    _die() {
        this.isDead = true;
        this.flight = null;
        this.onNotice(`You are out. Back in ${RESPAWN_MS / 1000} seconds.`, RESPAWN_MS);
        if (this.pointerLocked) document.exitPointerLock();
        clearTimeout(this.respawnTimer);
        this.respawnTimer = setTimeout(() => this._respawn(), RESPAWN_MS);
    }

    _respawn() {
        this.isDead = false;
        this.health = MAX_HEALTH;
        this.ammo = START_AMMO;
        this.onHealth(this.health, MAX_HEALTH);
        this.onAmmo(this.ammo, MAX_AMMO);

        this._goHome();
        this.camera.position.x += (Math.random() - 0.5) * 6;
        this.camera.position.z += (Math.random() - 0.5) * 6;
        this.camera.lookAt(this.homeLook);
        this._sendPosition();
        this.onNotice('You are back in', 1000);
    }

    // ===== Multiplayer =====

    _setStatus(status) {
        this.status = status;
        this.onStatus(status);
    }

    _initMultiplayer() {
        // The player list always has you in it, with or without a server.
        this.self = {
            id: 'local',
            name: 'guest',
            color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
            position: { x: 0, y: 0, z: 0 }
        };
        this._reconnectAttempts = 0;
        this._connectSocket(this._multiplayerUrl());
    }

    _multiplayerUrl() {
        // The deployed Cloudflare Durable Object worker, for any host that isn't
        // local. The local dev server has /ws on its own origin instead.
        const REMOTE = 'wss://j4den-multiplayer.jadenb9944.workers.dev/ws';

        const host = location.hostname;
        if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
            // ?mp=wss://... tries another room server. Only on a local copy:
            // on the live site a link could otherwise send visitors anywhere.
            const override = new URLSearchParams(location.search).get('mp');
            if (override) return override;
            const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
            return `${proto}//${location.host}/ws`;
        }
        return REMOTE;
    }

    _connectSocket(url) {
        let ws;
        try {
            ws = new WebSocket(url);
        } catch (_) {
            this._setStatus('single-player');
            this.onRoster(this._rosterSnapshot());
            return;
        }
        this.socket = ws;

        ws.addEventListener('open', () => {
            this.multiplayerOnline = true;
            this.everOnline = true;
            this._reconnectAttempts = 0;
            this._setStatus('online');
        });

        // An error is always followed by close, which does the rest.
        ws.addEventListener('error', () => { this.multiplayerOnline = false; });

        ws.addEventListener('close', () => {
            this.multiplayerOnline = false;
            // Other players would otherwise freeze in place as ghosts.
            for (const id of [...this.remote.keys()]) this._removeRemote(id);

            // Never having reached the server (room full, no connection) is just playing alone.
            const retrying = this._reconnectAttempts < 3;
            this._setStatus(!this.everOnline ? 'single-player' : retrying ? 'reconnecting' : 'disconnected');
            this.onRoster(this._rosterSnapshot());

            if (retrying) {
                this._reconnectAttempts++;
                this._retry = setTimeout(() => this._connectSocket(url), 1500 * this._reconnectAttempts);
            }
        });

        // A phone cuts the line while the page is in the background: back in front, start over.
        if (!this._watching) {
            this._watching = true;
            document.addEventListener('visibilitychange', () => {
                if (document.hidden || !this.everOnline || this.socket.readyState !== WebSocket.CLOSED) return;
                clearTimeout(this._retry);
                this._reconnectAttempts = 0;
                this._setStatus('reconnecting');
                this._connectSocket(url);
            });
        }

        ws.addEventListener('message', (event) => {
            let msg;
            try { msg = JSON.parse(event.data); } catch (_) { return; }
            try { this._handleServerMessage(msg); }
            catch (err) { console.error('server message failed', err); }
        });
    }

    _handleServerMessage(msg) {
        if (!msg || typeof msg.type !== 'string') return;
        switch (msg.type) {
            case 'self': {
                // The camera stays where the page framed it: the server gets our
                // position instead of the other way round.
                this.self = msg.user;
                this._sendPosition();
                this.onRoster(this._rosterSnapshot());
                break;
            }
            case 'roster': {
                if (!Array.isArray(msg.users)) return;
                for (const u of msg.users) this._addRemote(u);
                this.onRoster(this._rosterSnapshot());
                break;
            }
            case 'joined': {
                if (!msg.user) return;
                this._addRemote(msg.user);
                this.onRoster(this._rosterSnapshot());
                this.onNotice(`${msg.user.name} joined`, 2000);
                break;
            }
            case 'left': {
                this._removeRemote(msg.id);
                this.onRoster(this._rosterSnapshot());
                break;
            }
            case 'updated': {
                if (this.self && msg.id === this.self.id) {
                    this.self.name = msg.name;
                    this.self.color = msg.color;
                }
                const entry = this.remote.get(msg.id);
                if (entry) {
                    entry.data.name = msg.name;
                    entry.data.color = msg.color;
                    this._relabelAvatar(entry);
                }
                this.onRoster(this._rosterSnapshot());
                break;
            }
            case 'moved': {
                const entry = this.remote.get(msg.id);
                if (!entry || !msg.position) return;
                entry.data.position = msg.position;
                entry.target.set(msg.position.x, msg.position.y, msg.position.z);
                break;
            }
            case 'shot': {
                if (!msg.origin || !msg.direction) return;
                this._spawnProjectile(
                    new THREE.Vector3(msg.origin.x, msg.origin.y, msg.origin.z),
                    new THREE.Vector3(msg.direction.x, msg.direction.y, msg.direction.z),
                    false
                );
                break;
            }
            case 'hit': {
                if (this.self && msg.target === this.self.id) {
                    this.onNotice(`${msg.shooterName} hit you`, 1500);
                    this.takeDamage(DAMAGE_PER_HIT);
                } else {
                    this.onNotice(`${msg.shooterName} hit ${msg.targetName}`, 1500);
                }
                break;
            }
            case 'code': {
                if (typeof msg.source !== 'string') return;
                if (this.self && msg.by === this.self.id) return;
                this.onShared({ source: msg.source, filename: msg.filename, by: msg.byName });
                break;
            }
        }
    }

    _send(msg) {
        if (!this.multiplayerOnline || !this.socket || this.socket.readyState !== 1) return;
        try { this.socket.send(JSON.stringify(msg)); } catch (_) { /* closing; the close event follows */ }
    }

    _sendPosition() {
        if (!this.self) return;
        const { x, y, z } = this.camera.position;
        this.self.position = { x, y, z };
        this._send({ type: 'move', position: this.self.position });
    }

    // A pawn: r128 has no capsule shape, so it is a cylinder with two caps.
    _addRemote(user) {
        if (this.self && user.id === this.self.id) return;
        if (this.remote.has(user.id)) this._removeRemote(user.id);

        const material = new THREE.MeshLambertMaterial({ color: AssemblyViewer.safeColor(user.color) });
        const group = new THREE.Group();
        const add = (geometry, y, z = 0) => {
            const part = new THREE.Mesh(geometry, material);
            part.position.set(0, y, z);
            group.add(part);
        };
        add(new THREE.CylinderGeometry(0.3, 0.5, 1.5, 16), -0.1);
        add(new THREE.SphereGeometry(0.42, 16, 12), 0.95);
        add(new THREE.CylinderGeometry(0.62, 0.68, 0.24, 16), -0.95);
        add(new THREE.BoxGeometry(0.14, 0.14, 0.8), 0.3, 0.6);      // points the way they walk

        const p = user.position || { x: 0, y: 4, z: 0 };
        group.position.set(p.x, p.y, p.z);
        this.scene.add(group);

        const entry = { data: user, group, material, label: null, target: group.position.clone() };
        this._relabelAvatar(entry);
        this.remote.set(user.id, entry);
        this._dirty = true;
    }

    _relabelAvatar(entry) {
        if (entry.label) {
            entry.label.material.map.dispose();
            entry.label.material.dispose();
            entry.group.remove(entry.label);
        }
        const color = AssemblyViewer.safeColor(entry.data.color);
        entry.material.color.set(color);

        const font = '600 46px "JetBrains Mono", Consolas, monospace';
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const text = entry.data.name || 'guest';
        ctx.font = font;
        canvas.width = Math.ceil(ctx.measureText(text).width) + 40;
        canvas.height = 76;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = font;                // resizing a canvas resets it
        ctx.fillStyle = '#0a0a0a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 3);

        const map = new THREE.CanvasTexture(canvas);
        map.minFilter = THREE.LinearFilter;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map }));
        sprite.scale.set(canvas.width / 100, canvas.height / 100, 1);
        sprite.position.set(0, 2, 0);
        entry.group.add(sprite);
        entry.label = sprite;
        this._dirty = true;
    }

    _removeRemote(id) {
        const entry = this.remote.get(id);
        if (!entry) return;
        entry.label.material.map.dispose();
        entry.group.traverse((obj) => {
            if (obj.isMesh) obj.geometry.dispose();     // sprites share theirs
            if (obj.material) obj.material.dispose();
        });
        this.scene.remove(entry.group);
        this.remote.delete(id);
        this._dirty = true;
    }

    // Positions arrive about 16 times a second; glide between them.
    _updateRemotes(dt) {
        const k = 1 - Math.exp(-14 * dt);
        for (const [, { group, target }] of this.remote) {
            const dx = target.x - group.position.x;
            const dz = target.z - group.position.z;
            if (group.position.distanceToSquared(target) < 1e-5) continue;
            if (Math.hypot(dx, dz) > 0.2) group.rotation.y = Math.atan2(dx, dz);
            group.position.lerp(target, k);
            this._dirty = true;
        }
    }

    _rosterSnapshot() {
        const list = [];
        if (this.self) list.push({ ...this.self, self: true });
        for (const [, entry] of this.remote) list.push({ ...entry.data, self: false });
        return list;
    }

    setName(newName) {
        const clean = (newName || '').trim().slice(0, 24);
        if (!clean) return;
        if (this.multiplayerOnline) {
            // The server answers with 'updated', to everyone.
            this._send({ type: 'rename', name: clean });
            return;
        }
        this.self.name = clean;
        this.onRoster(this._rosterSnapshot());
    }

    shareCode(source, filename) {
        this._send({ type: 'code', source, filename: filename || 'shared.asm' });
    }

    // ===== Loop =====

    _pixelRatio() {
        return Math.min(window.devicePixelRatio || 1, this.dprCap);
    }

    // Dragging the window to a monitor with a different pixel density
    // doesn't change the element size, so ResizeObserver never fires.
    _watchDpr() {
        if (!window.matchMedia) return;
        const arm = () => {
            const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
            mq.addEventListener('change', () => {
                this._resize();
                arm();
            }, { once: true });
        };
        arm();
    }

    _resize() {
        const w = this.host.clientWidth;
        const h = this.host.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setPixelRatio(this._pixelRatio());
        this.renderer.setSize(w, h);
        this._render();                 // resizing blanks the canvas
    }

    _render() {
        this._dirty = false;
        this._seenPos.copy(this.camera.position);
        this._seenTurn.copy(this.camera.quaternion);
        this.renderer.render(this.scene, this.camera);
    }

    _loop() {
        requestAnimationFrame(() => this._loop());
        const dt = Math.min(this.clock.getDelta(), 0.1);
        const step = dt * 60;

        // Three seconds of mostly slow frames and it draws fewer pixels from then on.
        // Only ever steps down: flipping back and forth would look worse.
        if (dt > 1 / 30) this.slowFrames++;
        else if (this.slowFrames > 0) this.slowFrames--;
        if (this.slowFrames > 90 && this._pixelRatio() > 1) {
            this.dprCap = Math.max(1, this._pixelRatio() - 0.5);
            this.slowFrames = 0;
            this._resize();
        }

        this._flyStep(dt);
        this._flightStep(dt);
        this._updateRemotes(dt);
        if (this.projectiles.length) this._updateProjectiles(step);
        if (this.effects.length) this._updateEffects(step);

        const moved = !this._seenPos.equals(this.camera.position) || !this._seenTurn.equals(this.camera.quaternion);
        if (this._dirty || moved || this.projectiles.length || this.effects.length) this._render();
    }
}

AssemblyViewer.colorFor = (key) => (COLORS[key] || COLORS.other)[pageTheme()];
AssemblyViewer.colorOf = (node) => (node.kind === 'section' ? 'var(--bright)' : AssemblyViewer.colorFor(colorKey(node)));
// Colors and names come from other people's browsers.
AssemblyViewer.safeColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : AVATAR_COLORS[0]);

window.AssemblyViewer = AssemblyViewer;
