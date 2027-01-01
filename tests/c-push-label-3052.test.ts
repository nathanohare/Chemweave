// @vitest-environment jsdom
//
// Draw Next Intermediate: the product's label meets its new bond at the atom that made it, for a
// nucleophile typed as one label in the label box.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { pushArrow, pushPins } from '../src/chem/mechanism';
import { labelBonds, labelFromJoiningAtom, labelGraph, labelSpec, layoutLabel } from '../src/chem/labels';
import { arialWidth } from '../src/text-metrics';
import { structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

const L = 14.4;

function editorOf(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  return ed;
}

/**
 * Bromomethane and a nucleophile typed as one label, with the two arrows of the SN2 on them, and what
 * Draw Next Intermediate makes of them. `at`: which side of the bromomethane the nucleophile is drawn.
 */
function sn2(text: string, at: 'left' | 'right') {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const nu = doc.addAtom(200 + (at === 'left' ? 0 : 5) * L, 200, 6, { charge: -1 }).id;
    const c = doc.addAtom(200 + (at === 'left' ? 2 : 3) * L, 200, 6).id;
    const br = doc.addAtom(200 + (at === 'left' ? 3 : 2) * L, 200, 35).id;
    return { nu, c, br, cb: doc.addBond(c, br, 1).id };
  });
  // (the label as the label box puts it on, which gives the atom the element of the label's first token)
  const ed = editorOf(doc);
  doc.edit('Label', () => ed.applyLabel(ids.nu, text));
  const push = (from: { kind: 'atom' | 'bond'; id: number }, to: { kind: 'atom'; id: number }) => {
    const p = pushArrow(doc, plainMeasure(doc), from as never, to as never)!;
    doc.edit('arrow', () => doc.addArrow({
      tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
    }));
  };
  push({ kind: 'atom', id: ids.nu }, { kind: 'atom', id: ids.c });
  push({ kind: 'bond', id: ids.cb }, { kind: 'atom', id: ids.br });
  const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
  return { out, nu: ids.nu };
}

/** The letters of an atom's label that its bond meets, as the label is drawn. */
function atTheBond(doc: Doc, id: number): string {
  const a = doc.atoms.get(id)!;
  const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id), true, false)!;
  const lay = layoutLabel(spec, labelBonds(doc, a), doc.style.labelSize, (t, s) => arialWidth(t, s));
  const to = doc.neighbors(id)[0];
  const runs = [...lay.runs].sort((p, q) => p.dx - q.dx);
  return (to.x > a.x ? runs[runs.length - 1] : runs[0]).text;
}

describe('the label of a nucleophile bonded by Draw Next Intermediate', () => {
  // The textbook SN2 of an anionic nucleophile on bromomethane: methoxide gives methoxymethane,
  // cyanide acetonitrile, thiophenoxide thioanisole, acetate methyl acetate (Clayden, Greeves and
  // Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 15, nucleophilic substitution at saturated
  // carbon); a silanolate gives the silyl ether of the same substitution.
  for (const [text, joins, smiles] of [
    ['MeO', 'O', 'COC'], ['AcO', 'O', 'COC(C)=O'], ['PhS', 'S', 'CSc1ccccc1'],
    ['NC', 'C', 'CC#N'], ['Me3SiO', 'O', 'CO[Si](C)(C)C'],
  ] as const) {
    it(`is written from the atom that made the bond: ${text}`, async () => {
      for (const at of ['left', 'right'] as const) {
        const { out, nu } = sn2(text, at);
        expect((await structures(out)).map((x) => x.smiles).sort(), `${text} ${at}`).toEqual([smiles, '[Br-]'].sort());
        expect(out.atoms.get(nu)!.label!.startsWith(joins), `${text} ${at}`).toBe(true);
        expect(atTheBond(out, nu), `${text} ${at}`).toBe(joins);
      }
    });
  }

  it('is left as it was where the label is read from its first letters already', () => {
    for (const text of ['OMe', 'SPh', 'CN', 'OSiMe3']) {
      const { out, nu } = sn2(text, 'left');
      expect(out.atoms.get(nu)!.label, text).toBe(text);
    }
  });
});

describe('labelFromJoiningAtom', () => {
  it('writes a label from its joining atom, hydrogens with the atom they are written on', () => {
    expect(labelFromJoiningAtom('MeO')).toBe('OMe');
    expect(labelFromJoiningAtom('H3CO')).toBe('OCH3');
    expect(labelFromJoiningAtom('BocHN')).toBe('NHBoc');
    expect(labelFromJoiningAtom('HMeN')).toBe('NHMe');
    expect(labelFromJoiningAtom('Cl2HC')).toBe('CHCl2');
    expect(labelFromJoiningAtom('MeO2C')).toBe('CO2Me');
    expect(labelFromJoiningAtom('HO')).toBe('OH');
    expect(labelFromJoiningAtom('Me3SiO')).toBe('OSiMe3');
  });

  it('gives nothing where the label is read from its first token, or cannot be reordered with certainty', () => {
    // (read from the first token already)
    expect(labelFromJoiningAtom('OMe')).toBe(null);
    expect(labelFromJoiningAtom('Ph')).toBe(null);
    expect(labelFromJoiningAtom('NH2')).toBe(null);
    expect(labelFromJoiningAtom('CH3O')).toBe(null);
    // (text that is not a formula, brackets, hyphens, or a charge written in)
    expect(labelFromJoiningAtom('(MeO)2P')).toBe(null);
    expect(labelFromJoiningAtom('t-BuO')).toBe(null);
    expect(labelFromJoiningAtom('Aryl')).toBe(null);
    expect(labelFromJoiningAtom('MeO−')).toBe(null);
    // (and a spelling that would read as another element: NiPr2 for iPr2N)
    expect(labelFromJoiningAtom('iPr2N')).toBe(null);
    // (an abbreviation of a whole reagent is one token, so its letters are never moved)
    expect(labelFromJoiningAtom('TEMPO')).toBe(null);
    expect(labelFromJoiningAtom('DPPH')).toBe(null);
  });

  it('keeps an ester the way round it was written', () => {
    // (the same atoms joined differently: the reading of the new spelling is compared atom by atom
    // with the whole of what is round it, so an ester is not turned into the other ester)
    for (const text of ['CH3CH2CO2CH2CH2O', 'PhOCOC6H4O', 'H2NCO2CH2']) {
      const back = labelFromJoiningAtom(text);
      if (back === null) continue;
      const was = labelGraph(text, 1)!, now = labelGraph(back, 1)!;
      expect(was.atoms.map((x) => x.z), text).toEqual(now.atoms.map((x) => x.z));
      expect(was.bonds.map((b) => `${b.a}-${b.b}:${b.order}`), text).toEqual(now.bonds.map((b) => `${b.a}-${b.b}:${b.order}`));
    }
  });
});
