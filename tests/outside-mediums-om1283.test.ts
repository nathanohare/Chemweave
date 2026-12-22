// @vitest-environment jsdom
//
// Outside review mediums on merged pull requests: one describe per "Fixed" line of
// changes/a-outside-mediums-om1283.md, in that order. Every drawing, name and input line is built here. The
// chemistry is textbook text to be read or kept (tert-butylbenzene, ethane-1,2-diol, B3LYP/6-31G(d,p) in
// 1,4-dioxane, an H2-like MO diagram), not values worked out, so no source is needed.

import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { applyToRaw } from '../src/si/preview-edit';
import { namePlainWithPlaces, nameRuns } from '../src/si/chem-names';
import { planOf, savedMorph, setTurnMorph } from '../src/morph/clip';
import { AnimateDialog, unmeasured } from '../src/ui/animate-dialog';
import { orcaTheory } from '../src/chem/qm-output';
import { POINTS } from '../src/editor/arrange';
import { ACS_1996 } from '../src/style';
import { newPlate, putPlate } from '../src/design/plates';
import { withLevel } from '../src/design/mo';
import { frameTexts, takeFrameTexts } from '../src/io/cdxml';
import { addChiralFlag, flagOwners, isChiralFlag, removeStructureFlags } from '../src/chem/chiral-flag';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});

// ---------------------------------------------------------------- 1. SI compound name: (1R*) kept

describe('SI Project ▸ replacing text just after a (1R*) stereo asterisk with a backslash keeps the asterisk and the italics', () => {
  it('leaves (1R*) printed and only tert in italics', () => {
    const raw = '(1R*)-*tert*-butylbenzene';
    const plain = namePlainWithPlaces(raw).plain;
    expect(plain).toBe('(1R*)-tert-butylbenzene');
    // the printed ")-" replaced by a backslash
    const out = applyToRaw(raw, plain, 4, 6, '\\', 'name')!;
    expect(namePlainWithPlaces(out).plain).toBe('(1R*\\tert-butylbenzene');
    const italic = nameRuns(out).filter((r) => r.italic).map((r) => r.text).join('');
    expect(italic.replaceAll('\\', '')).toBe('tert');
  });
  it('drops the emptied *…*, so the name keeps its automatic italics', () => {
    const raw = '(1R*)-*tert*-butylbenzene';
    const plain = namePlainWithPlaces(raw).plain;
    // the printed ")-tert" replaced by a backslash, or by a letter
    for (const typed of ['\\', 'x']) {
      const out = applyToRaw(raw, plain, 4, 10, typed, 'name')!;
      expect(out).not.toContain('**');
      expect(namePlainWithPlaces(out).plain).toBe(`(1R*${typed}-butylbenzene`);
    }
    // only ")" left and "-tert" replaced: (1R*) keeps its automatic italic R, which an empty ** would turn off
    const out = applyToRaw(raw, plain, 5, 10, '\\', 'name')!;
    expect(out).not.toContain('**');
    expect(nameRuns(out).filter((r) => r.italic).map((r) => r.text).join('')).toBe('R');
  });
});

// ---------------------------------------------------------------- 2. Edit Pairing on a turn already moved flat

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const renderer = () => new Renderer(noCanvas, noCanvas);
const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);
const buttonNamed = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;

/** One chain drawn twice with an equivalency sign between, each atom with a 3-D place, the copy's atoms made in another order. */
function turnScheme(els: number[]) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const left: number[] = [], right: number[] = [];
  doc.edit('Draw', () => {
    const at = (x0: number, dir: number, i: number) => ({ x: x0 + dir * i * L * 0.87, y: i % 2 ? -L / 2 : 0, z: i === 1 ? L / 3 : 0 });
    const chain = (x0: number, dir: number, out: number[], order: number[]) => {
      const ids = new Map<number, number>();
      for (const i of order) {
        const p = at(x0, dir, i);
        const a = doc.addAtom(p.x, p.y, els[i]);
        doc.updateAtom(a.id, { xyz: [p.x, p.y, p.z] });
        ids.set(i, a.id);
      }
      els.forEach((_, i) => out.push(ids.get(i)!));
      for (let i = 0; i + 1 < els.length; i++) doc.addBond(out[i], out[i + 1]);
    };
    const all = els.map((_, i) => i);
    chain(0, 1, left, all);
    chain(240, -1, right, [...all.slice(1), 0]);
    doc.addShape({ kind: 'line', x1: 110, y1: -6, x2: 130, y2: -6 } as never);
    doc.addShape({ kind: 'line', x1: 110, y1: 0, x2: 130, y2: 0 } as never);
  });
  return { doc, left, right };
}

