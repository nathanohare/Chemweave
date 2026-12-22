// @vitest-environment jsdom
//
// Drawing-core fixes from the code review: the "text is chemistry" marks during a drag, and a
// two-finger pinch on a touch screen leaving the drawing alone, common
// inorganic reagents read as chemistry, and zooming a big drawing.

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { captionReading, readSpecies, speciesFormula } from '../src/chem/species';
import { plainMeasure } from '../src/chem/reaction';
import { Renderer } from '../src/render/renderer';
import { VecPath } from '../src/render/vector';
import { installPenAndTouch } from '../src/editor/touch';

const L = new Doc().style.bondLength;

/** Rows of six rings joined by five arrows with "THF" over each, and a number under each ring. */
function scheme(rows: number) {
  const doc = new Doc();
  let mover = 0;
  const cap = (x: number, y: number, text: string) => doc.addCaption({ x, y, runs: [{ text }], justify: 'left' });
  doc.edit('scheme', () => {
    for (let row = 0; row < rows; row++) for (let col = 0; col < 6; col++) {
      const cx = col * 10 * L, cy = row * 8 * L;
      const ids: number[] = [];
      for (let k = 0; k < 6; k++) ids.push(doc.addAtom(cx + L * Math.cos((k * Math.PI) / 3), cy + L * Math.sin((k * Math.PI) / 3)).id);
      for (let k = 0; k < 6; k++) doc.addBond(ids[k], ids[(k + 1) % 6], k % 2 ? 2 : 1);
      if (!mover) mover = ids[0];
      cap(cx - L / 2, cy + 2.2 * L, `${row + 1}${'abcdef'[col]}`);
      if (col < 5) {
        doc.addArrow({ tail: { x: cx + 2 * L, y: cy }, head: { x: cx + 8 * L, y: cy }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 4, headWidth: 1.5 });
        cap(cx + 4 * L, cy - 0.6 * L, 'THF');
      }
    }
  });
  return { doc, mover };
}

describe('text read as chemistry, during a drag', () => {
  it('does not rescan the whole drawing once per arrow on every move', () => {
    const { doc, mover } = scheme(20); // 120 structures, 100 reaction arrows, 220 text boxes
    const m = plainMeasure(doc);
    const label = [...doc.captions.values()][0];
    let scans = 0;
    const fragments = doc.fragments.bind(doc);
    doc.fragments = () => { scans++; return fragments(); };
    const frag = [...doc.fragmentOf(mover)];
    doc.begin('Move');
    for (let i = 0; i < 10; i++) {
      doc.moveAtoms(frag, 0.3, 0.2);
      captionReading(doc, label, m); // what the renderer's chemistry mark asks for, per paint
    }
    doc.commit();
    expect(scans).toBeLessThanOrEqual(10);
    // once the step is done, worked out again (once) for where the structure is now
    const during = scans;
    captionReading(doc, label, m);
    captionReading(doc, label, m);
    expect(scans).toBe(during + 1);
  });

  it('still sees text moved away from an arrow during the drag, and structures once it ends', () => {
    const { doc, mover } = scheme(1);
    const m = plainMeasure(doc);
    const thf = [...doc.captions.values()].find((c) => c.runs[0].text === 'THF')!;
    expect(captionReading(doc, thf, m)).toMatchObject({ species: null, why: 'arrow' });
    // the THF box dragged far below everything: read as a species straight away
    doc.begin('Move');
    doc.updateCaption(thf.id, { y: thf.y + 40 * L });
    expect(captionReading(doc, doc.captions.get(thf.id)!, m).species).not.toBeNull();
    doc.commit();
    // put back over its arrow, then the arrow's structures moved: worked out again once the step is done
    doc.undo();
    expect(captionReading(doc, doc.captions.get(thf.id)!, m).species).toBeNull();
    const frag = [...doc.fragmentOf(mover)];
    doc.begin('Move');
    doc.moveAtoms(frag, 0, 0.5);
    doc.commit();
    expect(captionReading(doc, doc.captions.get(thf.id)!, m).species).toBeNull();
  });
});

describe('a two-finger pinch whose first finger slid before the second landed', () => {
  it('drops the first finger\'s press in the editor instead of finishing it', () => {
    const el = document.createElement('div');
    document.body.append(el);
    let abandoned = 0;
    installPenAndTouch({ overlay: el, view: { ox: 0, oy: 0, scale: 1 }, requestScene: () => {}, abandonPress: () => { abandoned++; } });
    // the editor's own listeners (after touch.ts's): a cancelled press that had moved is finished, as if let go
    const finished: string[] = [];
    el.addEventListener('pointercancel', (e) => finished.push(e.type));
    el.addEventListener('pointerup', (e) => finished.push(e.type));
    const ev = (type: string, id: number, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    ev('pointerdown', 1, 100);
    for (let i = 1; i <= 4; i++) ev('pointermove', 1, 100 - i);
    ev('pointerdown', 2, 300);
    for (let i = 1; i <= 5; i++) { ev('pointermove', 1, 90 - 10 * i); ev('pointermove', 2, 300 + 10 * i); }
    ev('pointerup', 1, 40); ev('pointerup', 2, 350);
    expect(abandoned).toBe(1);
    expect(finished).toEqual([]);
    el.remove();
  });

  it('puts a move already under way back, with nothing to undo or redo', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('draw', () => { const a = doc.addAtom(0, 0); const b = doc.addAtom(L, 0); doc.addBond(a.id, b.id); id = a.id; });
    doc.begin('Copy');
    doc.updateAtom(id, { x: 5 });
    doc.addAtom(40, 40);
    doc.abandon();
    expect(doc.atoms.get(id)!.x).toBe(0);
    expect(doc.atoms.size).toBe(2);
    expect(doc.undoLabel).toBe('draw');
    expect(doc.canRedo()).toBe(false);
  });
});

