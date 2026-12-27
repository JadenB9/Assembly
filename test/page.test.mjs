import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/engine.js', import.meta.url), 'utf8');

/** The room server the page would connect to when opened at this address. */
function roomServer(address) {
  const start = source.indexOf('    _multiplayerUrl() {');
  const end = source.indexOf('    _connectSocket(', start);
  assert.ok(start > 0 && end > start, 'the function is still there');
  const method = 'function ' + source.slice(start, end).trim();
  return vm.runInNewContext(`${method}; _multiplayerUrl()`, { location: new URL(address), URLSearchParams });
}

test('a link cannot point the live page at another room server', () => {
  const own = roomServer('https://j4den.com/assembly/');
  assert.match(own, /^wss:\/\/j4den-multiplayer\./);
  assert.equal(roomServer('https://j4den.com/assembly/?mp=wss://example.com/ws'), own);
  assert.equal(roomServer('https://localhost.example.com/assembly/?mp=wss://example.com/ws'), own);
});

test('a local copy can still try another room server', () => {
  assert.equal(roomServer('http://localhost:8080/?mp=ws://127.0.0.1:9/ws'), 'ws://127.0.0.1:9/ws');
  assert.equal(roomServer('http://localhost:8080/'), 'ws://localhost:8080/ws');
});

/** The page's own scripts, run the way the page runs them. */
const page = { window: {} };
vm.createContext(page);
for (const file of ['parser', 'opcodes', 'samples']) {
  vm.runInContext(readFileSync(new URL(`../public/${file}.js`, import.meta.url), 'utf8'), page);
}
const { AssemblyParser, describeLine, ASM_SAMPLES } = page.window;
const parse = (text) => new AssemblyParser().parse(text).nodes;

test('every instruction in the samples has an explanation, and every jump finds its label', () => {
  for (const { name, source: text } of ASM_SAMPLES) {
    const nodes = parse(text);
    assert.ok(nodes.length > 10, name);
    for (const node of nodes) {
      assert.ok(describeLine(node).about, `${name}: ${node.raw}`);
      assert.ok(!node.unresolved, `${name}: ${node.raw}`);
    }
  }
});

test('a line that cannot be read does not shift the jump targets after it', () => {
  const nodes = parse('start: 12 34\n nop\nend:\n jmp end\n');
  const jump = nodes.at(-1);
  assert.equal(nodes[jump.targetIndex].name, 'end');
  nodes.forEach((node, i) => assert.equal(node.index, i));
});

test('explanations follow the instruction as written', () => {
  const line = (text) => describeLine(parse(text)[0]);
  assert.match(line('jne .again').about, /^Jumps if not equal/);
  assert.equal(line('jne .again').reads, 'Z');
  assert.equal(line('cmpq $0, %rax').sets, 'OSZAPC');
  assert.equal(line('inc ecx').sets, 'OSZAP');
  assert.equal(line('movzbl (%rax), %eax').about, line('movzx eax, byte [rax]').about);
  assert.match(line('rep movsb').about, /rep prefix/);
  assert.equal(line('movsd xmm0, [x]').about, '', 'the SSE instruction is not the string one');
  assert.equal(line('frobnicate eax').about, '');
});