describe('Animate Reaction ▸ Edit Pairing saves or clears a pairing of a step whose 3-D turn could not be measured, as the animation moves it across the page', () => {
  it('clears a saved pairing that leaves the turn unmeasured in 3-D', () => arial(() => {
    // ethane-1,2-diol drawn twice: one pair with "only my pairs" is too few to measure the turn in 3-D
    const { doc, left, right } = turnScheme([8, 6, 6, 8]);
    const mine = { pairs: [[left[0], right[0]]] as [number, number][], exact: true };
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], mine));
    const dlg = new AnimateDialog({
      doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
    });
    dlg.open();
    const step = (dlg as unknown as { steps: { turn?: unknown; flat?: boolean }[] }).steps[0];
    expect(step.turn).toBeFalsy();
    expect(step.flat).toBe(true);
    buttonNamed('Edit Pairing…').click();
    const err = document.querySelector('.animate-pair-canvases')!.parentElement!.querySelector('.animate-error')!;
    // (one pair typed: the warning names the pairs; none left: it doesn't)
    expect(err.textContent).toContain('with these pairs');
    buttonNamed('Clear My Pairs').click();
    expect(err.textContent).toContain('move across the page');
    expect(err.textContent).not.toContain('with these pairs');
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)).toBeUndefined();
    dlg.close();
  }));
  it('saves a pairing of a step whose saved pairing fitted neither in 3-D nor on the page', () => arial(() => {
    // 5-aminopentan-1-ol drawn twice. Saved: one pair with "only my pairs" (too few to turn in 3-D) and a shift of a
    // group that is not a bond (so the pairing does not fit on the page either): the step moves on the automatic pairing.
    document.body.replaceChildren(); // (the dialogs of the tests before)
    const { doc, left, right } = turnScheme([7, 6, 6, 6, 6, 8]);
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[0], right[0]]], exact: true, shifts: [[left[0], left[2], left[3]]] }));
    const dlg = new AnimateDialog({
      doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
    });
    dlg.open();
    const step = (dlg as unknown as { steps: { turn?: unknown; error?: string }[] }).steps[0];
    expect(step.turn).toBeFalsy();
    expect(step.error).toBeTruthy();
    buttonNamed('Edit Pairing…').click();
    // the shift taken out; the one pair kept, which moves the atoms across the page
    const shift = document.querySelector<HTMLInputElement>('input[aria-label="Group shifts"]')!;
    shift.value = '';
    shift.dispatchEvent(new Event('change'));
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)).toEqual({ pairs: [[left[0], right[0]]], exact: true });
    // and then cleared
    buttonNamed('Edit Pairing…').click();
    buttonNamed('Clear My Pairs').click();
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)).toBeUndefined();
    dlg.close();
  }));
  it('keeps a pairing saved on the page, and the step says it moves across the page', () => arial(() => {
    document.body.replaceChildren();
    const { doc, left, right } = turnScheme([8, 6, 6, 8]);
    const dlg = new AnimateDialog({
      doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
    });
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[0], right[0]], [left[1], right[1]]], exact: true }));
    dlg.open();
    expect((dlg as unknown as { steps: { flat?: boolean }[] }).steps[0].flat).toBe(true);
    buttonNamed('Edit Pairing…').click();
    // (saved as it stands: two pairs, "only my pairs", too few to turn in 3-D)
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)?.pairs).toEqual([[left[0], right[0]], [left[1], right[1]]]);
    const rows = [...document.querySelectorAll('.animate-error')].map((e) => e.textContent ?? '');
    expect(rows.some((t) => t.includes('move across the page instead'))).toBe(true);
    dlg.close();
  }));
  it('words the reason as a phrase in brackets, or as a sentence after', () => {
    expect(unmeasured('fewer than three of the paired atoms have 3-D positions in both poses', true))
      .toBe('This rotation could not be measured in 3-D with these pairs (fewer than three of the paired atoms have 3-D positions in both poses).');
    const say = unmeasured('The two 3-D poses can\'t be paired: they carry no atom numbers and list their atoms in a different order. Pair them by hand.', false, ', so the atoms move across the page instead');
    expect(say).toBe('This rotation could not be measured in 3-D, so the atoms move across the page instead. The two 3-D poses can\'t be paired: they carry no atom numbers and list their atoms in a different order. Pair them by hand.');
    expect(say).not.toContain('(');
  });
});

// ---------------------------------------------------------------- 3. ORCA keyword line: commas in brackets

