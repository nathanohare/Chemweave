// @vitest-environment jsdom
//
// The sixteen medium findings of the chemistry sweep's second group (chemweavecoordinators #2612):
// labels read wrongly or slowly, what a file keeps of an oxoanion's bond, what Cut takes with a
// frame, the repeat brackets and stereo groups of generic copies, and the π orbitals of a system
// with no plane of its own.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/arrange';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { emptyTable } from '../src/table';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { metalFormula } from '../src/chem/elements';
import { bondHapto } from '../src/chem/hapto';
import { rowMolfiles, substituted } from '../src/chem/rgroup';
import { copyVariant, drawCopies } from '../src/chem/markush';
import { bracketsUnsettled } from '../src/chem/bracket-refit';
import { plainMeasure } from '../src/chem/reaction';
import { piSystems } from '../src/chem/pi-system';
import { solutionOf, putPi, redrawPi } from '../src/chem/pi-orbitals';
import { repeatGroups } from '../src/chem/polymer';
import { isPolymer, polymerForm } from '../src/chem/polymer-smiles';
import { leftOutStereo } from '../src/chem/left-out-stereo';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** A molfile as the one SMILES the chemistry everyone writes has. */
const canon = (molblock: string): string => { const m = RDKit.get_mol(molblock); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** An editor on a drawing, with the Select tool. */
function editorOn(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return { doc, ed, r };
}

/** A drawing of one atom with this label, with `bonds` bonds drawn on it. */
function drawn(text: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, id);
  });
  return { doc, id };
}
/** What a label stands for, as the chemistry engine writes it. */
const reads = (text: string, bonds = 0): string => { const { doc } = drawn(text, bonds); return canon(toMolfile(doc, doc.atoms.keys()).molblock); };

describe('a label of a metal with its groups spelled before the donor atom', () => {
  it('reads a benzyl after two butyls as a group on the phosphorus', () => {
    // (chloro(tri-tert-butylphosphine)gold(I) and its benzyl: the P carries the groups, PubChem CID 11526890 for ClAuPtBu3)
    expect(reads('ClAuPtBu2Bn')).toBe(reads('ClAu(PtBu2Bn)'));
    expect(reads('ClAuPtBu2(Bn)')).toBe(reads('ClAu(PtBu2Bn)'));
    expect(reads('PdPtBu2Bn')).toBe(reads('Pd(PtBu2Bn)'));
    // (the spellings that were already read as the phosphine still are)
    expect(reads('ClAuPtBu2Me')).toBe(reads('ClAu(PtBu2Me)'));
    expect(reads('ClAuPtBu3')).toBe(reads('ClAu(PtBu3)'));
  });
  it('reads a hydride of platinum with ligands after it as the platinum it names', () => {
    // (a hydrido(butyl)bis(trimethylphosphine)platinum: the H and the butyl are on the metal, and Bu
    // on its own is the straight chain, as everywhere else in a label; IUPAC Red Book 2005, IR-9.2.2)
    expect(reads('HPtBu(PMe3)2')).toBe(reads('HPt(Bu)(PMe3)2'));
    expect(reads('HPtBu(PMe3)2')).not.toBe(reads('HPt(tBu)(PMe3)2'));
    // (a phosphine whose own groups are all written stays one)
    expect(reads('HPtBu3')).toBe(reads('(HPtBu3)'));
    expect(reads('HPtBu2')).toBe(reads('(HPtBu2)'));
  });
  it('is read quickly when thousands of ethylenes are written on the metal', () => {
    // (before: the label was gone through from its start again for every group in brackets, so four
    // times as many took sixteen times as long; the test asks how the time grows with the label, so
    // it says the same thing on a busy machine as on a quiet one)
    const took = (n: number): number => {
      const at = performance.now();
      metalFormula(`Pt+${'(C2H4)'.repeat(n)}`);
      return Math.max(1, performance.now() - at);
    };
    expect(took(8000) / took(2000)).toBeLessThan(12);
    // (and the ethylenes are still read as ligands of their own)
    expect(labelGraph('KPtCl3(C2H4)', 0)).toBeNull();
    expect(reads('Pt(C2H4)Cl2')).toBe(reads('PtCl2(C2H4)'));
  });
  it('is read quickly when thousands of halides are written on the metal', () => {
    // (before: the items before each one were gone through again for every item, so four times as
    // many took sixteen times as long)
    const took = (n: number): number => {
      const at = performance.now();
      labelGraph(`Pd${'F'.repeat(n)}`, 1);
      return Math.max(1, performance.now() - at);
    };
    expect(took(8000) / took(2000)).toBeLessThan(12);
    // (a carboxylate written inside a label is still read as one)
    expect(reads('PhI(O2CMe)2')).toBe(reads('PhI(OAc)2'));
  });
});

