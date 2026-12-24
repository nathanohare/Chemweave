// @vitest-environment jsdom
//
// The maintainer's choices for the SI Project of 2026-12-21: the wavelength of an optical rotation, the mark on a
// typed HRMS adduct, a hint for an M formula typed "Fe2+", a warning for a heading typed "1h nmr", the NMR panel's
// small spectrum at the chosen frequency, and a label for an NMR report added over the Live Link.
//
// (no source needed: the rotations, m/z and shifts below are made up, and only have to come back as written)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const spectra = vi.hoisted(() => ({ mhz: [] as (number | undefined)[] }));
vi.mock('../src/chem/nmr/spectrum', async (orig) => {
  const m = await orig<typeof import('../src/chem/nmr/spectrum')>();
  return { ...m, predictSpectrum: (...a: Parameters<typeof m.predictSpectrum>) => { spectra.mhz.push(a[3]); return m.predictSpectrum(...a); } };
});
// (the exact spectrum is "still being simulated" for the whole file: no worker in the test)
vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { generatedParagraphs } from '../src/si/blocks';
import { allWarnings, chargeCountHint } from '../src/si/checks';
import type { MolFacts } from '../src/si/chem';
import { duplicateCompound } from '../src/si/duplicate';
import { emptyValue, fieldDef, negativeEsi } from '../src/si/fields';
import { planField, planNmr, type LiveSiContext, type Planned } from '../src/si/live-si';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { applyPlan } from '../src/si/si-import-apply';
import { analyse, newCompound, parseCompound, parseData, parseHrms, parseRotation } from '../src/si/si-import';
import { newPara, R } from '../src/si/si-import-read';
import { SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import type { NamerGraph } from '../src/chem/namer-graph';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';
import { makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

const PHENYLETHANOL = 'c-26c39a99';
const one = (p: SiProject): SiCompound => p.compounds.find((x) => x.id === PHENYLETHANOL)!;
const ctx = (p: SiProject): LiveSiContext => ({ p, ids: p.idReport() });
/** What a planned change stores: saved as the page saves it. */
const save = async (planned: Planned): Promise<void> => { await planned.write!(); };
const withRotation = async (value: Json): Promise<{ p: SiProject; c: SiCompound; f: Awaited<ReturnType<typeof openProject>>['f'] }> => {
  const { p, f } = await openProject();
  const c = one(p);
  await p.addField(c, { key: 'rotation' });
  await p.setValue(c, 'rotation', value);
  return { p, c, f };
};
const runsOf = (p: SiProject, c: SiCompound): { text: string; valign?: string; src?: string }[] => generatedParagraphs(p, c, { facts: null, helpers: true }).flatMap((x) => x.runs) as never;
/** The rotation as printed: subscripts as _{…}, superscripts as ^{…}. */
const printed = (p: SiProject, c: SiCompound): string => {
  const t = runsOf(p, c).map((r) => (r.valign === 'sub' ? `_{${r.text}}` : r.valign === 'super' ? `^{${r.text}}` : r.text)).join('');
  return /\[α\].*?\(.*?\)/.exec(t)?.[0] ?? '';
};

describe('an optical rotation’s wavelength', () => {
  it('prints as the subscript of [α], and an empty one as D, as before the box', async () => {
    const at = await withRotation({ value: '+12.3', wavelength: '546', temperature: '20', c: '1.0', solvent: 'CHCl3' });
    expect(printed(at.p, at.c)).toMatch(/^\[α\]_\{546\}\^\{20\} \+12\.3 \(c 1\.0, CHCl/);
    // (a value saved before the box: no wavelength key at all)
    const old = await withRotation({ value: '+12.3', temperature: '20', c: '1.0', solvent: 'CHCl3' });
    expect(printed(old.p, old.c)).toMatch(/^\[α\]_\{D\}\^\{20\} \+12\.3 \(c 1\.0, CHCl/);
    // (the subscript is the box's own text in Live Preview, so it can be edited there)
    expect(runsOf(at.p, at.c).find((r) => r.text === '546')?.src).toContain('wavelength');
  });

  it('is empty in a new field, and has help behind an "i"', () => {
    const def = fieldDef({ key: 'rotation' })!;
    expect(emptyValue(def)).toMatchObject({ value: '', wavelength: '' });
    expect(def.parts!.find((x) => x.key === 'wavelength')).toMatchObject({ placeholder: 'D line', suffix: 'nm' });
    expect(def.parts!.find((x) => x.key === 'wavelength')!.info).toMatch(/589 nm/);
  });

  it('comes back from the folder, a copy of the page and a .chemsi file', async () => {
    const v = { value: '+12.3', wavelength: '546', temperature: '20', c: '1.0', solvent: 'CHCl3' };
    const { p, c, f } = await withRotation(v);
    expect(valuesOf(one(await SiProject.open(f))).rotation).toEqual(v);
    const [copy] = await duplicateCompound(p, c, ['rotation']);
    expect(valuesOf(copy).rotation).toEqual(v);
    const packed = await SiProject.open(unpackToMemory(packMemory(f), 'Example.chemsi'));
    expect(valuesOf(one(packed)).rotation).toEqual(v);
  });

  it('is filled by Import SI', () => {
    expect(parseRotation('[α]546 +12.3 (c 1.0, CHCl3)')).toEqual({ value: '+12.3', wavelength: '546', c: '1.0', solvent: 'CHCl3' });
    expect(parseRotation('[α]D20 +12.3 (c 1.0, CHCl3)')).toEqual({ value: '+12.3', temperature: '20', c: '1.0', solvent: 'CHCl3' });
    // (two numbers run together, or no wavelength a polarimeter has: not guessed at)
    expect(parseRotation('[α]20546 +12.3 (c 1.0, CHCl3)')).toEqual({});
  });

  it('and never taken from a temperature: what can’t be told stays text', () => {
    // (kelvin over D, "Hg" with no line named, a number that is no wavelength, 293 with no unit)
    for (const t of ['[α]^{300}_{D} +12.3', '[α]D300 +12.3', '[α]^{300 K}_{D} +12.3', '[α]Hg +12.3', '[α]0546 +12.3', '[α]293 +12.3', '[α]5460 +12.3']) expect(parseRotation(`${t} (c 1.0, CHCl3)`), t).toEqual({});
    for (const [t, want] of [
      ['[α]^{20}_{589.3} +12.3', { value: '+12.3', temperature: '20' }], ['[α]254 +12.3', { value: '+12.3', wavelength: '254' }],
      ['[α]λ=546 +10', { value: '+10', wavelength: '546' }], ['[α]^{25}_{365} +12.3', { value: '+12.3', wavelength: '365', temperature: '25' }],
    ] as [string, Json][]) expect(parseRotation(t), t).toEqual(want);
  });
  it('is read whole or kept as text', () => {
    const all = { value: '-12.3', c: '1.0', solvent: 'CHCl3' };
    for (const [t, want] of [
      ['[α]546.1, 20 °C = -12.3 (c 1.0, CHCl3)', { ...all, wavelength: '546.1', temperature: '20' }],
      ['[α]D, 20 °C = −12.3 (c 1.0, CHCl3)', { ...all, temperature: '20' }],
      ['[α]546 = −12,3 (c 1,0, CHCl3)', { ...all, wavelength: '546' }],
      ['[α]546 −12.3° (c 1.0, CHCl3)', { ...all, wavelength: '546' }],
      ['[α]₅₄₆²⁰ −12.3 (c 1.0, CHCl3)', { ...all, wavelength: '546', temperature: '20' }],
      ['[α]²⁰D −12.3 (c 1.0, 1,2-dichloroethane)', { ...all, temperature: '20', solvent: '1,2-dichloroethane' }],
    ] as [string, Json][]) expect(parseRotation(t), t).toEqual(want);
    // (kelvin, 546.1 with the 20 °C above it run together, a range, a number that is not the rotation)
    for (const t of ['[α]300 K = +12.3', '[α]546.120 +12.3', '[α]D +12.3-12.5', '[α]D 20 °C (c 1.0) = +12.3', '[α]D 25 nm']) expect(parseRotation(`${t} (c 1.0, CHCl3)`), t).toEqual({});
    const c = newCompound('2a', '');
    parseData('[α]D +12.3 (c 1.0, CHCl3), lit. +12.0 (c 1.0, CHCl3).', c);
    expect(c.values.rotation).toMatchObject({ value: '+12.3' });
    expect(c.unrecognised.join(' ')).toContain('lit. +12.0');
    expect(parseHrms('HRMS (ESI (−)) m/z: found 121.0295')[0].ionization).toBe('ESI (−)');
  });
  it('is one a polarimeter has: another is refused over the Live Link and warned about on the page', async () => {
    const { p, c } = await withRotation({ value: '+12.3' });
    for (const nm of ['0', '-5', '1e3', '5460']) expect(() => planField(ctx(p), { compound: c.id, field: 'rotation', value: { wavelength: nm } }), nm).toThrow(/wavelength/);
    await p.setValue(c, 'rotation', { value: '+12.3', wavelength: '5460' });
    expect(allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'rotation')).toHaveLength(1);
    await p.setValue(c, 'rotation', { value: '+12.3', wavelength: '546' });
    expect(allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'rotation')).toEqual([]);
  });
  it('with one at the D line too: that one fills the box, whichever is first, and the other is kept as text', () => {
    const d = '[α]D20 +10.0 (c 1.0, CHCl3)', hg = '[α]546 +12.3 (c 1.0, CHCl3)';
    for (const text of [`${d}; ${hg}`, `${hg}; ${d}`]) {
      const c = parseCompound('1a', 'x', [newPara([R('1H NMR (400 MHz, CDCl3) δ 7.26 (m, 1H).')]), ...text.split('; ').map((t) => newPara([R(`${t}.`)]))]);
      expect(c.values.rotation, text).toMatchObject({ value: '+10.0', temperature: '20' });
      expect(c.values.rotation.wavelength, text).toBeUndefined();
      expect(c.unrecognised.join(' '), text).toContain('546');
    }
  });

  it('is set by an AI assistant over the Live Link, and has a box on the page', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.addField(c, { key: 'rotation' });
    await save(planField(ctx(p), { compound: c.id, field: 'rotation', value: { value: '+12.3', wavelength: '546' } }));
    expect(valuesOf(c).rotation).toMatchObject({ value: '+12.3', wavelength: '546' });
    const mode = makeMode();
    show(mode, tabOf(p));
    (mode as unknown as { go(at: Json): void }).go({ kind: 'compound', id: c.id });
    await tick(30);
    const cell = document.querySelector<HTMLElement>('[data-part="wavelength"]')!;
    expect(cell.querySelector('input')!.value).toBe('546');
    expect(cell.querySelector('.si-plabel')!.textContent).toMatch(/^λ/);
  });
});

describe('negative-mode electrospray', () => {
  it('is told by its sign, not by a hyphen between words', () => {
    for (const t of ['ESI-ve', 'NSI-', 'CSI−', 'ESI‑', 'ESI- TOF', 'ESI-', '(−)-ESI', 'negative ESI']) expect(negativeEsi(t), t).toBe(true);
    for (const t of ['ESI-ion trap', 'ESI-mode', 'non-negative ESI', 'ESI−MS', 'ESI-TOF', 'ESI - TOF', 'NSI', 'ESI+']) expect(negativeEsi(t), t).toBe(false);
  });
});

describe('an HRMS adduct typed as [M+H]+', () => {
  const imported = (): ReturnType<typeof newCompound> => {
    const c = newCompound('2a', '1-Phenylethan-1-ol');
    c.values.hrms = { ionization: 'ESI', adduct: '[M+Na]+', found: '145.0622' };
    return c;
  };
  const importInto = async (p: SiProject): Promise<Json> => {
    const plan = analyse([]);
    plan.compounds = [imported()];
    plan.own_objects = [[]];
    const c = one(p);
    plan.compounds[0].cid = p.idReport().ids.get(c.id)!;
    await applyPlan(p, plan, 'si.docx', { sectionId: p.dataSections.find((s) => p.compounds.some((x) => x.id === c.id && x.folder.startsWith(s.folder)))!.id });
    return valuesOf(one(p)).hrms as Json;
  };
  const blank = async (): Promise<SiProject> => {
    const { p } = await openProject();
    // (as an earlier version stored it in a new item)
    await p.setValue(one(p), 'hrms', { ionization: 'ESI', adduct: '[M+H]+', found: '' });
    return p;
  };

  it('is marked when typed on the page, and unmarked when the box is emptied', async () => {
    const p = await blank();
    await p.setPart(one(p), 'hrms', 'adduct', '[M+H]+');
    expect(valuesOf(one(p)).hrms).toMatchObject({ adduct: '[M+H]+', adduct_typed: true });
    await p.setPart(one(p), 'hrms', 'adduct', '');
    expect(valuesOf(one(p)).hrms).not.toHaveProperty('adduct_typed');
  });

  it('is kept by Import SI, which still fills one an earlier version stored', async () => {
    const typed = await blank();
    await typed.setPart(one(typed), 'hrms', 'adduct', '[M+H]+');
    expect(await importInto(typed)).toMatchObject({ adduct: '[M+H]+', found: '' });
    expect(await importInto(await blank())).toMatchObject({ adduct: '[M+Na]+', found: '145.0622' });
  });

  it('is kept by an AI assistant unless it says to replace it', async () => {
    const p = await blank();
    await p.setPart(one(p), 'hrms', 'adduct', '[M+H]+');
    const args = { compound: PHENYLETHANOL, field: 'hrms', value: { adduct: '[M+Na]+' } };
    expect(() => planField(ctx(p), args)).toThrow(/\[M\+H\]\+/);
    await save(planField(ctx(p), { ...args, replace: true }));
    expect(valuesOf(one(p)).hrms).toMatchObject({ adduct: '[M+Na]+', adduct_typed: true });
    // (one an earlier version stored is still filled)
    const old = await blank();
    await save(planField(ctx(old), args));
    expect(valuesOf(one(old)).hrms).toMatchObject({ adduct: '[M+Na]+' });
  });

  it('comes back marked from the folder, a copy and a .chemsi file', async () => {
    const { p, f } = await openProject();
    await p.setPart(one(p), 'hrms', 'adduct', '[M+H]+');
    expect(valuesOf(one(await SiProject.open(f))).hrms).toMatchObject({ adduct_typed: true });
    expect(valuesOf(one(await SiProject.open(unpackToMemory(packMemory(f), 'Example.chemsi')))).hrms).toMatchObject({ adduct_typed: true });
    const [copy] = await duplicateCompound(p, one(p), ['hrms']);
    expect(valuesOf(copy).hrms).toMatchObject({ adduct_typed: true });
  });
});

describe('an M formula typed “Fe2+”', () => {
  const HINT = 'Read as 2 Fe with a charge of 1+. For one Fe with a charge of 2+, type “Fe 2+”.';
  it('stays a count, with how to write the charge', () => {
    expect(chargeCountHint('Fe2+', null)).toBe(HINT);
    // (an alkali metal has no charge but 1+)
    for (const m of ['Li2+', 'Na2+', 'K2+', 'Cs3+']) expect(chargeCountHint(m, null), m).toBe('');
    expect(chargeCountHint('C36H24FeN6', null)).toBe('');
    // (written as a charge already, or an ordinary organic ion)
    for (const f of ['Fe 2+', 'Fe+2', 'Fe+', 'C10H8N2+', 'I3-', '', 'not a formula']) expect(chargeCountHint(f, null), f).toBe('');
  });

  it('on the page, under the box', async () => {
    const { p } = await openProject();
    await p.setPart(one(p), 'hrms', 'formula', 'Fe2+');
    const mode = makeMode();
    show(mode, tabOf(p));
    (mode as unknown as { go(at: Json): void }).go({ kind: 'compound', id: PHENYLETHANOL });
    await tick(30);
    expect(document.querySelector('.si-calc')!.textContent).toContain(HINT);
  });
});

describe('a shift typed with too many digits', () => {
  it('is said in a warning, for a report with or without its heading', async () => {
    const { p } = await openProject();
    const c = one(p);
    for (const head of ['13C NMR ', '']) {
      await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '13C', label: '', text: `${head}(101 MHz, CDCl3) δ 128.400000000, 14.1.` }]);
      expect(allWarnings(p, c, p.idReport(), null).filter((x) => x.check === 'nmr_digits').map((x) => x.message)).toEqual(['¹³C NMR: 128.400000000 was read as 128.4: typed with more digits than a shift has.']);
    }
  });
});