describe('common inorganic reagents in a text box', () => {
  // formulas in Hill order
  const cases: [string, string][] = [
    ['H2SO4', 'H2O4S'], ['H2SO3', 'H2O3S'], ['HNO3', 'HNO3'], ['HNO2', 'HNO2'], ['HCN', 'CHN'], ['HSCN', 'CHNS'], ['HN3', 'HN3'],
    ['H3PO4', 'H3O4P'], ['H3BO3', 'BH3O3'], ['HClO4', 'ClHO4'], ['HIO4', 'HIO4'], ['H5IO6', 'H5IO6'], ['H2CrO4', 'CrH2O4'],
    ['HBF4', 'BF4H'], ['HPF6', 'F6HP'],
    ['N2O', 'N2O'], ['N2O4', 'N2O4'], ['N2O5', 'N2O5'], ['P2O5', 'O5P2'], ['P4O10', 'O10P4'], ['OsO4', 'O4Os'], ['RuO4', 'O4Ru'],
    ['CrO3', 'CrO3'], ['MoO3', 'MoO3'], ['WO3', 'O3W'], ['V2O5', 'O5V2'], ['Al2O3', 'Al2O3'], ['Fe2O3', 'Fe2O3'], ['Cr2O3', 'Cr2O3'],
    ['Na2O2', 'Na2O2'], ['K2Cr2O7', 'Cr2K2O7'], ['Na2Cr2O7', 'Cr2Na2O7'], ['K2CrO4', 'CrK2O4'], ['K2OsO4', 'K2O4Os'],
    ['NaBO3', 'BNaO3'], ['KHSO5', 'HKO5S'], ['Oxone', 'H3K5O18S4'], ['K2S2O8', 'K2O8S2'], ['(NH4)2S2O8', 'H8N2O8S2'],
    ['NaHSO3', 'HNaO3S'], ['Na2S2O5', 'Na2O5S2'], ['Na2S', 'Na2S'], ['CuSO4', 'CuO4S'], ['FeSO4', 'FeO4S'], ['SnCl2', 'Cl2Sn'],
    ['CuCN', 'CCuN'], ['BrCN', 'CBrN'], ['ClCN', 'CClN'], ['KOCN', 'CKNO'], ['NaOCN', 'CNNaO'],
  ];
  for (const [text, hill] of cases) {
    it(`reads ${text}`, () => {
      const sp = readSpecies(text);
      expect(sp, `${text} is not read as chemistry`).not.toBeNull();
      expect(speciesFormula(sp!)).toBe(hill);
    });
  }
  it('still reads the ones the formula reader puts together, and leaves NO2 to its other readings', () => {
    for (const t of ['SO3', 'SOCl2', 'POCl3', 'KMnO4', 'NaIO4', 'SeO2', 'MnO2']) expect(readSpecies(t), t).not.toBeNull();
    expect(readSpecies('NO2')).toBeNull();
  });
});

describe('zooming a big drawing', () => {
  it('shows the stretched old tiles while zoom steps keep coming, and paints new ones once it rests', () => {
    // a canvas context that draws nothing
    const ctx: Record<string | symbol, unknown> = new Proxy({}, { get: (t: Record<string | symbol, unknown>, k) => (k in t ? t[k] : (t[k] = () => ({ width: 0 }))) });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const doc = new Doc();
      doc.bulk(() => { for (let i = 0; i < 400; i++) { const p = doc.addAtom((i % 20) * 30, Math.floor(i / 20) * 30); const q = doc.addAtom(p.x + L, p.y); doc.addBond(p.id, q.id); } });
      const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
      r.makePath = () => new VecPath() as unknown as Path2D;
      r.resize(800, 600, 1);
      r.view.scale = 1;
      r.renderScene(doc);
      let painted = 0;
      const rr = r as unknown as { paintTile: (...a: unknown[]) => unknown };
      const paint = rr.paintTile.bind(r);
      rr.paintTile = (...a) => { painted++; return paint(...a); };
      // a burst of wheel steps, one frame each (10 ms budget, as the editor gives)
      for (let i = 0; i < 4; i++) { now += 30; r.view.scale *= 1.1; r.renderScene(doc, 10); }
      expect(painted).toBe(0);
      expect(r.incomplete).toBe(true);
      // the frames after the last step: new tiles once the zoom has rested
      now += 50; r.renderScene(doc, 10);
      expect(painted).toBe(0);
      now += 100; r.renderScene(doc, 10);
      expect(painted).toBeGreaterThan(0);
      expect(r.incomplete).toBe(false);
      // a full paint (pictures, Fit) never waits
      painted = 0;
      r.view.scale *= 1.1; r.renderScene(doc);
      expect(painted).toBeGreaterThan(0);
    } finally { clock.mockRestore(); getContext.mockRestore(); }
  });
});
