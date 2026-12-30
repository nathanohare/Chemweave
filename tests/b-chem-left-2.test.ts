// @vitest-environment jsdom
//
// What Chemweave's earlier low batches left: resonance structures of a sulfone or sulfate drawn halfway, the number of structures under one ID, stereo
// prefixes before an ID, deuterated solvents and acids typed as labels, commas in a scheme read from a picture, a chair's ring bond drawn again,
// Draw Next Intermediate on an allyl or diene, pictures that can't be made, and energies pasted at the end of the table.
import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [], registerBundledFonts: () => undefined }));
const saves = vi.hoisted(() => ({ asked: [] as { types: string[]; made: boolean }[], wrote: 0, made: false, name: 'x.png' }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async () => ({ format: 'png', dpi: '300' }) }));
vi.mock('../src/io/save-copy', async (orig) => ({ ...(await orig<object>()), saveCopy: async (_name: string, type: { extension: string } | { extension: string }[], write: (t: { ref: unknown; name: string }) => Promise<void>) => {
  saves.asked.push({ types: [type].flat().map((t) => t.extension), made: saves.made });
  await write({ ref: {}, name: saves.name });
} }));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<object>()), writeFile: async () => { saves.wrote++; } }));
vi.mock('../src/design/xray', async (orig) => ({ ...(await orig<object>()), crystalSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>', crystalItems: () => [] }));

import { labelClashes } from '../src/chem/compound-numbers';
import { bondHapto, splitHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { contactAtom, readSpecies } from '../src/chem/species';
import type { EnergyData } from '../src/design/energy';
import { Editor } from '../src/editor/editor';
import { addMolfile } from '../src/io/chem-formats';
import { Doc, type Arrow, type Atom } from '../src/model';
import { chemWord } from '../src/recognise/scheme-extras';
import { Renderer } from '../src/render/renderer';
import { italicSpans } from '../src/si/chem-names';
import { findIds, idBase, mentionedIds } from '../src/si/ms-parse';
import { compoundHeading } from '../src/si/si-import';
import { findId } from '../src/si/si-import-spectra';
import { nameFormats } from '../src/text/chemtext';
import { askEnergy } from '../src/ui/energy-dialog';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { SiXrayPage } from '../src/ui/si-xray';

type RDKitMol = { get_smiles(): string; get_molblock(): string; set_new_coords(force: boolean): void; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => {
  RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)();
  const g = globalThis as { Path2D?: unknown; ResizeObserver?: unknown };
  g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  g.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal = dlg.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close = function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
}, 30000);
beforeEach(() => { document.body.replaceChildren(); });

/** A SMILES drawn on a page. */
function drawn(smiles: string): Doc {
  const m = RDKit.get_mol(smiles)!, doc = new Doc();
  m.set_new_coords(true);
  const block = m.get_molblock();
  m.delete();
  doc.bulk(() => addMolfile(doc, block, 200, 200));
  return doc;
}

describe('resonance structures of sulfur drawn halfway', () => {
  const res = (smiles: string): Resonance => { const doc = drawn(smiles), r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
  const most = (r: Resonance) => Math.max(...r.list.map((c) => c.pi.reduce((t, n) => t + n, 0)));
  it.each([['a sulfone', 'C[S+]([O-])(=O)C'], ['a sulfonate', 'C[S+]([O-])(=O)[O-]'], ['a sulfate', '[O-][S+](=O)([O-])[O-]'], ['a selenone', 'C[Se+]([O-])(=O)C']])('%s has the one with two double bonds listed', (_name, smiles) => {
    // S(=O)(=O) is how sulfones, sulfonates and sulfates are drawn: IUPAC, Graphical Representation Standards for Chemical Structure Diagrams, Pure Appl. Chem. 2008, 80, 277, GR-8
    expect(most(res(smiles))).toBe(2);
  });
  it('a trimethylsulfoxonium ion, with no minus beside it, has none', () => {
    // no source needed: no other place for its electrons
    const doc = drawn('C[S+](=O)(C)C'), r = resonanceOf(doc, doc.atoms.keys());
    expect(typeof r === 'string' ? 0 : r.list.filter((c) => !c.drawn).length).toBe(0);
  });
  it('two sulfones drawn halfway have the one with every S=O, and nothing is called equivalent', () => {
    // no source needed: the same rule at both
    const r = res('C[S+]([O-])(=O)CC[S+]([O-])(=O)C');
    expect([most(r), r.notes.join()]).toEqual([4, '']);
  });
  it('two nitro groups beside a sulfone drawn halfway and two sulfoxides, or a selenoxide, are counted', () => {
    // two for each nitro group, 2 × 2 = 4: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford 2012, chapter 7
    for (const s of ['[O-][N+](=O)C([S+](C)[O-])C([S+](C)[O-])C[S+]([O-])(=O)C[N+](=O)[O-]', '[O-][N+](=O)C([Se+](C)[O-])C[S+]([O-])(=O)C[N+](=O)[O-]']) { const r = res(s); expect(r.list.map((c) => c.why).join(), s).toContain('one of 4 equivalent'); }
  });
});

it('the number of different structures under one ID is right for more than 14 too', () => {
  // no source needed: a count of the keys given, three ions, three bromides and six molecules
  const keys = ['[Na+]', '[Cl-]', '[K+]', '[Cl-] . [Na+]', '[Cl-] . [K+]', '[Br-]', '[Br-] . [Li+]', '[Br-] . [Rb+]', '[Br-] . [Cs+]', 'C', 'CC', 'CCC', 'CCCC', 'CCO', 'CO'];
  for (const list of [keys, [...keys].reverse()]) expect([...labelClashes(list.map((key, caption) => ({ caption, text: '1', key }))).values()][0]).toContain('used for 12 different structures');
});

describe('stereo prefixes', () => {
  it('no compound is read from the descriptors of a name', () => {
    expect([...mentionedIds('(1r,4r)-Cyclohexane-1,4-diol (4a)')]).toEqual(['4a']);
    expect([...mentionedIds('(1s,3r,5s)-Cyclohexane-1,3,5-triol (4a)')]).toEqual(['4a']);
    expect([...mentionedIds('products (1r,2s) were')]).toContain('1r');
  });
  it.each(['(2E/Z,4E)-3a', '(M)-3a', '(P)-3a', '(R/S)-3a', '(1″R)-3a', '(2E/Z)-3a'])('Check Data finds the ID in %s', (id) => { expect(findIds(`Compound ${id} was made.`)).toEqual([id]); expect(idBase(id)).toBe('3a'); });
  it('a loss in a mass spectrum is still none', () => { expect(findIds('(M)-15, (M)-H and (M)-1h')).toEqual([]); });
  it.each(['(R)−3a', '(R)—3a', '(1″R)-3a', '(R/S)-3a', '(2E/Z,4E)-3a'])('Import SI finds the ID in %s', (id) => {
    expect(compoundHeading(`1-Phenylethan-1-ol (${id})`)).toEqual(['1-Phenylethan-1-ol', '3a']);
    expect(findId(`1H NMR of ${id}`, new Set(['3a']))).toBe('3a');
  });
  it('the letters of (1RS,2SR) are italic as they are typed and in a name with a space after the comma', () => {
    // descriptors are in italics: IUPAC Recommendations 2013, P-91.2.1.1
    const letters = (t: string) => nameFormats(t, t.length - 1, { stereo: true, numbers: false }).map((e) => t.slice(e.start, e.end)).join('');
    expect([letters('(1RS,2SR)-'), letters('(1RS, 2SR)-'), letters('(1R,2S)-'), letters('(PRS)-')]).toEqual(['RSSR', 'RSSR', 'RS', '']);
    const name = '(1RS, 2SR)-2-methylcyclohexan-1-ol';
    expect(italicSpans(name).map(([a, b]) => name.slice(a, b)).join('')).toBe('RSSR');
  });
});

describe('compounds typed as labels', () => {
  // the acceptor is the C=O or ether oxygen, the N of pyridine and the OH oxygen of methanol: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521
  it.each([['CD3COCD3', 8], ['(CD3)2CO', 8], ['CD3OH', 8], ['C5D5N', 7], ['DCON(CD3)2', 8], ['d8-THF', 8], ['Me2C=O', 8], ['Ph2C=O', 8], ['(CH₃)₂C=O', 8]])('a hydrogen bond to %s meets the atom that takes it', (label, z) => {
    const g = readSpecies(label, { fragments: true })?.graph;
    expect(g?.atoms[contactAtom(label, g)].z).toBe(z);
  });
  it.each(['MeSO3H', 'Ph2P(O)OH', 'PhSO2H', 'MeP(O)(OH)2', 'AcOH'])('a hydrogen bond to %s meets its double-bonded oxygen', (label) => {
    // P=O and S=O oxygens are the acceptors: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521
    const g = readSpecies(label, { fragments: true })!.graph, at = contactAtom(label, g);
    expect([g.atoms[at].z, g.atoms[at].hCount ?? 0]).toEqual([8, 0]);
  });
});

describe('words of a scheme read from a picture', () => {
  it.each([['CH2Cl,Ac2O', 'CH2Cl2,Ac2O'], ['CH,Cl,AIBN', 'CH2Cl2,AIBN'], ['CH2Cl,TfOH', 'CH2Cl2,TfOH'], ['CH2Cl,Pd/C', 'CH2Cl2,Pd/C'], ['Bu3SnH,AIBN', 'Bu3SnH,AIBN'], ['Et3SiH,TFA', 'Et3SiH,TFA'], ['THF,Pd(dba)2', 'THF,Pd(dba)2'],
    ['Bu,SnH,AIBN', 'Bu3SnH,AIBN'], ['Me,Pd', 'Me2Pd'], ['Et,N', 'Et3N']])('%s is %s', (read, said) => { expect(chemWord(read)).toBe(said); });
  it('a word of 80,000 letters is left as it is at once', () => {
    const long = 'CH,'.repeat(27000), t = performance.now();
    expect(chemWord(long)).toBe(long);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

/** An editor on a drawing, and a drag on its page. */
function editorOn(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const r = new Renderer(scene, overlay), ed = new Editor(doc, r, host);
  const send = (type: string, p: { x: number; y: number }, more: object) => { const at = r.toScreen(p); overlay.dispatchEvent(new PointerEvent(type, { clientX: at.x, clientY: at.y, bubbles: true, ...more })); };
  const drag = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    send('pointermove', a, {}); send('pointerdown', a, { button: 0, buttons: 1 });
    for (const t of [0.4, 0.8, 1]) send('pointermove', { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, { buttons: 1 });
    send('pointerup', b, { button: 0 });
  };
  return { ed, drag };
}

it('a chair’s ring bond taken out and drawn again bold takes the place of the wavy bond there', () => {
  const doc = drawn('CC1CCCCC1=O'), r = viewRingOf(doc, doc.atoms.keys());
  if ('why' in r) throw new Error(r.why);
  doc.edit('Turn', () => stepRing(doc, r.ring, 'chair'));
  const wavy = [...doc.bonds.values()].find((b) => b.display === 'wavy')!, at = wavy.a1;
  const ring = [...doc.adj.get(at)!].map((id) => doc.bonds.get(id)!).find((b) => doc.ringThroughBond(b.id) !== null)!, far = ring.a1 === at ? ring.a2 : ring.a1;
  doc.edit('Delete', () => doc.removeBond(ring.id));
  const { ed, drag } = editorOn(doc);
  ed.setTool('bond-bold');
  drag(doc.atoms.get(at)!, doc.atoms.get(far)!);
  expect(doc.bondBetween(at, far)?.display).toBe('bold');
  expect(doc.bonds.get(wavy.id)!.display).toBe('solid');
  doc.undo();
  expect([doc.bondBetween(at, far), doc.bonds.get(wavy.id)!.display]).toEqual([undefined, 'wavy']);
});

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
it.each([['an allyl', [2, 1]], ['a diene', [2, 1, 2]]])('Draw Next Intermediate makes the same from %s held by its middle as by a line to each atom', (_name, orders) => {
  const made = (lines: boolean, end: 0 | 1): string => {
    const doc = new Doc(), c: number[] = [];
    const [o, m, pi] = doc.edit('Draw', () => {
      for (let i = 0; i <= orders.length; i++) c.push(doc.addAtom(100 + i * 13, 100 + (i % 2) * 7, 6).id);
      const bonds = orders.map((order, i) => doc.addBond(c[i], c[i + 1], order).id), metal = doc.addAtom(113, 130, 46).id;
      bondHapto(doc, metal, c);
      return [doc.addAtom(80 + end * 30, 84, 8, { charge: -1 } as Partial<Atom>).id, metal, bonds[0]];
    });
    if (lines) doc.edit('Split Hapto Bond', () => splitHapto(doc, [...doc.bonds.values()].find((b) => b.a1 === m || b.a2 === m)!.id));
    doc.edit('Arrows', () => {
      for (const [from, to] of [[{ kind: 'atom', id: o }, { kind: 'atom', id: c[end] }], [{ kind: 'bond', id: pi }, { kind: 'atom', id: m }]] as [PushEnd, PushEnd][]) {
        const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true })!;
        doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
      }
    });
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, reading)!;
    expect([...out.atoms.values()].filter((a) => a.multi)).toEqual([]);
    // (each atom by its place in the chain, the metal and the oxygen)
    const name = (id: number) => (id === m ? 'M' : id === o ? 'O' : c.includes(id) ? `C${c.indexOf(id) + 1}` : '?');
    return [...out.bonds.values()].map((b) => `${[name(b.a1), name(b.a2)].sort().join('–')} ${b.order}`).sort().join(', ');
  };
  // no source needed: the same structure drawn two ways
  for (const end of [0, 1] as const) { expect(made(false, end), `${end}`).toBe(made(true, end)); expect(made(false, end)).not.toContain('?'); }
});

describe('a picture is made before its file is asked for', () => {
  beforeEach(() => { saves.asked = []; saves.wrote = 0; saves.made = false; });
  const canvas = (blob: Blob | null) => ({ width: 1, height: 1, toBlob: (ok: (b: Blob | null) => void) => { saves.made = true; ok(blob); } }) as unknown as HTMLCanvasElement;
  const blob = () => Object.assign(new Blob(['x']), { arrayBuffer: async () => new ArrayBuffer(1) });
  it('a sheet’s chart that can’t be drawn asks for none', async () => {
    const said: string[] = [], save = (made: () => unknown) => SheetCharts.prototype.savePicture.call({ chart: { w: 100, h: 50, title: 'Yields' }, dataOf: () => ({}), pictureOf: made, host: { flash: (t: string) => said.push(t) } } as never);
    await save(() => { throw new Error('too big'); });
    expect([saves.asked, said]).toEqual([[], ['The picture could not be made: too big']]);
    await save(() => ({ items: [], canvas: canvas(blob()) }));
    expect([saves.asked, saves.wrote]).toEqual([[{ types: ['png'], made: true }], 1]);
  });
  it('a crystal structure whose PNG can’t be made is offered as an SVG only', async () => {
    const page = Object.assign(Object.create(SiXrayPage.prototype) as object, { drawn: { spec: {}, w: 10, h: 10 }, host: { flash: () => undefined, section: { name: 'Compound 1', data: {} } } }) as unknown as SiXrayPage;
    // (a picture loads at once here, or fails to)
    const image = window.Image, toBlob = HTMLCanvasElement.prototype.toBlob;
    try {
      for (const works of [true, false]) {
        window.Image = globalThis.Image = class { onload?: () => void; onerror?: () => void; width = 0; height = 0; decode = async () => { if (!works) throw new Error('no picture'); }; set src(_v: string) { queueMicrotask(() => (works ? this.onload?.() : this.onerror?.())); } } as never;
        HTMLCanvasElement.prototype.toBlob = function (ok) { saves.made = true; ok(blob()); };
        saves.asked = []; saves.wrote = 0; saves.made = false; saves.name = works ? 'x.png' : 'x.svg';
        await page.command('save-picture');
        expect([saves.asked, saves.wrote], `${works}`).toEqual([[{ types: works ? ['svg', 'png'] : ['svg'], made: works }], 1]);
      }
    } finally { window.Image = globalThis.Image = image; HTMLCanvasElement.prototype.toBlob = toBlob; }
  });
});

it('energies pasted at the end of the Energy Diagram’s table are not joined into one number', async () => {
  const full = { quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180, paths: [{ name: 'R1', color: '#000000', points: Array.from({ length: 500 }, (_, i) => ({ label: `S${i}`, g: i % 9 })) }] } as EnergyData;
  void askEnergy(full, { w: 300, h: 180 });
  await new Promise((r) => setTimeout(r));
  const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const cell = (row: number) => d.querySelectorAll('.energy-table tbody tr')[row].querySelector<HTMLElement>('[data-g]')!, value = (row: number) => (cell(row) as HTMLInputElement).value ?? cell(row).textContent;
  // (what row 499 holds after each)
  for (const [row, text, said, last] of [[498, '\n\n1\n234', 'Nothing was put in', `${499 % 9}`], [498, '\n1\n234', 'Only the first 2 of the 3 lines', '1'], [499, '2\n234', 'Only the first 1 of the 2 lines', '2']] as const) {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
    cell(row).dispatchEvent(e);
    expect(e.defaultPrevented, text).toBe(true);
    expect(d.querySelector('.energy-import-note')!.textContent, text).toContain(said);
    expect(value(499), text).toBe(last);
  }
  // (empty cells, as copied from a table, clear what is there)
  const blank = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(blank, 'clipboardData', { value: { getData: () => '\t\n\t' } });
  cell(498).dispatchEvent(blank);
  expect([value(498), value(499)]).toEqual(['', '']);
}, 60000);