describe('an NMR report’s heading', () => {
  const messages = async (text: string): Promise<string[]> => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: '', text }]);
    return allWarnings(p, c, p.idReport(), null).filter((x) => x.check === 'nmr_heading').map((x) => x.message);
  };
  it('typed “1h nmr” or “H NMR” is warned about', async () => {
    expect(await messages('1h nmr (400 MHz, CDCl3) δ 7.26 (m, 1H).')).toEqual(['The report starts with “1h nmr”, which isn\'t read as a heading, so it prints under a second one. Write it as “1H NMR”, or leave the heading out.']);
    expect(await messages('H NMR (400 MHz, CDCl3) δ 7.26 (m, 1H).')).toHaveLength(1);
    for (const ok of ['1H NMR (400 MHz, CDCl3) δ 7.26 (m, 1H).', '(400 MHz, CDCl3) δ 7.26 (m, 1H).', 'δ 7.26 (m, 1H).', '']) expect(await messages(ok), ok).toEqual([]);
  });

  it('and prints as it did: only the warning is new', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: '', text: '1h nmr (400 MHz, CDCl3) δ 7.26 (m, 1H).' }]);
    expect(runsOf(p, c).map((r) => r.text).join('')).toMatch(/1H NMR.*1h nmr \(400 MHz/);
  });
});

