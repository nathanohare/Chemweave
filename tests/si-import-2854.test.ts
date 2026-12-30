// What stands in an optical rotation's brackets, in Import SI: the solvent beside an ee, a solvent written as its formula, the
// line and the temperature given there, and a concentration in another unit. Specific rotation is given for c in g/100 mL
// (The Journal of Organic Chemistry, Guidelines for Authors, 2007, 72 (14): "the concentration c is in g/100 mL"), so 1.0 mg/mL is 0.10.
// Then bold volumes in notes and text boxes, and schemes cut out of a PDF page with little text.
import { describe, expect, it } from 'vitest';
import { DocBuilder } from '../src/io/doc-build';
import { linkTypedIds, renumberPlan, type SiView } from '../src/si/manuscript';
import { newCompound, newPlan, parseData } from '../src/si/si-import';
import { addPictures, type PdfPages } from '../src/si/si-import-pdf';

/** A rotation's boxes with `inside` in its brackets, and the text no box holds. */
function read(inside: string, head = '[α]D20'): { r: Record<string, string>; left: string } {
  const c = newCompound('1', 'x');
  parseData(`${head} +12.5 (${inside}).`, c);
  return { r: c.values.rotation as Record<string, string>, left: JSON.stringify([c.unrecognised, c.values.ee ?? '', c.values.dr ?? '']) };
}

