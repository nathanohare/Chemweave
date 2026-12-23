// @vitest-environment jsdom
//
// Small faults left from earlier changes (coordinators #2096, #2046 and #2101): the electron count of complexes typed as labels, charges
// in handwriting, pasted energies with decimal commas, bold and wavy chair bonds in CML files, and Ctrl+End over hidden merged cells.
//
// Outside facts used: oxidation states and d counts of the complexes (textbook: Housecroft and Sharpe, Inorganic Chemistry, 5th ed.,
// 2018, chapters 20 to 24): hexachloridoplatinate(2-) Pt(IV) d6 18 e, tetrachloridoaurate(1-) Au(III) d8 16 e, tetrachloridoplatinate(2-)
// Pt(II) d8 16 e, ferrocenium Fe(III) d5 17 e, ferrocene Fe(II) d6 18 e, cobaltocenium Co(III) d6 18 e.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { countSaltElectrons, selectedComplex } from '../src/chem/electrons';
import { sureCharges } from '../src/text/charge-digits';
import { splitPasteLine } from '../src/ui/energy-dialog';
import { readCmlFile, sceneToDoc } from '../src/io/chem-formats';
import { writeCml } from '../src/io/cml';
import { ACS_1996 } from '../src/style';
import { rig, stubBrowser } from './review-batch12-harness';

const counted = (label: string, bond = false) => {
  const doc = new Doc();
  doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label }).id; if (bond) doc.addBond(a, doc.addAtom(14, 0).id); });
  const ids = [...doc.atoms.keys()].slice(0, 1);
  expect(selectedComplex(doc, ids)?.electrons, label).toBe(countSaltElectrons(doc, ids)[0]?.electrons);
  return countSaltElectrons(doc, ids).map((c) => [c.symbol, c.oxidation, c.dn, c.electrons, c.charge]);
};

describe('the electron count of a complex typed as one label', () => {
  // (textbook, as cited at the top)
  it('is read after an ammonium, a phosphonium or an H', () => {
    for (const label of ['(NH4)2[PtCl6]', '[NH4]2[PtCl6]', 'H2[PtCl6]', '(NBu4)2[PtCl6]', '(n-Bu4N)2[PtCl6]', '(Et3NH)2[PtCl6]', '(pyH)2[PtCl6]', '(NH4)2[Cl6Pt]']) expect(counted(label), label).toEqual([['Pt', 4, 6, 18, -2]]);
    for (const label of ['H[AuCl4]', 'NBu4[AuCl4]', '(PPh4)[AuCl4]', 'Bu4N[AuCl4]', '[N(nBu)4][AuCl4]']) expect(counted(label), label).toEqual([['Au', 3, 8, 16, -1]]);
    expect(counted('(NEt4)2[PtCl4]')).toEqual([['Pt', 2, 8, 16, -2]]);
  });
  // (textbook, as cited at the top)
  it('is read with the metal last in the brackets', () => {
    for (const label of ['[Cp2Fe]PF6', '[Cp2Fe][PF6]', '[Cp2Fe]+']) expect(counted(label), label).toEqual([['Fe', 3, 5, 17, 1]]);
    expect(counted('[Cp2Fe]')).toEqual([['Fe', 2, 6, 18, 0]]);
    expect(counted('[Cp2Co]+')).toEqual([['Co', 3, 6, 18, 1]]);
  });
  it('is not made up for salts with no transition metal, groups and labels with a bond', () => {
    for (const label of ['[Ph3P]Br', '[Me2Al]Cl', 'NH4[BF4]', 'H[BF4]', '[PtBu2Me]', '[NiPr2]', '[NBu4]Cl', 'PPN[Cl]', 'H[PtBu3]BF4', 'H[PtBu2Me]', 'H[NiPr2]', '[H2Y]2-', '[H2W]', 'H[AuCl4]Cl', '[(η5-C5H5)2Fe]PF6', '[(NHC)Pd]']) expect(counted(label), label).toEqual([]);
    expect(counted('H[AuCl4]', true)).toEqual([]);
  });
});

