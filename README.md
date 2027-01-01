# Assembly FPS

Drop an `.asm` file into the browser and walk around your code in 3D.
Instructions become a tower of blocks you can fly through — and shoot,
because at some point this turned back into a game. If someone else is
on the page at the same time, it's multiplayer: you can see each other
flying around and trade shots.

Live at [j4den.com/assembly](https://j4den.com/assembly).

![The hello world sample, light theme](docs/screenshot.jpg)

## Running it locally

```bash
npm install
npm run dev         # http://localhost:3001
```

`npm test` runs the tests. The scene boots with the hello-world
sample so it isn't empty; the picker in the sidebar has a few more (loops
with local labels, 64-bit string ops, `gcc -S` output, a bubble sort), or
drop one of your own `.asm` files onto the page. The local server also
runs the multiplayer relay on `/ws`, so two browser tabs on localhost
can see each other.

## Controls

- **Click** the page to lock the mouse and look around (or **drag** to look
  if your browser blocks mouse lock)
- **WASD** — move, **arrow keys** — look, **Space / Shift** — up / down,
  **Ctrl or E** — run
- **Click a block or a line number** — select it, open the detail panel,
  and glide the camera over to it
- **N / P** — next / previous block in program order (the detail panel has
  the same buttons, plus **Fly to it**)
- **Click empty space or F** — shoot, **R** — reload
- **Esc** — release the mouse, **H** — show / hide the controls panel
- **Ctrl+Enter** (⌘+Enter on a Mac) in the editor — assemble
- On a phone: drag to look, tap a block to inspect, and use the on-screen
  pad to walk, fly and shoot

Files you open or drop are read in the browser with `FileReader` and never
uploaded. NASM-style `.asm` and GAS-style `.s` (e.g. `gcc -S` output) both
work; files over 3000 lines are cut off so the view stays smooth.

## Editor

The editor has a line-number gutter that stays in step with the 3D view:
selecting a block highlights its line, and clicking a line number selects
its block. A jump to a label that isn't in the file (usually a typo) turns
that line number red and is counted in the line under the editor —
`extern` names and GAS `foo@PLT` calls are left alone.

**Copy link** puts the source in the page address (deflated, then
base64) and copies it, so a program can be shared with a URL and nothing
ever touches a server. **Download** saves whatever is in the editor as a
file. **Share with room** pushes the code to everyone in the multiplayer room.
Somebody who has typed in their own listing keeps it and gets a button to open
yours. Opening a sample, a file or a link over typed changes asks first.

## Light and dark

The theme button in the title bar switches the theme. It uses the
same `localStorage.theme` key as the rest of j4den.com, so the choice
carries across the site, and with nothing saved it is dark.
Block colors stay the same in both themes so the legend keeps its
meaning; the backdrop, fog and grid change in place.

## How the layout works

Every line is a step of one spiral staircase, in program order, and a
ring around it marks where each section (`.text`, `.data`, …) starts.
Jumps are drawn as arcs from the `jmp` to the label it targets, so you
can see control flow at a glance. Color roughly means instruction
category: data movement (`mov`, `push`, …), arithmetic, compares,
jumps/calls, and system instructions (`int`, `syscall`) each get their
own color, and section markers are their own thing. GAS mnemonics with a
size suffix (`movl`, `pushq`) are colored by their base opcode.

## Multiplayer

The client speaks a small JSON wire format over WebSocket: position
updates, shots, and hits. Locally that's handled by the relay in
`server.js`; on the live site the same protocol is served by a
Cloudflare Durable Object worker, so the client connects to whichever
one matches the host it's on. The server is authoritative for damage —
remote projectiles are visual-only on your end, which keeps hits from
being double-counted. The relay rate-limits each session so one client
can't flood the room with shots or code pushes, and the client caps live
projectiles for the same reason.

## Files

```
server.js            Static file server + WebSocket relay (plain node:http + ws)
sample.asm           Example input
test/                Tests (node --test)
docs/screenshot.jpg  The picture above
public/
  index.html         The page
  style.css          Its look: a listing on striped printer paper
  boot.js            Sets the theme before the first paint
  app.js             Editor, gutter, details, files, share link
  engine.js          Three.js scene, controls, combat, multiplayer client
  parser.js          .asm → instruction list (labels, sections, jump targets)
  opcodes.js         What each instruction does and which category it is in
  samples.js         The built-in sample programs
  fonts/             J4 Sans (IBM Plex Sans, cut down and renamed), Space Grotesk and JetBrains Mono, with their license
  vendor/three.min.js
scripts/copy-to-site.mjs   Copies public/ into the j4den.com site repo
```

## Putting it on j4den.com

```bash
node scripts/copy-to-site.mjs ../j4den/frontend/public/assembly
```

The site has the typefaces once, in `/fonts/`, so the copy leaves `fonts/` out and
points there. Nothing else differs: whatever is changed in the site's copy has to be
changed here too, or the next copy takes it back. Raise the `?v=` number of each
changed file in `index.html`. The live room is a worker in the site repo
(`workers/multiplayer`).
