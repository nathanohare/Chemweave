// @vitest-environment jsdom
//
// Low-severity fixes in drawing and chemistry: radical ions that follow their atom, ring keys on
// a Tab-picked ring, the Benzene tool on a bold bond, chain drags from a tiny bond length,
// placeholders with a dot, the equation check reading what the equation reader reads, Markush
// copies with things stuck to a moved group, Clean Up wedges beside a dative bond, and the chair
// redraw telling groups apart.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Doc } from '../src/model';
import { placeRing, bondLength, chainPoints } from '../src/chem/chemgeom';
import { mathProblems } from '../src/document/math';
import { genericSites, buildVariant, drawCopies } from '../src/chem/markush';
import { POINTS } from '../src/editor/arrange';
import { keepStereo } from '../src/chem/cleanup';
import { ringStereocentre, viewRingOf, type ViewRing } from '../src/chem/ring-views';
import { Editor, ownSymbols } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { compoundSrc, pathKey, sourceAccess } from '../src/si/source-map';
import { valuesOf } from '../src/si/project';
import { tidyFocal, setFocal } from '../src/chem/focal';
import { circleRings } from '../src/chem/aromatic';

window.requestAnimationFrame = () => 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const L = 14;
const hexagon = (doc: Doc, cx = 0, cy = 0): number[] => Array.from({ length: 6 }, (_, i) => doc.addAtom(cx + Math.cos((i * Math.PI) / 3) * L, cy + Math.sin((i * Math.PI) / 3) * L).id);

describe('radical cation and anion symbols', () => {
  it('follow their atom when it moves', () => {
    const doc = new Doc();
    let n = 0;
    doc.edit('d', () => {
      n = doc.addAtom(100, 100, 7).id;
      // a methylamine radical cation (CH3NH2 loses an electron: [NH2.+]), its dot and sign beside the atom
      doc.addBond(n, doc.addAtom(114, 100, 6).id);
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 98.5, y1: 90, x2: 101.5, y2: 90 });
    });
    const s = [...doc.shapes.values()][0];
    const before = { x: (s.x1 + s.x2) / 2 - doc.atoms.get(n)!.x, y: (s.y1 + s.y2) / 2 - doc.atoms.get(n)!.y };
    doc.edit('move', () => doc.moveAtoms([n, ...[...doc.atoms.keys()].filter((i) => i !== n)], 40, 25));
    const t = [...doc.shapes.values()][0];
    expect((t.x1 + t.x2) / 2 - doc.atoms.get(n)!.x).toBeCloseTo(before.x, 6);
    expect((t.y1 + t.y2) / 2 - doc.atoms.get(n)!.y).toBeCloseTo(before.y, 6);
  });
  it('belong to the radical atom for the charge commands too, though a neighbour is nearer', () => {
    // the methylamine radical cation again ([CH3NH2]•+: the N carries the dot and the charge), its sign
    // not stuck to any atom (as in a drawing from an older version) and nearer the C than the N
    const doc = new Doc();
    let n = 0, c = 0;
    doc.edit('d', () => {
      n = doc.addAtom(100, 100, 7, { charge: 1, hideCharge: true, radical: 'doublet' }).id;
      c = doc.addAtom(114, 100, 6).id;
      doc.addBond(n, c);
    });
    let id = 0;
    doc.edit('s', () => { id = doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 106, y1: 95, x2: 109, y2: 95 }).id; });
    doc.edit('u', () => doc.updateShape(id, { pin: undefined }));
    const s = doc.shapes.get(id)!;
    expect(s.pin).toBeUndefined();
    expect(ownSymbols(doc, doc.atoms.get(n)!, ['RadicalCation']).map((x) => x.id)).toEqual([s.id]);
    expect(ownSymbols(doc, doc.atoms.get(c)!, ['RadicalCation'])).toEqual([]);
  });
});

describe('ring keys on a ring picked with Tab', () => {
  it('act on it with [, ] and \\, while Tab and Shift+Tab go on to the next or previous structure', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const r = hexagon(doc, 100, 100);
      r.forEach((id, k) => doc.addBond(id, r[(k + 1) % 6], 1));
      doc.addAtom(300, 300, 6);
    });
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
    ed.selectNextStructure(1);
    expect([...ed.sel.atoms]).toHaveLength(6);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const key = (c: string) => (ed as any).ringKey(c);
    expect(key('\\')).toBe('chair');
    // (Shift+Tab is Select the Previous Structure: it goes back, as Tab goes on)
    expect(key('Shift+Tab')).toBeNull();
    expect(key('Tab')).toBeNull();
  });
});

