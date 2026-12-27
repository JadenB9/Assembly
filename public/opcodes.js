// What each line does, for the entry that opens when you pick one.
// The sentences avoid "first operand" and "second operand", because Intel and AT&T
// syntax put them the other way round.
//
// sets / reads: O overflow, S sign, Z zero, A auxiliary carry, P parity, C carry.
// A flag the processor manuals leave undefined after an instruction is not listed as set.

const ALL = 'OSZAPC';

const ABOUT = {
    mov: ['Copies a value from one place to another.'],
    movabs: ['Copies a full 64-bit value.'],
    movzx: ['Copies a small value into a bigger register and fills the rest with zeros.'],
    movsx: ['Copies a small signed value into a bigger register. The rest is filled with copies of its sign bit, so it keeps its value.'],
    lea: ['Works out an address and keeps the address itself. Memory is not read.'],
    xchg: ['Swaps two values.'],
    push: ['Puts a value on top of the stack.'],
    pop: ['Takes the top value off the stack.'],
    pusha: ['Pushes all the general registers at once.'],
    popa: ['Takes back the registers that pusha saved.'],
    pushf: ['Pushes the flags register.'],
    popf: ['Loads the flags register from the stack.', ALL],
    enter: ['Sets up a stack frame for a function.'],
    leave: ['Takes down the stack frame: the stack pointer goes back to the base pointer, and the old base pointer is popped.'],
    cbw: ['Sign-extends AL into AX.'],
    cwde: ['Sign-extends AX into EAX.'],
    cdqe: ['Sign-extends EAX into RAX.'],
    cwd: ['Sign-extends AX into DX and AX together, ready for a division.'],
    cdq: ['Sign-extends EAX into EDX and EAX together, ready for a division.'],
    cqo: ['Sign-extends RAX into RDX and RAX together, ready for a division.'],

    add: ['Adds one value to another.', ALL],
    sub: ['Subtracts one value from another.', ALL],
    adc: ['Adds two values plus the carry flag, to continue an addition that is wider than a register.', ALL, 'C'],
    sbb: ['Subtracts a value and the carry flag, to continue a subtraction that is wider than a register.', ALL, 'C'],
    mul: ['Multiplies the A register by a value, unsigned. The result is twice as wide.', 'OC'],
    imul: ['Multiplies signed numbers.', 'OC'],
    div: ['Divides, unsigned. The quotient goes in the A register and the remainder in D, or in AH when dividing by a byte.'],
    idiv: ['Divides, signed. The quotient goes in the A register and the remainder in D, or in AH when dividing by a byte.'],
    inc: ['Adds 1. Unlike add, it leaves the carry flag alone.', 'OSZAP'],
    dec: ['Subtracts 1. Unlike sub, it leaves the carry flag alone.', 'OSZAP'],
    neg: ['Changes the sign of a value.', ALL],

    and: ['Keeps only the bits that are 1 in both values.', 'OSZPC'],
    or: ['Keeps the bits that are 1 in either value.', 'OSZPC'],
    xor: ['Keeps the bits that differ between two values. A register xored with itself becomes 0.', 'OSZPC'],
    not: ['Flips every bit.'],
    shl: ['Shifts the bits left. Every place doubles the value.', 'OSZPC'],
    shr: ['Shifts the bits right and fills with zeros. Every place halves an unsigned value.', 'OSZPC'],
    sar: ['Shifts the bits right and keeps the sign bit, so a negative value stays negative.', 'OSZPC'],
    rol: ['Rotates the bits left. The ones that fall off come back on the right.', 'OC'],
    ror: ['Rotates the bits right. The ones that fall off come back on the left.', 'OC'],

    cmp: ['Subtracts one value from the other, keeps only the flags and drops the result. A conditional jump usually follows.', ALL],
    test: ['Ands two values, keeps only the flags and drops the result. A register tested with itself shows whether it is 0.', 'OSZPC'],

    jmp: ['Goes to another address, always.'],
    call: ['Calls a function: pushes the address to come back to, then jumps.'],
    ret: ['Goes back to the caller, at the address on top of the stack.'],
    loop: ['Takes 1 off the C register and jumps if it is not 0 yet.'],
    loope: ['Takes 1 off the C register and jumps if it is not 0 yet and the zero flag is set.', '', 'Z'],
    loopne: ['Takes 1 off the C register and jumps if it is not 0 yet and the zero flag is clear.', '', 'Z'],
    jcxz: ['Jumps if CX is 0.'],
    jecxz: ['Jumps if ECX is 0.'],
    jrcxz: ['Jumps if RCX is 0.'],

    int: ['Raises a software interrupt. On 32-bit Linux, int 0x80 is a system call and EAX holds its number.'],
    syscall: ['Asks the operating system for something, in 64-bit code. On Linux, RAX holds the number of the call.'],
    sysenter: ['Enters the operating system, in 32-bit code.'],
    sysexit: ['Returns from the operating system after sysenter.'],
    hlt: ['Stops the processor until the next interrupt.'],
    cli: ['Holds interrupts back.'],
    sti: ['Lets interrupts through again.'],
    cld: ['Clears the direction flag, so string instructions move forward.'],
    std: ['Sets the direction flag, so string instructions move backward.'],
    clc: ['Clears the carry flag.', 'C'],
    stc: ['Sets the carry flag.', 'C'],
    nop: ['Does nothing.'],
    iret: ['Returns from an interrupt and restores the flags.', ALL],

    movs: ['Copies one item from the address in SI to the address in DI, then moves both along.'],
    stos: ['Stores the A register at the address in DI, then moves DI along.'],
    lods: ['Loads the A register from the address in SI, then moves SI along.'],
    cmps: ['Compares the item at SI with the item at DI, then moves both along.', ALL],
    scas: ['Compares the A register with the item at DI, then moves DI along.', ALL]
};