describe('a file made of a drawing with a label that is an ion of its own', () => {
  it('writes the metal\'s coordination bond from one of the oxygens', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const cu = doc.addAtom(0, 0, 29).id, an = doc.addAtom(20, 0, 6, { label: 'SeO4^2-' }).id;
      doc.addBond(an, cu, 1, 'solid');
    });
    const lines = toMolfile(doc, doc.atoms.keys()).molblock.split('\n');
    const atoms = lines.filter((l) => /^ *-?[\d.]+ +-?[\d.]+ +-?[\d.]+ [A-Z]/.test(l)).map((l) => l.trim().split(/ +/)[3]);
    const coord = lines.map((l) => /^ *(\d+) +(\d+) +9 +\d+ *$/.exec(l)).find(Boolean)!;
    expect(coord, 'the coordination bond').toBeTruthy();
    // (from an oxygen of the selenate, never from the selenium they all stand on)
    expect(atoms[Number(coord[1]) - 1]).toBe('O');
    expect(atoms[Number(coord[2]) - 1]).toBe('Cu');
  });
});

describe('a structure with brackets drawn round part of it', () => {
  it('is weighed as the molecule it is where a whole one is drawn inside the brackets', () => {
    const doc = new Doc();
    let meoh: number[] = [];
    doc.edit('Draw', () => {
      let last = -1;
      for (let k = 0; k < 6; k++) { const a = doc.addAtom(20 + 20 * k, 0, 6).id; if (last >= 0) doc.addBond(last, a); last = a; }
      const c = doc.addAtom(60, 40, 6).id, o = doc.addAtom(80, 40, 8).id;
      doc.addBond(c, o);
      meoh = [c, o];
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 50, y1: 60, x2: 50, y2: -30 });
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 110, y1: -30, x2: 110, y2: 60, repeat: 'n' });
    });
    const groups = repeatGroups(doc);
    // (the chain through the brackets is the polymer; the methanol drawn inside them is a molecule of its own)
    expect(isPolymer([...doc.atoms.keys()], groups)).toBe(true);
    expect(isPolymer(meoh, groups)).toBe(false);
    expect(polymerForm(doc, meoh, [], groups)).toBeNull();
  });
});

describe('a table row whose group is drawn, not typed', () => {
  it('keeps a metal held between rings with its rings', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('core', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id, r = doc.addAtom(28, 0, 6, { label: 'R1' }).id;
      doc.addBond(a, b);
      doc.addBond(b, r);
      ids = [a, b, r];
    });
    const rows = rowMolfiles(doc, ids, ['R1'], [{ values: [ferrocenyl()] }]);
    const row = rows[0]!;
    expect(row).not.toBeNull();
    // (the iron is held to every carbon of both rings, so a fragment keeps the rings with it)
    const metal = new Set(row.joins.map(([m]) => m));
    expect(metal.size).toBe(1);
    expect(row.joins.length).toBe(10);
    // (and the same group put in by hand is weighed the same way)
    expect(substituted(doc, ids, { R1: ferrocenyl() }).joins.length).toBe(10);
  });
});

/** A ferrocenyl drawn as a group: iron between two circled five-rings, with an attachment point on one ring. */
function ferrocenyl(): { drawing: ReturnType<Doc['contents']> } {
  const d = new Doc();
  d.edit('Draw', () => {
    const fe = d.addAtom(0, 0, 26).id;
    let first: number[] = [];
    for (const dy of [-30, 30]) {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) { const t = ((-90 + i * 72) * Math.PI) / 180; ring.push(d.addAtom(Math.cos(t) * 12, Math.sin(t) * 5 + dy, 6).id); }
      for (let i = 0; i < 5; i++) d.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(d, fe, ring);
      if (!first.length) first = ring;
    }
    d.addBond(first[0], d.addAtom(0, -48, 0, { attach: 'Star' }).id);
  });
  return { drawing: d.contents() };
}

