// @vitest-environment jsdom
//
// The chemistry sweep's low findings, 1 of 4 (coordinators #2621): reading text and CXSMILES,
// electron counts, lone pairs, what a copy takes, Flatten, Expand Label, schemes and the labels of
// drawings outside the window.

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createRequire } from 'node:module';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no'); } }));

import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { textRuns } from '../src/chem/arrow-text';
import { ionWithCount } from '../src/chem/species';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { countElectrons } from '../src/chem/electrons';
import { pairCount } from '../src/chem/lone-pairs';
import { hydrogensOfGroups } from '../src/chem/ring-views';
import { atomWarnings } from '../src/chem/warnings';
import { flattenSafely, sheetTurn } from '../src/editor/perspective';
import { anglesTurn } from '../src/chem/perspective';
import { toMolfile } from '../src/chem/molfile';
import { expandBetween } from '../src/chem/expand-bridge';
import { bracketsUnsettled } from '../src/chem/bracket-refit';
import { repeatGroups } from '../src/chem/polymer';
import { bracketsAround } from '../src/objects';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { labelsOf } from '../src/chem/scheme-layout';
import { setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import type { StereoRunner } from '../src/chem/live-stereo';
import type { Arrow } from '../src/model';
import { atomStereoPlace, setStereoText } from '../src/chem/stereo';

class Drawing extends Doc {
  override addAtom(...a: Parameters<Doc['addAtom']>) { return this.edit('Add', () => super.addAtom(...a)); }
  override addCaption(...a: Parameters<Doc['addCaption']>) { return this.edit('Add', () => super.addCaption(...a)); }
  override addArrow(...a: Parameters<Doc['addArrow']>) { return this.edit('Add', () => super.addArrow(...a)); }
}
const ARROW: Omit<Arrow, 'id' | 'tail' | 'head'> = {
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
  noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
};
const text = (t: string) => ({ runs: [{ text: t }], justify: 'center' as const });

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

describe('a hyphen after a formula that names an ion as well', () => {
  it('is a substituent hyphen where a list of names follows, and a charge where ions follow', () => {
    // (nitro- and trifluoromethyl-substituted arenes are named with a hyphen, while nitrite and
    // nitrate are NO2− and NO3−: IUPAC, Nomenclature of Organic Chemistry (2013), P-14.3 and P-65)
    expect(textRuns('NO2- and CF3-substituted arenes')).toEqual([{ text: 'NO' }, { sub: true, text: '2' }, { text: '- and CF' }, { sub: true, text: '3' }, { text: '-substituted arenes' }]);
    expect(textRuns('NO2- and NO3- were added')).toEqual([{ text: 'NO' }, { sub: true, text: '2' }, { sup: true, text: '-' }, { text: ' and NO' }, { sub: true, text: '3' }, { sup: true, text: '-' }, { text: ' were added' }]);
  });
});

describe('a count written before an ion', () => {
  it('is read on one line only, as the rest of a species is', () => {
    // (2 Cl− is two chloride ions; chloride is Cl−, PubChem CID 312)
    expect(ionWithCount('2 Cl\u2212')).toMatchObject({ n: 2, ion: { body: 'Cl', charge: -1 } });
    expect(ionWithCount('2\tCl\u2212')).toMatchObject({ n: 2, ion: { body: 'Cl', charge: -1 } });
    // (a line break parts two texts: the count belongs to neither)
    expect(ionWithCount('2\nCl\u2212')).toBeNull();
  });
});

describe('the coordinates of a CXSMILES', () => {
  it('are kept however the program that wrote them parted the fields', () => {
    // (ethanol, PubChem CID 702, drawn straight up the page: the coordinates say so, 2 units apart)
    const ys = (s: string): string[] => {
      const mb = smilesMolblock(RDKit, s) ?? '';
      return mb.split('\n').filter((l) => /^M {2}V30 \d+ [A-Z]/.test(l)).map((l) => l.trim().split(/ +/)[5]);
    };
    expect(ys('CCO |$A;B;C$;(0,0,;0,2,;0,4,)|')).toEqual(['0.000000', '2.000000', '4.000000']);
    expect(ys('CCO |$A;B;C$; (0,0,;0,2,;0,4,)|')).toEqual(['0.000000', '2.000000', '4.000000']);
  });
});

describe('the lone pairs of a label between two atoms', () => {
  it('are not taken by a hydrogen or an ionic bond, which join no atom of the label', () => {
    // (an ether's oxygen has two lone pairs and two bonds; Clayden, Greeves and Warren, Organic
    // Chemistry, 2nd ed., ch. 4. A hydrogen bond is not one of them)
    for (const display of [undefined, 'hydrogen', 'ionic'] as const) {
      const doc = new Doc();
      let id = 0;
      doc.bulk(() => {
        const a = doc.addAtom(0, 0, 6), l = doc.addAtom(20, 0, 8, { label: 'OCH2' }), b = doc.addAtom(40, 0, 6);
        id = l.id;
        doc.addBond(a.id, l.id); doc.addBond(l.id, b.id);
        const far = doc.addAtom(20, 30, 8);
        doc.addBond(l.id, far.id, 1, display);
      });
      expect([display, pairCount(doc, id)]).toEqual([display, display ? 2 : 1]);
    }
  });
});

describe('a hydrogen bonded to nothing inside repeat brackets', () => {
  it('stands on no atom of the group, so it is not taken with one', () => {
    const doc = new Doc();
    let c1 = 0, c2 = 0, free = 0, onC2 = 0;
    doc.bulk(() => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6), h = doc.addAtom(28.8, 14.4, 1), on = doc.addAtom(14.4, 14.4, 1);
      c1 = a.id; c2 = b.id; free = h.id; onC2 = on.id;
      doc.addBond(a.id, b.id); doc.addBond(b.id, on.id);
    });
    // (the hydrogen drawn on the second carbon goes with it; the one bonded to nothing does not)
    expect(hydrogensOfGroups(doc, new Set([c1, c2]), [{ inner: [c1, c2, onC2] }])).toEqual([onC2]);
    expect(hydrogensOfGroups(doc, new Set([c1, c2]), [{ inner: [c1, c2, free] }])).toEqual([]);
  });
});