describe('Benzene tool on a bold single bond', () => {
  it('still makes three double bonds', () => {
    // benzene has three double bonds in a Kekule structure (IUPAC Gold Book, "Kekule structure")
    const doc = new Doc();
    doc.edit('d', () => {
      const ids = hexagon(doc);
      doc.addBond(ids[0], ids[1], 1, 'bold');
      placeRing(doc, ids.map((i) => ({ x: doc.atoms.get(i)!.x, y: doc.atoms.get(i)!.y })), { aromatic: true });
    });
    expect([...doc.bonds.values()].filter((b) => b.order === 2)).toHaveLength(3);
    expect(doc.bonds.size).toBe(6);
  });
  for (const display of ['bold', 'hashed', 'dashed', 'wedge', 'hashWedge', 'wavy', 'dative'] as const) {
    it(`makes three plain double bonds over a ${display} bond, as its preview shows`, () => {
      // three double bonds in benzene's Kekule structure (IUPAC Gold Book, "Kekule structure"), each
      // drawn as a double bond: a hashed, wedged or wavy double bond means nothing
      const doc = new Doc();
      doc.edit('d', () => {
        const ids = hexagon(doc);
        doc.addBond(ids[0], ids[1], 1, display);
        placeRing(doc, ids.map((i) => ({ x: doc.atoms.get(i)!.x, y: doc.atoms.get(i)!.y })), { aromatic: true });
      });
      const doubles = [...doc.bonds.values()].filter((b) => b.order === 2);
      expect(doubles).toHaveLength(3);
      expect(doubles.map((b) => b.display)).toEqual(['solid', 'solid', 'solid']);
    });
  }
});

describe('a chain drawn from a tiny bond length', () => {
  /** Two atoms `len` apart, and the first of them. */
  const bondOf = (doc: Doc, len: number): number => {
    let a = 0;
    doc.edit('d', () => { a = doc.addAtom(0, 0).id; doc.addBond(a, doc.addAtom(len, 0).id); });
    return a;
  };
  it('takes the style\'s bond length beside bonds a hundredth of a point long (no guide to go by)', () => {
    const doc = new Doc();
    const a = bondOf(doc, 0.01);
    expect(bondLength(doc, doc.atoms.get(a)!)).toBeCloseTo(doc.style.bondLength, 6);
  });
  it('matches a structure drawn on purpose at a fifth of the style\'s size', () => {
    const doc = new Doc();
    const small = doc.style.bondLength / 5;
    const a = bondOf(doc, small);
    expect(bondLength(doc, doc.atoms.get(a)!)).toBeCloseTo(small, 6);
  });
  it('draws a chain dragged across a whole page from that small structure to the end of the drag', () => {
    // (a US Letter page is 11 in = 792 pt long)
    const L5 = new Doc().style.bondLength / 5;
    const pts = chainPoints({ x: 0, y: 0 }, { x: 792, y: 0 }, L5);
    expect(792 - pts[pts.length - 1].x).toBeLessThan(L5);
  });
  it('makes a bounded number of bonds from an absurd length, so a drag stays quick', () => {
    // (a million points at a hundredth of a point would be a hundred million bonds)
    expect(chainPoints({ x: 0, y: 0 }, { x: 1e6, y: 0 }, 0.01).length).toBeLessThan(10_000);
  });
});

describe('a general-procedure placeholder with a dot', () => {
  it('is written and read as one key, not as nested keys', async () => {
    const f = new MemoryFolder('ui-lows');
    const walk = (d: string, root: string): void => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p, root);
        else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    const root = join(__dirname, 'fixtures', 'si-example');
    walk(root, root);
    const p = await SiProject.open(f);
    const c = p.compounds[0];
    const src = compoundSrc(c.id, 'procedure', `values.${pathKey('temp.')}`);
    expect(src).toBe(`c:${c.id}|procedure|values.temp%2E`);
    const access = sourceAccess(p, src)!;
    expect(access).not.toBeNull();
    await access.write('25 °C');
    expect(await access.read()).toBe('25 °C');
    const proc = valuesOf(c).procedure as { values?: Record<string, unknown> };
    expect(Object.keys(proc.values ?? {})).toContain('temp.');
    expect(Object.keys(proc.values ?? {})).not.toContain('temp');
  });
});