describe('Energy Diagram ▸ an ORCA keyword line keeps a basis set or solvent with commas in brackets whole', () => {
  it('reads B3LYP/6-31G(d,p) in CPCM(1,4-dioxane)', () => {
    const t = orcaTheory(['! B3LYP 6-31G(d,p) CPCM(1,4-dioxane) Opt Freq']);
    // (1,4-dioxane is named dioxane, as the reader names that solvent wherever it is written)
    expect(t).toBe('B3LYP/6-31G(d,p), CPCM(dioxane)');
  });
  it('still splits keywords at commas outside brackets', () => {
    expect(orcaTheory(['! B3LYP,6-31G(d,p),Opt'])).toBe('B3LYP/6-31G(d,p)');
  });
  it('ends a bracket left open at the next space, so the keywords after it are still split at commas', () => {
    // (a typing slip: the solvent's bracket not closed; the dispersion and basis set after it are still read)
    expect(orcaTheory(['! B3LYP CPCM(1,4-dioxane D3BJ,def2-SVP'])).toBe('B3LYP-D3(BJ)/def2-SVP');
    expect(orcaTheory(['! B3LYP CPCM(1,4-dioxane def2-SVP,Opt'])).toBe('B3LYP/def2-SVP');
  });
});

// ---------------------------------------------------------------- 4. MO rename in a file: no stale "each"

describe('Files ▸ renaming an MO level in an opened file so both sides share one name leaves no one-of-each-side mark', () => {
  it('names the orbital made from both by the one name, with no side', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('mo', doc.style.bondLength);
    // a diagram of two unlike atoms: the right atom's level is called 2s, so the middle orbitals are made from one of each side
    const right = d.mo!.levels.findIndex((l) => l.column === 'right');
    d.mo = withLevel(d.mo!, right, { label: '2s' });
    const made = d.mo.levels.filter((l) => l.column === 'middle' && l.from);
    expect(made.length).toBeGreaterThan(0);
    for (const l of made) { expect(l.fromSide).toBe('each'); expect(l.from).toBe('1s, 2s'); }
    let id = 0;
    doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const sh = doc.shapes.get(id)!;
    const was = frameTexts(doc, sh);
    const cap = sh.frame!.captions.find((c) => doc.captions.get(c)!.runs.map((r) => r.text).join('') === '2s')!;
    expect(cap).toBeDefined();
    // (as ChemDraw would show it after the person typed 1s over 2s)
    doc.edit('Rename', () => { doc.updateCaption(cap, { runs: [{ text: '1s' }] }); });
    doc.edit('Take', () => { expect(takeFrameTexts(doc, doc.shapes.get(id)!, was)).toBe(true); });
    const now = doc.shapes.get(id)!.plate!.mo!.levels.filter((l) => l.column === 'middle' && l.from);
    expect(now.length).toBe(made.length);
    for (const l of now) { expect(l.from).toBe('1s'); expect(l.fromSide).toBeUndefined(); }
  });
});

// ---------------------------------------------------------------- 5. Chiral Flag: another structure's loose flag kept

