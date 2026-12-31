// The one list of warning types (src/warnings/types.ts), and that each check's warnings are of a type in it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WARNING_TYPES, warningGroups, warningType, type WarningType } from '../src/warnings/types';
import { cleanIgnored, cleanSwitches, cleanTypesOff, ignoredTag, readIgnored, setWarningSwitches, switchOn, typeShown, withOffEverywhere, withSwitch, withTypeOff } from '../src/warnings/control';
import { siWarningType } from '../src/si/warning-types';
import { CHECK_LABELS } from '../src/si/dashboard';

const TYPES = WARNING_TYPES as readonly WarningType[];

describe('the list of warning types', () => {
  it('has each id once, in the form files keep, with its area, a name and why it appears', () => {
    const ids = TYPES.flatMap((t) => [t.id, ...(t.was ?? [])]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(cleanTypesOff(ids)).toEqual([...ids].sort());
    for (const t of TYPES) {
      expect(t.id.startsWith(`${t.area}.`), t.id).toBe(true);
      expect(t.why.length, t.id).toBeGreaterThan(20);
      expect(t.why, t.id).toMatch(/\.$/);
      expect(t.name, t.id).not.toMatch(/\.$/);
    }
    expect(new Set(TYPES.map((t) => `${t.area} ${t.name}`)).size).toBe(TYPES.length);
    expect(warningGroups().flatMap((g) => g.categories.flatMap((c) => c.types))).toHaveLength(TYPES.length);
  });

  it('is in a few major groups, each with a few categories', () => {
    expect(warningGroups().map((g) => [g.name, g.categories.map((c) => c.name)])).toEqual([
      ['Structures', ['Bonds and Charges', 'Rings', 'Labels', 'Placement', 'Stereochemistry']],
      ['Text', ['Spelling and Grammar', 'Chemical Formatting']],
      ['SI Data', ['HRMS', 'NMR', 'Yield and Procedure', 'Other Data', 'Structure']],
      ['SI Document', ['IDs and Links', 'Files']],
    ]);
  });

  it('never loses an id: files and settings keep them', () => {
    // (add new ids here; one that is renamed stays, as the new entry's `was`)
    const KEPT = `structure.too-many-bonds structure.too-few-bonds structure.lone-pairs structure.shared-lone-pair structure.isotope structure.ion-charge structure.salt-charge structure.d-count
      structure.partly-aromatic structure.not-aromatic structure.label-unread structure.label-unsure structure.label-brackets structure.text-unread structure.label-reused structure.repeat-bracket
      structure.atom-on-atom structure.atom-on-bond structure.near-structure structure.inside-ring structure.lone-bond structure.stereo-label structure.label-wedge
      si.hrms-mass si.hrms-identical si.hrms-adduct si.hrms-formula-differs si.hrms-report-differs si.hrms-unread si.h-count si.c-count si.solvent-peak si.nmr-frequency si.large-j si.shift-digits
      si.nmr-heading si.no-heteroatom-nmr si.spectra-reports si.yield si.procedure-values si.procedure-scale si.purification-unprinted si.procedure-name si.rotation-wavelength si.generic-atom
      si.structure-charge si.compound-id si.duplicate-label si.deleted-mention si.missing-citation si.reference-authors si.missing-file si.pdf-pages si.xray
      text.misspelled text.repeated-word text.article text.small-letter text.extra-space text.space-before text.formula text.solvent text.nucleus text.unit-space text.number-range`.split(/\s+/);
    for (const id of KEPT) expect(warningType(id), id).toBeDefined();
    expect(TYPES.filter((t) => !KEPT.includes(t.id)).map((t) => t.id)).toEqual([]);
  });

  it('has a type for every warning the SI checks give', () => {
    const src = readFileSync('src/si/checks.ts', 'utf8');
    // (the check and the fixed start of the key of each w(…) call)
    const calls = [...src.matchAll(/\bw\('(\w+)', .*?(['`])((?:\1|hrms|gp|structure|solvent|impurity|spectra)(?::[\w-]*)?)[^'`]*\2, /g)].map((m) => ({ check: m[1], key: m[3] }));
    expect(calls.length).toBeGreaterThan(20);
    for (const c of calls) expect(siWarningType(c), `${c.check} ${c.key}`).toBeDefined();
    for (const check of Object.keys(CHECK_LABELS)) expect(siWarningType({ check, key: `${check}:x` }), check).toBeDefined();
    // (an HRMS key that isn't listed would pass as a wrong mass)
    for (const key of new Set([...src.matchAll(/'(hrms:[\w-]+)'/g)].map((m) => m[1]))) expect(key === 'hrms:ppm' || siWarningType({ check: 'hrms', key }) !== 'si.hrms-mass', key).toBe(true);
    const got = new Set([...calls.map(siWarningType), ...Object.keys(CHECK_LABELS).map((check) => siWarningType({ check, key: `${check}:x` })), ...[...src.matchAll(/'((?:hrms|gp|structure):[\w-]+)'/g)].map((m) => siWarningType({ check: m[1].split(':')[0], key: m[1] }))]);
    expect(TYPES.filter((t) => t.area === 'si' && !got.has(t.id as never)).map((t) => t.id)).toEqual([]);
  });
});

describe('turning types on and off', () => {
  it('keeps only what differs from the type\'s own, and a newer version\'s types', () => {
    const off = withOffEverywhere({}, 'structure.lone-bond', true);
    expect(off).toEqual({ 'structure.lone-bond': { list: false, review: false } });
    expect(withOffEverywhere(off, 'structure.lone-bond', false)).toEqual({});
    // (one that is only in a review from the start: listed when the person says so)
    expect(switchOn('si.nmr-frequency', 'list', {})).toBe(false);
    expect(switchOn('si.nmr-frequency', 'review', {})).toBe(true);
    expect(withSwitch({}, 'si.nmr-frequency', { list: true })).toEqual({ 'si.nmr-frequency': { list: true } });
    expect(withOffEverywhere(withOffEverywhere({}, 'si.nmr-frequency', true), 'si.nmr-frequency', false)).toEqual({});
    expect(cleanSwitches({ 'structure.from-the-future': { list: false }, 'Bad id': { list: false }, 'si.yield': 'no', 'si.xray': { list: 'no', review: false } })).toEqual({ 'structure.from-the-future': { list: false }, 'si.xray': { review: false } });
    for (const x of [null, 7, 'x', [], [1]]) expect(cleanSwitches(x)).toEqual({});
  });

  it('is off in one file only for that file, whatever the settings', () => {
    try {
      const off = withTypeOff(undefined, 'structure.lone-bond', true);
      expect(typeShown('structure.lone-bond', 'list', off)).toBe(false);
      expect(typeShown('structure.lone-bond', 'review', off)).toBe(false);
      expect(typeShown('structure.lone-bond', 'any', off)).toBe(true);
      expect(typeShown('structure.lone-bond', 'list', undefined)).toBe(true);
      setWarningSwitches({ 'structure.lone-bond': { list: false } });
      expect(typeShown('structure.lone-bond', 'list', undefined)).toBe(false);
      expect(typeShown('structure.lone-bond', 'review', undefined)).toBe(true);
      expect(withTypeOff(['structure.lone-bond', 'x.y'], 'structure.lone-bond', false)).toEqual(['x.y']);
      expect(withTypeOff(['structure.lone-bond'], 'structure.lone-bond', false)).toBeUndefined();
    } finally { setWarningSwitches({}); }
  });
});

describe('what a file says is ignored', () => {
  const ignored = { 'structure.lone-bond': 'a1', 'later.type': 'b2' };
  it('comes back as it was written', () => {
    for (const x of [{ ignored }, { ignoreWarnings: true, ignored }]) expect(readIgnored(ignoredTag(x), !!x.ignoreWarnings)).toEqual(x);
    expect(ignoredTag({ ignoreWarnings: true })).toBeNull();
    expect(readIgnored(null, true)).toEqual({ ignoreWarnings: true });
    expect(readIgnored(undefined, false)).toEqual({});
  });
  it('goes by the mark when another program set it or took it away', () => {
    expect(readIgnored(ignoredTag({ ignored }), true)).toEqual({ ignoreWarnings: true });
    expect(readIgnored(ignoredTag({ ignoreWarnings: true, ignored }), false)).toEqual({});
  });
  it('is left out where it is damaged', () => {
    for (const t of ['', '{', '[]', '7', 'null', '{"types":7}', '{"types":{"<b>":"a"}}', '{"types":{"a.b":{}}}']) expect(readIgnored(t, false), t).toEqual({});
    expect(cleanIgnored(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`a.b${i}`, 'x'])))).toSatisfy((x: object) => Object.keys(x).length === 200);
  });
});