describe('the equation check', () => {
  it('flags an environment the reader does not know', () => {
    expect(mathProblems('\\begin{align} a \\end{align}').unknown).toEqual(['\\begin{align}', '\\end{align}']);
    expect(mathProblems('\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}').unknown).toEqual([]);
  });
  it('reads \\text as the reader does: its commands are typed text', () => {
    expect(mathProblems('\\text{a \\foo b} + x').unknown).toEqual([]);
    expect(mathProblems('\\text{a \\foo b} \\zzz').unknown).toEqual(['\\zzz']);
    expect(mathProblems('\\text{a} }').braces).toBe(true);
  });
  it('reads \\text with a space after it as the reader does: the space is the text, what follows is math', () => {
    expect(mathProblems('\\text \\foo').unknown).toContain('\\foo');
    expect(mathProblems('\\text {\\foo}').unknown).toContain('\\foo');
    expect(mathProblems('\\text\\foo').unknown).toEqual([]);
    expect(mathProblems('\\text}').braces).toBe(true);
  });
  it('flags \\begin without a name in braces, and a matrix ended with another name', () => {
    expect(mathProblems('\\begin x').unknown).toContain('\\begin');
    expect(mathProblems('\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}').unknown).toEqual(['\\end{bmatrix}']);
  });
  it('checks a long run of unclosed \\begin{ in one pass', () => {
    const src = '\\begin{'.repeat(20000);
    const t0 = performance.now();
    const got = mathProblems(src);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(got.braces).toBe(true);
  });
  it('reads a backslash before a newline as a command, as the reader does', () => {
    // (it is shown as typed, so it is flagged once, not skipped)
    expect(mathProblems('a \\\n b').unknown).toEqual(['\\\n']);
    // (a CRLF line break is the same line break: no raw carriage return in what is shown)
    expect(mathProblems('a \\\r\n b').unknown).toEqual(['\\\n']);
    expect(mathProblems('\\begin{al\r\nign} a').unknown.join('')).not.toContain('\r');
    expect(mathProblems('\\{ x \\}').braces).toBe(false);
  });
});

describe('Expand Generic Structure with a lone pair on a moved group', () => {
  it('keeps the lone pair on its atom in each copy', () => {
    const doc = new Doc();
    let o = 0, ring: number[] = [];
    doc.edit('d', () => {
      ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      const p = doc.addAtom(0, 0, 0, { multi: [ring[1], ring[4]], variable: true, ringOf: ring });
      // a hydroxyl on a variable attachment (phenol, C6H6O) with a lone pair drawn above its O
      o = doc.addAtom(-L, -L, 0, { label: 'OH' }).id;
      doc.addBond(p.id, o);
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: -L - 3, y1: -L - 6, x2: -L + 3, y2: -L - 6 });
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const ids = [...doc.atoms.keys()];
    const v = buildVariant(doc, ids, sites, [ring[4]]);
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, ids, [v], { right: 100, top: 0 }, () => POINTS); });
    const pairs = [...doc.shapes.values()];
    expect(pairs).toHaveLength(2);
    const copyO = made[0].map((i) => doc.atoms.get(i)!).find((a) => a.label === 'OH')!;
    const mine = pairs.find((s) => s.pin && s.pin.ref[0] === copyO.id)!;
    const at = { x: (mine.x1 + mine.x2) / 2, y: (mine.y1 + mine.y2) / 2 };
    // it sits where it did against its atom: six points above it, turned with the group
    expect(Math.hypot(at.x - copyO.x, at.y - copyO.y)).toBeCloseTo(6, 1);
  });
});

