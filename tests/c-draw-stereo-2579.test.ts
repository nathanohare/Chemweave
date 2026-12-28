// @vitest-environment jsdom
// Configurations that a chair, Clean Up Structure or an R group lost or made up (batch 2579).
// Structures are made up here in code; the chemistry engine (RDKit) reads each before and after.
// - The two groups of 1,2-dimethylcyclohexane are cis or trans whatever shape the ring is drawn in,
//   and a hydrogen drawn toward the reader puts the other group of its carbon away (IUPAC 2006,
//   Graphical representation of stereochemical configuration, Pure Appl. Chem. 78, 1897, ST-1).
// - A centre with nothing said about it stays without a configuration (same, ST-1.1).
// - A double bond in a ring of eight atoms can be E or Z (IUPAC 2013 recommendations, P-31.1.4.3.4).
// - The CIP rules rank by atomic number (IUPAC 2013 recommendations, P-91.2 and P-92.1.4): Sn, 50, and Br, 35.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { extractDrawing } from '../src/io/extract-drawing';
import { cleanUpOptions, cleanUpWays, turnOption } from '../src/chem/cleanup';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { stereoTags } from '../src/chem/stereo';
import { readCml, writeCml } from '../src/io/cml';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonicalBlock(toMolfile(doc, doc.atoms.keys()).molblock);
const canonicalBlock = (block: string): string => { const m = RDKit.get_mol(block); try { return m.get_smiles(); } finally { m.delete(); } };
function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi), doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
const editorFor = (doc: Doc): Editor => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const m = plainMeasure(doc);
  Object.assign(ed, { measure: () => m, fullMeasure: () => m });
  return ed;
};
function shape(doc: Doc, step: RingStep): void {
  const at = [...doc.atoms.values()].find((a) => doc.degree(a.id) === 3)!.id;
  const v = viewRingOf(doc, [at]);
  if (!('ring' in v)) throw new Error(v.why);
  doc.edit('Ring', () => stepRing(doc, v.ring, step));
}
// (cis is its own mirror image, a meso compound; trans is not)
const CIS = 'C[C@@H]1CCCC[C@@H]1C', TRANS = 'C[C@@H]1CCCC[C@H]1C';
/** 1,2-Dimethylcyclohexane drawn flat with an H-Dot or H-Dash on each of its two centres. */
function marked(first: 'dot' | 'dash', second: 'dot' | 'dash'): Doc {
  const doc = drawn('CC1CCCCC1C');
  const at = [...doc.atoms.values()].filter((a) => doc.degree(a.id) === 3);
  doc.bulk(() => { doc.updateAtom(at[0].id, { hDot: first }); doc.updateAtom(at[1].id, { hDot: second }); });
  return doc;
}

it('cis-1,2-dimethylcyclohexane is its own mirror image, trans is not', () => {
  const other = (smi: string) => smi.replace(/@@?/g, (x) => (x === '@' ? '@@' : '@'));
  expect(canonical(other(CIS))).toBe(canonical(CIS));
  expect(canonical(other(TRANS))).not.toBe(canonical(TRANS));
});

describe('A ring drawn as a chair keeps a configuration given by its H-Dots', () => {
  for (const [name, a, b] of [['cis', 'dot', 'dot'], ['trans', 'dot', 'dash'], ['trans, the other hand', 'dash', 'dot']] as const) {
    for (const way of ['chair', 'chair-flip', 'boat'] as const) {
      it(`${name}, ${way} and flat again`, () => {
        const doc = marked(a, b), was = smilesOf(doc);
        if (name === 'cis') expect(was).toBe(canonical(CIS));
        else expect([canonical(TRANS), canonical('C[C@H]1CCCC[C@@H]1C')]).toContain(was);
        shape(doc, way);
        expect([...doc.bonds.values()].map((x) => x.display)).not.toContain('wavy');
        expect(smilesOf(doc)).toBe(was);
        shape(doc, 'flat');
        expect(smilesOf(doc)).toBe(was);
        doc.undo(); doc.undo();
        expect([...doc.atoms.values()].map((x) => x.hDot).filter(Boolean)).toEqual([a, b]);
      });
    }
  }
});

