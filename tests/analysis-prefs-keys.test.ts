// Saved Analysis settings: names from an object's prototype are not keys, resetting the rows keeps a
// row for each of the person's own lab calculations, and the number of calculations kept is the
// number the Settings page lets in.

import { describe, expect, it } from 'vitest';
import { MAX_CALCS, parseAnalysisPrefs } from '../src/chem/analysis-prefs';
import { newCalc } from '../src/chem/bench';

describe('saved Analysis settings', () => {
  it('does not take an object\'s own property names (constructor, toString, __proto__) for rows or descriptor lines', () => {
    const p = parseAnalysisPrefs(JSON.parse('{"rows":[{"key":"constructor","on":true},{"key":"toString","on":false},{"key":"__proto__","on":true},{"key":"mw","on":false}],"descriptors":[{"key":"constructor","on":true,"label":"x","dp":2},{"key":"hasOwnProperty","on":true}],"ribbon":{"lines":["valueOf","mw",""],"simple":"constructor"}}'));
    expect(p.rows.map((r) => r.key as string).filter((k) => ['constructor', 'toString', '__proto__'].includes(k))).toEqual([]);
    expect(p.rows.find((r) => r.key === 'mw')!.on).toBe(false);
    expect(p.descriptors.map((d) => d.key as string)).not.toContain('constructor');
    expect(p.descriptors.map((d) => d.key as string)).not.toContain('hasOwnProperty');
    expect(p.ribbon.lines).toEqual(['', 'mw', '']);
    expect(p.ribbon.simple).toBe('');
  });

  it('keeps a row for each of the person\'s own calculations when the rows are reset', () => {
    // (the Reset button of Settings ▸ Analysis and of the panel's Customize: the default rows, with the calculations kept)
    const rows = parseAnalysisPrefs({ calcs: [newCalc('1'), newCalc('2'), newCalc('7')] }).rows.map((r) => r.key as string);
    for (const id of ['1', '2', '7']) expect(rows.filter((k) => k === `calc:${id}`)).toHaveLength(1);
    // the sections (isotope pattern, properties…) still come after the table's rows and the calculations
    expect(rows.indexOf('calc:2')).toBeLessThan(rows.indexOf('electrons'));
    // a calculation that is not in the list has no row
    expect(parseAnalysisPrefs({ calcs: [newCalc('2')] }).rows.map((r) => r.key as string)).not.toContain('calc:1');
  });

  it('keeps as many lab calculations as the page lets in (MAX_CALCS) and no more', () => {
    const many = Array.from({ length: MAX_CALCS + 1 }, (_, i) => newCalc(String(i + 1)));
    expect(parseAnalysisPrefs({ calcs: many }).calcs).toHaveLength(MAX_CALCS);
    expect(parseAnalysisPrefs({ calcs: many.slice(0, MAX_CALCS) }).calcs).toHaveLength(MAX_CALCS);
  });
});