describe('Expand Generic Structure with a lone pair on an N-methyl group', () => {
  it('keeps the lone pair where it was against the N–CH3 bond, whatever order the atoms are given in', () => {
    // an N-methylamino group (–NHCH3) on a variable attachment, a lone pair drawn on its N
    const doc = new Doc();
    let n = 0, me = 0, p = 0, ring: number[] = [];
    doc.edit('d', () => {
      ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      p = doc.addAtom(0, 0, 0, { multi: [ring[1], ring[4]], variable: true, ringOf: ring }).id;
      n = doc.addAtom(-L, -L, 7).id;
      doc.addBond(p, n);
      me = doc.addAtom(-2 * L, -L, 6).id;
      doc.addBond(n, me);
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: -L - 3, y1: -L - 6, x2: -L + 3, y2: -L - 6 });
    });
    const angle = (from: { x: number; y: number }, to: { x: number; y: number }, at: { x: number; y: number }) => {
      const t = Math.atan2(at.y - from.y, at.x - from.x) - Math.atan2(to.y - from.y, to.x - from.x);
      return ((t * 180) / Math.PI + 720) % 360;
    };
    const mid = (s: { x1: number; y1: number; x2: number; y2: number }) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
    const src = [...doc.shapes.values()][0];
    const want = angle(doc.atoms.get(n)!, doc.atoms.get(me)!, mid(src));
    const sites = genericSites(doc, doc.atoms.keys());
    // (the group's atoms first, as a selection may give them)
    const ids = [n, me, ...ring, p];
    const v = buildVariant(doc, ids, sites, [ring[4]]);
    let made: number[][] = [];
    doc.edit('c', () => { made = drawCopies(doc, ids, [v], { right: 100, top: 0 }, () => POINTS); });
    const copyN = made[0].map((i) => doc.atoms.get(i)!).find((a) => a.z === 7)!;
    const copyMe = doc.neighbors(copyN.id).find((a) => doc.degree(a.id) === 1)!;
    const pair = [...doc.shapes.values()].find((s) => s.pin && s.pin.ref[0] === copyN.id)!;
    expect(angle(copyN, copyMe, mid(pair))).toBeCloseTo(want, 3);
  });
});

describe('Clean Up Structure beside a dative bond', () => {
  /** The bonds keepStereo turns over when the layout of `ids` is seen in a mirror. */
  const mirrored = (doc: Doc, ids: number[]): number[] | undefined => {
    const before = ids.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }));
    return keepStereo(doc, ids, before, before.map((p) => ({ x: -p.x, y: p.y })))?.map(([id]) => id).sort();
  };
  it('turns over the wedge of a coordinated amine N whose N→Cu bond is one of its four, when a layout mirrors it', () => {
    // N-methylethanamine bonded to copper by its N: the N holds H, CH3, C2H5 and the metal, four
    // different groups held in place, a stereogenic center while bound (IUPAC Gold Book, "chirality
    // centre"); its H is implicit, so the dative bond is one of the three drawn neighbors that set
    // the wedge's handedness
    const doc = new Doc();
    const ids: number[] = [];
    let wedge = 0;
    doc.edit('d', () => {
      const n = doc.addAtom(0, 0, 7).id, me = doc.addAtom(0, -14, 6).id, c1 = doc.addAtom(12, 7, 6).id, c2 = doc.addAtom(24, 0, 6).id, cu = doc.addAtom(-12, 7, 29).id;
      wedge = doc.addBond(n, me, 1, 'wedge').id;
      doc.addBond(n, c1); doc.addBond(c1, c2);
      doc.addBond(n, cu, 1, 'dative');
      ids.push(n, me, c1, c2, cu);
    });
    expect(mirrored(doc, ids)).toEqual([wedge]);
  });
  it('turns over the wedges of a pentacoordinate silicon held by an N→Si bond, when a layout mirrors it', () => {
    // a silane with a 2-(dimethylaminomethyl)phenyl group whose N binds back to the Si, making it
    // five-coordinate (Chuit, Corriu, Reyé, Young, Chem. Rev. 1993, 93, 1371): Si holds CH3, H,
    // 1-naphthyl (its first carbon drawn) and the aryl, four covalent bonds; the N→Si bond is no
    // part of the four its wedges are read against
    const doc = new Doc();
    const ids: number[] = [];
    let wedges: number[] = [];
    doc.edit('d', () => {
      const si = doc.addAtom(0, 0, 14).id, me = doc.addAtom(0, -14, 6).id, h = doc.addAtom(4, 13, 1).id, np = doc.addAtom(13, -5, 6).id;
      const c1 = doc.addAtom(-12, 7, 6).id, c2 = doc.addAtom(-24, 0, 6).id, ch2 = doc.addAtom(-24, -14, 6).id, n = doc.addAtom(-12, -18, 7).id;
      wedges = [doc.addBond(si, me, 1, 'wedge').id, doc.addBond(si, h, 1, 'hashWedge').id];
      doc.addBond(si, np); doc.addBond(si, c1); doc.addBond(c1, c2, 2); doc.addBond(c2, ch2); doc.addBond(ch2, n);
      doc.addBond(n, si, 1, 'dative');
      ids.push(si, me, h, np, c1, c2, ch2, n);
    });
    expect(mirrored(doc, ids)).toEqual([...wedges].sort());
  });
  it('reads a chelate ring closed by O→Cu as a ring: its C=C is not straightened by mirroring one end', () => {
    // an acetylacetonate (acac) ligand on copper, Cu–O–C(CH3)=CH–C(CH3)=O→Cu, a six-membered chelate
    // ring (IUPAC Red Book 2005, IR-9.2.3, chelation); a double bond in a ring under eight atoms can't
    // be turned cis/trans, so a layout that seems to is left alone
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('d', () => {
      const at = (k: number, z: number) => doc.addAtom(14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3), z).id;
      const cu = at(0, 29), o1 = at(1, 8), c2 = at(2, 6), c3 = at(3, 6), c4 = at(4, 6), o5 = at(5, 8);
      const me2 = doc.addAtom(-14, 24.2, 6).id, me4 = doc.addAtom(-14, -24.2, 6).id;
      doc.addBond(cu, o1); doc.addBond(o1, c2); doc.addBond(c2, c3, 2); doc.addBond(c3, c4); doc.addBond(c4, o5, 2);
      doc.addBond(o5, cu, 1, 'dative');
      doc.addBond(c2, me2); doc.addBond(c4, me4);
      ids.push(cu, o1, c2, c3, c4, o5, me2, me4);
    });
    const before = ids.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }));
    // a layout with the ring's O1 put across the C2=C3 bond's line (as if trans)
    const after = before.map((p) => ({ ...p }));
    const [p, q] = [before[2], before[3]];
    const u = { x: q.x - p.x, y: q.y - p.y }, l = Math.hypot(u.x, u.y);
    const d = { x: before[1].x - p.x, y: before[1].y - p.y }, t = (d.x * u.x + d.y * u.y) / (l * l);
    after[1] = { x: p.x + 2 * t * u.x - d.x, y: p.y + 2 * t * u.y - d.y };
    const laid = after.map((x) => ({ ...x }));
    expect(keepStereo(doc, ids, before, after)).toEqual([]);
    expect(after).toEqual(laid);
  });
});