describe('an NMR report added over the Live Link', () => {
  const reports = (c: SiCompound): Json[] => valuesOf(c).nmr as Json[];
  const T = (x: string): string => `1H NMR (400 MHz, CDCl3) δ ${x} (m, 1H).`;
  it('takes a label, so two of one nucleus are told apart', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', []);
    await save(planNmr(ctx(p), { compound: c.id, reports: [{ text: T('7.26'), label: 'major rotamer' }, { text: T('7.10'), label: 'minor rotamer' }] }));
    expect(reports(c).map((r) => [r.nucleus, r.label])).toEqual([['1H', 'major rotamer'], ['1H', 'minor rotamer']]);
    // (and names the one to replace)
    await save(planNmr(ctx(p), { compound: c.id, text: T('7.11'), label: 'minor rotamer', replace: true }));
    expect(reports(c).map((r) => r.text)).toEqual([T('7.26'), T('7.11')]);
  });
  it('replaces the report its label names though another has the text, and refuses a label of two lines in every form', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: 'major', text: T('7.26') }, { id: 'r-2', nucleus: '1H', label: 'minor', text: T('7.10') }]);
    await save(planNmr(ctx(p), { compound: c.id, text: T('7.10'), label: 'major', replace: true }));
    expect(reports(c).map((r) => [r.label, r.text])).toEqual([['major', T('7.10')], ['minor', T('7.10')]]);
    for (const r of [{ nucleus: '1H', text: T('7.10'), label: 'major\nrotamer' }, { nucleus: '1H', text: '', label: 'major\nrotamer' }]) {
      expect(() => planField(ctx(p), { compound: c.id, field: 'nmr', value: [r], replace: true }), r.text).toThrow(/one line/);
    }
  });
  it('fills the empty report that has the label, and needs none', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', [{ id: 'r-1', nucleus: '1H', label: 'major', text: '' }, { id: 'r-2', nucleus: '1H', label: 'minor', text: '' }]);
    await save(planNmr(ctx(p), { compound: c.id, text: T('7.10'), label: 'minor' }));
    expect(reports(c).map((r) => r.text)).toEqual(['', T('7.10')]);
    await p.setValue(c, 'nmr', []);
    await save(planNmr(ctx(p), { compound: c.id, text: T('7.10') }));
    expect(reports(c)).toMatchObject([{ label: '', text: T('7.10') }]);
  });
  it('replaces the report that has the label, and never takes over an empty one with another label unasked', async () => {
    const { p } = await openProject();
    const c = one(p);
    const E = (id: string, label: string, text = ''): Json => ({ id, nucleus: '1H', label, text });
    const after = async (was: Json[], replace: boolean): Promise<unknown[]> => {
      await p.setValue(c, 'nmr', was);
      await save(planNmr(ctx(p), { compound: c.id, text: T('7.10'), label: 'major', ...(replace ? { replace } : {}) }));
      return reports(c).map((r) => [r.label, r.text]);
    };
    await expect(after([E('r-1', 'minor')], false)).rejects.toThrow(/minor/);
    expect(await after([E('r-1', 'minor'), E('r-2', 'major', T('7.26'))], true)).toEqual([['minor', ''], ['major', T('7.10')]]);
    expect(await after([E('r-1', ''), E('r-2', 'major', T('7.26'))], true)).toEqual([['', ''], ['major', T('7.10')]]);
    expect(await after([E('r-1', 'minor'), E('r-2', '')], false)).toEqual([['minor', ''], ['major', T('7.10')]]);
  });
  it('has a label of a few words on one line', async () => {
    const { p } = await openProject();
    const c = one(p);
    await p.setValue(c, 'nmr', []);
    for (const label of ['a\nb', 'x'.repeat(121), '[MISSING]']) expect(() => planNmr(ctx(p), { compound: c.id, text: T('7.10'), label })).toThrow(/label/);
    await save(planNmr(ctx(p), { compound: c.id, text: T('7.10'), label: null }));
    expect(reports(c)).toMatchObject([{ label: '', text: T('7.10') }]);
  });
});