describe('a rotation’s brackets in Import SI', () => {
  it('keep the solvent beside an ee, an er or a temperature, and the remark as text', () => {
    for (const said of ['>99% ee', '≥99% ee', '99% e.e.', '> 99 % e.e.', '98:2 e.r.', '98.5:1.5 er', 'ee 99%', 'e.r. = 98:2', '99% enantiomeric excess', '−10 °C', '−78 °C', 'sample dried']) {
      const { r, left } = read(`c 1.0, CHCl3; ${said}`);
      expect(r, said).toEqual({ value: '+12.5', temperature: '20', c: '1.0', solvent: 'CHCl3' });
      expect(left.replace(/\s/g, ''), said).toContain(said.replace(/\s/g, ''));
    }
    expect(read('>99% ee; c 1.0, MeOH').r.solvent).toBe('MeOH');
    expect(read('c 1.0, MeOH, >99% ee').r.solvent).toBe('MeOH');
  });
  it('give a solvent written as its formula', () => {
    for (const s of ['C6H6', 'C2H5OH', 'C6D6', 'C10H18', 'CH2Cl2', 'H2O', '1,2-dichloroethane', '0.1 M HCl', 'MeOH/H2O 1:1', 'EtOH', 'CHCl3/MeOH']) {
      expect(read(`c 1.0, ${s}`).r, s).toMatchObject({ c: '1.0', solvent: s });
      expect(read(`${s}, c 1.0`).r, s).toMatchObject({ c: '1.0', solvent: s });
    }
    // (one said after another remark, whatever that is)
    for (const [inside, s] of [['c 1.0, rt, PhMe', 'PhMe'], ['c 1.0, HCl salt, PhMe', 'PhMe'], ['free acid; c 1.0, MeOH', 'MeOH'], ['c 1.0, from ethanol, CHCl3', 'CHCl3'], ['c 1.0, TBS ether, CCl4', 'CCl4'], ['c 1.0, 1 dm cell, CS2', 'CS2'],
      ['c 1.0, CHCl3, recrystallized from hexane', 'CHCl3'], ['c 1.0 CHCl3', 'CHCl3'], ['c 1.0/CHCl3', 'CHCl3'], ['c 1.0 (MeOH), 99% ee', 'MeOH'], ['c 1.0 in CHCl3 at 20 °C', 'CHCl3'], ['c 1.0, N,N-dimethylformamide', 'N,N-dimethylformamide'],
      ['c 1.0, 95% EtOH', '95% EtOH'], ['c 1.0, ethyl acetate', 'ethyl acetate'], ['c 1.0, CHCl3-MeOH (9:1)', 'CHCl3-MeOH (9:1)'], ['c 1.0, (CH3)2CO', '(CH3)2CO'], ['c 1.0 in an unusual solvent', 'an unusual solvent']]) expect(read(inside).r, inside).toEqual({ value: '+12.5', temperature: '20', c: '1.0', solvent: s });
    expect(read('C 1.0, C6H6').r).toMatchObject({ c: '1.0', solvent: 'C6H6' });
  });
  it('give the line and the temperature where [α] names none, and are kept as text where they differ from it', () => {
    expect(read('c 1.0, CHCl3; 546 nm', '[α]20').r).toEqual({ value: '+12.5', temperature: '20', c: '1.0', solvent: 'CHCl3', wavelength: '546' });
    expect(read('c 1.0, CHCl3, λ = 365 nm, 25 °C', '[α]').r).toMatchObject({ wavelength: '365', temperature: '25', solvent: 'CHCl3' });
    expect(read('c 1.0, CHCl3; 589 nm', '[α]20').r).not.toHaveProperty('wavelength');
    for (const line of ['λ = 546', 'Hg 546', 'at 546 nm']) expect(read(`c 1.0, CHCl3, ${line}`, '[α]20').r, line).toMatchObject({ wavelength: '546' });
    // (the angle observed is no temperature)
    const angle = read('c 1.0, CHCl3, +0.125°', '[α]D');
    expect(angle.r).not.toHaveProperty('temperature');
    expect(angle.left).toContain('+0.125°');
    const both = read('c 1.0, CHCl3; 546 nm');
    expect(both.r).not.toHaveProperty('wavelength');
    expect(both.left).toContain('546 nm');
  });
  it('give a concentration in another unit in g/100 mL', () => {
    for (const [c, want] of [['1.0 mg/mL', '0.10'], ['10 mg/mL', '1.0'], ['2.5 mg mL−1', '0.25'], ['1.0 g/100 mL', '1.0'], ['1.0 g/dL', '1.0'], ['0.01 g/mL', '1'], ['5 g/L', '0.5'], ['10 mg/2 mL', '0.50'], ['0.5', '0.5']]) {
      expect(read(`c ${c}, CHCl3`).r, c).toMatchObject({ c: want, solvent: 'CHCl3' });
      expect(read(`c = ${c} in CHCl3`).r, c).toMatchObject({ c: want, solvent: 'CHCl3' });
    }
    for (const [c, want] of [['1.0 mg cm−3', '0.10'], ['10 g dm−3', '1.0'], ['1.0 mg.mL-1', '0.10'], ['5.0 mg/0.5 mL', '1.0'], ['10 mg in 1 mL', '1.0'], ['10 mg (2 mL)−1', '0.50'], ['5.0 mg/500 µL', '1.0'], ['100 ug/mL', '0.0100'], ['1,0 mg/mL', '0.10'], ['1.0 kg/m3', '0.10']]) expect(read(`c ${c}, CHCl3`).r, c).toMatchObject({ c: want, solvent: 'CHCl3' });
    expect(read('10 mg/mL in CHCl3').r).toMatchObject({ c: '1.0', solvent: 'CHCl3' });
    // (a capital C, not that of °C or of a carbon)
    for (const inside of ['C = 1,05, CHCl3', 'C 1.05, CHCl3', '25 °C 589 nm, c 1.05, CHCl3', 'C2-symmetric isomer, c 1.05, CHCl3', 'major C4 epimer, c 1.05, CHCl3']) expect(read(inside).r, inside).toMatchObject({ c: '1.05', solvent: 'CHCl3' });
    // (one that can't be converted is kept as text, not as a bare number)
    for (const c of ['c 0.5M', 'c 1.0 mM', 'c 5 µmol/mL', 'c 0.5–1.0', 'c 10 mg/0 mL', 'c 1.0 x 10-3 g/mL', 'c 2 mg']) {
      const { r, left } = read(`${c}, CHCl3`);
      expect(r, c).toEqual({ value: '+12.5', temperature: '20', solvent: 'CHCl3' });
      expect(left, c).toContain(c);
    }
    // (moles are no mass)
    const molar = read('c 0.1 M, CHCl3');
    expect(molar.r).toEqual({ value: '+12.5', temperature: '20', solvent: 'CHCl3' });
    expect(molar.left).toContain('c 0.1 M');
  });
});

describe('very long brackets', () => {
  it('are read in no time', () => {
    const t0 = performance.now();
    for (const x of [`c ${'1'.repeat(100_000)}A`, 'c 1.0, '.repeat(20_000), `c 1.0, ${'MeOH/'.repeat(30_000)}`, `${'('.repeat(3000)}c 1.0`, `C ${'1.'.repeat(50_000)}`]) read(x);
    expect(performance.now() - t0).toBeLessThan(5000);
  }, 60_000);
});