const SAME_AS = {
    movsxd: 'movsx', pushad: 'pusha', popad: 'popa', sal: 'shl', retn: 'ret', loopz: 'loope', loopnz: 'loopne',
    cltq: 'cdqe', cltd: 'cdq', cqto: 'cqo'
};

// The end of jne, cmovne and setne: when it is true, and the flags it looks at.
const CONDITIONS = {
    e: ['equal', 'Z'], z: ['zero', 'Z'], ne: ['not equal', 'Z'], nz: ['not zero', 'Z'],
    l: ['less, comparing signed numbers', 'OS'], ge: ['greater or equal, comparing signed numbers', 'OS'],
    le: ['less or equal, comparing signed numbers', 'OSZ'], g: ['greater, comparing signed numbers', 'OSZ'],
    b: ['below, comparing unsigned numbers', 'C'], ae: ['above or equal, comparing unsigned numbers', 'C'],
    be: ['below or equal, comparing unsigned numbers', 'ZC'], a: ['above, comparing unsigned numbers', 'ZC'],
    c: ['the carry flag is set', 'C'], nc: ['the carry flag is clear', 'C'],
    s: ['negative', 'S'], ns: ['not negative', 'S'],
    o: ['the last result overflowed', 'O'], no: ['the last result did not overflow', 'O'],
    p: ['the parity flag is set', 'P'], np: ['the parity flag is clear', 'P']
};
Object.assign(CONDITIONS, {
    nge: CONDITIONS.l, nl: CONDITIONS.ge, ng: CONDITIONS.le, nle: CONDITIONS.g, nae: CONDITIONS.b, nb: CONDITIONS.ae,
    na: CONDITIONS.be, nbe: CONDITIONS.a, pe: CONDITIONS.p, po: CONDITIONS.np
});

