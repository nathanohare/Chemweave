// @vitest-environment jsdom
// Follow-ups to two merged batches of fixes: second-pass findings that still happened after them.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { freePlacement, placeTemplate, type Template } from '../src/chem/templates';
import { moleculeSignature } from '../src/chem/template-choices';
import { histogram } from '../src/sheet/chart-stats';
import { newTable } from '../src/sheet/table-styles';
import { ask } from '../src/ui/ask';
import { NameDialog } from '../src/ui/name-dialog';
import { rig, stubBrowser } from './review-batch12-harness';

HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
beforeEach(() => { document.body.replaceChildren(); });

/** (a spreadsheet window takes a while to build on a busy machine) */
const SLOW = 60_000;

describe('electron count of a metal label with a typed charge', () => {
  const count = (label: string, charge = 0) => {
    const d = new Doc();
    const id = d.edit('Draw', () => d.addAtom(0, 0, 6, { label, charge }).id);
    const c = countElectrons(d, id);
    expect(c, label).toHaveLength(1);
    return c[0];
  };

  it('reads the ligands and counts the charge', () => {
    // Permanganate is Mn(VII), d0 (Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 24).
    expect(count('MnO4−')).toMatchObject({ charge: -1, oxidation: 7, dn: 0, notes: [] });
    // Dichloroaurate(1−) is linear Au(I), d10 with 14 electrons (ibid., ch. 28).
    expect(count('AuCl2-')).toMatchObject({ charge: -1, oxidation: 1, dn: 10, x: 2, electrons: 14, notes: [] });
    // Each phosphine is a neutral L ligand (Green, J. Organomet. Chem. 1995, 500, 127): Pd(II), d8, 14 electrons.
    for (const label of ['(PPh3)2PdCl+', 'Pd(PPh3)2Cl+']) expect(count(label), label).toMatchObject({ charge: 1, oxidation: 2, dn: 8, l: 2, x: 1, electrons: 14, notes: [] });
    // Iron(III) is d5 (Greenwood & Earnshaw, ch. 25).
    expect(count('Fe3+')).toMatchObject({ charge: 3, oxidation: 3, dn: 5, notes: [] });
  });

  it('counts a charge once when the atom has one of its own, and leaves an uncharged label as it was', () => {
    // (the same permanganate and dichloroaurate; PdCl2 is Pd(II), d8, ibid., ch. 27)
    expect(count('MnO4−', -1)).toMatchObject({ charge: -1, oxidation: 7 });
    expect(count('AuCl2', -1)).toMatchObject({ charge: -1, oxidation: 1 });
    expect(count('PdCl2')).toMatchObject({ charge: 0, oxidation: 2, dn: 8 });
  });
});

describe('electron count of a metal label whose typed charge is not clear', () => {
  const count = (label: string, charge = 0) => {
    const d = new Doc();
    const id = d.edit('Draw', () => d.addAtom(0, 0, 6, { label, charge }).id);
    return countElectrons(d, id)[0];
  };

  // The digit before the sign may be the charge or a count: tetrachloroplatinate is [PtCl4]2−, Pt(II), not
  // Pt with a charge of −1, and tetraamminecopper is [Cu(NH3)4]2+ (Greenwood & Earnshaw, ch. 27 and 28).
  it.each(['PdCl42−', '[PtCl4]2−', 'Fe(CO)42−', '(PPh3)2Pd2+', 'Pd(PPh3)22+', 'Cu(bpy)22+', '[Cu(NH3)4]2+', '[Fe(CN)6]4-'])('leaves out the charge of %s and says so', (label) => {
    const c = count(label);
    expect(c).toMatchObject({ charge: 0, ligands: [] });
    expect(c.notes.join(' ')).toContain('or its charge');
    // (a charge set on the atom is counted as set)
    expect(count(label, 2).charge).toBe(2);
  });

  it('still counts a sign on its own where the ligands are not read, and one with a space after it', () => {
    // (no source needed: one sign is one charge)
    expect(count('[Pd]+').charge).toBe(1);
    // Au(I) as above
    expect(count('AuCl2− ')).toMatchObject({ charge: -1, oxidation: 1, x: 2, notes: [] });
  });
});

