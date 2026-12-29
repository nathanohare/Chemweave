// @vitest-environment jsdom
//
// Coordinators #2579: Contract Label with a repeat unit, an element's name, a name in use or an attachment point; labels that can't be read;
// a link's label after its abbreviation is defined again; ozonide; and a ring that is no aromatic one. Every structure is drawn here.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { bracketsAround } from '../src/objects';
import { addNicknames, alkylPrefs, labelGraph, labelPieces, labelSpec, layoutLabel, linkRead, NICKNAMES, removeNickname, styleLabel } from '../src/chem/labels';
import { circleRings } from '../src/chem/aromatic';
import { labelCharge } from '../src/label-charge';

window.requestAnimationFrame = () => 0;
function editorFor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}
/** A chain of carbons, the ones from `from` on selected, with brackets round some of them. */
function chain(n: number, from: number, unit?: [number, number], count = '3'): { doc: Doc; ed: Editor; ids: number[] } {
  const doc = new Doc(), ids: number[] = [];
  doc.edit('d', () => {
    for (let i = 0; i < n; i++) { ids.push(doc.addAtom(i * 24, i % 2 ? -7 : 0).id); if (i) doc.addBond(ids[i - 1], ids[i]); }
    if (unit) { const [l, r] = bracketsAround({ x1: unit[0] * 24 - 12, y1: -20, x2: unit[1] * 24 + 12, y2: 14 }, 'square'); doc.addShape(l); doc.addShape({ ...r, repeat: count }); }
  });
  const ed = editorFor(doc);
  ed.sel.atoms = new Set(ids.slice(from));
  return { doc, ed, ids };
}

// (first in the file: without the fixes, the tests below leave names behind that change how O3- is read)
it('A label O3- is ozonide, with one charge', () => {
  expect([labelCharge('O3-'), labelCharge('O3−'), labelCharge('O3⁻'), labelCharge('Fe3+')]).toEqual([-1, -1, -1, 3]);
  expect(labelGraph('O3-', 0)!.atoms.reduce((q, a) => q + a.charge, 0)).toBe(-1);
});

describe('Contract Label', () => {
  it('refuses a group with a numbered repeat unit in it, and takes one within the brackets', () => {
    const a = chain(6, 1, [2, 3]);
    expect(a.ed.contractLabel('Gr2579a')).toMatch(/repeat unit/);
    expect(a.doc.atoms.size).toBe(6);
    // (a bracket round an ion or with a 1 is no repeat)
    expect(chain(6, 1, [2, 3], '−').ed.contractLabel('Gr2579d')).toBeNull();
    expect(chain(6, 1, [2, 3], '1').ed.contractLabel('Gr2579e')).toBeNull();
    const b = chain(6, 4, [3, 5]);
    expect(b.ed.contractLabel('Gr2579b')).toBeNull();
  });
  it('refuses the symbol of an element, which would become that atom', () => {
    for (const name of ['O', 'N', 'S', 'NH2', 'OH', 'NH₂', '¹³C', '¹³CH₃']) {
      const { doc, ed } = chain(4, 2);
      expect(ed.contractLabel(name), name).toMatch(/element/);
      expect(doc.atoms.size, name).toBe(4);
    }
    expect(chain(4, 2).ed.contractLabel('Et', ['Et'])).toBeNull();
    expect(chain(4, 2).ed.contractLabel('ArH')).toBeNull();
    removeNickname('ArH');
  });
  // (no source needed: trifluoromethyl, made up here under another name)
  it('leaves an abbreviation that is another group’s as it is', () => {
    addNicknames({ Qz2579: 'C(F)(F)F' });
    expect(chain(5, 2).ed.contractLabel('Qz2579')).toMatch(/already an abbreviation/);
    expect(NICKNAMES.Qz2579).toBe('C(F)(F)F');
    removeNickname('Qz2579');
    // (the same group can have its name twice; another one can't, even where no label here has it: another drawing's may)
    expect(chain(5, 2).ed.contractLabel('Qy2579')).toBeNull();
    expect(chain(6, 3).ed.contractLabel('Qy2579')).toBeNull();
    expect(chain(5, 3).ed.contractLabel('Qy2579')).toMatch(/already an abbreviation/);
  });
  it('leaves an attachment point selected with the group', () => {
    const { doc, ed, ids } = chain(4, 2);
    let far = 0, point = 0;
    doc.edit('d', () => { far = doc.addAtom(200, 0).id; point = doc.addAtom(224, 0).id; doc.addBond(far, point); doc.updateAtom(point, { attach: true }); });
    ed.sel.atoms = new Set([ids[2], ids[3], point]);
    expect(ed.contractLabel('Gr2579c')).toBeNull();
    expect([doc.atoms.has(point), !!doc.bondBetween(far, point)]).toEqual([true, true]);
  });
});