describe('a name over a ring drawn without its double bonds', () => {
  it('is no five-electron Cp: the ligand kept under the name must be built like one', () => {
    // (ferrocene is Fe(η5-C5H5)2, 18 electrons: two aromatic C5H5 rings, PubChem CID 11985171)
    const count = (group: string) => {
      const doc = new Doc();
      let fe = 0;
      doc.bulk(() => {
        const m = doc.addAtom(0, 0, 26);
        fe = m.id;
        for (const y of [-20, 20]) { const l = doc.addAtom(0, y, 6, { label: 'Cp', group }); doc.addBond(m.id, l.id); }
      });
      return countElectrons(doc, fe).map((c) => ({ l: c.l, x: c.x, hapto: c.ligands.map((g) => g.hapto) }));
    };
    expect(count('[cH-]1cccc1')).toEqual([{ l: 4, x: 2, hapto: [5] }]);
    // (cyclopentyl and pentyl anions are bonded through one carbon, whatever a file calls them)
    expect(count('[CH-]1CCCC1')).toEqual([{ l: 2, x: 0, hapto: [undefined] }]);
    expect(count('[CH2-]CCCC')).toEqual([{ l: 2, x: 0, hapto: [undefined] }]);
  });
});

describe('a diazoalkane whose bond is an arrow drawn from the metal', () => {
  it('is not said to give the metal a pair, which the count reads the other way round', () => {
    const made = (from: 'metal' | 'ligand') => {
      const doc = new Doc();
      let n = 0, pt = 0;
      doc.bulk(() => {
        const m = doc.addAtom(0, 0, 78), l = doc.addAtom(20, 0, 7, { label: 'N2' }), c = doc.addAtom(40, 0, 6);
        pt = m.id; n = l.id;
        doc.addBond(from === 'metal' ? m.id : l.id, from === 'metal' ? l.id : m.id, 1, 'dative');
        doc.addBond(l.id, c.id, 2);
      });
      return { warnings: atomWarnings(doc, doc.atoms.get(n)!), ligands: countElectrons(doc, pt).flatMap((c) => c.ligands.map((g) => [g.l, g.x])) };
    };
    // (a diazoalkane, C=N⁺=N⁻, gives a metal its lone pair: Crabtree, The Organometallic Chemistry
    // of the Transition Metals, 6th ed., ch. 11. An arrow drawn from the metal says the other thing)
    expect(made('ligand')).toEqual({ warnings: [expect.stringContaining('gives the metal a lone pair')], ligands: [[1, 0]] });
    expect(made('metal')).toEqual({ warnings: [], ligands: [[0, 0]] });
  });
});

