// @vitest-environment jsdom
//
// The shared case matrix and budget helpers (tests/matrix.ts), and one matrix put to work: atom
// label layout across labels, attach sides, partner bonds, turns and flips.
import { describe, expect, it } from 'vitest';
import { ATTACH, BOND_DISPLAYS, CaseFoldingFolder, HETEROATOMS, LETTER_CASES, MULTIPLE_BONDS, FLIPS, LABELS, PARTNERS, RING_MIXES, ROTATIONS, UI_SIZES, caseName, cases, countCalls, manySmall, overBudget, resultSize, scalesLinearly, turn } from './matrix';
import { labelSpec, layoutLabel, type LabelBond } from '../src/chem/labels';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

describe('case matrix', () => {
  it('makes every combination, first axis slowest', () => {
    expect(cases({ a: [1, 2], b: ['x', 'y', 'z'] })).toEqual([
      { a: 1, b: 'x' }, { a: 1, b: 'y' }, { a: 1, b: 'z' },
      { a: 2, b: 'x' }, { a: 2, b: 'y' }, { a: 2, b: 'z' },
    ]);
    expect(() => cases({ a: [1], b: [] })).toThrow(/axis "b" has no values/);
    expect(caseName({ label: 'OMe', attach: ATTACH[1], n: 2 })).toBe('label=OMe attach=left n=2');
  });

  it('has the neighbours the repeat bugs missed', () => {
    expect(BOND_DISPLAYS).toEqual(expect.arrayContaining(['solid', 'dative', 'ionic', 'hydrogen']));
    expect(ROTATIONS).toEqual([0, 30, 90, 180]);
    expect(FLIPS).toContain('horizontal');
    expect(UI_SIZES.map((s) => s.name)).toEqual(['100%', 'Touch Mode', '250%', 'Touch Mode at 250%']);
    expect(RING_MIXES.some((r) => r.ring.every((e) => e === 'C'))).toBe(true);
    expect(RING_MIXES.filter((r) => r.ring.some((e) => e !== 'C')).length).toBeGreaterThanOrEqual(4);
  });

  it('turns and flips points', () => {
    const near = (p: { x: number; y: number }, x: number, y: number) => { expect(p.x).toBeCloseTo(x, 9); expect(p.y).toBeCloseTo(y, 9); };
    near(turn({ x: 1, y: 0 }, 90), 0, -1); // a quarter turn counterclockwise on paper (y down) points up
    near(turn({ x: 1, y: 0 }, 180), -1, 0);
    near(turn({ x: 1, y: 0 }, 0, 'horizontal'), -1, 0);
    near(turn({ x: 0, y: 1 }, 0, 'vertical'), 0, -1);
  });
});

describe('heteroatoms, multiple bonds and letter case', () => {
  it('has the heteroatoms and multiple bonds to them, each named once', () => {
    expect(new Set(HETEROATOMS).size).toBe(HETEROATOMS.length);
    expect(new Set(MULTIPLE_BONDS.map((b) => b.name)).size).toBe(MULTIPLE_BONDS.length);
    expect(MULTIPLE_BONDS.every((b) => b.order === 2 || b.order === 3)).toBe(true);
    expect(cases({ atom: HETEROATOMS, bond: MULTIPLE_BONDS }).length).toBe(HETEROATOMS.length * MULTIPLE_BONDS.length);
    expect(LETTER_CASES.map((c) => c.spell('build/undo.json'))).toEqual(['build/undo.json', 'build/undo.json', 'BUILD/UNDO.JSON', 'Build/Undo.json']);
  });

  it('a case-folding folder finds a name in any letter case and keeps the first spelling', async () => {
    const f = new CaseFoldingFolder('P');
    await f.writeText('Build/undo.json', '{}');
    for (const c of LETTER_CASES) expect(await f.readText(c.spell('build/undo.json')), c.name).toBe('{}');
    await f.writeText('build/new.json', '1');
    await f.writeText('BUILD/UNDO.JSON', '2');
    expect([...f.files.keys()].sort()).toEqual(['Build/new.json', 'Build/undo.json']);
    expect(f.text('Build/undo.json')).toBe('2');
    expect(await f.exists('build')).toBe(true);
    expect((await f.entries('BUILD')).map((e) => e.name)).toEqual(['new.json', 'undo.json']);
    await f.move('Build/new.json', 'Build/New.json');
    expect([...f.files.keys()].sort()).toEqual(['Build/New.json', 'Build/undo.json']);
    // (a rename in other letters, through a folder also written in other letters, leaves the folder's name alone)
    await f.move('build/new.json', 'build/NEW.json');
    expect([...f.files.keys()].sort()).toEqual(['Build/NEW.json', 'Build/undo.json']);
    expect((await f.entries('Build')).map((e) => e.name)).toEqual(['NEW.json', 'undo.json']);
    await f.move('build/NEW.json', 'build/New.json');
    f.files.set('.lock', new Uint8Array());
    await f.remove('.LOCK');
    expect(f.files.has('.lock')).toBe(false);
    let asked = '';
    f.beforeChange = async (rel) => { asked = rel; };
    await f.move('build', 'BUILD');
    expect(asked).toBe('Build');
    expect([...f.files.keys()].sort()).toEqual(['BUILD/New.json', 'BUILD/undo.json']);
  });
});

