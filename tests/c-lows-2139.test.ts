// Small leftovers in the electron count of typed complexes, repeat units with ions and Import SI
// (coordinators issues 2139 and 2123). Counts follow Miessler, Fischer and Tarr, Inorganic Chemistry,
// 5th ed. (Pearson, 2014), section 13.3; the complexes are those of Housecroft and Sharpe, Inorganic
// Chemistry, 5th ed., 2018, chapters 20 to 22: Co(III) in [Co(NH3)6]3+, Ru(II) in [Ru(bpy)3]2+, Pt(II) in
// [PtCl4]2−, Fe(II) in [Fe(CN)6]4−.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import * as I from '../src/si/si-import';

const count = (label: string) => { const doc = new Doc(); const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id); return countElectrons(doc, id)[0]; };
/** Metal, oxidation state, dⁿ, electrons and the complex's charge. */
const read = (label: string) => { const c = count(label); return c && [c.symbol, c.oxidation, c.dn, c.electrons, c.charge]; };

describe('a complex typed as one label', () => {
  it('has (I3) after six ammines as counterions, though no brackets say so', () => {
    for (const label of ['Co(NH3)6(I3)3', '[Co(NH3)6](I3)3', '[Co(NH3)6]I3']) expect(read(label), label).toEqual(['Co', 3, 6, 18, 3]);
    expect(read('Ru(bpy)3(I3)2')).toEqual(['Ru', 2, 6, 18, 2]);
    expect(count('Co(NH3)6(I3)3').notes.join(' ')).toContain('counterion');
  });
  it('keeps the charge written after its closing bracket where its ligands are not read', () => {
    // (nitridotrioxidoosmate(1−), the osmiamate ion: Housecroft and Sharpe, chapter 22; nitroprusside's charge is read as well)
    // (an unnamed ligand, L', is not read; osmiamate's ligands are read since: tests/a-labels-wrong-silently.test.ts)
    const c = count("[Fe(CN)4L']2−");
    expect([c.charge, count('[Os(N)O3]−').charge, count('[Os(N)O₃]⁻').charge, count('[Fe(CN)5NO]2−').charge, count('[Fe(CN)₅NO]²⁻').charge]).toEqual([-2, -1, -1, -2, -2]);
    expect(c.notes.join(' ')).toContain('no ligands');
    expect(c.notes.join(' ')).toContain('isn\'t read for its ligands');
    expect(c.notes.join(' ')).not.toContain('its charge');
    // (no bracket: 22+ may be 2 and 2+, or 22+)
    expect(count('Hg22+').notes.join(' ') + count('(PPh3)2Pd2+').notes.join(' ')).toContain('or its charge');
  });
  it('is read with its digits and charge typed as lowered and raised characters', () => {
    const want = {
      '[Ru(bpy)₃]Cl₂': ['Ru', 2, 6, 18, 2], 'K₂[PtCl₄]': ['Pt', 2, 8, 16, -2], 'K₄[Fe(CN)₆]': ['Fe', 2, 6, 18, -4], 'Pd(PPh₃)₄': ['Pd', 0, 10, 18, 0],
      '[Cu(NH₃)₄]SO₄·H₂O': ['Cu', 2, 9, 17, 2], '[Ru(bpy)₃]²⁺': ['Ru', 2, 6, 18, 2], '[Fe(CN)₆]⁴⁻': ['Fe', 2, 6, 18, -4], '[Fe(CN)₆]³⁻': ['Fe', 3, 5, 17, -3],
      '[Cu(MeCN)₄]⁺PF₆⁻': ['Cu', 1, 10, 18, 1], 'PtCl₄²⁻': ['Pt', 2, 8, 16, -2], 'PtCl₄²−': ['Pt', 2, 8, 16, -2],
      // (a charge on the line after a lowered count is a charge, not a part of the count)
      'PtCl₄2−': ['Pt', 2, 8, 16, -2], 'PtCl₆2-': ['Pt', 4, 6, 18, -2], 'Fe(CN)₆4−': ['Fe', 2, 6, 18, -4], 'Ru(bpy)₃2+': ['Ru', 2, 6, 18, 2], 'Co(NH₃)₆3+': ['Co', 3, 6, 18, 3], 'PdCl₃−': ['Pd', 2, 8, 14, -1],
    };
    for (const [label, row] of Object.entries(want)) {
      expect(read(label), label).toEqual(row);
      expect(count(label).notes.join(' '), label).not.toContain('isn\'t read');
    }
    expect(count('[Co(NH₃)₆]I₃').notes.join(' ')).toContain('three iodides');
    expect(count('K₂Cr₂O₇')).toBeUndefined();
  });
  it('keeps raised digits that are no charge: a mass number, a hapticity', () => {
    // (ferrocenium, 17 electrons, and [Cu(MeCN)4]+, 18: the counterion gives the charge)
    expect(read('Fe(η⁵-C5H5)2PF6')?.[4]).toBe(1);
    expect(read('Cu(¹³CH3CN)4PF6')?.[4]).toBe(1);
    expect(count('Fe(¹³CO)5').ligands[0].name).toContain('¹³');
  });
});

/** What Import SI reads of a compound's data (texts made up for the reader). */
const imported = (text: string, name = 'benzoic acid'): I.ImportedCompound => {
  const into = { name, values: {}, unrecognised: [], warnings: [] } as unknown as I.ImportedCompound;
  I.parseData(text, into);
  return into;
};