describe('Renumber SI', () => {
  const view: SiView = { title: 'SI', targets: [{ key: 'k', kind: 'compound', label: '55', caption: '', mark: '' }], pages: new Map(), data: new Map([['k', {}]]) };
  const doc = (put: (b: DocBuilder) => void) => {
    const b = new DocBuilder();
    b.text('Alcohol ', {}); b.text('55', { bold: true }); b.text(' was made.', {});
    put(b);
    b.endPara({});
    return linkTypedIds(b.finish({}), view).t;
  };
  const volume = [{ text: 'Chem. Commun. 2019, ' }, { text: '55', bold: true }, { text: ', 1234.' }];
  const box = (runs: object[]) => ({ kind: 'textbox', runs, w: 100, float: { wrap: 'square', x: 0, y: 0 } }) as never;
  const plan = [{ key: 'k', from: '55', to: '1' }];
  it('doesn’t take a reference’s volume in a note or a text box for a compound number', () => {
    expect(renumberPlan(doc(() => {}), view)).toEqual(plan);
    expect(renumberPlan(doc((b) => b.object({ kind: 'note', runs: volume } as never, {})), view)).toEqual(plan);
    expect(renumberPlan(doc((b) => b.object(box(volume), {})), view)).toEqual(plan);
    for (const [before, after] of [['Org. Lett. ', ', 1234.'], ['Tetrahedron ', ', 1234 (1999).'], ['Nature 2019, ', ' (3), 12.']]) expect(renumberPlan(doc((b) => b.object({ kind: 'note', runs: [{ text: before }, { text: '55', bold: true }, { text: after }] } as never, {})), view), before).toEqual(plan);
  });
  it('reads a compound number beside a year', () => {
    const t = doc((b) => b.object({ kind: 'note', runs: [{ text: 'Compound ' }, { text: '55', bold: true }, { text: ' was made in 2019.' }] } as never, {}));
    expect(Object.values(t.objects).filter((o) => o.kind === 'ref')).toHaveLength(1);
  });
  it('nor any bold number in a text box among the references', () => {
    expect(renumberPlan(doc((b) => { b.endPara({}); b.text('References', {}); b.endPara({}); b.object(box([{ text: '55', bold: true }]), {}); }), view)).toEqual(plan);
  });
});

describe('a scheme’s structures cut out of a PDF', () => {
  const span = (text: string, x0: number, x1: number, y0: number) => ({ text, x0, x1, y0, y1: y0 + 12, base: y0 + 10, size: 10, bold: false, italic: false, font: '' });
  const cutsOf = async (spans: ReturnType<typeof span>[], ids: string[]) => {
    const cuts: number[][] = [];
    const pdf = { count: 1, spans: async () => spans, size: async () => [612, 792], cut: async (_n: number, box: number[]) => { cuts.push(box); return { data: new Uint8Array([1]), ext: '.png' }; } } as unknown as PdfPages;
    await addPictures(pdf, { ...newPlan(), compounds: ids.map((id) => Object.assign(newCompound(id, ''), { geometry: [1, 0, 0, 0] })) });
    return cuts;
  };
  it('are whole on a page with little text', async () => {
    const [one] = await cutsOf([span('Scheme 1', 72, 130, 60), span('2a', 295, 305, 300)], ['2a']);
    expect(one[0]).toBeLessThan(20);
    expect(one[2]).toBeGreaterThan(590);
  });
  it('are whole where the letters of its atoms are all the text above the label', async () => {
    const atoms = (texts: [string, number][]) => texts.map(([t, x], i) => span(t, x, x + 7 * t.length, 180 + 40 * i));
    for (const above of [atoms([['O', 280], ['O', 320]]), atoms([['NHBoc', 290]]), atoms([['OH', 290]]), [span('MeO', 250, 270, 220), span('CO2Me', 330, 365, 220)], ['CF3', 'OMe', 'N', 'O', 'SO2Ph', 't-Bu', 'NHBoc', 'CO2Et', 'OTBS'].map((t, i) => span(t, 100 + 40 * i, 130 + 40 * i, 220))]) {
      const [one] = await cutsOf([...above, span('2a', 295, 305, 300)], ['2a']);
      expect(one[1], above[0].text).toBeLessThanOrEqual(36);
    }
    // (but a line of text, and the labels and yields of the row above, are where it starts)
    for (const row of [[span('The products were isolated by filtration from the cold mixture.', 100, 480, 180)], [span('1a', 150, 160, 180), span('1b', 450, 460, 180)], [span('85%', 150, 165, 180), span('90%', 450, 465, 180)], [span('Scheme 2.', 100, 150, 180), span('Second step', 160, 480, 180)], [span('Entry', 100, 130, 180), span('Yield', 450, 480, 180)]]) {
      const [one] = await cutsOf([...row, span('2a', 295, 305, 300)], ['1a', '1b', '2a'].slice(row.length > 1 ? 0 : 2)).then((x) => x.slice(-1));
      expect(one[1], row[0].text).toBeGreaterThan(190);
    }
  });
  it('are found with nothing but labels on the page', async () => {
    const cuts = await cutsOf([span('2a', 150, 160, 300), span('2b', 450, 460, 300)], ['2a', '2b']);
    expect(cuts).toHaveLength(2);
    expect([cuts[0][0] < 20, cuts[0][2], cuts[1][0], cuts[1][2] > 590]).toEqual([true, 305, 305, true]);
    expect(cuts[0][3] - cuts[0][1]).toBeGreaterThan(200);
  });
});