describe('budget helpers', () => {
  it('measures result size and counts work', () => {
    expect(resultSize('abc')).toBe(3);
    expect(resultSize(new Uint8Array(5))).toBe(5);
    expect(resultSize({ a: 1 })).toBe(7);
    const o = { f: (x: number) => x + 1 };
    expect(countCalls(o, 'f', () => { o.f(1); o.f(2); })).toBe(2);
    expect(o.f(1)).toBe(2); // put back
    expect(overBudget(() => 'x'.repeat(10), { size: 5 }).problems).toEqual(['gave a result of size 10 (budget 5)']);
    expect(overBudget(() => 'x', { size: 5, ms: 10_000 }).problems).toEqual([]);
    expect(manySmall(3, (i) => i * 2)).toEqual([0, 2, 4]);
  });

  it('tells linear work from work over everything for each thing', () => {
    expect(scalesLinearly((n) => n, 10, 1000).ok).toBe(true);
    expect(scalesLinearly((n) => n * n, 10, 1000).ok).toBe(false);
  });
});

describe('atom label layout across the matrix', () => {
  // a stand-in for the font: every character 0.6 em wide (the layout's logic, not the font, is under test)
  const font = { measure: (t: string, s: number) => t.length * s * 0.6 };
  const measure = (t: string, s: number) => font.measure(t, s);
  /** The bonds round the atom: the one it is attached by, and its partners spread round the other way. */
  const bonds = (attach: { x: number; y: number }, partners: number, deg: number, flip: typeof FLIPS[number]): LabelBond[] => {
    const dirs = [attach, ...Array.from({ length: partners }, (_, i) => {
      const a = Math.atan2(attach.y, attach.x) + ((i + 1) * 2 * Math.PI) / (partners + 1);
      return { x: Math.cos(a), y: Math.sin(a) };
    })];
    return dirs.map((d) => ({ ...turn(d, deg, flip), len: 30 }));
  };

  it('lays out every label on every side, turned and flipped, as finite boxes round the atom', () => {
    const problems: string[] = [];
    for (const c of cases({ label: LABELS, attach: ATTACH, partners: PARTNERS, deg: ROTATIONS, flip: FLIPS })) {
      const spec = labelSpec(6, c.label, 0, 0, 1 + c.partners, 1 + c.partners)!;
      const lay = layoutLabel(spec, bonds(c.attach, c.partners, c.deg, c.flip), 10, measure);
      const bad = !lay.runs.length || !lay.boxes.length
        || lay.boxes.some((b) => ![b.x1, b.y1, b.x2, b.y2].every(Number.isFinite) || b.x1 > b.x2 || b.y1 > b.y2 || b.x2 - b.x1 > 500 || b.y2 - b.y1 > 500);
      if (bad) problems.push(caseName(c));
    }
    expect(problems).toEqual([]);
  });

  it('measures text in step with the number of labels (many small labels)', () => {
    const work = (n: number) => countCalls(font, 'measure', () => {
      for (const label of manySmall(n, (i) => LABELS[i % LABELS.length])) {
        layoutLabel(labelSpec(6, label, 0, 0, 1, 1)!, [{ x: 1, y: 0, len: 30 }], 10, measure);
      }
    });
    expect(work(20)).toBeGreaterThan(0);
    const r = scalesLinearly(work, 20, 2000);
    expect(r.ok, `measure calls grew ${r.ratio.toFixed(0)}× for 100× the labels (allowed ${r.allowed}×)`).toBe(true);
  });
});

describe('bonds and rings across the matrix, through a CDXML save and open', () => {
  const Z: Record<string, number> = { B: 5, C: 6, N: 7, O: 8, S: 16, Pd: 46 };

  it('keeps every bond display, and which end it starts at, turned and flipped', () => {
    const problems: string[] = [];
    for (const c of cases({ display: BOND_DISPLAYS, deg: ROTATIONS, flip: FLIPS })) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const p = turn({ x: 30, y: 0 }, c.deg, c.flip);
        const a = doc.addAtom(200, 200, Z.N), b = doc.addAtom(200 + p.x, 200 + p.y, Z.B);
        doc.addBond(a.id, b.id, 1, c.display);
      });
      const back = readCdxml(writeCdxml(doc)).doc;
      const bonds = [...back.bonds.values()];
      const from = bonds[0] && back.atoms.get(bonds[0].a1);
      if (bonds.length !== 1 || bonds[0].display !== c.display || from?.z !== Z.N) problems.push(`${caseName(c)}: ${bonds.map((b) => `${b.display} from ${back.atoms.get(b.a1)?.z}`).join(', ') || 'no bond'}`);
    }
    expect(problems).toEqual([]);
  });

  it('keeps every ring mix whole', () => {
    const problems: string[] = [];
    for (const c of cases({ mix: RING_MIXES, deg: ROTATIONS })) {
      const doc = new Doc();
      const n = c.mix.ring.length;
      doc.edit('Draw Ring', () => {
        const ids = c.mix.ring.map((el, i) => { const p = turn({ x: Math.cos((2 * Math.PI * i) / n) * 25, y: Math.sin((2 * Math.PI * i) / n) * 25 }, c.deg); return doc.addAtom(200 + p.x, 200 + p.y, Z[el]).id; });
        ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % n]));
      });
      const back = readCdxml(writeCdxml(doc)).doc;
      const els = [...back.atoms.values()].map((a) => a.z).sort((x, y) => x - y);
      if (back.bonds.size !== n || els.join() !== c.mix.ring.map((e) => Z[e]).sort((x, y) => x - y).join()) problems.push(caseName(c));
    }
    expect(problems).toEqual([]);
  });
});