it('a ring drawn as a chair keeps what a wedge along the ring says where an H-Dot beside it says another', () => {
  for (const display of ['wedge', 'hashWedge'] as const) for (const hDot of ['dot', 'dash'] as const) {
    const doc = drawn('CC1CCCCC1[C@H](C)F');
    const at = [...doc.atoms.values()].find((a) => doc.degree(a.id) === 3 && doc.neighbors(a.id).some((n) => doc.degree(n.id) === 1) && !doc.neighbors(a.id).some((n) => n.z === 9))!;
    const ring = [...doc.adj.get(at.id)!].map((b) => doc.bonds.get(b)!).find((b) => doc.degree(b.a1 === at.id ? b.a2 : b.a1) === 2)!;
    doc.bulk(() => { doc.updateBond(ring.id, { a1: at.id, a2: ring.a1 === at.id ? ring.a2 : ring.a1, display }); doc.updateAtom(at.id, { hDot }); });
    const was = smilesOf(doc);
    for (const step of ['chair', 'flat', 'boat', 'flat'] as const) { shape(doc, step); expect(smilesOf(doc), `${display} ${hDot} ${step}`).toBe(was); }
  }
});

describe('A ring drawn as a chair gives no configuration to a carbon that had none', () => {
  for (const smi of ['CC1CCCCC1[C@H](C)F', 'CC1CCCC([C@H](C)F)C1']) {
    it(`${smi}, the wedge at the group's own carbon`, () => {
      const doc = drawn(smi);
      const own = [...doc.atoms.values()].find((a) => a.z === 6 && doc.neighbors(a.id).some((n) => n.z === 9))!;
      const ring = doc.neighbors(own.id).find((n) => doc.degree(n.id) === 3)!;
      // its wedge on the bond to the ring, narrow end at the group's carbon
      doc.bulk(() => {
        for (const b of [...doc.bonds.values()]) {
          if (b.a1 !== own.id && b.a2 !== own.id) continue;
          const toRing = b.a1 === ring.id || b.a2 === ring.id;
          doc.updateBond(b.id, toRing ? { a1: own.id, a2: ring.id, display: 'wedge' } : { display: 'solid' });
        }
      });
      const was = smilesOf(doc);
      expect(was.match(/@+/g)).toHaveLength(1);
      for (const step of ['chair', 'flat', 'chair-flip', 'flat', 'boat', 'flat'] as const) {
        shape(doc, step);
        expect(smilesOf(doc), step).toBe(was);
      }
    });
  }
});

