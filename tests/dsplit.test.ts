// @vitest-environment jsdom
//
// d-Orbital splitting diagrams (src/design/dsplit.ts): an MO diagram with MoSpec.dsplit. The
// expected values come from Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson,
// 2014), chapter 10, never from running the code: cited at each one ("MFT", book page numbers).
import { describe, expect, it } from 'vitest';
import { D_GEOMETRIES, DSPLIT_PRESETS, dCount, dFill, dGeometry, dReadout, dSplitChemWarning, deltaMarkup, dShell, followDrawn, freeAtomD, fromDSplit, fromDSplitPreset, ionD, lfseMarkup, newDSplit, parseIon, readoutLines, resetDSplitLevels, sampleOf, sanitizeDSplit, setDSplit, spinMatters, splitLevels, withTitle, type DGeometry, type DSplit } from '../src/design/dsplit';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { soundContents } from '../src/io/clip-check';
import { drawMo, moCaptionRoles, moPlain, withLevel, type MoSpec } from '../src/design/mo';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { newDSplitPlate, putPlate } from '../src/design/plates';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const oh = (d: number, spin: 'high' | 'low'): MoSpec => fromDSplit({ geometry: 'oh', ion: 'M', d, spin, label: 'Δ_{o}', arrow: true, readouts: true });
const td = (d: number, spin: 'high' | 'low' = 'high'): MoSpec => fromDSplit({ geometry: 'td', ion: 'M', d, spin, label: 'Δ_{t}', arrow: true, readouts: true });
const config = (spec: MoSpec) => splitLevels(spec).map((l) => `${moPlain(l.label)}${l.electrons}`).join(' ');

describe('the metal ion', () => {
  it('gives the d electrons from the group and charge', () => {
    // MFT Table 10.6, p. 374: the aqua ions listed by d count
    const table: [string, number][] = [
      ['Ti3+', 1], ['V3+', 2], ['V2+', 3], ['Cr3+', 3], ['Cr2+', 4], ['Mn3+', 4], ['Mn2+', 5], ['Fe3+', 5],
      ['Fe2+', 6], ['Co3+', 6], ['Co2+', 7], ['Ni3+', 7], ['Ni2+', 8], ['Cu2+', 9], ['Zn2+', 10],
    ];
    for (const [ion, d] of table) { const p = parseIon(ion)!; expect(dCount(p.z, p.charge), ion).toBe(d); }
    // MFT Table 10.3, p. 361, lists V⁴⁺ and Cu²⁺ with one unpaired electron (d¹, d⁹) and Mn²⁺, Fe³⁺ with five (d⁵)
    const v4 = parseIon('V4+')!;
    expect(dCount(v4.z, v4.charge)).toBe(1);
  });

  it('reads the ways an ion is written, and names the d shell by row', () => {
    for (const t of ['Co3+', 'Co^{3+}', 'Co³⁺', 'Co+3', 'Co(III)', 'Co 3+']) expect(parseIon(t), t).toEqual({ symbol: 'Co', z: 27, charge: 3 });
    expect(parseIon('Cu+')).toEqual({ symbol: 'Cu', z: 29, charge: 1 });
    expect(parseIon('Xx3+')).toBeNull();
    expect(parseIon('hello')).toBeNull();
    // first, second and third transition series (MFT Figure 10.14 labels the first row's metal d orbitals 3d)
    expect(dShell(parseIon('Co3+')!.z)).toBe('3d');
    expect(dShell(parseIon('Pd2+')!.z)).toBe('4d');
    expect(dShell(parseIon('Pt2+')!.z)).toBe('5d');
    // not a d-block element
    const na = parseIon('Na+')!;
    expect(dCount(na.z, na.charge)).toBeNull();
  });
});

describe('octahedral filling and LFSE (MFT Table 10.7, p. 375)', () => {
  // [d, LFSE in fifths of Δo, unpaired] for the weak-field (high-spin) and strong-field (low-spin) arrangements
  const weak: [number, number, number][] = [[1, -2, 1], [2, -4, 2], [3, -6, 3], [4, -3, 4], [5, 0, 5], [6, -2, 4], [7, -4, 3], [8, -6, 2], [9, -3, 1], [10, 0, 0]];
  const strong: [number, number, number][] = [[1, -2, 1], [2, -4, 2], [3, -6, 3], [4, -8, 2], [5, -10, 1], [6, -12, 0], [7, -9, 1], [8, -6, 2], [9, -3, 1], [10, 0, 0]];
  it('matches the weak-field arrangements', () => {
    for (const [d, lfse, unpaired] of weak) { const r = dReadout(oh(d, 'high')); expect([r.lfse, r.unpaired], `d${d}`).toEqual([lfse, unpaired]); }
  });
  it('matches the strong-field arrangements', () => {
    for (const [d, lfse, unpaired] of strong) { const r = dReadout(oh(d, 'low')); expect([r.lfse, r.unpaired], `d${d}`).toEqual([lfse, unpaired]); }
  });
  it('gives the configurations of the table', () => {
    // Table 10.7's arrows: d⁶ strong field t2g⁶, weak field t2g⁴eg²; d⁴ weak field t2g³eg¹; d⁷ strong field t2g⁶eg¹
    expect(config(oh(6, 'low'))).toBe('t2g6 eg0');
    expect(config(oh(6, 'high'))).toBe('t2g4 eg2');
    expect(config(oh(4, 'high'))).toBe('t2g3 eg1');
    expect(config(oh(7, 'low'))).toBe('t2g6 eg1');
  });
  it('says spin makes a difference only from d⁴ to d⁷', () => {
    // p. 375: "For one to three and eight to ten electrons, there is no difference" between the arrangements
    const sets = D_GEOMETRIES[0].sets;
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((d) => spinMatters(sets, d))).toEqual([4, 5, 6, 7]);
  });
  it('writes the LFSE in fifths, as the table does', () => {
    expect(lfseMarkup(-12, 'Δ_{o}')).toBe('−12/5 Δ_{o}');
    expect(lfseMarkup(-10, 'Δ_{o}')).toBe('−10/5 Δ_{o}');
    expect(lfseMarkup(0, 'Δ_{o}')).toBe('0');
  });
});