describe('a template double bond outside a ring', () => {
  const end = (id: string, el: string, order: number): Template => ({ id, name: id, group: 'own', attach: 0, atoms: [[0, 0, 'C'], [1, 0, el]], bonds: [[0, 1, order]] });
  const carbonyl = end('carbonyl', 'O', 2);
  /** A carbon with bonds of these orders to O atoms, and the template put on it. */
  const placedOn = (t: Template, orders: number[], more?: number) => {
    const d = new Doc();
    let c = 0, ids: number[] = [];
    d.edit('Draw', () => {
      c = d.addAtom(0, 0).id;
      orders.forEach((o, i) => d.addBond(c, d.addAtom(-20, i * 20 - 10, o === 2 ? 8 : 6).id, o));
      if (more !== undefined) d.updateAtom(c, { z: more });
    });
    const choice = { pl: freePlacement({ x: 0, y: 0 }, 20), existing: new Map([[0, c]]), noMerge: true };
    const signature = moleculeSignature(d, t, choice);
    d.edit('Place', () => { ids = placeTemplate(d, t, choice.pl, choice); });
    return { order: d.bondBetween(ids[0], ids[1])?.order, sum: d.valenceSum(ids[0]), signature };
  };

  it('stays double beside a drawn double bond that leaves room for it', () => {
    // Carbon dioxide, O=C=O: ChEMBL CHEMBL1231871.
    expect(placedOn(carbonyl, [2]).order).toBe(2);
    // A C=C put on a carbonyl's carbon gives a ketene, R2C=C=O: IUPAC Gold Book, "ketenes".
    expect(placedOn(end('vinylidene', 'C', 2), [2]).order).toBe(2);
    // Sulfur takes six bonds: dimethyl sulfone from dimethyl sulfoxide, CS(C)(=O)=O, ChEMBL CHEMBL25028.
    expect(placedOn(carbonyl, [1, 1, 2], 16).order).toBe(2);
    // (the Tab choices know the molecule it makes: not the one a C-O single bond makes)
    expect(placedOn(carbonyl, [2]).signature).not.toBe(placedOn(end('hydroxyl', 'O', 1), [2]).signature);
  });

  it('is still single on an atom with no room for it', () => {
    // (no source needed: carbon has four bonds, and C=O beside three single bonds would make five)
    expect(placedOn(carbonyl, [1, 1, 1]).order).toBe(1);
    expect(placedOn(carbonyl, [2, 1]).order).toBe(1);
  });

  it('has the same order in the Tab choices as when it is placed, on a full atom with no double bond', () => {
    // (no source needed: placed single, as above, so the same choice as a C-O single bond)
    expect(placedOn(carbonyl, [1, 1, 1]).signature).toBe(placedOn(end('oxy', 'O', 1), [1, 1, 1]).signature);
  });

  it('is single when the atom has room for one of two double bonds and not for both', () => {
    const dioxide: Template = { id: 'dioxide', name: 'dioxide', group: 'own', attach: 0, atoms: [[0, 0, 'S'], [1, 0, 'O'], [-0.5, 0.87, 'O']], bonds: [[0, 1, 2], [0, 2, 2]] };
    // (no source needed: the highest normal valences are 5 for P, 6 for S and 4 for C)
    for (const [orders, z, max] of [[[2], 15, 5], [[2, 1], 16, 6], [[1], 6, 4]] as const) expect(placedOn(dioxide, [...orders], z).sum, `on element ${z}`).toBeLessThanOrEqual(max);
    // A sulfone's two S=O on a sulfide's S stay double: dimethyl sulfone, CS(C)(=O)=O, ChEMBL CHEMBL25028.
    expect(placedOn(dioxide, [1, 1], 16)).toMatchObject({ order: 2, sum: 6 });
  });

  it('moves with a ring closed through the drawing', () => {
    // Hexa-1,3,5-triene put by its ends on a drawn C=C closes a benzene ring (no source needed: each carbon
    // of a benzene has one double bond, Kekulé).
    const p = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), 'C'] as [number, number, string]);
    const triene: Template = { id: 'triene', name: 'triene', group: 'own', attach: 0, atoms: p, bonds: [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2]] };
    const d = new Doc();
    let ids: number[] = [];
    d.edit('Draw', () => {
      const a = d.addAtom(20, 0).id, b = d.addAtom(10, -17.32).id;
      d.addBond(a, b, 2);
      ids = placeTemplate(d, triene, freePlacement({ x: 0, y: 0 }, 20), { existing: new Map([[0, a], [5, b]]), noMerge: true });
    });
    for (const id of ids) expect(d.adj.get(id)!.filter((x) => d.bonds.get(x)!.order === 2)).toHaveLength(1);
  });

  it('is not taken into the ring when the ring double bonds move', () => {
    // Styrene (vinylbenzene, C6H5-CH=CH2) fused by its ring onto a drawn C=C: the vinyl keeps its double bond.
    const r = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), 'C'] as [number, number, string]);
    const styrene: Template = { id: 'styrene', name: 'styrene', group: 'own', attach: 0,
      atoms: [...r, [-2, 0, 'C'], [-2.5, 0.87, 'C']],
      bonds: [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 0, 2], [3, 6, 1], [6, 7, 2]] };
    const d = new Doc();
    let ids: number[] = [];
    d.edit('Draw', () => {
      const a = d.addAtom(20, 0).id, b = d.addAtom(10, 17.32).id;
      d.addBond(a, b, 2);
      ids = placeTemplate(d, styrene, freePlacement({ x: 0, y: 0 }, 20), { existing: new Map([[0, a], [1, b]]), noMerge: true });
    });
    expect(d.bondBetween(ids[6], ids[7])?.order).toBe(2);
    // (no source needed: each ring carbon of a benzene has one double bond, Kekulé)
    for (const id of ids.slice(0, 6)) expect(d.adj.get(id)!.filter((b) => d.bonds.get(b)!.order === 2)).toHaveLength(1);
  });
});