describe('A chair beside a group whose own wedge is on the bond between them', () => {
  /** 1-(1-Fluoroethyl)-2-methylcyclohexane as a chair, the wedge of the fluoroethyl's carbon on its bond to the ring, `more` done to it flat; that bond's id. */
  const chair = (display: 'wedge' | 'wavy', more: (doc: Doc, own: number, ring: number) => void = () => {}): { doc: Doc; bond: number; own: number; ring: number } => {
    const doc = drawn('CC1CCCCC1C(C)F');
    const own = [...doc.atoms.values()].find((a) => a.z === 6 && doc.neighbors(a.id).some((n) => n.z === 9))!.id;
    const ring = doc.neighbors(own).find((n) => doc.degree(n.id) === 3)!.id, bond = doc.bondBetween(own, ring)!.id;
    doc.bulk(() => { doc.updateBond(bond, { a1: own, a2: ring, display }); more(doc, own, ring); });
    shape(doc, 'chair');
    return { doc, bond, own, ring };
  };
  it('gives the ring no configuration when that wedge is turned over or drawn anew', () => {
    const { doc, bond, own } = chair('wedge');
    doc.edit('Flip', () => doc.updateBond(bond, { display: 'hashWedge' }));
    expect(smilesOf(doc).match(/@+/g)).toHaveLength(1);
    doc.edit('Plain', () => doc.updateBond(bond, { display: 'solid' }));
    doc.edit('Wedge', () => doc.updateBond(bond, { display: 'wedge', a1: own }));
    expect(smilesOf(doc).match(/@+/g)).toHaveLength(1);
  });
  it('gives the ring the one the wedge says once it starts at the ring, turned end for end with or without another look', () => {
    const seen = new Set<string>();
    for (const patch of [{}, { display: 'hashWedge' as const }]) {
      const { doc, bond, own, ring } = chair('wedge');
      doc.edit('Reverse', () => doc.updateBond(bond, { a1: ring, a2: own, ...patch }));
      const now = smilesOf(doc);
      expect(['CC1CCCC[C@H]1C(C)F', 'CC1CCCC[C@@H]1C(C)F'].map(canonical)).toContain(now);
      seen.add(now);
      shape(doc, 'flat');
      expect(smilesOf(doc)).toBe(now);
    }
    expect(seen.size).toBe(2);
  });
  it('and between two rings only where the wedge starts at the chair’s own atom', () => {
    const doc = drawn('CC1CCCCC1C1CCCC1F'), ringC = [...doc.atoms.values()].filter((a) => doc.degree(a.id) === 3);
    const own = ringC.find((a) => doc.neighbors(a.id).some((n) => doc.neighbors(n.id).some((x) => x.z === 9)) && doc.neighbors(a.id).filter((n) => doc.degree(n.id) === 3).length === 2 && !doc.neighbors(a.id).some((n) => doc.neighbors(n.id).some((x) => doc.degree(x.id) === 1 && x.z === 6)))!.id;
    const ring = doc.neighbors(own).find((n) => doc.degree(n.id) === 3 && !doc.neighbors(n.id).some((x) => x.z === 9))!.id, bond = doc.bondBetween(own, ring)!.id;
    doc.bulk(() => doc.updateBond(bond, { a1: own, a2: ring, display: 'wedge' }));
    shape(doc, 'chair');
    const was = smilesOf(doc);
    expect(was.match(/@+/g)).toHaveLength(1);
    doc.edit('Plain', () => doc.updateBond(bond, { display: 'solid' }));
    expect(smilesOf(doc)).not.toContain('@');
    doc.edit('Wedge', () => doc.updateBond(bond, { display: 'wedge', a1: own, a2: ring }));
    expect(smilesOf(doc)).toBe(was);
    doc.edit('Reverse', () => doc.updateBond(bond, { a1: ring, a2: own }));
    expect(smilesOf(doc).match(/@+/g)).toHaveLength(1);
    expect(smilesOf(doc)).not.toBe(was);
  });
  it('nor when that bond is wavy', () => {
    expect(smilesOf(chair('wavy').doc)).not.toContain('@');
  });
  it('nor after a round trip through a CML file', () => {
    const { doc } = chair('wedge'), was = smilesOf(doc), back = new Doc();
    const got = readCml(writeCml(doc.contents(), 'g'));
    expect(got).not.toBeNull();
    back.bulk(() => back.restoreContents(got as never));
    expect(smilesOf(back)).toBe(was);
  });
  it('keeps the ring’s H-Dots when no other bond of the group can take its wedge', () => {
    // (both other bonds of the group's carbon drawn bold: no plain one is left)
    const { doc, own, ring } = chair('wedge', (d, c, at) => {
      for (const a of [...d.atoms.values()]) if (d.degree(a.id) === 3 && a.id !== c) d.updateAtom(a.id, { hDot: 'dot' });
      for (const bid of [...d.adj.get(c)!]) { const b = d.bonds.get(bid)!; if (b.a1 !== at && b.a2 !== at) d.updateBond(bid, { display: 'bold' }); }
    });
    expect(doc.atoms.get(ring)!.hDot).toBeUndefined();
    const was = smilesOf(doc);
    expect(was.match(/@+/g)).toHaveLength(3);
    // (Clean Up draws it flat too)
    const ed = editorFor(extractDrawing(doc, null));
    ed.sel.atoms = new Set(ed.doc.atoms.keys());
    expect(ed.cleanUp()).toBeTruthy();
    expect(smilesOf(ed.doc)).toBe(was);
    shape(doc, 'flat');
    expect([smilesOf(doc), doc.atoms.get(ring)!.hDot, doc.neighbors(own).length]).toEqual([was, 'dot', 3]);
  });
});