describe('the NMR panel’s small spectrum', () => {
  class RO { observe() {} disconnect() {} }
  beforeEach(() => {
    localStorage.clear(); document.body.innerHTML = ''; spectra.mhz.length = 0;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
    (HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView ??= () => {};
    // a table with no entries, in the shipped layout (header, then the sections' arrays)
    const head = new TextEncoder().encode(JSON.stringify({ version: 1, scale: { '13C': 50, '1H': 1000 }, params: { '13C': { maxr: 5, depth: 0 }, '1H': { maxr: 4, depth: 0 } }, sections: [] }));
    const table = new Uint8Array(Math.ceil((12 + head.length) / 8) * 8);
    table.set(new TextEncoder().encode('NMRH'));
    new DataView(table.buffer).setUint32(4, 1, true);
    new DataView(table.buffer).setUint32(8, head.length, true);
    table.set(head, 12);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => table.buffer })));
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const atom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
  // ethanol: C0 (CH3), C1 (CH2), O2 (OH)
  const ethanol: NamerGraph = { atoms: [atom('C', 3), atom('C', 2), atom('O', 1)], bonds: [{ u: 0, v: 1, o: 1, ez: null, ring: false }, { u: 1, v: 2, o: 1, ez: null, ring: false }] };
  const molblock = ['', '', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', ...['C', 'C', 'O'].map((e, k) => `    ${k}.0000    0.0000    0.0000 ${e}   0  0`), '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
  const drawAt = async (mhz: number | null): Promise<(number | undefined)[]> => {
    localStorage.setItem('ci-nmr-auto', '1');
    localStorage.setItem('ci-nmr-open', '1');
    if (mhz) localStorage.setItem('ci-nmr-mhz', String(mhz));
    const host: NmrHost = { url: 'nmr.bin', graph: vi.fn(async () => ({ graph: ethanol })), redraw: vi.fn(), copy: vi.fn(async () => {}), flash: vi.fn() };
    const root = document.createElement('div');
    root.id = 'analysis-section';
    root.innerHTML = '<div class="frag"><div class="an-buttons"></div></div>';
    document.body.append(root);
    new NmrPanel(host).attach(root, [{ molblock, map: [0, 1, 2] }]);
    for (let k = 0; k < 8; k++) await tick(0);
    expect(root.querySelector('.nmr-strip svg')).not.toBeNull();
    return [...new Set(spectra.mhz)];
  };
  it('is drawn at the frequency chosen in the spectrum window', async () => {
    expect(await drawAt(600)).toEqual([600]);
  });
  it('and at 400 MHz with none chosen', async () => {
    expect(await drawAt(null)).toEqual([400]);
  });
});
