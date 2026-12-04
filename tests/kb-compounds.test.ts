// The compound records behind Physical Constants and pKa in Water: vapour pressures read in any
// unit, the PubChem reader the build script uses, the big table loaded later, and no hazard data
// (the Reagent Safety table and its tiers were removed at the maintainer's request).

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMPOUND_RECORDS, PHYSICAL_CONSTANTS, vpMmHg } from '../src/kb/compounds';
import { EXTRA_RECORDS, fullRecord } from '../src/kb/compounds-extra';
import { compoundRecordFrom, hasConstants, type ViewRecord } from '../src/kb/pubchem-record';
import { BUILT_IN_TABLES, LATER_ROWS } from '../src/kb/data';
import { findRows, isCas } from '../src/kb/tables';

const HSDB = 'Hazardous Substances Data Bank (HSDB)';
const HAZMAP = 'Haz-Map, Information on Hazardous Chemicals and Occupational Diseases';

/** A small PUG View record: an HSDB vapour pressure and melting point, a Haz-Map value, an LD50. */
const view = (): ViewRecord => ({
  RecordTitle: 'Testane',
  Reference: [
    { ReferenceNumber: 1, SourceName: HSDB, URL: 'https://pubchem.ncbi.nlm.nih.gov/source/hsdb/1' },
    { ReferenceNumber: 3, SourceName: HAZMAP },
  ],
  Section: [{
    TOCHeading: 'Chemical and Physical Properties',
    Section: [
      { TOCHeading: 'Vapor Pressure', Information: [
        { ReferenceNumber: 3, Value: { StringWithMarkup: [{ String: '999 mm Hg' }] } },
        { ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: '12 mm Hg at 25 °C' }] } },
      ] },
      { TOCHeading: 'Melting Point', Information: [{ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: '-114 °C' }] } }] },
      { TOCHeading: 'Non-Human Toxicity Values', Information: [{ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: 'LD50 Rat oral 440 mg/kg' }] } }] },
    ],
  }],
});

describe('vapour pressures', () => {
  it('reads them in any unit', () => {
    // unit factors: 1 atm = 101.325 kPa = 760 mmHg, so 1 kPa = 7.50062 mmHg (NIST Special Publication 811, 2008, Appendix B)
    expect(vpMmHg('0.677 mm Hg at 25 °C')).toBeCloseTo(0.677);
    expect(vpMmHg('Vapor pressure, Pa at 20 °C: 65')).toBeNull(); // the number must come before its unit
    expect(vpMmHg('65 Pa')).toBeCloseTo(0.4875, 3);
    expect(vpMmHg('1.2 kPa at 20 °C')).toBeCloseTo(9.0, 1);
    expect(vpMmHg('5.6X10-3 mm Hg at 25 °C')).toBeCloseTo(0.0056, 5);
    expect(vpMmHg('1 atm')).toBe(760);
    expect(vpMmHg('5.83X10+3 mm Hg at 25 °C')).toBeCloseTo(5830);
  });

  it('reads millipascals apart from megapascals', () => {
    // 1 kPa = 7.50062 mmHg, as above
    expect(vpMmHg('VP: 4.5 mPa at 25 °C')).toBeCloseTo(4.5e-6 * 7.50062, 10);
    expect(vpMmHg('1.2 MPa')).toBeCloseTo(1200 * 7.50062, 1);
  });

  it('reads the value, not its tolerance', () => {
    expect(vpMmHg('20.8 +/- 1 mm Hg at 25 °C')).toBeCloseTo(20.8);
    expect(vpMmHg('20.8 ± 1 mm Hg')).toBeCloseTo(20.8);
  });
});