describe('Canvas ▸ setting one structure\'s chiral flag keeps a hidden loose flag that is another structure\'s', () => {
  it('takes away only the first structure\'s own flags', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const A: number[] = [], B: number[] = [];
    let loose = 0;
    doc.edit('Draw', () => {
      // two short chains a little apart, one bond length between their facing ends
      for (let i = 0; i < 3; i++) A.push(doc.addAtom(i * L, 0, 6).id);
      for (let i = 0; i < 3; i++) B.push(doc.addAtom(3 * L + i * L, 0, 6).id);
      for (let i = 0; i < 2; i++) { doc.addBond(A[i], A[i + 1], 1); doc.addBond(B[i], B[i + 1], 1); }
      // A's flag, stuck to A
      addChiralFlag(doc, A, 'Absolute');
      // a flag nearer A's end than B's but within reach of both: B's, as A has one of its own
      const box = { x1: 2.2 * L - 6, y1: L - 4, x2: 2.2 * L + 6, y2: L + 4 };
      loose = doc.addShape({ kind: 'symbol', symbol: 'Relative', ...box }).id;
    });
    // hidden and stuck to nothing, as one read from a file can be: still B's, for when it is shown again
    doc.edit('Hide', () => { doc.updateShape(loose, { hidden: true, pin: undefined }); });
    const keyB = Math.min(...B);
    expect(doc.shapes.get(loose)!.pin).toBeUndefined();
    expect(flagOwners(doc, true).get(keyB)?.id).toBe(loose);
    doc.edit('Chiral Flag', () => {
      removeStructureFlags(doc, A);
      addChiralFlag(doc, A, 'Racemic');
    });
    expect(doc.shapes.has(loose)).toBe(true);
    expect([...doc.shapes.values()].filter(isChiralFlag).map((s) => s.symbol).sort()).toEqual(['Racemic', 'Relative']);
  });
  /** Two short chains, A at 0 to 2 bond lengths and B at 3 to 5, one bond length between their facing ends. */
  const pair = () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const A: number[] = [], B: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 3; i++) A.push(doc.addAtom(i * L, 0, 6).id);
      for (let i = 0; i < 3; i++) B.push(doc.addAtom(3 * L + i * L, 0, 6).id);
      for (let i = 0; i < 2; i++) { doc.addBond(A[i], A[i + 1], 1); doc.addBond(B[i], B[i + 1], 1); }
    });
    return { doc, L, A, keyB: Math.min(...B) };
  };
  const setRacemic = (doc: Doc, A: number[]) => doc.edit('Chiral Flag', () => { removeStructureFlags(doc, A); addChiralFlag(doc, A, 'Racemic'); });

  it('takes away the shown loose flag A owns, even when A also has a hidden flag stuck to it', () => {
    const { doc, L, A, keyB } = pair();
    let shown = 0;
    doc.edit('Draw', () => {
      // A's flag, stuck to A, then hidden
      const pinned = addChiralFlag(doc, A, 'Absolute')!;
      doc.updateShape(pinned, { hidden: true });
      // a shown loose flag nearer A's end (about 1.02 bond lengths) than B's (about 1.28): A's flag, as drawn
      shown = doc.addShape({ kind: 'symbol', symbol: 'Relative', x1: 2.2 * L - 6, y1: L - 4, x2: 2.2 * L + 6, y2: L + 4 } as never).id;
    });
    // stuck to nothing, as a flag read from a file can be
    doc.edit('Detach', () => { doc.updateShape(shown, { pin: undefined }); });
    expect(doc.shapes.get(shown)!.pin).toBeUndefined();
    expect(flagOwners(doc).get(Math.min(...A))?.id).toBe(shown);
    expect(flagOwners(doc).has(keyB)).toBe(false);
    setRacemic(doc, A);
    expect(doc.shapes.has(shown)).toBe(false);
    expect([...doc.shapes.values()].filter(isChiralFlag).map((s) => s.symbol)).toEqual(['Racemic']);
    expect(flagOwners(doc).has(keyB)).toBe(false);
  });

  it('keeps the shown loose flag of the structure beside it, when A has a hidden loose flag nearer that structure', () => {
    const { doc, L, A, keyB } = pair();
    let bFlag = 0, loose: number[] = [];
    doc.edit('Draw', () => {
      addChiralFlag(doc, A, 'Absolute');
      // hidden and loose, about 1.02 bond lengths from B's end and 1.56 from A's
      const hid = doc.addShape({ kind: 'symbol', symbol: 'Absolute', x1: 3.2 * L - 6, y1: L - 4, x2: 3.2 * L + 6, y2: L + 4 } as never).id;
      doc.updateShape(hid, { hidden: true });
      // shown and loose, 1.5 bond lengths below B's middle atom and 2.5 from A's end: B's flag, as drawn
      bFlag = doc.addShape({ kind: 'symbol', symbol: 'Relative', x1: 4 * L - 6, y1: -1.5 * L - 4, x2: 4 * L + 6, y2: -1.5 * L + 4 } as never).id;
      loose = [hid, bFlag];
    });
    // both stuck to nothing, as flags read from a file can be
    doc.edit('Detach', () => { for (const id of loose) doc.updateShape(id, { pin: undefined }); });
    expect(loose.map((id) => doc.shapes.get(id)!.pin)).toEqual([undefined, undefined]);
    expect(flagOwners(doc).get(keyB)?.id).toBe(bFlag);
    setRacemic(doc, A);
    expect(doc.shapes.has(bFlag)).toBe(true);
    expect(flagOwners(doc).get(keyB)?.id).toBe(bFlag);
  });
});

// ---------------------------------------------------------------- 6. Chiral Flag on a large structure

describe('Canvas ▸ setting the chiral flag of a very large structure takes time in step with its size', () => {
  /** A chain of `n` carbons with an Abs flag stuck to it; how many times its flags' removal walks a structure, every atom passed in as Chemistry ▸ Chiral Flag does. */
  const walks = (n: number): number => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < n; i++) { ids.push(doc.addAtom(i * 20, (i % 2) * 10, 6).id); if (i) doc.addBond(ids[i - 1], ids[i], 1); }
      addChiralFlag(doc, ids, 'Absolute', () => 20);
    });
    let gone = 0;
    // (each walk of a structure is one call; counted, not timed, so the test does not hang on how fast the machine is)
    const spy = vi.spyOn(doc, 'fragmentOf');
    doc.edit('Chiral Flag', () => { gone = removeStructureFlags(doc, ids); });
    const count = spy.mock.calls.length;
    spy.mockRestore();
    expect(gone).toBe(1);
    return count;
  };
  it('walks the structure once, not once for each atom', () => {
    const small = walks(10), big = walks(400);
    // (a walk for each atom would be 400 or more; the walks do not grow with the atoms)
    expect(big).toBe(small);
    expect(big).toBeLessThan(10);
  });
});
