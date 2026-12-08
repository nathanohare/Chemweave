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
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { compoundSrc, pathKey, sourceAccess } from '../src/si/source-map';
import { valuesOf } from '../src/si/project';
import { tidyFocal, setFocal } from '../src/chem/focal';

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
});

describe('ring keys on a ring picked with Tab', () => {
  it('act on it, while Tab itself goes on to the next structure', () => {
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
    expect(key('Shift+Tab')).toBe('chair');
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
});

describe('a chain drawn from a tiny bond length', () => {
  it('matches no less than a quarter of the style\'s bond length, and has a bounded number of bonds', () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('d', () => { a = doc.addAtom(0, 0).id; doc.addBond(a, doc.addAtom(0.01, 0).id); });
    const len = bondLength(doc, doc.atoms.get(a)!);
    expect(len).toBeGreaterThanOrEqual(doc.style.bondLength * 0.25);
    expect(chainPoints({ x: 0, y: 0 }, { x: 1e6, y: 0 }, 0.01).length).toBeLessThanOrEqual(201);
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
  it('reads a backslash before a newline as a command, as the reader does', () => {
    // (it is shown as typed, so it is flagged once, not skipped)
    expect(mathProblems('a \\\n b').unknown).toEqual(['\\\n']);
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

describe('Clean Up Structure beside a dative bond', () => {
  it('turns over the wedges of a center that has a dative bond too, when a layout mirrors it', () => {
    // L-alanine, (S)-2-aminopropanoic acid (CAS 56-41-7), its amine N also bonded dative to a zinc ion
    // (a coordination bond is no part of the carbon's valence)
    const doc = new Doc();
    const ids: number[] = [];
    let wedges: number[] = [];
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6).id, n = doc.addAtom(-12, 7, 7).id, me = doc.addAtom(0, -14, 6).id, co = doc.addAtom(12, 7, 6).id, h = doc.addAtom(-3, 12, 1).id;
      const zn = doc.addAtom(-30, 20, 30).id;
      wedges = [doc.addBond(c, n, 1, 'wedge').id, doc.addBond(c, h, 1, 'hashWedge').id];
      doc.addBond(c, me); doc.addBond(c, co);
      doc.addBond(n, zn, 1, 'dative'); doc.addBond(c, zn, 1, 'dative');
      ids.push(c, n, me, co, h, zn);
    });
    const before = ids.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }));
    // the same layout seen in a mirror
    const after = before.map((p) => ({ x: -p.x, y: p.y }));
    const turned = keepStereo(doc, ids, before, after);
    expect(turned?.map(([id]) => id).sort()).toEqual([...wedges].sort());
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
  it('a lone explicit H is no stereocenter (the carbon is a CH2)', () => {
    const { doc, vr, at } = ringWith(hydrogen());
    expect(ringStereocentre(doc, vr, at)).toBe(false);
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