describe('reading a PubChem record', () => {
  it('keeps open sources only, every value\'s source, and no hazard data', () => {
    const r = compoundRecordFrom({ name: 'Testane', cid: 9, mw: '46.07', view: view() });
    expect(r.vp).toEqual({ text: '12 mm Hg at 25 °C', source: 'HSDB' }); // Haz-Map's value left out
    expect(r.mp).toEqual({ text: '-114 °C', source: 'HSDB' });
    expect(r.mw).toBeCloseTo(46.07);
    expect(hasConstants(r)).toBe(true);
    expect(Object.keys(r)).not.toContain('lethal');
    expect(hasConstants(fullRecord({ name: 'Sparse', cid: 5 }))).toBe(false);
  });
});

describe('the shipped data', () => {
  const HAZARD_KEYS = ['idlh', 'lethal', 'ghs', 'alerts', 'skin', 'incompatible', 'niosh', 'xlogp', 'logKow', 'cas'];

  it('holds physical data only, with a source for every value and no CAS numbers (they need a licence from CAS)', () => {
    for (const r of [...COMPOUND_RECORDS, ...EXTRA_RECORDS]) {
      for (const k of HAZARD_KEYS) expect(Object.keys(r), `${r.name}: ${k}`).not.toContain(k);
      expect(JSON.stringify(r).match(/\b\d{2,7}-\d{2}-\d\b/g)?.filter(isCas) ?? [], r.name).toEqual([]);
      for (const v of [r.vp, r.bp, r.mp, r.density, r.flash]) if (v) expect(['HSDB', 'NIOSH', 'CAMEO', 'OSHA', 'DOE PAC']).toContain(v.source);
    }
  });

  it('leaves out the five compounds whose CIDs pointed at other compounds', () => {
    // PubChem: CID 2724467 is C10H6Na2O10S2, 31296 CHBr2Cl, 62619 C14H18Cl2O3, 6365270 C10H21O2Sn,
    // 21889599 C10H18N2O8, none of them the reagent named (HF·pyridine, urea·H2O2, Raney Ni, BH3·THF, petroleum ether)
    const cids = new Set([...COMPOUND_RECORDS, ...EXTRA_RECORDS].map((r) => r.cid));
    for (const c of [2724467, 31296, 62619, 6365270, 21889599]) expect(cids.has(c), String(c)).toBe(false);
  });

  it('has no Reagent Safety table and no safety files left behind', () => {
    expect(BUILT_IN_TABLES.map((t) => t.id)).not.toContain('reagent-safety');
    expect(LATER_ROWS.map((l) => l.table)).toEqual(['physical-constants']);
    // the window opens on the first table: it has to be one with a search box
    expect(BUILT_IN_TABLES[0].id).toBe('physical-constants');
    expect(BUILT_IN_TABLES[0].noSearch).toBeFalsy();
    const kb = readdirSync(join(__dirname, '..', 'src', 'kb'));
    expect(kb.filter((f) => /safety/i.test(f))).toEqual([]);
  });

  it('builds Physical Constants with links, and loads the big table later without repeats', async () => {
    expect(PHYSICAL_CONSTANTS.rows.length).toBe(COMPOUND_RECORDS.length);
    const [acetone] = findRows(PHYSICAL_CONSTANTS, 'Acetone');
    expect(PHYSICAL_CONSTANTS.links!(acetone.row).map((l) => l.label)).toContain('PubChem');
    const core = new Set(COMPOUND_RECORDS.map((r) => r.cid));
    expect(EXTRA_RECORDS.some((r) => core.has(r.cid))).toBe(false);
    const rows = await LATER_ROWS[0].rows();
    expect(rows.length).toBe(EXTRA_RECORDS.length);
    expect(rows.length).toBeGreaterThan(3000);
  });

  it('notes in each data file where it came from, without the EU classification', () => {
    for (const f of ['compounds-data.json', 'compounds-extra.json']) {
      const note = (JSON.parse(readFileSync(join(__dirname, '..', 'src', 'kb', f), 'utf8')) as { note: string }).note;
      expect(note).toMatch(/HSDB/);
      expect(note).not.toMatch(/1272\/2008|Annex VI/);
    }
  });
});
