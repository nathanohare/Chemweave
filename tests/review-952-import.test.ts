// Follow-ups from the outside review of the second high-bug batch: HRMS adducts written with a
// half-raised or decimal charge, very long adduct text, a citation after a formula's subscript, and
// the [M+H]+ warning for an ion with no H.

import { describe, expect, it } from 'vitest';
import { parseAdduct } from '../src/chem/hrms';
import * as I from '../src/si/si-import';
import { linkCitations } from '../src/si/si-import-refs';

describe('adducts and SI import after the outside review', () => {
  it('refuses a decimal charge rather than reading 1.5+ as 15+', () => {
    // (an ion's charge is a whole number of electrons: IUPAC Gold Book, "charge number")
    expect(() => parseAdduct('[M+H]1.5+')).toThrow(/not an adduct/);
    expect(() => parseAdduct('[M]2.0+')).toThrow(/not an adduct/);
    expect(() => parseAdduct('[M+H]1·5+')).toThrow(/not an adduct/);
    // (a radical's dot by the sign is still left off)
    for (const t of ['[M]•+', '[M].+', '[M]+.']) expect(parseAdduct(t).z, t).toBe(1);
  });

  it('reads a charge written half raised, M²+ and M2⁺, as 2+', () => {
    for (const t of ['M²+', 'M2⁺', '[M+2H]²+', '[M+2H]2⁺']) expect(parseAdduct(t).z, t).toBe(2);
    expect(parseAdduct('[M+2H]²+').label).toBe('[M+2H]2+');
    // (a raised number after an ion, M+H²+, is not read as the charge)
    expect(() => parseAdduct('M+H²+')).toThrow();
    expect(parseAdduct('[M+H]+' + ' '.repeat(120)).z).toBe(1);
  });

  it('refuses a very long adduct at once', () => {
    const t = performance.now();
    expect(() => parseAdduct('M' + '²'.repeat(50000) + 'x')).toThrow();
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('links a citation after a formula subscript, CDCl_{3}^{3}, but not after an orbital, t_{2g}^{6}', () => {
    const refs = new Map([['3', ['r-3']], ['6', ['r-6']]]);
    expect(linkCitations('in CDCl_{3}^{3}', refs)).toBe('in CDCl_{3}@cite{r-3}');
    expect(linkCitations('a t_{2g}^{6} ion', refs)).toBe('a t_{2g}^{6} ion');
    expect(linkCitations('the e_{g}^{3} set', refs)).toBe('the e_{g}^{3} set');
    // (nor after other labels: a rotation's [α]_{D}^{20}, a d orbital, a rate constant)
    const more = new Map([...refs, ['2', ['r-2']], ['20', ['r-20']]]);
    for (const t of ['[α]_{D}^{20}', 'n_{D}^{20}', 'd_{xy}^{2}', 'k_{obs}^{3}', 'x_{1}^{2}']) expect(linkCitations(t, more)).toBe(t);
    expect(linkCitations('Fe(CN)_{6}^{3}', refs)).toBe('Fe(CN)_{6}@cite{r-3}');
  });

  it('gives no [M+H]+ warning for an ion with no H to take off', () => {
    // C2F3NaO2+ holds no hydrogen, so it is no [M+H]+ of anything: only [M+Na]+ fits
    const c = I.parseCompound('1', 'example', []);
    // (found printed first, so no calculated value follows "calcd for")
    I.parseData('HRMS (ESI) m/z: found 135.9799; calcd for C2F3NaO2+.', c);
    expect(c.values.hrms?.adduct).toBe('[M+Na]+');
    expect(c.warnings.join(' ')).not.toMatch(/fits both/);
  });
});