describe('Enter in the Name or SMILES boxes after a pasted blank line at the start', () => {
  const enter = (el: HTMLElement) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  };
  it('sends the one-line entry', async () => {
    const convert = vi.fn(async (_text: string, _closed: () => boolean) => null);
    new NameDialog(convert, () => false).open();
    const input = document.querySelector<HTMLTextAreaElement>('dialog.name-dialog textarea')!;
    input.value = '\r\ncaffeine\n';
    expect(enter(input)).toBe(true);
    await vi.waitFor(() => expect(convert).toHaveBeenCalledWith('caffeine', expect.any(Function)));
    const got = ask('From Name or SMILES', [{ name: 'text', label: 'Name', value: '', type: 'textarea', enterSubmits: true }]);
    const ta = document.querySelector<HTMLTextAreaElement>('dialog.ask textarea')!;
    ta.value = '\ncaffeine';
    expect(enter(ta)).toBe(true);
    expect(await got).toEqual({ text: '\ncaffeine' });
  });
});

describe('sorting a selection wider than the filtered columns', () => {
  const ROWS = [['2023', '2024', '2025'], ['30', '1', '20'], ['10', '2', '40'], ['20', '3', '30']];
  const sheet = (more?: (s: ReturnType<typeof rig>['wb']['sheet']) => void) => {
    stubBrowser();
    const r = rig(), s = r.wb.sheet;
    r.wb.edit('Data', () => {
      ROWS.forEach((row, i) => row.forEach((v, c) => s.setInput(i, c, v)));
      s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: {} });
      more?.(s);
    });
    return { ...r, s, shown: () => ROWS.map((row, i) => row.map((_, c) => s.cell(i, c)?.input)) };
  };
  const SORTED = [ROWS[0], ROWS[2], ROWS[3], ROWS[1]];

  it.each(['from the headers', 'from the first record', 'from outside the filter', 'with Custom Sort'])('keeps each row together, %s', async (how) => {
    const { wb, mode, priv, shown } = sheet();
    const all = { r1: how === 'from the first record' ? 1 : 0, c1: 0, r2: 3, c2: 2 };
    if (how === 'from outside the filter') mode.view.select(all, { r: 3, c: 2 }); else mode.view.select(all);
    if (how === 'with Custom Sort') {
      priv.data.sortDialog();
      document.querySelector('dialog.sd-sort form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    } else await priv.sort(false);
    // (sorted by the active cell's column: A, or C from outside the filter)
    expect(shown()).toEqual(how === 'from outside the filter' ? [ROWS[0], ROWS[1], ROWS[3], ROWS[2]] : SORTED);
    wb.undo();
    expect(shown()).toEqual(ROWS);
  }, SLOW);

  it.each([
    ['the right side', { c1: 0, c2: 1 }, { r1: 0, c1: 1, r2: 3, c2: 2 }, { r: 1, c: 1 }],
    ['the left side', { c1: 1, c2: 2 }, { r1: 0, c1: 0, r2: 3, c2: 1 }, { r: 1, c: 1 }],
    ['some rows only', { c1: 0, c2: 1 }, { r1: 1, c1: 1, r2: 2, c2: 2 }, { r: 1, c: 1 }],
  ] as const)('keeps each record whole when the selection covers part of the filter: %s', async (_, cols, sel, at) => {
    const { wb, mode, priv, shown } = sheet((s) => s.setFilter({ range: { r1: 0, ...cols, r2: 3 }, conditions: {} }));
    mode.view.select(sel, at);
    await priv.sort(true);
    expect(shown()).toEqual([ROWS[0], ROWS[3], ROWS[2], ROWS[1]]);
    wb.undo();
    expect(shown()).toEqual(ROWS);
  }, SLOW);

  it.each(['a selection', 'one cell beside the filter'])('leaves a title over the headers and the headers in place, from %s', async (how) => {
    stubBrowser();
    const { wb, mode, priv } = rig(), s = wb.sheet;
    const rows = [['Title', '', ''], ['a', 'b', 'c'], ...ROWS.slice(1)];
    wb.edit('Data', () => {
      rows.forEach((row, i) => row.forEach((v, c) => { if (v) s.setInput(i, c, v); }));
      s.setFilter({ range: { r1: 1, c1: 0, r2: 4, c2: 1 }, conditions: {} });
    });
    if (how === 'a selection') mode.view.select({ r1: 0, c1: 0, r2: 4, c2: 2 }, { r: 4, c: 2 }); else mode.view.select({ r1: 4, c1: 2, r2: 4, c2: 2 });
    await priv.sort(false);
    expect(rows.map((row, i) => row.map((_, c) => s.cell(i, c)?.input ?? ''))).toEqual([rows[0], rows[1], ROWS[1], ROWS[3], ROWS[2]]);
  }, SLOW);

  it('keeps a table beside the filter whole when the selection reaches part of it', async () => {
    const { mode, priv, s, shown } = sheet((x) => {
      ['q', '1', '2', '3'].forEach((v, r) => x.setInput(r, 3, v));
      x.setTables([newTable({ r1: 0, c1: 2, r2: 3, c2: 3 }, [])]);
    });
    mode.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 });
    await priv.sort(false);
    expect(shown()).toEqual(SORTED);
    expect([0, 1, 2, 3].map((r) => s.cell(r, 3)?.input)).toEqual(['q', '2', '3', '1']);
  }, SLOW);

  it('keeps a table whole when a selection from the cells beside it reaches part of it, with no filter', async () => {
    const { mode, priv, s, shown } = sheet((x) => {
      ['q', '1', '2', '3'].forEach((v, r) => x.setInput(r, 3, v));
      x.setFilter(null);
      x.setTables([newTable({ r1: 0, c1: 2, r2: 3, c2: 3 }, [])]);
    });
    mode.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 });
    await priv.sort(false);
    expect(shown()).toEqual(SORTED);
    expect([0, 1, 2, 3].map((r) => s.cell(r, 3)?.input)).toEqual(['q', '2', '3', '1']);
  }, SLOW);

  it('does not sort across a table whose header row is lower than the filter headers', async () => {
    const { mode, priv, shown } = sheet((x) => x.setTables([newTable({ r1: 1, c1: 2, r2: 3, c2: 2 }, [])]));
    mode.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 });
    await priv.sort(false);
    expect(shown()).toEqual(ROWS);
  }, SLOW);

  it('gives the other table commands the filter headers from a selection that starts under them', () => {
    const { mode, priv } = sheet();
    mode.view.select({ r1: 2, c1: 0, r2: 3, c2: 2 });
    expect(priv.tableAt()).toEqual({ data: { r1: 1, c1: 0, r2: 3, c2: 2 }, header: 0 });
  }, SLOW);

  it('leaves the Total Row of a table beside the filter in place', async () => {
    const { mode, priv, shown } = sheet((s) => s.setTables([{ ...newTable({ r1: 0, c1: 2, r2: 3, c2: 2 }, []), totals: true }]));
    mode.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 });
    await priv.sort(false);
    expect(shown()).toEqual([ROWS[0], ROWS[2], ROWS[1], ROWS[3]]);
  }, SLOW);
});

