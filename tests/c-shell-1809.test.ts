// @vitest-environment jsdom
// Small faults in the app shell, projections, template pictures and structure files (coordinators #1809).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { answer } from '../src/cli/mcp';
import * as grid from '../src/page-grid';
import { substituted } from '../src/chem/rgroup';
import { toMolfile } from '../src/chem/molfile';
import { reversedLabel } from '../src/design/newman';
import { Keymap, chordOf, type KeyPress } from '../src/editor/keymap';
import { templateIcon } from '../src/ui/template-icons';
import { SiMode } from '../src/ui/si-mode';
import { addMolfile } from '../src/io/chem-formats';
import { cssEscape, cmdSel } from '../src/ui/escape';
import { buttonsFor } from '../src/ui/command-button';
import type { Template } from '../src/chem/templates';

/** A part of a source file run as it is written, with stand-ins for what it uses. */
function run(file: string, first: string, last: string, deps: Record<string, unknown>, self: unknown = undefined): void {
  const src = readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
  const i = src.indexOf(first), j = src.indexOf(last, i + first.length);
  expect(i >= 0 && j > i, first).toBe(true);
  const js = ts.transpileModule(src.slice(i, j), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function(...Object.keys(deps), js).call(self, ...Object.values(deps));
}
afterEach(() => { document.body.replaceChildren(); });

describe('the MCP server and the command line', () => {
  it('say a note about a SMILES as a note, not as the name reader\'s', async () => {
    const reply = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_structures', arguments: { structures: ['CCO |Sg:n:1:2:ht|'], output: join(process.env.TMPDIR ?? '/tmp', `cw-1809-${process.pid}.smi`), overwrite: true, preview: false } } } as never);
    const said = JSON.stringify(reply);
    expect(said).toContain('Note: ');
    expect(said).not.toContain('Name reader');
  }, 60_000);
});

describe('printing without blank pages', () => {
  const page = { w: 100, h: 100 } as never;
  it('counts a shape over more than 10,000 pages as on every page it covers', () => {
    // 150 pages across and 100 down, 15,000 pages, and something small on a page of its own
    const used = grid.usedPages(page, [{ x1: 1, y1: 1, x2: 14999, y2: 9999 }, { x1: 20010, y1: 10, x2: 20020, y2: 20 }]);
    expect([used.has('0,0'), used.has('149,99'), used.has('150,0'), used.has('200,0')]).toEqual([true, true, false, true]);
    const got = grid.printedPages({ c0: 0, r0: 0, c1: 200, r1: 99 }, used, true);
    expect(got.list).toHaveLength(10000);
    // (in reading order: the first row's 150 pages, then the small thing's)
    expect(got.list.slice(149, 152)).toEqual([{ c: 149, r: 0 }, { c: 200, r: 0 }, { c: 0, r: 1 }]);
    expect(got.note).toBe('Only the first 10,000 of the drawing\'s 15,001 pages in use are printed');
    // (two such shapes, 7,500 pages of each inside the fixed edges; and one over another counted once)
    const two = grid.usedPages(page, [{ x1: -100000, y1: 0, x2: 7499, y2: 9999 }, { x1: 7501, y1: 0, x2: 200000, y2: 9999 }]);
    expect(grid.printLimitNote({ c0: 0, r0: 0, c1: 149, r1: 99 }, two, true)).toContain('drawing\'s 15,000 pages');
    const over = grid.usedPages(page, [{ x1: 1, y1: 1, x2: 14999, y2: 9999 }, { x1: 1, y1: 1, x2: 14999, y2: 10999 }]);
    expect(grid.printLimitNote({ c0: 0, r0: 0, c1: 200, r1: 200 }, over, true)).toContain('drawing\'s 16,500 pages');
    // (3,000 of them over each other, each one page further down: a damaged or crafted file)
    const many = grid.usedPages(page, Array.from({ length: 3000 }, (_, i) => ({ x1: 1, y1: 100 * i + 1, x2: 14999, y2: 100 * i + 9999 })));
    const first = grid.pagesToPrint({ c0: 0, r0: 0, c1: 200, r1: 4000 }, many, true);
    expect([first.length, first[150], first[9999]]).toEqual([10000, { c: 0, r: 1 }, { c: 99, r: 66 }]);
    // (a small part of the pages fixed by hand: those of it the shape covers)
    expect(grid.pagesToPrint({ c0: 148, r0: 0, c1: 151, r1: 0 }, used, true)).toEqual([{ c: 148, r: 0 }, { c: 149, r: 0 }]);
  });
});

describe('hydrogen and tritium with no bond', () => {
  const alone = (z: number, label: string | null, more: object = {}) => { const d = new Doc(); d.edit('t', () => { d.addAtom(0, 0, z, { label, ...more }); }); return d; };
  const atomLines = (block: string) => block.split('\n').filter((l) => /^ .{29} [A-Z]/.test(l));
  it('an R group that is H and bonded to nothing adds no hydrogen', () => {
    const d = new Doc();
    d.edit('t', () => { const c = d.addAtom(0, 0, 6), o = d.addAtom(14, 0, 8); d.addBond(c.id, o.id); d.addAtom(60, 0, 6, { label: 'R' }); });
    expect(atomLines(substituted(d, d.atoms.keys(), { R: 'H' }).molblock)).toHaveLength(2);
    expect(atomLines(substituted(d, d.atoms.keys(), { R: 'Cl' }).molblock)).toHaveLength(3);
    // (with a charge it is a proton, and stays)
    const salt = new Doc();
    salt.edit('t', () => { salt.addAtom(0, 0, 17, { charge: -1 }); salt.addAtom(60, 0, 6, { label: 'R', charge: 1 }); });
    expect(atomLines(substituted(salt, salt.atoms.keys(), { R: 'H' }).molblock)).toHaveLength(2);
  });
  it('a T on its own has no hydrogen of its own, as a D has none', () => {
    const one = (label: string) => { const d = alone(1, label); return toMolfile(d, d.atoms.keys()).molblock.split('\n').slice(4).join('\n'); };
    expect(one('T')).toBe(one('D').replace('M  ISO  1   1   2', 'M  ISO  1   1   3'));
  });
});

describe('a group on the left of a projection', () => {
  it('is turned round with its double or triple bond and brackets, so the bond meets the right atom', () => {
    for (const [label, left] of [['C≡CH', 'HC≡C'], ['CH=CH2', 'H2C=HC'], ['C≡N', 'N≡C'], ['CH=O', 'O=HC'], ['B(OH)2', '(HO)2B'], ['P(O)(OEt)2', '(EtO)2(O)P'], ['N=C=O', 'O=C=N'], ['C(CH3)3', '(H3C)3C'], ['CH=NH2+', 'H2N+=HC']]) {
      expect(reversedLabel(label), label).toBe(left);
    }
    // (a charge that would come after a count or a bracket, and a bracket missing: as written)
    for (const l of ['(CH2)2NH3+', 'CH=CHCO2−', 'CH=C(CH3)2+', 'CH3)2', 'H)C']) expect(reversedLabel(l), l).toBe(l);
    expect(reversedLabel('B(OH)3−')).toBe('(HO)3B−');
    // (as before)
    expect(['CO2Me', 'CO2−', 'NH2+CH3', 't-Bu', 'R*'].map((l) => reversedLabel(l))).toEqual(['MeO2C', 'O2C−', 'NH2+CH3', 't-Bu', 'R*']);
  });
});

describe('Keyboard Shortcuts', () => {
  it('Reset does not give the key back to a shortcut kept under its old name', () => {
    // a German keyboard's - key, where a US one has /: Ctrl+/ before
    const minus = { key: '-', code: 'Slash', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false } as KeyPress;
    const km = new Keymap({ command: { 'Ctrl+/': 'command save' } });
    km.bind('command', chordOf(minus)!, 'command print', minus);
    km.resetAction('command', 'command print');
    expect(km.lookup('command', 'Ctrl+-', minus)).toBe('command zoom-out');
    expect(km.isDefault('command', 'Ctrl+-')).toBe(true);
    expect(km.actionIsDefault('command', 'command print')).toBe(true);
    // (nor with a shortcut of another key)
    const other = new Keymap({ command: { 'Ctrl+-': 'command print', 'Ctrl+1': 'command save' } });
    other.resetAction('command', 'command print');
    expect(other.overrides()).toEqual({ command: { 'Ctrl+1': 'command save' } });
    // (nothing is written down with no such shortcut)
    const plain = new Keymap({ command: { 'Ctrl+-': 'command print' } });
    plain.resetAction('command', 'command print');
    expect(plain.overrides()).toEqual({});
  });
});

describe('copies of buttons in groups of your own', () => {
  it('Edit, Show and Delete Note are grayed with their buttons', () => {
    document.body.innerHTML = '<div id="r">' + ['edit-note', 'show-note', 'delete-note'].map((n) => `<button data-sh="${n}"></button><button data-sh="${n}"></button>`).join('') + '</div>';
    const ribbon = document.querySelector<HTMLElement>('#r')!, off = () => [...ribbon.querySelectorAll('button')].map((b) => b.disabled);
    const go = (note: unknown) => run('src/ui/sheet-mode.ts', "for (const [name, on] of [['edit-note'", '// (Edit ▸ Data Tools', { note, cssEscape }, { ribbon });
    go(null);
    expect(off()).toEqual([true, true, true, true, true, true]);
    go({ kind: 'note' });
    expect(off()).toEqual([false, false, false, false, false, false]);
  });
  it('the Assistant\'s is hidden with no AI model linked', () => {
    document.body.innerHTML = '<button data-cmd="assistant"></button><button data-own-cmd="assistant"></button><button data-own-cmd="bold"></button>';
    // (the app's own line, run as it is written)
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    const line = src.split(/\r?\n/).find((l) => /b\.hidden = aiPrefs\.provider === 'none'/.test(l))!;
    new Function('buttonsFor', 'cmdSel', 'aiPrefs', ts.transpileModule(line, {}).outputText)(buttonsFor, cmdSel, { provider: 'none' });
    expect([...document.querySelectorAll<HTMLElement>('button')].map((b) => b.hidden)).toEqual([true, true, false]);
    // (and again when the ribbons are laid out again, which shows every copy)
    expect(src).toMatch(/applyRibbon\(info, ribbonPrefs\[info\.id\], \{ run \}\);\s+showAssistantButtons\(\);/);
  });
});

describe('SI Project ▸ Live Preview', () => {
  it('Undo names Increase and Decrease Font Size as their buttons do', async () => {
    const formatEach = vi.fn(async (..._: unknown[]) => true);
    const pv = { ready: async () => true, selectionSizes: () => [{ start: 0, end: 3, size: 11 }, { start: 3, end: 6, size: 14 }], formatEach, input: { focus() {} } };
    const format = (SiMode.prototype as unknown as { formatPreview: (this: unknown, pv: unknown, cmd: string) => Promise<void> }).formatPreview;
    for (const cmd of ['grow', 'shrink']) await format.call({}, pv, cmd).catch(() => {});
    expect(formatEach.mock.calls.map((c) => c[1])).toEqual(['Increase Font Size', 'Decrease Font Size']);
  });
});

describe('Template pictures', () => {
  const two = (disp: string, order = 1): Template => ({ id: 't', name: 'Test', group: 'own', atoms: [[0, 0, 'C'], [1, 0, 'C']], bonds: [[0, 1, order, disp]], attach: 0 } as unknown as Template);
  const lines = (svg: string) => [...svg.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*>/g)].map((m) => ({ across: m[1] === m[3], dashed: m[0].includes('dasharray') }));
  it('draw a hashed bond as strokes across it, and a dashed one as a dashed line', () => {
    const hash = lines(templateIcon(two('hash')));
    expect(hash.length).toBeGreaterThan(3);
    expect(hash.every((l) => l.across && !l.dashed)).toBe(true);
    expect(lines(templateIcon(two('dash')))).toEqual([{ across: false, dashed: true }]);
    // (a double one: the strokes and a plain line beside them)
    expect(lines(templateIcon(two('hash', 2))).filter((l) => !l.across)).toEqual([{ across: false, dashed: false }]);
  });
});

describe('MOL files', () => {
  it('keep the mass of a label with a charge inside it on its first atom', () => {
    // CH3–¹⁵NH2⁺CH3 as an alias on a nitrogen of mass 15 (CTfile formats, BIOVIA: "A  " lines and M  ISO)
    const mol = ['', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.0000    0.0000    0.0000 N   0  0', '  1  2  1  0', 'A    2', 'NH2+CH3', 'M  ISO  1   2  15', 'M  END'].join('\n');
    const d = new Doc();
    d.edit('t', () => { addMolfile(d, mol, 0, 0); });
    const a = [...d.atoms.values()].find((x) => x.label)!;
    expect([a.label, a.z, a.isotope]).toEqual(['NH2+CH3', 7, 15]);
  });
});