it('a ring drawn as a chair keeps an H-Dot of a carbon whose group is drawn into the ring', () => {
  for (const [a, b] of [['dot', 'dot'], ['dot', 'dash']] as const) {
    const doc = marked(a, b), me = [...doc.atoms.values()].find((x) => doc.degree(x.id) === 1)!, on = doc.neighbors(me.id)[0];
    doc.bulk(() => doc.updateAtom(me.id, { x: on.x - 0.6 * (me.x - on.x), y: on.y - 0.6 * (me.y - on.y) }));
    const was = smilesOf(doc);
    expect(was.match(/@+/g)).toHaveLength(2);
    shape(doc, 'chair');
    expect(smilesOf(doc), `${a} ${b}`).toBe(was);
  }
});

it('a ring seen from its edge, whose H-Dots say nothing, gets no configuration as a chair', () => {
  const doc = marked('dot', 'dash'), turn = Math.PI / 2;
  doc.bulk(() => { for (const a of [...doc.atoms.values()]) { const y = a.y - 200; doc.updateAtom(a.id, { y: 200 + y * Math.cos(turn), depth: y * Math.sin(turn) }); } });
  const was = smilesOf(doc);
  expect(was).not.toContain('@');
  shape(doc, 'chair');
  expect(smilesOf(doc)).toBe(was);
  expect([...doc.atoms.values()].some((a) => a.hDot)).toBe(false);
  shape(doc, 'flat');
  expect(smilesOf(doc)).toBe(was);
});

describe('Clean Up takes off an H-Dot that says nothing as drawn', () => {
  /** The all-cis H-Dots, turned nearly on edge, one methyl then moved off the ring's sheet; and the atom that methyl is on. */
  const tilted = (): { doc: Doc; on: number } => {
    const doc = marked('dot', 'dot');
    const turn = (75 * Math.PI) / 180;
    doc.bulk(() => {
      for (const a of [...doc.atoms.values()]) { const y = a.y - 200; doc.updateAtom(a.id, { y: 200 + y * Math.cos(turn), depth: y * Math.sin(turn) }); }
    });
    expect(smilesOf(doc)).toBe(canonical(CIS));
    const me = [...doc.atoms.values()].find((a) => doc.degree(a.id) === 1)!, on = doc.neighbors(me.id)[0].id;
    doc.bulk(() => doc.updateAtom(me.id, { y: me.y - 14, depth: me.depth! + 6 }));
    return { doc, on };
  };
  it('the Clean Up command, undone in one step', () => {
    const { doc, on } = tilted(), was = smilesOf(doc);
    const ed = editorFor(doc);
    ed.sel.atoms = new Set(doc.atoms.keys());
    expect(ed.cleanUp()).toBeTruthy();
    expect(doc.atoms.get(on)!.hDot).toBeUndefined();
    expect(smilesOf(doc)).toBe(was);
    doc.undo();
    expect(doc.atoms.get(on)!.hDot).toBe('dot');
  });
  it('a ring turned nearly on its edge with a group moved off it: every option, mirrored ones too', () => {
    const { doc, on } = tilted();
    const was = smilesOf(doc);
    expect(was).not.toBe(canonical(CIS));
    const all = cleanUpOptions(doc, doc.fragments()[0]);
    expect(all.length).toBeGreaterThan(1);
    for (const o of [...all, turnOption(all[0], 30, true, 'turned')]) {
      expect(o.unmark, o.label).toContain(on);
      const copy = extractDrawing(doc, null);
      copy.bulk(() => {
        for (const [id, p] of o.pos) copy.updateAtom(id, { x: p.x, y: p.y, depth: undefined, ...(o.unmark!.includes(id) ? { hDot: undefined } : o.hDot?.has(id) ? { hDot: o.hDot.get(id) } : {}) });
        for (const [id, d] of o.displays) copy.updateBond(id, { display: d, ...(o.ends?.get(id) ? { a1: o.ends.get(id)![0], a2: o.ends.get(id)![1] } : {}) });
      });
      expect(smilesOf(copy), o.label).toBe(was);
    }
  });
});