describe('chair redraw tells groups apart', () => {
  /** A cyclohexane ring with what `build` adds to its first atom: its view ring and that atom. */
  const ringWith = (build: (doc: Doc, at: number, x: number, y: number) => void): { doc: Doc; vr: ViewRing; at: number } => {
    const doc = new Doc();
    const ring: number[] = [];
    doc.bulk(() => {
      for (let k = 0; k < 6; k++) { const t = (-90 + 60 * k) * Math.PI / 180; ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id); }
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
      build(doc, ring[0], 200, 186);
    });
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    return { doc, vr: got.ring, at: ring[0] };
  };
  const ethyl = (doc: Doc, from: number, x: number, y: number): void => { const c = doc.addAtom(x, y, 6).id; doc.addBond(from, c); doc.addBond(c, doc.addAtom(x, y - 14, 6).id); };
  const vinyl = (doc: Doc, from: number, x: number, y: number): void => { const c = doc.addAtom(x, y, 6).id; doc.addBond(from, c); doc.addBond(c, doc.addAtom(x, y - 14, 6).id, 2); };
  const hydrogen = (isotope = 0) => (doc: Doc, from: number, x: number, y: number): void => { doc.addBond(from, doc.addAtom(x, y, 1, { isotope }).id); };
  const both = (a: typeof ethyl, b: typeof ethyl) => (doc: Doc, from: number, x: number, y: number): void => { a(doc, from, x - 20, y); b(doc, from, x + 20, y); };

  it('an ethyl and a vinyl on one carbon are different groups', () => {
    const { doc, vr, at } = ringWith(both(ethyl, vinyl));
    expect(ringStereocentre(doc, vr, at)).toBe(true);
  });
  it('two ethyls on one carbon are the same group', () => {
    const { doc, vr, at } = ringWith(both(ethyl, ethyl));
    expect(ringStereocentre(doc, vr, at)).toBe(false);
  });
  it('an explicit H and a D are different groups; two explicit H are not', () => {
    const a = ringWith(both(hydrogen(), hydrogen(2)));
    expect(ringStereocentre(a.doc, a.vr, a.at)).toBe(true);
    const b = ringWith(both(hydrogen(), hydrogen()));
    expect(ringStereocentre(b.doc, b.vr, b.at)).toBe(false);
  });
  /** A straight chain of `n` carbons (zigzag), ending in `end` (an element number) when given. */
  const chain = (n: number, end?: number) => (doc: Doc, from: number, x: number, y: number): void => {
    let prev = from;
    for (let k = 0; k < n; k++) { const c = doc.addAtom(x + (k % 2) * 6, y - 12 * k, 6).id; doc.addBond(prev, c); prev = c; }
    if (end) doc.addBond(prev, doc.addAtom(x, y - 12 * n, end).id);
  };
  it('an n-nonyl and an n-decyl on one carbon are different groups, however long', () => {
    // (C9H19 and C10H21 differ only at their far ends, nine and ten bonds from the ring)
    const { doc, vr, at } = ringWith(both(chain(9), chain(10)));
    expect(ringStereocentre(doc, vr, at)).toBe(true);
    const same = ringWith(both(chain(10), chain(10)));
    expect(ringStereocentre(same.doc, same.vr, same.at)).toBe(false);
  });
  it('a 10-hydroxydecyl and a 10-fluorodecyl on one carbon are different groups', () => {
    const { doc, vr, at } = ringWith(both(chain(10, 8), chain(10, 9)));
    expect(ringStereocentre(doc, vr, at)).toBe(true);
  });
  it('an ethyl and an ethyl radical (•CH2CH2–) on one carbon are different groups', () => {
    const radical = (doc: Doc, from: number, x: number, y: number): void => { ethyl(doc, from, x, y); doc.updateAtom([...doc.atoms.keys()].pop()!, { radical: 'doublet' }); };
    const { doc, vr, at } = ringWith(both(ethyl, radical));
    expect(ringStereocentre(doc, vr, at)).toBe(true);
  });
  it('a lone H typed as the label H is no stereocenter either', () => {
    const typed = (doc: Doc, from: number, x: number, y: number): void => { doc.addBond(from, doc.addAtom(x, y, 1, { label: 'H' }).id); };
    const { doc, vr, at } = ringWith(typed);
    expect(ringStereocentre(doc, vr, at)).toBe(false);
  });
  it('a lone explicit H is no stereocenter (the carbon is a CH2)', () => {
    const { doc, vr, at } = ringWith(hydrogen());
    expect(ringStereocentre(doc, vr, at)).toBe(false);
  });
});