describe('Import SI: what stands after an ee', () => {
  const how = 'HPLC (Chiralcel OD-H, 10% iPrOH in hexanes, 1.0 mL/min, 254 nm): tR (major) = 8.1 min, tR (minor) = 9.4 min.';
  it('lists a purity, before or after how the ee was measured, and takes no method from it', () => {
    for (const text of [`94% ee. Purity 98% by GC. ${how}`, `94% ee. ${how} Purity 98% by GC.`]) {
      const c = imported(text);
      expect(c.values.ee, text).toMatchObject({ value: '94% ee', method: 'HPLC', column: 'Chiralcel OD-H', t_major: '8.1', t_minor: '9.4' });
      // (the line is listed for its eluent)
      expect(c.unrecognised.join(' '), text).toContain('Purity 98% by GC.');
      expect(c.unrecognised.join(' '), text).toContain('10% iPrOH in hexanes');
    }
    // (also where the purity names a column, or the ee's method comes after a semicolon)
    const own = imported('94% ee. Purity 98% (Chiralpak AD-H, 5% iPrOH in hexanes).');
    expect(own.values.ee).toEqual({ value: '94% ee' });
    expect(own.unrecognised.join(' ')).toContain('Purity 98% (Chiralpak AD-H, 5% iPrOH in hexanes).');
    const both = imported('94% ee. Purity 98% by GC; the ee was determined by HPLC (Chiralpak AD-H).');
    expect(both.values.ee).toMatchObject({ method: 'HPLC', column: 'Chiralpak AD-H' });
    expect(both.unrecognised).toEqual(['Purity 98% by GC.']);
    expect(imported('94% ee. Purity 98% by GC. tR (major) = 8.1 min, tR (minor) = 9.4 min.').values.ee?.method).toBeUndefined();
    expect(imported('97:3 er (HPLC). Chiral purity: tR (major) = 8.1 min, tR (minor) = 9.2 min.').values.ee).toMatchObject({ t_major: '8.1', t_minor: '9.2' });
    // (the ee by another name is how it was measured)
    const c = imported('94% ee. Enantiomeric purity was determined by HPLC on Chiralcel OD-H, 10% iPrOH in hexanes.');
    expect(c.values.ee).toMatchObject({ method: 'HPLC' });
    expect(c.unrecognised.join(' ')).toContain('10% iPrOH in hexanes');
  });
  it('lists a sentence with a temperature, a pressure or minutes that is not about the measurement', () => {
    for (const t of ['Stored at room temperature.', 'Dried under reduced pressure.', 'Stirred for 10.5 min.', 'Dried under reduced pressure at 5 mbar.', 'Transferred to a vial.']) expect(imported(`94% ee. ${t}`).unrecognised, t).toEqual([t]);
    for (const t of ['Temperature 40 °C.', 'Back pressure 150 bar.', 'Column temperature: 25 °C.', 'Run time 30 min.', 'Rt = 8 min and 10 min.', 'tR 8.1 min (major), 9.4 min (minor).']) expect(imported(`94% ee. ${t}`).unrecognised, t).toEqual([]);
  });
  it('lists a ratio printed again beside two that share one label', () => {
    expect(imported('White solid (45 mg, 90%, 10:1,5:1 dr, 5:1).').unrecognised).toEqual(['10:1,5:1 dr', '5:1']);
    expect(imported('White solid (45 mg, 90%, 10:1,5:1 dr).').unrecognised).toEqual(['10:1,5:1 dr']);
  });
  it('reads a column with commas in its brackets whole, and without the bracket it stands in', () => {
    expect(imported('94% ee. HPLC (Chiralpak IA).').values.ee?.column).toBe('Chiralpak IA');
    expect(imported('94% ee. HPLC (Regis (S,S)-Whelk-O1, 10% EtOH in hexanes).').values.ee?.column).toBe('Regis (S,S)-Whelk-O1');
    const column = (t: string) => imported(`94% ee. ${t}`).values.ee?.column;
    expect(column('HPLC (Chiralcel OD-H (0.46 cm × 25 cm), 10% EtOH).')).toBe('Chiralcel OD-H (0.46 cm × 25 cm)');
    expect(column('HPLC (Chiralpak IA (25 cm (L) × 4 mm), 10% iPrOH in hexanes).')).toBe('Chiralpak IA (25 cm (L) × 4 mm)');
    expect(column('HPLC ((Daicel) Chiralpak IA, 10% iPrOH in hexanes).')).toBe('Chiralpak IA');
    // (the conditions in a bracket of their own are no part of the name)
    expect(column('HPLC: Chiralpak AD-H (hexane/i-PrOH = 90/10, flow rate 1.0 mL/min, λ = 254 nm): tR = 8.1 min (major), 9.4 min (minor).')).toBe('Chiralpak AD-H');
    expect(column('HPLC (Chiralpak IA (25 cm, 1 mL/min.')).toBe('Chiralpak IA');
  });
});

describe('Import SI: negative electrospray of a compound named with an element', () => {
  // (C7H5O2−, the benzoate ion: 121.0295 from the IUPAC/CIAAW monoisotopic masses and the electron's 0.00055)
  const ion = (name: string) => imported('HRMS (ESI, −) m/z calcd for C7H5O2 121.0295, found 121.0290.', name).values.hrms?.adduct;
  it('is [M−H]−, and [M]− for a salt', () => {
    for (const name of ['iridium complex 3', 'selenium derivative', 'gadolinium complex 2', 'benzoic acid']) expect(ion(name), name).toBe('[M−H]−');
    for (const name of ['sodium benzoate', 'triethylammonium benzoate', 'benzoic acid lithium salt', 'tris(bipyridine)ruthenium(II) benzoate', '[Ir(ppy)2(bpy)]PF6, an iridium photocatalyst', 'cadmium benzoate']) expect(ion(name), name).toBe('[M]−');
  });
});