describe('charges in handwriting', () => {
  it('are raised on a dianion with alkyls, aryls or malonate', () => {
    for (const t of ['[PtMe2Cl2]2-', '[PtPh2Cl2]2-', '[PtCl2(mal)]2-', '[PdMe2Br2]2-', '[PtMe3Cl2]2-', '[PtCl4]2-']) expect([...sureCharges(t)], t).toEqual([t.length - 2, t.length - 1]);
  });
  it('stay on the line after a dimer or a tetramer', () => {
    for (const t of ['[Rh(cod)Cl]2-', '[PtCl2(PMe2Ph)]2-', '[PdCl2(PPh3)]2-', '[AuMe2Cl]2-', '[RuCl2C6Me6]2-', '[RuCl2(C6Me6)]2-', '[RuCl2C6H4Me2]2-', '[PdCl2Me2NH]2-', '[PdCl2(Me2NH)]2-', '[PtMe3I]4-', '[Pd(C6F5)(tht)Cl]2-(BINAP)', '[Ir(dF(CF3)ppy)2Cl]2-']) expect([...sureCharges(t)], t).toEqual([]);
  });
});

describe('energies pasted with decimal commas and exponents', () => {
  it('stay whole after a name with a comma, and with no name', () => {
    expect(splitPasteLine('1,2-diol,1,5e-3 a.u.,2,5e-3 a.u.')).toEqual(['1,2-diol', '1,5e-3 a.u.', '2,5e-3 a.u.']);
    expect(splitPasteLine('1,2-diol,1,5e-3,2,5e-3')).toEqual(['1,2-diol', '1,5e-3', '2,5e-3']);
    expect(splitPasteLine('1,5e-3,2,5e-3')).toEqual(['1,5e-3', '2,5e-3']);
  });
  it('are cells of their own beside any other number', () => {
    expect(splitPasteLine('1,5e-3,')).toEqual(['1', '5e-3', '']);
    expect(splitPasteLine('2,5e-3,-')).toEqual(['2', '5e-3', '-']);
    expect(splitPasteLine('0,5,1e-3')).toEqual(['0', '5', '1e-3']);
    expect(splitPasteLine('1,2,3e-3')).toEqual(['1', '2', '3e-3']);
    expect(splitPasteLine('1,5,2,5e-3')).toEqual(['1', '5', '2', '5e-3']);
  });
});

describe('a CML file opened', () => {
  it('keeps the note of a chair\'s bond with no face given, made bold or wavy', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const [a, b, c, e] = [0, 14, 28, 42].map((x) => d.addAtom(x, 0).id);
      d.addBond(a, b, 1, 'bold', { faceGuessed: true }); d.addBond(b, c, 1, 'wavy', { faceGuessed: true }); d.addBond(c, e, 1, 'solid', { faceGuessed: true });
    });
    // (as a Word file's structure is written, saved as a file of its own)
    const xml = writeCml({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] } as never, 'one');
    const back = sceneToDoc(readCmlFile(xml)!, ACS_1996).doc;
    expect([...back.bonds.values()].map((b) => [b.display, b.faceGuessed])).toEqual([['bold', true], ['wavy', true], ['solid', true]]);
  });
});

describe('Ctrl+End with the last cells merged', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('goes to the merged cell while a part of it shows, and to the last cell shown otherwise', () => {
    const r = rig(), view = r.priv.view, s = r.wb.sheet;
    r.wb.edit('Typing', () => { s.setInput(4, 3, 'last'); s.merges.push({ r1: 4, c1: 3, r2: 5, c2: 4 }); s.setInput(1, 1, 'x'); });
    const end = () => { view.selectCell(0, 0); view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, bubbles: true, cancelable: true })); return view.sel.active; };
    const whole = end();
    expect(whole).toEqual({ r: 4, c: 3 });
    r.wb.edit('Hide', () => { s.setRowHidden(5, true); });
    expect(end()).toEqual(whole);
    r.wb.edit('Hide', () => { s.setRowHidden(5, false); s.setRowHidden(4, true); });
    expect(end()).toEqual(whole);
    r.wb.edit('Hide', () => { s.setRowHidden(5, true); });
    expect(end().r).toBe(3);
  }, 30_000);
});