describe('circling aromatic rings in a five-membered ring with a ring anion', () => {
  /** A five-membered ring with C=C bonds at 1-2 and 3-4, its atom 0 made by `first`. */
  const fiveRing = (first: (doc: Doc, x: number, y: number) => number): Doc => {
    const doc = new Doc();
    doc.edit('d', () => {
      const r = Array.from({ length: 5 }, (_, i) => {
        const x = 14 * Math.cos((i * 2 * Math.PI) / 5), y = 14 * Math.sin((i * 2 * Math.PI) / 5);
        return i === 0 ? first(doc, x, y) : doc.addAtom(x, y, 6).id;
      });
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 5], i === 1 || i === 3 ? 2 : 1));
    });
    return doc;
  };
  it('circles cyclopentadienide, whose C⁻ has its lone pair in a p orbital', () => {
    // C5H5⁻: six π electrons over five p orbitals, aromatic (IUPAC Gold Book, "Hückel (4n + 2) rule")
    const doc = fiveRing((d, x, y) => d.addAtom(x, y, 6, { charge: -1 }).id);
    let n = 0;
    doc.edit('c', () => { n = circleRings(doc, []); });
    expect(n).toBe(1);
  });
  it('does not circle 1,1-dimethylborol-1-uide, whose four-coordinate B⁻ is sp3', () => {
    // the B⁻ holds four σ bonds (two ring C, two CH3) and has no p orbital in the ring, so the ring
    // of p orbitals Hückel's rule needs is broken (IUPAC Gold Book, "Hückel (4n + 2) rule")
    const doc = fiveRing((d, x, y) => {
      const b = d.addAtom(x, y, 5, { charge: -1 }).id;
      d.addBond(b, d.addAtom(x + 10, y - 8, 6).id); d.addBond(b, d.addAtom(x + 10, y + 8, 6).id);
      return b;
    });
    let n = -1;
    doc.edit('c', () => { n = circleRings(doc, []); });
    expect(n).toBe(0);
  });
});

describe('Delete a bond of a focal ring', () => {
  it('lets go of the whole focal point, counted once', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('d', () => {
      ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(Math.cos((i * 2 * Math.PI) / 5) * L, Math.sin((i * 2 * Math.PI) / 5) * L).id);
      ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 5]));
      setFocal(doc, ring);
    });
    let lost = 0;
    doc.beforeCommit = (before) => { lost += tidyFocal(doc, before); };
    doc.edit('del', () => doc.removeBond(doc.bondBetween(ring[0], ring[1])!.id));
    expect(ring.filter((id) => doc.atoms.get(id)!.focal)).toEqual([]);
    expect(lost).toBe(1);
  });
});