describe('a stereo label typed over the worked-out one and cleared again', () => {
  it('goes back where the worked-out label belongs, not where the typed one stood', () => {
    const measure = (text: string, size: number) => text.length * size * 0.6;
    const doc = new Doc();
    doc.stereo = { atom: () => 'S', bond: () => null };
    // a ring of six with the stereocentre on it, crowded on every side, so the label has to go round
    const c = doc.edit('Draw', () => {
      const ids: number[] = [];
      for (let i = 0; i < 6; i++) ids.push(doc.addAtom(14.4 * Math.cos((i * Math.PI) / 3), 14.4 * Math.sin((i * Math.PI) / 3), 6).id);
      for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6]);
      doc.updateAtom(ids[0], { showStereo: true });
      doc.addBond(ids[0], doc.addAtom(28.8, 0, 8).id, 1, 'wedge');
      for (let i = 1; i < 6; i++) doc.addBond(ids[i], doc.addAtom(28.8 * Math.cos((i * Math.PI) / 3), 28.8 * Math.sin((i * Math.PI) / 3), 8).id);
      return ids[0];
    });
    const belongs = atomStereoPlace(doc, doc.atoms.get(c)!, '(S)', measure);
    const at = doc.atoms.get(c)!;
    for (const text of ['(R*)', 'rel-(1R,2S,3R)']) {
      doc.edit('Type', () => setStereoText(doc, 'a', c, text, measure));
      doc.edit('Clear', () => setStereoText(doc, 'a', c, '', measure));
      const l = doc.atoms.get(c)!.stereoLabel!;
      expect([text, l.dx + at.x, l.dy + at.y, l.size]).toEqual([text, belongs.x, belongs.y, belongs.size]);
    }
  });
});

describe('a double bond with a hydrogen drawn on an end that has others', () => {
  it('chooses no side, so a structure turned nearly edge-on is flattened', () => {
    // (fluoroethene, PubChem CID 9642: its CH2 end has two hydrogens alike, so there is no E or Z
    // to lose, however the drawing is turned)
    for (const deg of [88, 89.5]) {
      const doc = new Doc();
      doc.bulk(() => {
        const c1 = doc.addAtom(0, 0, 6), f = doc.addAtom(-12.5, -7.2, 9), h1 = doc.addAtom(-12.5, 7.2, 1);
        const c2 = doc.addAtom(14.4, 0, 6), h2 = doc.addAtom(26.9, -7.2, 1);
        doc.addBond(c1.id, c2.id, 2); doc.addBond(c1.id, f.id); doc.addBond(c1.id, h1.id); doc.addBond(c2.id, h2.id);
      });
      doc.edit('Rotate in Perspective', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(deg, 0, 0), true); });
      const got = doc.edit('Flatten', () => flattenSafely(doc, [[...doc.atoms.keys()]]));
      expect([deg, got.kept]).toEqual([deg, 0]);
    }
  });
});