const PREFIXES = {
    rep: 'The rep prefix repeats it as many times as the C register says.',
    repe: 'The prefix repeats it while the items are equal, at most as many times as the C register says.',
    repne: 'The prefix repeats it until two items are equal, at most as many times as the C register says.',
    lock: 'The lock prefix keeps other processors away from that memory until it is done.'
};
PREFIXES.repz = PREFIXES.repe;
PREFIXES.repnz = PREFIXES.repne;

function entry([about, sets = '', reads = '']) {
    return { about, sets, reads };
}

function find(opcode) {
    const known = ABOUT[SAME_AS[opcode] || opcode];
    if (known) return entry(known);

    const [, stem, cc] = opcode.match(/^(cmov|set|j)([a-z]+)$/) || [];
    const when = CONDITIONS[cc];
    if (when) {
        const what = { j: 'Jumps if', cmov: 'Copies a value, but only if', set: 'Stores 1 in a byte if' }[stem];
        const tail = stem === 'set' ? ', and 0 if not.' : '.';
        return entry([`${what} ${when[0]}${tail}`, '', when[1]]);
    }
    if (/^(movs|stos|lods|cmps|scas)[bwdlq]$/.test(opcode)) return entry(ABOUT[opcode.slice(0, 4)]);
    if (/^movz[bw][wlq]$/.test(opcode)) return entry(ABOUT.movzx);
    if (/^movs[bwl][wlq]$/.test(opcode)) return entry(ABOUT.movsx);
    return null;
}

/** { about, sets, reads } for an instruction as written, prefix and all, or null for one not listed. */
function describeInstruction(opcode, raw) {
    if (/xmm/i.test(raw)) return null;      // movsd and cmpsd are also SSE instructions
    let found = find(opcode);
    // GAS writes the operand size onto the name: movl, pushq, cmpb, cmovel
    if (!found && /[bwlq]$/.test(opcode)) found = find(opcode.slice(0, -1));
    if (!found) return null;
    const [, prefix] = String(raw || '').toLowerCase().match(/^(rep\w*|lock)\s/) || [];
    return PREFIXES[prefix] ? { ...found, about: `${found.about} ${PREFIXES[prefix]}` } : found;
}

const SECTIONS = {
    text: 'The instructions of the program go here.',
    data: 'Values the program starts with go here. It can change them.',
    rodata: 'Values that can only be read go here.',
    bss: 'Space that starts out as zeros goes here. It takes no room in the program file.'
};

const DATA = {
    db: 'Stores bytes.', dw: 'Stores 2-byte values.', dd: 'Stores 4-byte values.', dq: 'Stores 8-byte values.', dt: 'Stores 10-byte values.',
    resb: 'Sets aside bytes.', resw: 'Sets aside 2-byte places.', resd: 'Sets aside 4-byte places.', resq: 'Sets aside 8-byte places.',
    equ: 'Names a constant. The assembler fills it in, and it takes no memory.',
    '.ascii': 'Stores text.', '.asciz': 'Stores text with a zero byte after it.', '.string': 'Stores text with a zero byte after it.',
    '.byte': 'Stores bytes.', '.short': 'Stores 2-byte values.', '.word': 'Stores 2-byte values.',
    '.long': 'Stores 4-byte values.', '.int': 'Stores 4-byte values.', '.quad': 'Stores 8-byte values.',
    '.zero': 'Stores zeros.', '.space': 'Sets aside space.', '.fill': 'Repeats a value.'
};

/** What to say about any parsed line. */
function describeLine(node) {
    const plain = (about) => ({ about, sets: '', reads: '' });
    switch (node.kind) {
        case 'section': return plain(SECTIONS[node.name] || 'Starts a part of the program.');
        case 'label': return plain('A name for this address, for jumps, calls and data to use.');
        case 'data': return plain(DATA[node.directive] || '');
        case 'directive': return plain('A note to the assembler. The processor never sees it.');
        default: return describeInstruction(node.opcode, node.raw) || plain('');
    }
}

if (typeof window !== 'undefined') window.describeLine = describeLine;
if (typeof module !== 'undefined') module.exports = { describeLine, describeInstruction };