describe('the copies Expand Generic Structure draws', () => {
  it('gives each copy of a racemic center a stereo group of its own', () => {
    const v = new Doc();
    v.edit('core', () => {
      const c = v.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }).id;
      for (const [x, y, z] of [[14, 0, 6], [-14, 0, 8], [0, 14, 17]] as const) v.addBond(c, v.addAtom(x, y, z).id, 1);
    });
    const doc = new Doc();
    doc.edit('copies', () => { copyVariant(doc, v, 0, 0); copyVariant(doc, v, 100, 0); });
    const groups = [...doc.atoms.values()].flatMap((a) => (a.enhStereo ? [`${a.enhStereo.type}${a.enhStereo.group}`] : []));
    // (two copies of one racemate are two mixtures, not one group holding both centers)
    expect(new Set(groups).size).toBe(2);
    expect(groups.sort()).toEqual(['and1', 'and2']);
  });

  it('says to check the repeat brackets where a copy\'s could not be put round its own atoms', () => {
    /** A chain of six carbons with repeat brackets round the middle two. */
    const source = () => {
      const doc = new Doc();
      const ids = doc.edit('Draw', () => {
        const at: number[] = [];
        let last = -1;
        for (let k = 0; k < 6; k++) { const a = doc.addAtom(20 * k, 0, 6).id; if (last >= 0) doc.addBond(last, a); at.push(a); last = a; }
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 30, y1: 20, x2: 30, y2: -20 });
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 70, y1: -20, x2: 70, y2: 20, repeat: 'n' });
        return at;
      });
      return { doc, ids };
    };
    /** The same chain as the variant draws it: as it was, or with the two atoms the brackets were round thrown to opposite corners. */
    const variant = (thrown: boolean) => {
      const v = new Doc();
      v.edit('Draw', () => {
        const xy = thrown ? [[0, 0], [20, 0], [-80, 60], [200, -60], [80, 0], [100, 0]] : [[0, 0], [20, 0], [40, 0], [60, 0], [80, 0], [100, 0]];
        let last = -1;
        for (let k = 0; k < 6; k++) { const a = v.addAtom(xy[k][0], xy[k][1], 6).id; if (last >= 0) v.addBond(last, a); last = a; }
      });
      return v;
    };
    for (const thrown of [false, true]) {
      const { doc, ids } = source(), m = plainMeasure(doc);
      doc.edit('Expand Generic Structure', () => { drawCopies(doc, ids, [variant(thrown)], { right: 200, top: 0 }, () => m); });
      // (the copy whose brackets no place keeps is said to be unsettled, so the command says to check them)
      expect(bracketsUnsettled(doc), thrown ? 'thrown apart' : 'as it was').toBe(thrown);
    }
  });
});

describe('a carbon that shows its own hydrogen', () => {
  it('keeps the H-Dot the carbon was given', () => {
    const { doc } = editorOn();
    let c = 0;
    doc.edit('Draw', () => {
      c = doc.addAtom(0, 0, 6, { hDot: 'dot' }).id;
      for (const [x, y] of [[14, 0], [-14, 0], [0, 14]] as const) doc.addBond(c, doc.addAtom(x, y, 6).id, 1);
    });
    doc.edit('Show Carbon', () => doc.updateAtom(c, { showCarbon: true }));
    // (the mark is kept, so the configuration is there again once the hydrogen is hidden)
    expect(doc.atoms.get(c)!.hDot).toBe('dot');
    doc.edit('Hide Carbon', () => doc.updateAtom(c, { showCarbon: undefined }));
    expect(doc.atoms.get(c)!.hDot).toBe('dot');
  });
});

describe('attachment points put on one atom', () => {
  it('gives the hydrogens back whatever order they are taken off in', () => {
    for (const order of ['first', 'last'] as const) {
      const { doc, ed } = editorOn();
      const n = doc.edit('Draw', () => {
        const c = doc.addAtom(100, 100, 6).id, x = doc.addAtom(120, 100, 7, { label: 'NH3+', charge: 1 }).id;
        doc.addBond(c, x);
        return x;
      });
      ed.setAttachPoint(n, 'Star');
      ed.setAttachPoint(n, 'Star');
      const points = [...doc.atoms.values()].filter((a) => a.attach).map((a) => a.id);
      expect(points, order).toHaveLength(2);
      for (const id of order === 'first' ? points : [...points].reverse()) ed.setAttachPoint(id, null, true);
      expect(doc.atoms.get(n)!.label, order).toBe('NH3+');
    }
  });
});

describe('Cut on a plain frame drawn round a table', () => {
  it('leaves the structures in the table\'s cells where the table is', () => {
    const { doc, ed, r } = editorOn();
    const t = emptyTable(2, 2, 10);
    const lay = r.tableLayout(t);
    let tid = 0, frame = 0, ids: number[] = [];
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
      const a = doc.addAtom(cx - 7, cy, 6).id, b = doc.addAtom(cx + 7, cy, 6).id;
      doc.addBond(a, b, 1);
      ids = [a, b];
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: lay.width + 10, y2: lay.height + 10, frame: { atoms: [], captions: [], arrows: [], shapes: [tid], padX: 4, padY: 4, fit: false } }).id;
    });
    ed.sel = { ...sel(), shapes: new Set([frame]) };
    const { took } = ed.cutTargets();
    // (the table stays, so the structures in its cells stay with it)
    expect(took.shapes.has(tid)).toBe(false);
    for (const id of ids) expect(took.atoms.has(id)).toBe(false);
  });
});