describe('copying a stereocentre without its deuterium', () => {
  it('takes the deuterium along, which no drawing could write again', () => {
    // (the isotope is what tells the two hydrogens apart: deuterium is PubChem CID 24523. Without
    // it the centre is CHFCl, which shows no configuration at all)
    for (const wedged of ['F', 'Cl', 'H', 'D'] as const) for (const how of ['wedge', 'hashWedge'] as const) {
      const doc = new Doc();
      let c = 0, f = 0, cl = 0, h = 0;
      doc.bulk(() => {
        const at = doc.addAtom(0, 0, 6);
        const fl = doc.addAtom(14.4, 0, 9), ch = doc.addAtom(-7.2, 12.5, 17);
        const hy = doc.addAtom(-14.4, 0, 1), d = doc.addAtom(-7.2, -12.5, 1, { isotope: 2 });
        c = at.id; f = fl.id; cl = ch.id; h = hy.id;
        doc.addBond(at.id, fl.id, 1, wedged === 'F' ? how : undefined);
        doc.addBond(at.id, ch.id, 1, wedged === 'Cl' ? how : undefined);
        doc.addBond(at.id, hy.id, 1, wedged === 'H' ? how : undefined);
        doc.addBond(at.id, d.id, 1, wedged === 'D' ? how : undefined);
      });
      const mb = toMolfile(doc, [c, f, cl, h]).molblock;
      const m = RDKit.get_mol(mb);
      let smiles = '';
      try { smiles = m.get_smiles(); } finally { m.delete(); }
      expect([wedged, how, /2H/.test(smiles), /@/.test(smiles)]).toEqual([wedged, how, true, true]);
    }
  });
});

describe('a curved arrow whose only product was deleted', () => {
  it('reads what is in line now, as a straight arrow does, and takes the plus between two products', () => {
    const doc = new Drawing();
    const a = doc.addAtom(0, 0, 6).id, gone = doc.addAtom(45, 0, 6).id;
    const one = doc.addArrow({ ...ARROW, tail: { x: 10, y: 0 }, head: { x: 45, y: 0 }, sweep: 0.3, step: { reactants: ['a' + a], products: ['a' + gone], above: [], below: [] } }).id;
    doc.edit('Delete', () => doc.removeAtom(gone));
    // the next step's starting material, drawn where the product was: the two steps share it
    const b = doc.addAtom(60, 0, 6).id, far = doc.addAtom(195, 0, 6).id;
    const second = doc.addAtom(120, 0, 8).id;
    const plus = doc.addCaption({ x: 90, y: 0, ...text('+') }).id;
    doc.addArrow({ ...ARROW, tail: { x: 145, y: 0 }, head: { x: 175, y: 0 }, step: { reactants: ['a' + b], products: ['a' + far], above: [], below: [] } });
    const items = schemeItems(doc, plainMeasure(doc));
    const roles = rolesOf(doc.arrows.get(one)!, items, doc.style.bondLength, undefined, doc);
    const refs = (list: string[]) => list.map((r) => ({ ['a' + a]: 'start', ['a' + b]: 'shared', ['a' + second]: 'second', ['c' + plus]: 'plus' }[r] ?? r));
    expect([refs(roles.reactants), refs(roles.products).sort(), refs(roles.plusses ?? [])]).toEqual([['start'], ['second', 'shared'], ['plus']]);
  });
});

/** A stereocentre, CFClBr with a wedge to the F, its label shown: drawn at `turn` with an F bond of `len`. */
function centre(doc: Doc, x: number, y: number, turn = 2.2, len = 14.4): void {
  doc.bulk(() => {
    const c = doc.addAtom(x, y, 6, { showStereo: true });
    const f = doc.addAtom(x + len * Math.cos(turn), y + len * Math.sin(turn), 9);
    const cl = doc.addAtom(x + 12.5, y - 7.2, 17), br = doc.addAtom(x, y + 14.4, 35);
    doc.addBond(c.id, f.id, 1, 'wedge'); doc.addBond(c.id, cl.id); doc.addBond(c.id, br.id);
  });
}

