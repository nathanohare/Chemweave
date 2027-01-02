// The sentences an SI Project writes from a compound's boxes, when a value was typed or pasted with its
// unit or its label: each is printed once. (The values are made up; only how they print is checked.)
import { describe, expect, it } from 'vitest';
import { generatedParagraphs, type BlockOptions } from '../src/si/blocks';
import type { SiCompound, SiProject } from '../src/si/project';

const project = { compoundGp: () => null, settings: {}, compoundText: () => '' } as unknown as SiProject;
const says = (key: string, value: Record<string, string>): string => generatedParagraphs(project, { id: 'c1', data: { fields: [{ key }], values: { [key]: value } } } as unknown as SiCompound, { facts: null, helpers: true } as BlockOptions)
  .map((p) => p.runs.map((r) => r.text).join('')).join('\n');

describe('the text made from a compound’s boxes', () => {
  it('has a unit once where the value was pasted with it', () => {
    for (const v of ['102-104', '102–104 °C', '102-104 ºC', '102–104°C']) expect(says('mp', { value: v }).replace(/\s/g, '').replace('º', '°'), v).toBe('mp102–104°C.');
    expect(says('ir', { method: 'ATR', bands: '2925, 1715 cm⁻¹' })).toBe('IR (ATR) νmax 2925, 1715 cm⁻¹.');
    expect(says('ir', { method: 'ATR', bands: '2925, 1715 cm-1' })).toBe('IR (ATR) νmax 2925, 1715 cm-1.');
    expect(says('ir', { method: 'ATR', bands: '2925, 1715' })).toBe('IR (ATR) νmax 2925, 1715 cm−1.');
    expect(says('ee', { value: '94% ee', method: 'HPLC', flow: '1.0 mL/min', wavelength: '254 nm', t_major: '12.3 min', t_minor: '14.8' })).toBe('94% ee. HPLC (1.0 mL/min, 254 nm): tR (major) = 12.3 min, tR (minor) = 14.8 min.');
    for (const f of ['1.0mL/min', '1.0 mL min⁻¹', '1.0 ml/min']) expect(says('ee', { value: '94% ee', method: 'HPLC', flow: f }), f).toBe(`94% ee. HPLC (${f}).`);
    for (const u of ['cm⁻1', 'cm−¹', 'cm^{-1}', 'cm‑1']) expect(says('ir', { bands: `2925 (w), 1715 (s) ${u}` }), u).toBe(`IR νmax 2925 (w), 1715 (s) ${u}.`);
    expect(says('yield', { percent: '92', mass: '28.4 mg', mass_unit: 'mg' })).toBe('Yield: 28.4 mg, 92%.');
  });
  it('has a label once where the value was pasted with it', () => {
    expect(says('dr', { value: '10:1' })).toBe('d.r. = 10:1.');
    expect(says('dr', { value: '10:1 dr' })).toBe('10:1 dr.');
    expect(says('dr', { value: 'd.r. >20:1', method: 'by 1H NMR' })).toBe('d.r. >20:1 (by 1H NMR).');
    expect(says('dr', { value: 'single diastereomer' })).toBe('Single diastereomer.');
    expect(says('dr', { value: '3:1 (two diastereomers)' })).toBe('d.r. = 3:1 (two diastereomers).');
    expect(says('xray', { ccdc: 'CCDC 2345678' })).toBe('CCDC 2345678.');
    expect(says('rf', { value: 'Rf = 0.35' })).toBe('Rf = 0.35.');
    expect(says('mp', { value: 'mp 102–104 °C' })).toBe('mp 102–104 °C.');
    expect(says('ea', { calcd: 'Calcd for C12H13NO: C, 76.98; H, 7.00', found: 'Found: C, 76.80; H, 7.05' })).toBe('Anal. Calcd for C12H13NO: C, 76.98; H, 7.00. Found: C, 76.80; H, 7.05.');
    expect(says('ea', { calcd: 'C, 65.21; H, 5.47.', found: 'C, 65.03; H, 5.52.' })).toBe('Anal. Calcd: C, 65.21; H, 5.47. Found: C, 65.03; H, 5.52.');
  });
  it('has it once where a note stands after the unit, and keeps the analysis’s formula', () => {
    expect(says('ir', { bands: '2925 (w), 1715 cm-1 (C=O)' })).toBe('IR νmax 2925 (w), 1715 cm-1 (C=O).');
    expect(says('mp', { value: '250 (dec.) °C dec.' })).toBe('mp 250 (dec.) °C dec.');
    expect(says('mp', { value: '187–189 °C dec.' })).toBe('mp 187–189 °C dec.');
    expect(says('ea', { formula: 'C2H6O', calcd: 'Calcd: C, 52.14; H, 13.13', found: 'C, 52.10; H, 13.20' })).toBe('Anal. Calcd for C2H6O: C, 52.14; H, 13.13. Found: C, 52.10; H, 13.20.');
  });
  it('has the unit of a melting point before its note', () => {
    expect(says('mp', { value: '>300 (dec.)' })).toBe('mp >300 °C (dec.).');
    expect(says('mp', { value: '187-189 dec.' })).toBe('mp 187–189 °C dec.');
    expect(says('mp', { value: '−12 to −10' })).toBe('mp −12 to −10 °C.');
    // (a unit in the note is not the value's)
    for (const [v, want] of [['187-189 (lit. 188 °C)', '187–189 °C (lit. 188 °C)'], ['187-189, lit. 188 °C', '187–189 °C, lit. 188 °C'], ['250 (dec. above 260 °C)', '250 °C (dec. above 260 °C)'], ['250 (dec.) °C', '250 (dec.) °C'], ['187-189 °C (lit. 188)', '187–189 °C (lit. 188)'], ['>300(dec.)', '>300 °C (dec.)'], ['120 deg C', '120 deg C']]) expect(says('mp', { value: v }), v).toBe(`mp ${want}.`);
    expect(says('mp', { value: '102–104 °C (from EtOH)' })).toBe('mp 102–104 °C (from EtOH).');
  });
});