describe('a square planar complex drawn with its charges apart', () => {
  it('tells cis from trans, as the neutral drawing does', () => {
    /** cis or trans PtCl2(NH3)2, with the charges apart or on nobody. */
    const marks = (cis: boolean, apart: boolean): string => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const m = doc.addAtom(0, 0, 78, apart ? { charge: -2 } : {}).id;
        const at = [[20, 0], [-20, 0], [0, 20], [0, -20]] as const;
        (cis ? ['Cl', 'Cl', 'N', 'N'] : ['Cl', 'N', 'Cl', 'N']).forEach((k, i) => {
          const a = doc.addAtom(at[i][0], at[i][1], k === 'Cl' ? 17 : 7, k === 'N' ? (apart ? { charge: 1, label: 'NH3+' } : { label: 'NH3' }) : {}).id;
          doc.addBond(m, a, 1, 'solid');
        });
      });
      return leftOutStereo(toMolfile(doc, doc.atoms.keys()).molblock);
    };
    // (cisplatin and transplatin are different compounds: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 27.3.4)
    expect(marks(true, true)).not.toBe('');
    expect(marks(true, true)).not.toBe(marks(false, true));
    // (drawn either way, the same pair of compounds comes out with the same marks)
    expect(marks(true, true)).toBe(marks(true, false));
    expect(marks(false, true)).toBe(marks(false, false));
  });
});

describe('the π orbitals of a system with no plane of its own', () => {
  /** Ethylene, as two carbons with a double bond; `depth`: how far its ends are turned out of the page. */
  function ethylene(depth = 0): { doc: Doc; atoms: number[] } {
    const doc = new Doc();
    const atoms = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id;
      doc.addBond(a, b, 2);
      if (depth) { doc.updateAtom(a, { depth: -depth }); doc.updateAtom(b, { depth }); }
      return [a, b];
    });
    return { doc, atoms };
  }
  const put = (doc: Doc, atoms: number[], side: boolean): void => {
    const got = piSystems(doc, atoms);
    if (typeof got === 'string') throw new Error(got);
    doc.edit('π Molecular Orbitals', () => { putPi(doc, got[0], { look: 'shaded', size: 12, level: 0, side }); });
  };
  const parts = (doc: Doc) => [...doc.shapes.values()].filter((s) => s.orb?.kind === 'pi');
  const ups = (doc: Doc): number[][] => [...new Set(parts(doc).map((s) => JSON.stringify(s.orb!.up)).filter((u) => u !== 'undefined'))].map((u) => JSON.parse(u) as number[]);

  it('stands the lobes up the page in a side view however the drawing is tilted', () => {
    const flat = ethylene();
    put(flat.doc, flat.atoms, true);
    const [up] = ups(flat.doc);
    for (const depth of [0.3, 1, 3]) {
      const tilted = ethylene(depth);
      put(tilted.doc, tilted.atoms, true);
      // (the lobes are square to the bond on the page, as they are on the flat drawing, never along it)
      expect(ups(tilted.doc), `depth ${depth}`).toEqual([up]);
    }
  });

  it('works out which way the orbitals point again when it is shown at its true angle', () => {
    const { doc, atoms } = ethylene();
    put(doc, atoms, true);
    doc.edit('Turn', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { depth: (a.y - 0) * 0 + (id === atoms[0] ? -4 : 4) }); } });
    doc.edit('True Angle', () => { redrawPi(doc, parts(doc), { side: false }); });
    const [up] = ups(doc);
    const a = doc.atoms.get(atoms[0])!, b = doc.atoms.get(atoms[1])!;
    const bond = [b.x - a.x, b.y - a.y, (b.depth ?? 0) - (a.depth ?? 0)];
    const len = Math.hypot(...bond), u = bond.map((v) => v / len);
    // (square to the bond, and the side of it that faces the reader: not the axis the side view left,
    // which says nothing about where the p orbitals point once the drawing has been turned)
    expect(Math.abs(up[0] * u[0] + up[1] * u[1] + up[2] * u[2])).toBeLessThan(0.02);
    expect(up[2]).toBeGreaterThan(0.5);
  });

  it('says that a group written as a label leaves its π bonds out', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id, c = doc.addAtom(28, 8, 6).id, d = doc.addAtom(42, 8, 6).id;
      doc.addBond(a, b, 2);
      doc.addBond(b, c, 1);
      doc.addBond(c, d, 2);
      doc.addBond(d, doc.addAtom(56, 0, 6, { label: 'CO2Me' }).id, 1);
      ids = [a, b, c, d];
    });
    const s = solutionOf(doc, { atoms: ids, settings: {} } as never);
    // (what the Style panel reads, which showed no warning at all)
    expect(s!.system.folded).toBe('CO2Me');
  });
});