describe('a label', () => {
  it('that can’t be read at all, ZnTPPS4, is typed and drawn as its letters', () => {
    for (const text of ['ZnTPPS', 'ZnTPPS4', 'FeTPPF20', 'ZnTTPP']) {
      const { doc, ed, ids } = chain(2, 1);
      doc.edit('Label', () => ed.applyLabel(ids[0], text));
      expect([doc.atoms.get(ids[0])!.label, doc.atoms.get(ids[0])!.z]).toEqual([text, text.startsWith('Zn') ? 30 : 26]);
      const runs = layoutLabel(labelSpec(30, text, 0, 0, 0, 0)!, [], 10, (t) => t.length * 6).runs;
      expect(runs.map((r) => r.text).join('')).toBe(text);
    }
    const ion = labelSpec(30, '[ZnTPPS4]4−', 0, 0, 0, 0)!.tokens;
    expect(ion.map((t) => [t.text, t.explicit ? t.count : 0, t.charge])).toEqual([['[ZnTPPS', 4, ''], [']', 0, '4−']]);
    for (const t of ['[ZnTPPS4]⁴⁻', '[ZnTPPS4]^4-']) expect([t, labelSpec(30, t, 0, 0, 0, 0)!.tokens[1].charge.replace('-', '−'), labelCharge(t)]).toEqual([t, '4−', -4]);
    expect(labelSpec(30, 'ZnTPPS04', 0, 0, 0, 0)!.tokens.map((t) => t.text).join('')).toBe('ZnTPPS04');
    expect(labelPieces('ZnTPPS4', true).map((x) => [x.text, !!x.sub])).toEqual([['ZnTPPS', false], ['4', true]]);
    const long = labelSpec(30, `ZnTPPS${'x'.repeat(100000)}`, 0, 0, 0, 0)!, from = performance.now();
    layoutLabel(long, [{ x: 1, y: 0 }], 10, (t) => t.length * 6);
    expect(performance.now() - from).toBeLessThan(1000);
  });
  it('between two bonds follows its abbreviation when that is defined again', () => {
    addNicknames({ Qa2579: 'C' });
    const was = JSON.stringify(linkRead('CH(Qa2579)CH2'));
    addNicknames({ Qa2579: 'CCO' });
    expect(JSON.stringify(linkRead('CH(Qa2579)CH2'))).not.toBe(was);
    removeNickname('Qa2579');
  });
  it('is not restyled into the name of another group', () => {
    const was = alkylPrefs.look;
    addNicknames({ 'CH2i-Pr': 'C(F)(F)F' });
    try { alkylPrefs.look = 'dash'; expect(['CH2iPr', 'OCH2iPr', 'OiPr'].map((l) => styleLabel(l).label)).toEqual(['CH2iPr', 'OCH2iPr', 'Oi-Pr']); expect(['NaOCH2iPr', 'KOtBu'].map((l) => styleLabel(l).label)).toEqual(['NaOCH2iPr', 'KOt-Bu']); } finally { alkylPrefs.look = was; removeNickname('CH2i-Pr'); }
  });
});

describe('An ion in a group', () => {
  /** What the ion's label, bonded by a dative bond to a carbon chain, is written as; null when it is refused. */
  const written = (label: string, charge: number, z = 8): string | null => {
    const { doc, ed, ids } = chain(3, 1);
    doc.edit('d', () => { doc.updateAtom(ids[2], { z, label, charge }); doc.updateBond([...doc.bonds.keys()][1], { display: 'dative', a1: ids[2], a2: ids[1] }); });
    ed.sel.atoms = new Set([ids[2]]);
    const said = ed.contractLabel('Gr2579o');
    if (said) { expect(said).toMatch(/unpaired electron|lone pair/); return null; }
    const group = [...doc.atoms.values()].find((a) => a.group)?.group ?? '';
    removeNickname('Gr2579o');
    return group;
  };
  it('is refused where it is ozonide, however that is typed, not made a chain of three oxygens', () => {
    for (const [label, charge] of [['O3-', 0], ['O3', -1], ['[O3]-', 0], ['[O3]', -1], ['O3-', -1]] as const) expect(written(label, charge), `${label} ${charge}`).toBeNull();
  });
  it('has its charge once where that is beside the label', () => {
    for (const [label, charge, z] of [['MnO4', -1, 25], ['NO', 1, 7], ['UO2', 2, 92], ['ClO3', -1, 17]] as const) {
      const group = written(label, charge, z);
      if (group === null) continue;
      const total = [...group.matchAll(/([+-])(\d?)\]/g)].reduce((q, m) => q + (m[1] === '+' ? 1 : -1) * Number(m[2] || 1), 0);
      expect([label, group, total]).toEqual([label, group, charge]);
    }
    expect(written('MnO4', -1, 25)).not.toBeNull();
  });
});

it('Aromatic circles leave a ring with two double bonds on one atom as it is', () => {
  const doc = new Doc();
  doc.edit('d', () => {
    const at = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(14 * Math.cos(k * Math.PI / 3), 14 * Math.sin(k * Math.PI / 3)).id);
    [2, 2, 2, 1, 2, 1].forEach((o, k) => doc.addBond(at[k], at[(k + 1) % 6], o));
  });
  expect(circleRings(doc, [])).toBe(0);
  expect([...doc.bonds.values()].map((b) => b.order)).toEqual([2, 2, 2, 1, 2, 1]);
});