describe('an answer the engine could not work the labels out from', () => {
  it('is said when a file is written, as a failure is, and not passed over', async () => {
    // (bromochlorofluoromethane, PubChem CID 67707, is a stereocentre: the engine is stubbed here to
    // answer that it cannot say which way round it is)
    const doc = new Doc();
    centre(doc, 100, 100);
    setStereoEngine(async (jobs) => jobs.map(() => ({ ok: false as const })));
    try {
      expect(await stereoReady([doc], 2000)).toBe(false);
      // (and again: nothing is left waiting, and the answer still says the labels are left out)
      expect(await stereoReady([doc], 2000)).toBe(false);
    } finally { setStereoEngine(null); }
  }, 30000);
});

describe('more stereo structures than the answers kept', () => {
  it('are all answered: the oldest go to make room, never those of the batch being asked', async () => {
    const doc = new Doc();
    // (20,300 drawings of the same stereocentre, each drawn a little differently, so the engine is
    // asked 20,300 times: more than the 20,000 answers kept)
    for (let i = 0; i < 20300; i++) centre(doc, 100 + (i % 200) * 60, 100 + Math.floor(i / 200) * 60, 2.2 + Math.floor(i / 500) * 0.01, 14.4 + (i % 500) * 0.01);
    let asked = 0;
    const run: StereoRunner = async (jobs) => { asked += jobs.length; return jobs.map(() => ({ ok: true as const, atoms: [], bonds: [] })); };
    setStereoEngine(run);
    try {
      expect(await stereoReady([doc])).toBe(true);
      expect(asked).toBe(20300);
    } finally { setStereoEngine(null); }
  }, 600000);
});

const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const deep = (doc: Doc) => [...doc.atoms.values()].some((a) => a.depth !== undefined || a.xyz);
/** An editor on a drawing, with what it says kept. */
function editorOn(doc: Doc): { ed: Editor; said: string[] } {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host), said: string[] = [];
  ed.onNotice = (text) => { said.push(text); };
  ed.sel = all(doc) as typeof ed.sel;
  return { ed, said };
}

describe('Flatten\'s offer to flatten a structure it kept the depth of', () => {
  it('is taken away by choosing the structures again, and stands while the same choice does', () => {
    // (a stereocentre turned on its side: flat, it would no longer show which way round it is.
    // Bromochlorofluoromethane, PubChem CID 67707)
    const made = () => {
      const doc = new Doc();
      centre(doc, 200, 200);
      doc.edit('Rotate in Perspective', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(90, 0, 0), true); });
      return { doc, ...editorOn(doc) };
    };
    const again = made();
    again.ed.flattenSelection();
    expect([deep(again.doc), again.said.length]).toEqual([true, 1]);
    // (the same choice, at once: the second Flatten flattens it anyway, as the notice offers)
    again.ed.flattenSelection();
    expect(deep(again.doc)).toBe(false);

    const fresh = made();
    fresh.ed.flattenSelection();
    expect([deep(fresh.doc), fresh.said.length]).toEqual([true, 1]);
    // (chosen again in between: Flatten is a first one once more, and keeps the depth and says so)
    fresh.ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as typeof fresh.ed.sel;
    fresh.ed.sel = all(fresh.doc) as typeof fresh.ed.sel;
    fresh.ed.flattenSelection();
    expect([deep(fresh.doc), fresh.said.length]).toEqual([true, 2]);
  });
});