describe('tetrahedral', () => {
  it('puts e below t2 and allows two spins only from d³ to d⁶', () => {
    // MFT section 10.3.5 and Figure 10.18, p. 381: e lower, t2 higher; p. 396: high and low spin
    // are possible in a tetrahedral field for d³ to d⁶
    const g = D_GEOMETRIES.find((x) => x.id === 'td')!;
    expect(g.sets.map((s) => moPlain(s.label))).toEqual(['e', 't2']);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((d) => spinMatters(g.sets, d))).toEqual([3, 4, 5, 6]);
  });
  it('fills Co²⁺ (d⁷) high spin with three unpaired electrons', () => {
    // MFT Table 10.3, p. 361: Co²⁺, n = 3, μS = 3.87 μB
    const r = dReadout(td(7));
    expect(config(td(7))).toBe('e4 t23');
    expect(r.unpaired).toBe(3);
    expect(r.moment.toFixed(2)).toBe('3.87');
  });
  it('gives the LFSE in fifths of Δt', () => {
    // Worked by hand from MFT's definition (section 10.3.3, p. 374: each electron's energy relative
    // to the average of the five orbitals) with the tetrahedral order of Figure 10.18: two e
    // orbitals at −3/5 Δt and three t2 at +2/5 Δt average to zero. High spin d⁷ (e⁴t2³):
    // 4(−3/5) + 3(+2/5) = −6/5 Δt; d⁵ (e²t2³): 0; d¹ (e¹): −3/5; d² (e²): −6/5; d³ (e²t2¹): −4/5
    expect(dReadout(td(7)).lfse).toBe(-6);
    expect(dReadout(td(5)).lfse).toBe(0);
    expect([1, 2, 3].map((d) => dReadout(td(d)).lfse)).toEqual([-3, -6, -4]);
  });
});

describe('square planar', () => {
  it('puts dx²−y² (b1g) far above the rest and gives no LFSE', () => {
    // MFT p. 379 and Figure 10.16: x² − y² ≫ z² > xz, yz > xy
    const sq = fromDSplit({ geometry: 'sq', ion: 'Ni^{2+}', d: 8, spin: 'low', label: 'Δ_{1}', arrow: true, readouts: true });
    expect(splitLevels(sq).map((l) => moPlain(l.label))).toEqual(['b2g', 'eg', 'a1g', 'b1g']);
    // p. 380: Ni²⁺ and Pt²⁺ (d⁸) square-planar complexes are diamagnetic, b1g empty
    const r = dReadout(sq);
    expect(r.unpaired).toBe(0);
    expect(splitLevels(sq).at(-1)!.electrons).toBe(0);
    expect(r.lfse).toBeNull();
    // and a diagram turned square planar starts low spin, even from a high-spin tetrahedral one
    expect(setDSplit(setDSplit(newDSplit(), { geometry: 'td' }), { geometry: 'sq' }).dsplit!.spin).toBe('low');
    expect(readoutLines(sq)[1]).toBe('μ_{S} = 0.00 μ_{B}');
  });
});

describe('spin-only moment (MFT Table 10.3, p. 361: μS for n = 1 to 5)', () => {
  it('is √(n(n + 2)) to two decimals', () => {
    // n unpaired from Table 10.7's weak-field d¹ to d⁵
    const want = ['1.73', '2.83', '3.87', '4.90', '5.92'];
    for (let n = 1; n <= 5; n++) expect(dReadout(oh(n, 'high')).moment.toFixed(2), `n = ${n}`).toBe(want[n - 1]);
  });
});