describe('Clean Up gives no E or Z to a ring double bond drawn straight on', () => {
  it('cyclooctene with a ring bond in line with its C=C', () => {
    const doc = drawn('C1CCC/C=C\\CC1');
    const db = [...doc.bonds.values()].find((b) => b.order === 2)!;
    const p = doc.atoms.get(db.a1)!, q = doc.atoms.get(db.a2)!, next = doc.neighbors(q.id).find((a) => a.id !== p.id)!;
    doc.bulk(() => doc.updateAtom(next.id, { x: 2 * q.x - p.x, y: 2 * q.y - p.y }));
    const was = smilesOf(doc);
    expect(was).not.toMatch(/[/\\]/);
    const ways = cleanUpWays(doc, doc.fragments()[0]);
    for (const w of ways) {
      const copy = extractDrawing(doc, null);
      copy.bulk(() => { for (const [id, to] of w.moves) copy.updateAtom(id, { x: to.x, y: to.y }); });
      expect(smilesOf(copy)).toBe(was);
    }
  });
});

it('Clean Up keeps the E or Z of a ring double bond with one of its two groups in line with it, and lays out a crossed one', () => {
  const doc = drawn('C1CCC/C(C)=C\\CC1');
  const db = [...doc.bonds.values()].find((b) => b.order === 2)!, p = doc.degree(db.a1) === 3 ? db.a1 : db.a2, q = db.a1 === p ? db.a2 : db.a1;
  const P = doc.atoms.get(p)!, Q = doc.atoms.get(q)!;
  for (const n of doc.neighbors(p).filter((a) => a.id !== q)) {
    const copy = extractDrawing(doc, null);
    copy.bulk(() => copy.updateAtom(n.id, { x: 2 * P.x - Q.x, y: 2 * P.y - Q.y }));
    const was = smilesOf(copy);
    expect(was).toMatch(/[/\\]/);
    expect(cleanUpWays(copy, copy.fragments()[0]).some((w) => w.moves.length)).toBe(true);
    for (const w of cleanUpWays(copy, copy.fragments()[0])) {
      const to = extractDrawing(copy, null);
      to.bulk(() => { for (const [id, at] of w.moves) to.updateAtom(id, { x: at.x, y: at.y }); });
      expect(smilesOf(to)).toBe(was);
    }
    copy.bulk(() => copy.updateBond(db.id, { display: 'wavy' }));
    expect(cleanUpWays(copy, copy.fragments()[0]).some((w) => w.moves.length)).toBe(true);
  }
});

describe('R and S next to an R group with tin or germanium in the structure', () => {
  for (const [name, metal] of [['tin', 'Sn'], ['germanium', 'Ge'], ['lead', 'Pb']]) {
    it(`CHCl2, CH2${metal}Me3 and CH2R: not decided`, () => {
      // R = Br ranks CH2R between the other two or below both, by the metal: with tin (50) below, with germanium (32) above
      const m = RDKit.get_mol(`[H][C@](C(Cl)Cl)(C[${metal}](C)(C)C)C[Og]`);
      const block: string = m.get_molblock();
      m.delete();
      const tags = stereoTags(RDKit, block, [], 'undecided', []);
      expect(tags.ok).toBe(true);
      expect(tags.atoms).toEqual([]);
      expect(tags.undecided).toHaveLength(1);
    });
  }
});