describe('histogram with nothing between or past its underflow and overflow values', () => {
  it('has no empty ordinary bin', () => {
    const xs = [1, 5, 5, 8];
    // (no source needed: counted by hand; three values are at most 5, one is above)
    expect(histogram(xs, { underflow: 5, overflow: 5 })).toMatchObject({ labels: ['≤ 5', '> 5'], counts: [3, 1] });
    expect(histogram(xs, { underflow: 9, width: 1 })).toMatchObject({ labels: ['≤ 9'], counts: [4] });
    expect(histogram(xs, { overflow: 0 })).toMatchObject({ labels: ['> 0'], counts: [4] });
  });
  it('takes values that differ only by rounding as the same, and labels crossed ones by what is counted', () => {
    // (no source needed: counted by hand)
    expect(histogram([0.1, 0.3, 0.3, 0.8], { underflow: 0.3, overflow: 0.1 + 0.2 })).toMatchObject({ labels: ['≤ 0.3', '> 0.3'], counts: [3, 1] });
    expect(histogram([1, 5, 5, 8], { underflow: 7, overflow: 3 })).toMatchObject({ labels: ['≤ 7', '> 7'], counts: [3, 1] });
    expect(histogram([1, 5, 5, 8], { underflow: 9, overflow: 3 })).toMatchObject({ labels: ['≤ 9'], counts: [4] });
    // (every number is in a bin)
    expect(histogram([0.1, 0.1 + 0.2, 0.8], { underflow: 0.3, overflow: 0.1 + 0.2 }).counts.reduce((a, b) => a + b, 0)).toBe(3);
  });
  it('still has one for the values at the smallest', () => {
    // (no source needed: counted by hand)
    expect(histogram([5, 5], { width: 1 }).counts).toEqual([2]);
    expect(histogram([5, 8], { overflow: 5 }).counts).toEqual([1, 1]);
  });
});