describe('the diagram', () => {
  it('starts as Co³⁺, octahedral, low spin, with the free ion labeled 3d', () => {
    const spec = newDSplit();
    expect(spec.dsplit).toMatchObject({ geometry: 'oh', ion: 'Co^{3+}', d: 6, spin: 'low', label: 'Δ_{o}' });
    const ion = spec.levels.find((l) => l.column === 'left')!;
    expect([ion.label, ion.n, ion.electrons]).toEqual(['3d', 5, 6]);
    expect(spec.titles).toEqual(['Co^{3+} free ion', 'Octahedral', '']);
    // the split levels average (weighted by their orbitals) to the free ion's place: the barycenter
    const split = splitLevels(spec);
    expect(split.reduce((t, l) => t + l.n * l.e, 0) / 5).toBeCloseTo(ion.e, 2);
    expect(readoutLines(spec)).toEqual(['Low spin d^{6}, 0 unpaired', 'LFSE = −12/5 Δ_{o}']);
  });

  it('fills in from a typed ion, and the d count can still be changed by hand', () => {
    let spec = setDSplit(newDSplit(), { ion: 'Fe2+' });
    expect(spec.dsplit!.ion).toBe('Fe^{2+}');
    expect(spec.dsplit!.d).toBe(6);
    spec = setDSplit(spec, { ion: 'Pd2+' });
    expect(spec.dsplit!.d).toBe(8);
    expect(spec.levels.find((l) => l.column === 'left')!.label).toBe('4d');
    spec = setDSplit(spec, { d: 3 });
    expect(spec.dsplit!.d).toBe(3);
    expect(spec.dsplit!.ion).toBe('Pd^{2+}');
    expect(dReadout(spec).electrons).toBe(3);
    // text that is no ion is kept and changes nothing else
    const odd = setDSplit(spec, { ion: 'M' });
    expect(odd.dsplit!.ion).toBe('M');
    expect(odd.dsplit!.d).toBe(3);
  });

  it('turns tetrahedral high spin with Δt, and back to Δo', () => {
    const t = setDSplit(newDSplit(), { geometry: 'td' });
    expect(t.dsplit).toMatchObject({ geometry: 'td', spin: 'high', label: 'Δ_{t}' });
    expect(t.titles[1]).toBe('Tetrahedral');
    expect(setDSplit(t, { geometry: 'oh' }).dsplit!.label).toBe('Δ_{o}');
    // a label typed by hand stays
    const own = setDSplit(setDSplit(newDSplit(), { label: 'Δ_{oct}' }), { geometry: 'td' });
    expect(own.dsplit!.label).toBe('Δ_{oct}');
    expect(deltaMarkup('Δo')).toBe('Δ_{o}');
    expect(deltaMarkup('10Dq')).toBe('10Dq');
  });

  it('keeps dragged levels when the spin changes, and the readout follows the electrons drawn', () => {
    const spec = newDSplit();
    const eg = spec.levels.findIndex((l) => moPlain(l.label) === 'eg');
    const dragged = withLevel(spec, eg, { e: 0.7 });
    const hs = setDSplit(dragged, { spin: 'high' });
    expect(hs.levels[eg].e).toBe(0.7);
    expect(config(hs)).toBe('t2g4 eg2');
    // an electron clicked off by hand: the readout says so, and no longer names a spin
    // (t2g⁴eg¹ is neither d⁵ arrangement of Table 10.7: high spin t2g³eg², low spin t2g⁵)
    const clicked = withLevel(hs, eg, { electrons: 1 });
    expect(dReadout(clicked).electrons).toBe(5);
    expect(readoutLines(clicked)[0]).toBe('d^{5}, 3 unpaired');
  });

  it('draws the arrow, its label and the readouts after the captions an MO diagram names', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const spec = newDSplit();
    let parts: ReturnType<typeof drawMo> | undefined;
    d.edit('Draw', () => { parts = drawMo(d, POINTS, spec, { x: 0, y: 0 }, 300, 220); });
    const roles = moCaptionRoles(spec);
    const texts = parts!.captions.map((id) => d.captions.get(id)!.runs.map((r) => r.text).join(''));
    expect(texts.length).toBe(roles.length + 3);
    expect(texts.slice(roles.length)).toEqual(['Δo', 'Low spin d6, 0 unpaired', 'LFSE = −12/5 Δo']);
    // the splitting arrow has a head at both ends
    const arrows = parts!.arrows.map((id) => d.arrows.get(id)!);
    expect(arrows.some((a) => a.headStyle === 'full' && a.tailStyle === 'full')).toBe(true);
    // without the extras, only the MO diagram's captions
    const plain = { ...spec, dsplit: { ...spec.dsplit!, arrow: false, readouts: false } as DSplit };
    d.edit('Draw', () => { parts = drawMo(d, POINTS, plain, { x: 0, y: 0 }, 300, 220); });
    expect(parts!.captions.length).toBe(moCaptionRoles(plain).length);
  });

  it('fills high spin one electron to an orbital first', () => {
    expect(dFill([{ n: 3 }, { n: 2 }], 4, 'high')).toEqual([3, 1]);
    expect(dFill([{ n: 3 }, { n: 2 }], 4, 'low')).toEqual([4, 0]);
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const pptxOpts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

describe('saving', () => {
  const made = () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newDSplitPlate(doc.style.bondLength);
    d.mo = setDSplit(setDSplit(d.mo!, { geometry: 'td', ion: 'Co2+' }), { barycenter: true, label: 'Δ_{tet}' });
    doc.edit('d-Orbital Splitting', () => { putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    return { doc, mo: d.mo };
  };

  it('keeps the diagram and its choices through CDXML', () => {
    const { doc, mo } = made();
    const back = readCdxml(writeCdxml(doc, { name: 't.cdxml' })).doc;
    const f = [...back.shapes.values()].find((s) => s.plate?.mo)!;
    expect(f.plate!.mo!.dsplit).toEqual(mo.dsplit);
    expect(f.plate!.mo!.levels).toEqual(mo.levels);
  });

  it('keeps the diagram and its choices through PowerPoint', async () => {
    const { doc, mo } = made();
    const { Deck } = await import('../src/deck/deck');
    const deck = Deck.blank(new Doc());
    const file = await writePptx({ slides: [{ layout: 'blank', doc, notes: '' }], size: deck.size, master: deck.master }, pptxOpts);
    const f = readPptx(file).slides[0].contents.shapes.find((s) => s.plate?.mo)!;
    expect(f.plate!.mo!.dsplit).toEqual(mo.dsplit);
    expect(f.plate!.mo!.levels.map((l) => l.lf)).toEqual(mo.levels.map((l) => l.lf));
  });

  it('opens an MO diagram saved before d-orbital splitting as it was', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const old = JSON.parse(JSON.stringify(newDSplitPlate(10)));
    delete old.mo.dsplit;
    for (const l of old.mo.levels) delete l.lf;
    doc.edit('MO', () => { putPlate(doc, POINTS, old, { x: 0, y: 0 }); });
    const back = readCdxml(writeCdxml(doc, { name: 't.cdxml' })).doc;
    const f = [...back.shapes.values()].find((s) => s.plate?.mo)!;
    expect(f.plate!.mo!.dsplit).toBeUndefined();
    expect(f.name).toBe('MO diagram');
  });
});

// ---------------------------------------------------------------- fixes from review
// The chemistry values below are from MFT as cited; where a test only checks that what was drawn or
// typed is kept (levels, titles, file values), the settings are invented and say so.

/** A diagram on a page, with an editor and a Side Panel showing it (the panel's restyle as the app's: one edit). */
function onPage(start: MoSpec = newDSplit()) {
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  const d = { ...newDSplitPlate(doc.style.bondLength), mo: start };
  let id = 0;
  doc.edit('d-Orbital Splitting', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
  const section = document.createElement('section'), body = document.createElement('div');
  section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
  const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) }) as Selection;
  const p = new StylePanel(section, body, doc, sel, () => p.refresh());
  p.plate = {
    edit() { /* not used */ },
    restyle: (sid, patch) => { const s = doc.shapes.get(sid)!; doc.edit('Edit d-Orbital Splitting', () => { putPlate(doc, POINTS, { ...s.plate!, ...patch }, { x: s.x1, y: s.y1 }, sid); }); },
  };
  p.refresh(true);
  const mo = () => doc.shapes.get(id)!.plate!.mo!;
  return { doc, id, p, body, mo };
}
const idx = (spec: MoSpec, name: string) => spec.levels.findIndex((l) => moPlain(l.label) === name);

describe('a new metal ion keeps what was changed by hand', () => {
  it('keeps dragged, renamed and added levels and edited titles; sets d, the shell name and an automatic title', () => {
    // (the drag, the names and the titles are invented; the typed title is no sample complex's own, which
    // a new ion would put back to the geometry's name; the d counts are MFT Table 10.6, p. 374, Fe²⁺ d⁶,
    // and group less charge, section 2.2.4, for Rh³⁺: group 9 − 3 = d⁶)
    let spec = newDSplit();
    spec = withLevel(spec, idx(spec, 'eg'), { e: 0.9 });
    spec = withLevel(spec, idx(spec, 't2g'), { label: 'T' });
    spec = { ...spec, levels: [...spec.levels, { column: 'right', label: 'extra', e: 0.5, n: 1, electrons: 0 }], titles: [spec.titles[0], '[Co(en)_{3}]^{3+}', ''] };
    const fe = setDSplit(spec, { ion: 'Fe2+' });
    expect(fe.dsplit!.d).toBe(6);
    expect(fe.levels.find((l) => moPlain(l.label) === 'eg')!.e).toBe(0.9);
    expect(fe.levels.some((l) => l.label === 'T')).toBe(true);
    expect(fe.levels.some((l) => l.label === 'extra')).toBe(true);
    expect(fe.titles).toEqual(['Fe^{2+} free ion', '[Co(en)_{3}]^{3+}', '']);
    // a title typed over stays; the free ion's level becomes 4d, and the split levels made from it follow
    const rh = setDSplit({ ...fe, titles: ['Mine', fe.titles[1], ''] }, { ion: 'Rh3+' });
    expect(rh.titles[0]).toBe('Mine');
    expect(rh.levels.find((l) => l.column === 'left')!.label).toBe('4d');
    expect(rh.levels.filter((l) => l.column === 'middle').every((l) => l.from === '4d')).toBe(true);
    expect(rh.dsplit!.d).toBe(6);
    // text that is no ion: the levels are as they were
    const odd = setDSplit(rh, { ion: 'hello' });
    expect(odd.levels.map((l) => [l.label, l.e])).toEqual(rh.levels.map((l) => [l.label, l.e]));
    // only a new geometry draws the levels again
    expect(setDSplit(rh, { geometry: 'td' }).levels.some((l) => l.label === 'T')).toBe(false);
  });
});

describe('the spin buttons and clicked electrons', () => {
  it('lights the spin the drawn electrons have; a press always fills again', () => {
    // MFT Table 10.7, p. 375: d⁶ weak field (high spin) t2g⁴eg², strong field (low spin) t2g⁶
    let spec = newDSplit();
    spec = withLevel(spec, idx(spec, 't2g'), { electrons: 4 });
    spec = followDrawn(withLevel(spec, idx(spec, 'eg'), { electrons: 2 }));
    expect(spec.dsplit!.spin).toBe('low');
    expect(dReadout(spec).spin).toBe('high');
    const { body, mo, doc } = onPage(spec);
    const btn = (t: string) => [...body.querySelectorAll<HTMLButtonElement>('.seg button')].find((b) => b.textContent === t)!;
    expect(btn('High Spin').getAttribute('aria-checked')).toBe('true');
    expect(btn('Low Spin').getAttribute('aria-checked')).toBe('false');
    const before = doc.undoLabel;
    btn('Low Spin').click();
    expect(config(mo())).toBe('t2g6 eg0');
    doc.undo();
    expect(config(mo())).toBe('t2g4 eg2');
    expect(doc.undoLabel).toBe(before);
    // and the spin already chosen refills too
    expect(config(setDSplit(spec, { spin: 'low' }))).toBe('t2g6 eg0');
  });

  it('lights neither when the drawn filling is neither', () => {
    // t2g⁴eg¹ is neither d⁵ arrangement of MFT Table 10.7 (t2g³eg² or t2g⁵)
    let spec = setDSplit(newDSplit(), { spin: 'high', d: 5 });
    spec = followDrawn(withLevel(spec, idx(spec, 't2g'), { electrons: 4 }));
    spec = followDrawn(withLevel(spec, idx(spec, 'eg'), { electrons: 1 }));
    const { body } = onPage(spec);
    expect([...body.querySelectorAll('.seg button')].map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false']);
  });

  it('a click on a split level sets d Electrons and the free ion in the same undo step', () => {
    // (Co³⁺ low spin, MFT Table 10.7: t2g⁶; one more clicked into eg makes 7 drawn)
    const { doc, id, mo } = onPage();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    Object.assign(ed, { measure: () => POINTS, fullMeasure: () => POINTS });
    (ed as unknown as { clickMoLevel(f: number, l: number): void }).clickMoLevel(id, idx(mo(), 'eg'));
    expect(mo().dsplit!.d).toBe(7);
    expect(mo().levels.find((l) => l.column === 'left')!.electrons).toBe(7);
    expect(config(mo())).toBe('t2g6 eg1');
    doc.undo();
    expect(mo().dsplit!.d).toBe(6);
    expect(mo().levels.find((l) => l.column === 'left')!.electrons).toBe(6);
    host.remove();
  });
});

describe('LFSE after a drag', () => {
  it('is not given when the split levels are drawn out of the order of their energies', () => {
    // (eg dragged below t2g: invented; the d⁴ high-spin LFSE of MFT Table 10.7 is −3/5 Δo only in the book's order)
    const spec = setDSplit(newDSplit(), { d: 4, spin: 'high' });
    expect(dReadout(spec).lfse).toBe(-3);
    const dragged = setDSplit(withLevel(spec, idx(spec, 'eg'), { e: 0.05 }), { d: 4 });
    expect(dReadout(dragged).lfse).toBeNull();
    expect(readoutLines(dragged)[1].startsWith('μ_{S}')).toBe(true);
    const { body } = onPage(dragged);
    expect([...body.querySelectorAll('.style-row > span')].some((s) => s.firstChild?.textContent === 'LFSE')).toBe(false);
  });
});

describe('ion parsing', () => {
  it('reads lower case, repeated signs, Roman numerals to IX and negative ones', () => {
    expect(parseIon('fe3+')).toEqual({ symbol: 'Fe', z: 26, charge: 3 });
    expect(parseIon('Fe+++')).toEqual({ symbol: 'Fe', z: 26, charge: 3 });
    expect(parseIon('Ir(IX)')).toEqual({ symbol: 'Ir', z: 77, charge: 9 });
    expect(parseIon('Fe(-II)')).toEqual({ symbol: 'Fe', z: 26, charge: -2 });
    expect(parseIon('Fe(−II)')).toEqual({ symbol: 'Fe', z: 26, charge: -2 });
    // d count: group less the charge (MFT section 2.2.4); Fe³⁺ d⁵ (Table 10.6, p. 374)
    expect(ionD('fe3+')).toBe(5);
  });

  it('leaves d Electrons alone, and marks the field, when no count from 0 to 10 is read', () => {
    // group less charge: Zn 12, Cu 11, Mn 7 − 8 = −1, Fe 8 + 3 = 11, all outside 0 to 10
    for (const t of ['Zn', 'Cu', 'Mn8+', 'Fe3-', 'hello']) {
      expect(ionD(t), t).toBeNull();
      expect(setDSplit(newDSplit(), { ion: t }).dsplit!.d, t).toBe(6);
    }
    const { body } = onPage(setDSplit(newDSplit(), { ion: 'Zn' }));
    const inp = [...body.querySelectorAll('.style-row')].find((r) => r.firstElementChild?.firstChild?.textContent === 'Metal Ion')!.querySelector('input')!;
    expect(inp.classList.contains('unread')).toBe(true);
    expect(inp.title).toContain('Not recognized');
    const ok = onPage().body;
    expect(ok.querySelector('input.unread')).toBeNull();
  });
});

describe('Reset Levels', () => {
  it('puts the split levels back, keeping the ion, d count and spin, in one undo step', () => {
    // (the drag, rename and added level are invented; the default octahedral levels are MFT Figure 10.11)
    let spec = setDSplit(newDSplit(), { ion: 'Fe3+', spin: 'high' });
    spec = withLevel(spec, idx(spec, 'eg'), { e: 0.1 });
    spec = withLevel(spec, idx(spec, 't2g'), { label: 'T' });
    spec = { ...spec, levels: [...spec.levels, { column: 'middle', label: 'x', e: 0.8, n: 1, electrons: 0 }] };
    const back = resetDSplitLevels(spec);
    expect(splitLevels(back).map((l) => [moPlain(l.label), l.e, l.n])).toEqual(D_GEOMETRIES[0].sets.map((s) => [moPlain(s.label), s.at, s.n]));
    expect(back.dsplit).toEqual(spec.dsplit);
    // Fe³⁺ d⁵ high spin: t2g³eg² (MFT Table 10.7)
    expect(config(back)).toBe('t2g3 eg2');
    const { body, mo, doc } = onPage(spec);
    const btn = [...body.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reset Levels')!;
    expect(btn.title).toBeTruthy();
    btn.click();
    expect(config(mo())).toBe('t2g3 eg2');
    doc.undo();
    expect(mo().levels.some((l) => l.label === 'T')).toBe(true);
  });
});

describe('dsplit read from a file or the clipboard', () => {
  it('falls back to defaults for anything unsound, and the diagram still draws', () => {
    // (all invented values)
    const bad = { geometry: 'zz', ion: {}, d: 99, spin: 'sideways', label: 5, arrow: 'yes', readouts: 1, barycenter: 'x' };
    const base = newDSplit().dsplit!;
    expect(sanitizeDSplit(bad)).toEqual({ geometry: base.geometry, ion: base.ion, d: base.d, spin: base.spin, label: 'Δ_{o}', arrow: base.arrow, readouts: base.readouts });
    expect(sanitizeDSplit({ ...base, d: 2.5, barycenter: true })).toEqual({ ...base, barycenter: true });
    expect(sanitizeDSplit({ ...base, mirrored: true })).toEqual({ ...base, mirrored: true });
    expect(sanitizeDSplit({ ...base, mirrored: false })).toEqual(base);
    expect(sanitizeDSplit('x')).toBeNull();
  });

  it('CDXML: a label that is not text is replaced and the diagram opens', () => {
    const { doc } = onPage();
    let file = writeCdxml(doc, { name: 't.cdxml' });
    const before = file;
    // (the plate is JSON inside the shape's JSON tag: its quotes written \&quot; and Δ as \u0394)
    file = file.replace('\\&quot;label\\&quot;:\\&quot;\\u0394_{o}\\&quot;,\\&quot;arrow', '\\&quot;label\\&quot;:5,\\&quot;arrow');
    expect(file).not.toBe(before);
    const back = readCdxml(file).doc;
    const f = [...back.shapes.values()].find((s) => s.plate?.mo)!;
    expect(f.plate!.mo!.dsplit!.label).toBe('Δ_{o}');
    const d = new Doc();
    d.style = { ...ACS_1996 };
    expect(() => d.edit('Draw', () => { drawMo(d, POINTS, f.plate!.mo!, { x: 0, y: 0 }, 300, 220); })).not.toThrow();
  });

  it('the clipboard: an unsound dsplit is made sound', () => {
    const { doc, id } = onPage();
    const s = JSON.parse(JSON.stringify(doc.shapes.get(id)));
    s.plate.mo.dsplit = { geometry: 'oh', ion: 'Co^{3+}', d: 6, spin: 'low', label: { x: 1 }, arrow: true, readouts: true };
    const got = soundContents({ shapes: [s] })!;
    expect(got.shapes[0].plate!.mo!.dsplit!.label).toBe('Δ_{o}');
  });
});

describe('non-cubic crystal-field geometries and complex presets', () => {
  const geoSpec = (geometry: DGeometry, d: number, spin: 'high' | 'low') =>
    fromDSplit({ geometry, ion: 'M', d, spin, label: dGeometry(geometry).delta, arrow: true, readouts: true });

  it('orders levels, degeneracies and unpaired counts for all 6 non-cubic fields', () => {
    // Expected level orders and degeneracies:
    // - tbp, spy, lin, pbp: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), Table 10.4, p. 363
    // - jt (tetragonal z-out distortion of Oh): Miessler, Fischer and Tarr, 5th ed., Section 10.3.4, pp. 377–380, Figure 10.14
    // - tpl (trigonal planar D3h): Krishnamurthy and Schaap, J. Chem. Educ. 1969, 46, 799, Table II
    const expected: [DGeometry, string, number, [string, number][]][] = [
      ['tbp', 'D_{3h}', 5, [['e″', 2], ['e′', 2], ['a1′', 1]]],
      ['spy', 'C_{4v}', 5, [['e', 2], ['b2', 1], ['a1', 1], ['b1', 1]]],
      ['jt', 'D_{4h}', 6, [['eg', 2], ['b2g', 1], ['a1g', 1], ['b1g', 1]]],
      ['lin', 'D_{∞h}', 2, [['δg', 2], ['πg', 2], ['σg+', 1]]],
      ['tpl', 'D_{3h}', 3, [['e″', 2], ['a1′', 1], ['e′', 2]]],
      ['pbp', 'D_{5h}', 7, [['e1″', 2], ['e2′', 2], ['a1′', 1]]],
    ];
    for (const [id, pg, cn, sets] of expected) {
      const g = dGeometry(id);
      expect([g.pointGroup, g.cn], id).toEqual([pg, cn]);
      const spec = geoSpec(id, 5, 'high');
      expect(splitLevels(spec).map((l) => [moPlain(l.label), l.n]), id).toEqual(sets);
      // High-spin d⁵ puts 1 electron in each of the 5 d orbitals: 5 unpaired (MFT Table 10.3, p. 361)
      const r = dReadout(spec);
      expect(r.unpaired, id).toBe(5);
      // Non-cubic fields depend on multiple parameters, so LFSE is null and readoutLines shows μS
      expect(r.lfse, id).toBeNull();
      expect(readoutLines(spec)[1], id).toBe('μ_{S} = 5.92 μ_{B}');
    }

    // Low-spin fillings from the cited level orders:
    // tbp d⁸ (e.g. Fe(CO)₅, MFT Table 10.4 p. 363): (e″)⁴(e′)⁴(a1′)⁰ -> 0 unpaired
    expect(dReadout(geoSpec('tbp', 8, 'low')).unpaired).toBe(0);
    // spy d⁸ (MFT Table 10.4 p. 363): e⁴ b2² a1² b1⁰ -> 0 unpaired; d⁷ -> 1 unpaired in a1
    expect(dReadout(geoSpec('spy', 8, 'low')).unpaired).toBe(0);
    expect(dReadout(geoSpec('spy', 7, 'low')).unpaired).toBe(1);
    // jt d⁹ (Cu²⁺ z-elongated, MFT Section 10.3.4 pp. 377–379): eg⁴ b2g² a1g² b1g¹ -> 1 unpaired
    expect(dReadout(geoSpec('jt', 9, 'low')).unpaired).toBe(1);
    // tpl d⁶ low spin (Krishnamurthy and Schaap, J. Chem. Educ. 1969, 46, 799): (e″)⁴(a1′)²(e′)⁰ -> 0 unpaired
    expect(dReadout(geoSpec('tpl', 6, 'low')).unpaired).toBe(0);
    // pbp d⁴ low spin (MFT Table 10.4 p. 363): (e1″)⁴ -> 0 unpaired; d⁶ low spin: (e1″)⁴(e2′)² -> 2 unpaired by Hund's rule
    expect(dReadout(geoSpec('pbp', 4, 'low')).unpaired).toBe(0);
    expect(dReadout(geoSpec('pbp', 6, 'low')).unpaired).toBe(2);
  });

  it('parenthesizes labels containing ^ in dReadout.config so linear σg+ does not merge superscripts', () => {
    // Linear d¹⁰ (e.g. [Ag(NH₃)₂]⁺, MFT Table 10.4, p. 363): δg⁴ πg⁴ (σg+)²
    const lin10 = geoSpec('lin', 10, 'low');
    expect(dReadout(lin10).config).toBe('δ_{g}^{4} π_{g}^{4} (σ_{g}^{+})^{2}');
    expect(dReadout(lin10).unpaired).toBe(0);
  });

  it('builds all 7 DSPLIT_PRESETS with textbook d counts, spins, unpaired counts and titles', () => {
    // Citations for the 7 complexes (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson, 2014):
    // - [Co(NH₃)₆]³⁺: Co³⁺ d⁶ octahedral low spin, 0 unpaired (Table 10.7, p. 375)
    // - [Fe(H₂O)₆]²⁺: Fe²⁺ d⁶ octahedral high spin, 4 unpaired (Table 10.6 p. 374, Table 10.7 p. 375)
    // - [Ni(CN)₄]²⁻: Ni²⁺ d⁸ square planar low spin, 0 unpaired (Section 10.3.4, p. 380)
    // - [Cu(H₂O)₆]²⁺: Cu²⁺ d⁹ Jahn–Teller elongated, 1 unpaired (Section 10.3.4, pp. 377–379; Table 10.3, p. 361)
    // - Fe(CO)₅: Fe(0) d⁸ trigonal bipyramidal low spin, 0 unpaired (Table 10.4, p. 363; group 8, charge 0)
    // - [CoCl₄]²⁻: Co²⁺ d⁷ tetrahedral high spin, 3 unpaired (Section 10.3.5, p. 381; Table 10.3, p. 361)
    // - [Ag(NH₃)₂]⁺: Ag⁺ d¹⁰ linear, 0 unpaired (Table 10.4, p. 363; group 11 − 1 = 10)
    const table: [string, DGeometry, number, 'high' | 'low', number, string][] = [
      ['co-nh3-6', 'oh', 6, 'low', 0, '[Co(NH_{3})_{6}]^{3+}'],
      ['fe-h2o-6', 'oh', 6, 'high', 4, '[Fe(H_{2}O)_{6}]^{2+}'],
      ['ni-cn-4', 'sq', 8, 'low', 0, '[Ni(CN)_{4}]^{2−}'],
      ['cu-h2o-6', 'jt', 9, 'low', 1, '[Cu(H_{2}O)_{6}]^{2+}'],
      ['fe-co-5', 'tbp', 8, 'low', 0, 'Fe(CO)_{5}'],
      ['co-cl-4', 'td', 7, 'high', 3, '[CoCl_{4}]^{2−}'],
      ['ag-nh3-2', 'lin', 10, 'low', 0, '[Ag(NH_{3})_{2}]^{+}'],
    ];
    expect(DSPLIT_PRESETS.map((p) => p.id)).toEqual(table.map((r) => r[0]));
    for (const [id, geo, d, spin, unpaired, title] of table) {
      const spec = fromDSplitPreset(id)!;
      expect(spec, id).not.toBeNull();
      expect([spec.dsplit!.geometry, spec.dsplit!.d, spec.dsplit!.spin], id).toEqual([geo, d, spin]);
      expect(dReadout(spec).unpaired, id).toBe(unpaired);
      expect(spec.titles[1], id).toBe(title);
    }
    expect(fromDSplitPreset('unknown')).toBeNull();
    // Switching geometry from a preset updates titles[1] to the new geometry's name
    const switched = setDSplit(fromDSplitPreset('co-nh3-6')!, { geometry: 'td' });
    expect(switched.titles[1]).toBe('Tetrahedral');
  });

  it('round-trips new geometry IDs through sanitizeDSplit, CDXML and PowerPoint', async () => {
    for (const geo of ['tbp', 'pbp', 'lin'] as const) {
      expect(sanitizeDSplit({ geometry: geo, ion: 'Fe', d: 8, spin: 'low', label: 'Δ', arrow: true, readouts: true })?.geometry).toBe(geo);
    }
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const plate = { ...newDSplitPlate(doc.style.bondLength), mo: fromDSplitPreset('fe-co-5')! };
    doc.edit('d-Orbital Splitting', () => { putPlate(doc, POINTS, plate, { x: 80, y: 80 }); });

    const cdxmlBack = readCdxml(writeCdxml(doc, { name: 'tbp.cdxml' })).doc;
    const f1 = [...cdxmlBack.shapes.values()].find((s) => s.plate?.mo)!;
    expect(f1.plate!.mo!.dsplit!.geometry).toBe('tbp');
    expect(f1.plate!.mo!.titles[1]).toBe('Fe(CO)_{5}');

    const { Deck } = await import('../src/deck/deck');
    const deck = Deck.blank(new Doc());
    const pptx = await writePptx({ slides: [{ layout: 'blank', doc, notes: '' }], size: deck.size, master: deck.master }, pptxOpts);
    const f2 = readPptx(pptx).slides[0].contents.shapes.find((s) => s.plate?.mo)!;
    expect(f2.plate!.mo!.dsplit!.geometry).toBe('tbp');
    expect(f2.plate!.mo!.levels).toEqual(plate.mo.levels);
  });
});

describe('post-transition d¹⁰ cations, gas-phase free atoms and chemistry warnings', () => {
  it('gives d¹⁰ and the (n−1)d shell for post-transition main-group cations', () => {
    // Closed (n−1)d¹⁰ cores of post-transition p-block cations once outer p/s electrons are removed
    // or partially removed (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson, 2014,
    // Table 2.2, p. 36: Ga [Ar]3d¹⁰4s²4p¹, Ge [Ar]3d¹⁰4s²4p², In [Kr]4d¹⁰5s²5p¹, Sn [Kr]4d¹⁰5s²5p²,
    // Sb [Kr]4d¹⁰5s²5p³, Tl [Xe]4f¹⁴5d¹⁰6s²6p¹, Pb [Xe]4f¹⁴5d¹⁰6s²6p², Bi [Xe]4f¹⁴5d¹⁰6s²6p³)
    const cations: [string, string][] = [
      ['Ga3+', '3d'], ['Ge4+', '3d'],
      ['In+', '4d'], ['In3+', '4d'], ['Sn2+', '4d'], ['Sn4+', '4d'], ['Sb3+', '4d'],
      ['Tl+', '5d'], ['Tl3+', '5d'], ['Pb2+', '5d'], ['Pb4+', '5d'], ['Bi3+', '5d'],
    ];
    for (const [text, shell] of cations) {
      const p = parseIon(text)!;
      expect(dCount(p.z, p.charge), text).toBe(10);
      expect(dShell(p.z), text).toBe(shell);
    }
    // Neutral main-group metals and over-oxidized cations breaking into the d¹⁰ shell give null
    for (const text of ['Ga', 'Sn', 'Pb', 'Ga4+', 'Sn5+', 'As3+']) {
      expect(ionD(text), text).toBeNull();
    }
  });

  it('gives neutral gas-phase free-atom d counts (MFT Table 2.2, p. 36)', () => {
    // Ground-state electron configurations from Miessler, Fischer and Tarr, 5th ed., Table 2.2, p. 36:
    // Pd [Kr]4d¹⁰ (10); Cr [Ar]4s¹3d⁵ (5), Cu [Ar]4s¹3d¹⁰ (10), Mo [Kr]5s¹4d⁵ (5), Ru [Kr]5s¹4d⁷ (7),
    // Rh [Kr]5s¹4d⁸ (8), Ag [Kr]5s¹4d¹⁰ (10), Pt [Xe]4f¹⁴6s¹5d⁹ (9), Au [Xe]4f¹⁴6s¹5d¹⁰ (10);
    // Fe [Ar]4s²3d⁶ (6), Co [Ar]4s²3d⁷ (7), Ni [Ar]4s²3d⁸ (8), W [Xe]4f¹⁴6s²5d⁴ (4)
    const table: [string, number][] = [
      ['Pd', 10],
      ['Cr', 5], ['Cu', 10], ['Mo', 5], ['Ru', 7], ['Rh', 8], ['Ag', 10], ['Pt', 9], ['Au', 10],
      ['Fe', 6], ['Co', 7], ['Ni', 8], ['W', 4],
    ];
    for (const [sym, d] of table) {
      expect(freeAtomD(parseIon(sym)!.z), sym).toBe(d);
    }
    expect(freeAtomD(parseIon('Ga')!.z)).toBeNull();
  });

  it('flags mismatched drawn d counts and distinguishes neutral gas-phase free-atom counts', () => {
    // Matching ions give null: Co³⁺ d⁶, Fe²⁺ d⁶ (MFT Table 10.6, p. 374), Fe(0) d⁸ in Fe(CO)₅ (Table 10.4, p. 363), Ga³⁺ d¹⁰ (Table 2.2, p. 36)
    expect(dSplitChemWarning(newDSplit())).toBeNull();
    expect(dSplitChemWarning(fromDSplitPreset('fe-co-5')!)).toBeNull();
    expect(dSplitChemWarning(setDSplit(newDSplit(), { ion: 'Ga3+' }))).toBeNull();

    // Fe²⁺ is 3d⁶ (MFT Table 10.6, p. 374); drawing d⁵ flags a mismatch
    const mismatch = dSplitChemWarning(setDSplit(setDSplit(newDSplit(), { ion: 'Fe2+' }), { d: 5 }));
    expect(mismatch).toEqual({
      expected: 6,
      drawn: 5,
      shell: '3d',
      ionText: 'Fe²⁺',
      kind: 'mismatch',
      message: 'Fe²⁺ has 3d⁶ (6 d electrons), not d⁵.',
    });

    // Ti³⁺ is 3d¹ (MFT Table 10.6, p. 374): singular "1 d electron"
    const ti = dSplitChemWarning(setDSplit(setDSplit(newDSplit(), { ion: 'Ti3+' }), { d: 2 }));
    expect(ti?.message).toBe('Ti³⁺ has 3d¹ (1 d electron), not d².');

    // Neutral Fe has d⁸ in a coordination complex (MFT Table 10.4, p. 363, Fe(CO)₅) vs 3d⁶4s² in the isolated gas-phase atom (Table 2.2, p. 36)
    const free = dSplitChemWarning(setDSplit(setDSplit(newDSplit(), { ion: 'Fe' }), { d: 6 }));
    expect(free).toEqual({
      expected: 8,
      drawn: 6,
      shell: '3d',
      ionText: 'Fe',
      kind: 'free-atom',
      message: 'Fe has d⁸ in a coordination complex (or 3d⁶ in the isolated gas-phase atom).',
    });
  });
});

describe('a sample complex given another metal ion', () => {
  it('stops naming the old metal in its middle title, and keeps a title typed by hand', () => {
    // [Co(NH3)6]3+ is a cobalt(III) complex (Miessler, G. L., Fischer, P. J. and Tarr, D. A., Inorganic
    // Chemistry, 5th ed., Pearson, 2014, chapter 10, p. 374): with Fe3+ it is no longer that complex, so the
    // automatic title goes back to the geometry's own name (Octahedral)
    const preset = fromDSplitPreset('co-nh3-6')!;
    const fe = setDSplit(preset, { ion: 'Fe3+' });
    expect(fe.titles[0]).toBe('Fe^{3+} free ion');
    expect(fe.titles[1]).toBe('Octahedral');
    // a formula typed by the person is theirs to keep
    const typed = setDSplit({ ...preset, titles: [preset.titles[0], '[Co(en)_{3}]^{3+}', preset.titles[2]] }, { ion: 'Fe3+' });
    expect(typed.titles[1]).toBe('[Co(en)_{3}]^{3+}');
    // the same metal written again keeps the formula
    expect(setDSplit(preset, { ion: 'Co3+' }).titles[1]).toBe('[Co(NH_{3})_{6}]^{3+}');
  });

  it('keeps a title typed by hand that is a sample complex\'s own formula', async () => {
    // [Co(NH3)6]3+ as typed by the person on a diagram not made from the sample (Miessler, Fischer and Tarr,
    // 5th ed., chapter 10): theirs to keep when the ion changes, or the geometry
    const own = newDSplit();
    const typed = { ...own, titles: [own.titles[0], '[Co(NH_{3})_{6}]^{3+}', own.titles[2]] as typeof own.titles };
    expect(setDSplit(typed, { ion: 'Fe3+' }).titles[1]).toBe('[Co(NH_{3})_{6}]^{3+}');
    expect(setDSplit(typed, { geometry: 'td' }).titles[1]).toBe('[Co(NH_{3})_{6}]^{3+}');
    // while the sample's own title, as picked, still goes with another geometry
    expect(setDSplit(fromDSplitPreset('co-nh3-6')!, { geometry: 'td' }).titles[1]).toBe(dGeometry('td').name);
    // and the mark that the title is the sample's goes with the diagram through PowerPoint
    const preset = fromDSplitPreset('co-nh3-6')!;
    expect(sanitizeDSplit(JSON.parse(JSON.stringify(preset.dsplit)))!.presetTitle).toBe('[Co(NH_{3})_{6}]^{3+}');
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newDSplitPlate(doc.style.bondLength);
    d.mo = preset;
    doc.edit('d-Orbital Splitting', () => { putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
    const { Deck } = await import('../src/deck/deck');
    const deck = Deck.blank(new Doc());
    const file = await writePptx({ slides: [{ layout: 'blank', doc, notes: '' }], size: deck.size, master: deck.master }, pptxOpts);
    const back = readPptx(file).slides[0].contents.shapes.find((s) => s.plate?.mo)!.plate!.mo!;
    expect(back.dsplit!.presetTitle).toBe('[Co(NH_{3})_{6}]^{3+}');
    expect(setDSplit(back, { ion: 'Fe3+' }).titles[1]).toBe('Octahedral');
  });

  // a diagram as saved before there was a presetTitle mark
  const unmarked = (spec: MoSpec): MoSpec => {
    const { presetTitle: _, ...ds } = spec.dsplit!;
    return { ...spec, dsplit: ds };
  };

  it('on a diagram saved before the mark, takes the sample\'s formula as the automatic title while all its choices are the sample\'s', () => {
    // [Co(NH3)6]3+: octahedral low-spin d6 cobalt(III) (Miessler, Fischer and Tarr, 5th ed., chapter 10, p. 374)
    const old = unmarked(fromDSplitPreset('co-nh3-6')!);
    expect(setDSplit(old, { ion: 'Fe3+' }).titles[1]).toBe('Octahedral');
    expect(setDSplit(old, { geometry: 'td' }).titles[1]).toBe('Tetrahedral');
    // another choice changed first (the spin, or electrons clicked on a level): still the sample's title, now with the mark
    expect(setDSplit(setDSplit(old, { spin: 'high' }), { ion: 'Fe3+' }).titles[1]).toBe('Octahedral');
    const at = old.levels.findIndex((l) => l.column === 'middle');
    const clicked = followDrawn(withLevel(old, at, { electrons: 5 }));
    expect(clicked.dsplit!.d).toBe(5);
    expect(setDSplit(clicked, { ion: 'Fe3+' }).titles[1]).toBe('Octahedral');
    // the formula on a diagram that is not the sample's (Fe3+) was typed there: it stays
    const typed = unmarked(newDSplit());
    const fe = { ...typed, titles: ['', '[Co(NH_{3})_{6}]^{3+}', ''] as MoSpec['titles'], dsplit: { ...typed.dsplit!, ion: 'Fe^{3+}', d: 5 } };
    expect(setDSplit(fe, { ion: 'Mn3+' }).titles[1]).toBe('[Co(NH_{3})_{6}]^{3+}');
  });

  it('keeps the sample\'s formula once it is typed by hand over another title', () => {
    const formula = '[Co(NH_{3})_{6}]^{3+}';
    const again = withTitle(withTitle(fromDSplitPreset('co-nh3-6')!, 1, 'My complex'), 1, formula);
    expect(setDSplit(again, { ion: 'Fe3+' }).titles[1]).toBe(formula);
    // (on a diagram saved before the mark too), while another column's title leaves the mark
    expect(setDSplit(withTitle(unmarked(fromDSplitPreset('co-nh3-6')!), 1, formula), { ion: 'Fe3+' }).titles[1]).toBe(formula);
    expect(setDSplit(withTitle(fromDSplitPreset('co-nh3-6')!, 0, 'Free ion'), { ion: 'Fe3+' }).titles).toEqual(['Free ion', 'Octahedral', '']);
    // a typed one is no sample, for the setup window's list
    expect(sampleOf(again)).toBeUndefined();
    expect(sampleOf(fromDSplitPreset('co-nh3-6')!)?.id).toBe('co-nh3-6');
  });

  it('keeps whether the title is a sample\'s through CDXML', () => {
    const through = (mo: MoSpec): MoSpec => {
      const doc = new Doc();
      doc.style = { ...ACS_1996 };
      const d = newDSplitPlate(doc.style.bondLength);
      d.mo = mo;
      doc.edit('d-Orbital Splitting', () => { putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
      return [...readCdxml(writeCdxml(doc, { name: 't.cdxml' })).doc.shapes.values()].find((s) => s.plate?.mo)!.plate!.mo!;
    };
    const preset = fromDSplitPreset('co-nh3-6')!, formula = preset.titles[1];
    const picked = through(preset);
    expect(picked.dsplit!.presetTitle).toBe(formula);
    expect(setDSplit(picked, { ion: 'Fe3+' }).titles[1]).toBe('Octahedral');
    const typed = through(withTitle(newDSplit(), 1, formula));
    expect(typed.dsplit!.presetTitle).toBe('');
    expect(setDSplit(typed, { ion: 'Fe3+' }).titles[1]).toBe(formula);
  });
});