describe('Cut of a structure whose wedged hydrogen also bridges a metal', () => {
  it('copies the hydrogen with the structure and leaves it bonded to the metal', () => {
    // (a bridging hydride, M–H–Si: the hydrogen is read by the silicon's configuration and bonded
    // to the metal as well. Crabtree, The Organometallic Chemistry of the Transition Metals, 6th
    // ed., ch. 3, σ-bond complexes)
    const doc = new Doc();
    let si = 0, h = 0, pt = 0;
    const ids: number[] = [];
    doc.bulk(() => {
      const at = doc.addAtom(0, 0, 14), f = doc.addAtom(14.4, 0, 9), cl = doc.addAtom(-7.2, 12.5, 17), br = doc.addAtom(-7.2, -12.5, 35);
      const hy = doc.addAtom(0, 20, 1), m = doc.addAtom(0, 40, 78);
      si = at.id; h = hy.id; pt = m.id;
      ids.push(at.id, f.id, cl.id, br.id);
      doc.addBond(at.id, f.id); doc.addBond(at.id, cl.id); doc.addBond(at.id, br.id);
      doc.addBond(at.id, hy.id, 1, 'wedge'); doc.addBond(hy.id, m.id);
    });
    const { ed } = editorOn(doc);
    ed.sel = { atoms: new Set(ids), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as typeof ed.sel;
    const { took, bridging } = ed.cutTargets();
    // (the hydrogen goes on the clipboard with the silicon, and is named as one that stays)
    expect([took.atoms.has(h), bridging]).toEqual([true, [h]]);
    // (Cut then deletes what it copied, but not that hydrogen: main.ts leaves it out of the delete)
    const staying = new Set(bridging ?? []);
    ed.selectWithNotes({ ...took, atoms: new Set([...took.atoms].filter((id) => !staying.has(id))) }, ed.selectionNotes());
    ed.deleteSelection({ asIs: true, whole: true });
    expect([doc.atoms.has(h), doc.atoms.has(pt), !!doc.bondBetween(h, pt), doc.atoms.has(si)]).toEqual([true, true, true, false]);
  });
});

describe('Expand Label where the chain drawn out lands inside empty repeat brackets', () => {
  it('says to check the brackets, which now count atoms nothing put in them', () => {
    // (F(CH2)4Cl, 1-chloro-4-fluorobutane, PubChem CID 11005412: drawn out, its four carbons stand
    // where the label was)
    const made = (box: { x1: number; y1: number; x2: number; y2: number }) => {
      const doc = new Doc();
      let label = 0;
      doc.edit('Draw', () => {
        const f = doc.addAtom(0, 0, 9), l = doc.addAtom(40, 0, 6, { label: 'CH2CH2CH2CH2' }), cl = doc.addAtom(80, 0, 17);
        label = l.id;
        doc.addBond(f.id, l.id); doc.addBond(l.id, cl.id);
        const [left, right] = bracketsAround(box, 'square');
        doc.addShape(left); doc.addShape({ ...right, repeat: '3' });
      });
      expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([0]);
      doc.edit('Expand Label', () => expandBetween(doc, label));
      return { doc, held: repeatGroups(doc).map((g) => g.inner.length) };
    };
    const over = made({ x1: 50, y1: -50, x2: 110, y2: -20 });
    expect(over.held[0]).toBeGreaterThan(0);
    expect(bracketsUnsettled(over.doc)).toBe(true);
    // (brackets the chain does not reach hold nothing still, and nothing is said)
    const away = made({ x1: 450, y1: -50, x2: 510, y2: -20 });
    expect(away.held).toEqual([0]);
    expect(bracketsUnsettled(away.doc)).toBe(false);
  });
});

describe('a long name under one of two structures whose bottoms are nearly level', () => {
  it('labels the structure it is centred under, not a neighbour two points lower', () => {
    // ((±)-2-bromo-3-methylbutanoic acid names the structure above it; the racemic name is long, so
    // it sticks out to both sides, as a compound number does not)
    const doc = new Doc();
    let left = 0, right = 0, cap = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(20, 20, 6);
      left = a.id;
      doc.addBond(a.id, b.id);
      const c = doc.addAtom(60, 0, 6), d = doc.addAtom(80, 22, 6);
      right = c.id;
      doc.addBond(c.id, d.id);
      cap = doc.addCaption({ x: -66, y: 36, runs: [{ text: '(\u00b1)-2-bromo-3-methylbutanoic acid' }], justify: 'center' }).id;
    });
    const items = schemeItems(doc, plainMeasure(doc));
    const got = labelsOf(items, new Set(), doc, doc.style.bondLength || 14.4, true);
    expect([...got].map(([s, ls]) => [s.ref, ls.map((l) => l.ref)])).toEqual([['a' + left, ['c' + cap]]]);
    expect(right).toBeGreaterThan(0);
  });
});
