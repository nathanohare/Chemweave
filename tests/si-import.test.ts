// @vitest-environment jsdom
// Import SI's reading and recognising, against SI Assistant's own results on the same made-up
// inputs (tests/fixtures/si-import/expected.json, recorded while SI Assistant's import tests ran).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';
import * as T from '../src/si/si-import-text';
import * as F from '../src/si/si-import-refs';
import type { Run } from '../src/si/markup';

const DIR = join(__dirname, 'fixtures', 'si-import');
const expected = JSON.parse(readFileSync(join(DIR, 'expected.json'), 'utf8'));
type Case = { fn: string; args: any[]; out: any };
/**
 * SI Assistant's messages in Chemweave's UI wording (S26, S29, S70; retrospective audit G5-21):
 * the recorded results keep SI Assistant's own words, and Chemweave's port writes "Chemweave",
 * American spelling and "check", so the expected messages are reworded the same way here.
 */
const REWORD: [RegExp, string][] = [
  [/The program makes its own/g, 'Chemweave makes its own'], [/The program prints the spectra/g, 'Chemweave prints the spectra'],
  [/recognised/g, 'recognized'], [/labelled/g, 'labeled'], [/\(tick it to import/g, '(check it to import'], [/untick the ones/g, 'uncheck the ones'],
  [/Goes to the front matter's General Information page\./g, 'Added to the General Information text block on the project page.'],
];
const reword = (v: any): any => (typeof v === 'string' ? REWORD.reduce((t, [re, to]) => t.replace(re, to), v)
  : Array.isArray(v) ? v.map(reword) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reword(x)])) : v);
const cases: Case[] = expected.cases.map((c: Case) => ({ ...c, out: reword(c.out) }));
const file = (name: string): Uint8Array => new Uint8Array(readFileSync(join(DIR, 'files', name)));

type RunJ = [string, boolean, boolean, string, boolean];
const toRuns = (rs: RunJ[]): Run[] => rs.map(([t, b, i, v, u]) => Rd.R(t, b, i, v as Run['valign'], u));
const runsJ = (rs: Run[]): RunJ[] => rs.map((r) => [r.text, !!r.bold, !!r.italic, r.valign ?? 'normal', !!r.underline]);
const toObject = (o: any): Rd.DocObject => ({ ...o, picture: o.picture === null ? null : new Uint8Array(o.picture) });
const toPara = (d: any): Rd.Para => Rd.newPara(toRuns(d.runs), { page: d.page, heading: d.heading, size: d.size, table: d.table, top: d.top, bottom: d.bottom, cell: d.cell, left: d.left, right: d.right, columnar: d.columnar, objects: (d.objects ?? []).map(toObject) });
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const paraJ = (p: Rd.Para): any => {
  const d: any = { runs: runsJ(p.runs), page: p.page, heading: p.heading, size: r3(p.size), table: p.table, top: r3(p.top), bottom: r3(p.bottom), cell: p.cell, left: r3(p.left), right: r3(p.right), columnar: p.columnar };
  if (p.objects.length) d.objects = p.objects.map((o) => ({ kind: o.kind, prog: o.prog, name: o.name, picture: o.picture ? o.picture.length : null, picture_name: o.picture_name, group: o.group, width_in: o.width_in }));
  return d;
};
/** NMR report ids are random: compared by shape only. */
const noIds = (v: any): any => JSON.parse(JSON.stringify(v, (k, x) => (k === 'id' && typeof x === 'string' && /^r-[0-9a-f]{8}$/.test(x) ? 'r-id' : x)));
const compJ = (c: I.ImportedCompound): any => noIds({
  cid: c.cid, name: c.name, procedure: c.procedure, values: c.values, unrecognised: c.unrecognised, original: c.original, page: c.page, gp_key: c.gp_key,
  gp_values: c.gp_values, gp_sentence: c.gp_sentence, cites: c.cites, hrms_calcd: c.hrms_calcd, warnings: c.warnings, keep: c.keep, geometry: c.geometry, end: c.end,
});
const compFrom = (d: any): I.ImportedCompound => I.newCompound(d.cid, d.name, { ...JSON.parse(JSON.stringify(d)) });
const planJ = (p: I.ImportPlan): any => ({
  gps: p.gps.map((g) => ({ key: g.key, name: g.name, title: g.title, text: g.text, label: g.label, sentence: g.sentence, original: g.original, keep: g.keep, end: g.end })),
  compounds: p.compounds.map(compJ), other: p.other.map(Rd.paraMarkup), section_name: p.section_name, warnings: p.warnings,
  sequence: p.sequence.map(([k, x]) => [k, k === 'para' ? Rd.paraMarkup(x as Rd.Para) : k === 'gp' ? (x as I.ImportedGP).key : (x as I.ImportedCompound).cid]),
  body_size: p.body_size,
  sections: (p.sections as T.ImportedSection[]).map(sectionJ), references: (p.references as F.ImportedReference[]).map(refJ),
  cover: coverJ(p.cover), headings: p.headings.map(Rd.paraMarkup),
  levels: p.sequence.flatMap(([k, o], i) => (k === 'para' && p.levels.has(o as Rd.Para) ? [[i, p.levels.get(o as Rd.Para)]] : [])),
});
const figJ = (f: T.ImportedFigure): any => ({
  key: f.key, kind: f.kind, data: f.data ? f.data.length : null, ext: f.ext, caption: f.caption, label: f.label, table: f.table, page: f.page,
  top: r3(f.top), bottom: r3(f.bottom), is_table: f.is_table, keep: f.keep, width_cm: f.width_cm, below: f.below ? f.below.map(r3) : null,
  below_labels: f.below_labels, cut_below: f.cut_below,
});
const sectionJ = (s: T.ImportedSection): any => ({
  key: s.key, kind: s.kind, name: s.name, heading: s.heading, parent: s.parent, text: s.text, figures: Object.fromEntries([...s.figures].map(([k, f]) => [k, figJ(f)])),
  compounds: s.compounds.map((c) => c.cid), gps: s.gps.map((g) => g.key), keep: s.keep, note: s.note,
});
const noId = (r: any): any => { const { id: _i, ...rest } = r; return rest; };
const refJ = (r: F.ImportedReference): any => ({ number: r.number, text: r.text, ref: noId(r.ref), keep: r.keep });
const coverJ = (c: T.ImportedCover | null): any => (c ? { title: c.title, authors: c.authors, affiliations: c.affiliations, lines: c.lines, keep: c.keep } : null);
/** Group numbers count on across files in SI Assistant: compared relative to the file's first. */
const groupsRelative = (paras: any[]): any[] => {
  let first: number | null = null;
  return paras.map((p) => (p.objects ? { ...p, objects: p.objects.map((o: any) => { first ??= o.group; return { ...o, group: o.group - first! }; }) } : p));
};

const RUN: Record<string, (...a: any[]) => unknown> = {
  looks_like_name: I.looksLikeName, compound_heading: I.compoundHeading, gp_heading: I.gpHeading, nucleus_of: I.nucleusOf, adduct_text: I.adductText,
  parse_hrms: I.parseHrms, m_formula: I.mFormula, parse_ir: I.parseIr, parse_rf: I.parseRf, parse_yield: I.parseYield, parse_mp: I.parseMp,
  parse_rotation: I.parseRotation, parse_ea: I.parseEa, parse_dr: I.parseDr, parse_ee: I.parseEe, parse_ccdc: I.parseCcdc, _citations: I.citations,
  _item_spans: I.itemSpans, _is_data: I.isData, data_start: I.dataStart, sentences: I.sentences, tokens: I.tokens, _common_prefix: I.commonPrefix,
  is_id_label: I.isIdLabel, clean_space: Rd.cleanSpace,
  induce_template: (texts: string[]) => I.induceTemplate(texts),
  split_runs: (rs: RunJ[], k: number) => I.splitRuns(toRuns(rs), k).map(runsJ),
  merge_runs: (rs: RunJ[]) => runsJ(Rd.mergeRuns(toRuns(rs))),
  parse_data: (text: string, before: any) => { const c = compFrom(before); I.parseData(text, c); return compJ(c); },
  parse_compound: (cid: string, name: string, paras: any[]) => compJ(I.parseCompound(cid, name, paras.map(toPara))),
  analyse: (paras: any[]) => planJ(I.analyse(paras.map(toPara))),
  _split_run_in: (p: any) => { const [k, h, rs, rest] = I.splitRunIn(toPara(p)); return [k, h, runsJ(rs), rest ? paraJ(rest) : null]; },
  is_section_heading: (p: any, body: number) => I.isSectionHeading(toPara(p), body),
  _join_across_pages: (ps: any[]) => Rd.joinAcrossPages(ps.map(toPara)).map(paraJ),
  strip_number: T.stripNumber, _num_level: T.numLevel, _norm: T.norm, _caption_text: T.captionText, _is_table_label: T.isTableLabel,
  split_entries: F.splitEntries, _numbers: F.numbersOf, _tidy: F.tidy,
  parse_reference: (t: string) => noId(F.parseReference(t)),
  link_citations: (markup: string, numbers: Record<string, string[]>) => F.linkCitations(markup, new Map(Object.entries(numbers))),
  citation_map: (found: [string, string][], ids: Record<string, string>) => Object.fromEntries(F.citationMap(found.map(([number, text]) => ({ number, text, ref: null as any, keep: true, looked_up: '' })), new Map(Object.entries(ids).map(([k, v]) => [Number(k), v])))),
  heading_levels: (paras: any[], body: number) => { const ps = paras.map(toPara); const out = T.headingLevels(ps, body); return ps.flatMap((p, i) => (out.has(p) ? [[i, out.get(p)]] : [])); },
  _table: (cells: any[]) => T.tableOf(cells.map(toPara)),
  read_cover: (paras: any[], levels: number[]) => { const ps = paras.map(toPara); return coverJ(T.readCover(ps, new Map(levels.map((i) => [ps[i], 1])))); },
  read_docx: (f: string, name: string) => {
    const r = Rd.readSiDocx(name, file(f));
    return { error: r.error, paras: groupsRelative(r.paras.map(paraJ)), notes: r.notes };
  },
};
const OUT_FIX: Record<string, (o: any) => any> = {
  parse_data: noIds, parse_compound: noIds,
  // (Chemweave keeps a compound's number as printed where it stands for another one: "from hexan-1-ol (8)" is compound 8's starting material)
  analyse: (o) => ({ ...o, compounds: o.compounds.map(noIds), gps: o.gps.map((g: any) => ({ ...g, sentence: g.sentence.replace('from hexan-1-ol ({product})', 'from hexan-1-ol (8)') })) }),
  read_docx: (o) => ({ ...o, paras: groupsRelative(o.paras) }),
};

/**
 * One planned difference: SI Assistant saves an HPLC's eluent, Chemweave never does, as a part of one often passed for the whole, and lists its line.
 * Both results without it; where a compound's lines are in the result, the line must be listed.
 */
const withoutEluent = (want: any, got: any): [any, any] => {
  const ee = want?.values?.ee ?? want;
  if (typeof ee?.eluent !== 'string' || !('method' in ee || 'column' in ee)) return [want, got];
  const { eluent, ...rest } = ee;
  if (ee === want) return [rest, got];
  const said = (u: string): boolean => u.includes(eluent);
  expect(got.unrecognised.some(said), eluent).toBe(true);
  return [{ ...want, values: { ...want.values, ee: rest } }, { ...got, unrecognised: got.unrecognised.filter((u: string) => !said(u)) }];
};

describe('Import SI: reading and recognising (parity with SI Assistant)', () => {
  for (const c of cases) {
    it(`${c.fn}(${JSON.stringify(c.args).slice(0, 90)})`, () => {
      const run = RUN[c.fn];
      expect(run, c.fn).toBeTypeOf('function');
      const want = (OUT_FIX[c.fn] ?? ((x: any) => x))(c.out);
      const [out, got] = withoutEluent(want, JSON.parse(JSON.stringify(run(...JSON.parse(JSON.stringify(c.args))))));
      expect(got).toEqual(out);
    });
  }
});

describe('Import SI: M from a dimer adduct (G4-09)', () => {
  // eugenol, C10H12O2: monoisotopic mass 164.08373 (PubChem CID 3314). [2M+Na]⁺ = 2 × 164.083730
  // + Na 22.989769 − e⁻ 0.000549 = 351.15668 and [2M+H]⁺ = 2 × 164.083730 + H 1.007825 − e⁻
  // 0.000549 = 329.17474 (Na and H masses: NIST atomic masses; e⁻: CODATA 2018)
  it('halves what is left of [2M+Na]⁺ and [2M+H]⁺ after the adduct, with or without a calculated value', () => {
    expect(I.mFormula('C20H24NaO4', '[2M+Na]+', '351.1567')).toBe('C10H12O2');
    expect(I.mFormula('C20H24NaO4', '[2M+Na]+', '')).toBe('C10H12O2');
    expect(I.mFormula('C20H25O4', '[2M+H]+', '329.1747')).toBe('C10H12O2');
    // a formula that can't be two M (odd counts left): not taken as the ion's
    expect(I.mFormula('C21H24NaO4', '[2M+Na]+', '')).toBe('C21H24NaO4');
    // a single M is unchanged
    expect(I.mFormula('C10H13O2', '[M+H]+', '165.0910')).toBe('C10H12O2');
  });
});

describe('Import SI: the hydride-loss adduct [M−H]⁺ (issue #891)', () => {
  // tropylium, C7H7⁺ = 7 C + 7 H − e⁻ = 84 + 7 × 1.00782503223 − 0.000548579909065 = 91.05423 (C 12
  // by definition; H: Atomic Mass Evaluation 2016/2020, as in NIST's Atomic Weights and Isotopic
  // Compositions; e⁻: CODATA 2018), the [M−H]⁺ of
  // cycloheptatriene, C7H8
  it('is recognised in a report, however it is written, and stays apart from [M−H]⁻', () => {
    for (const written of ['[M-H]+', '[M−H]+', '[M - H]+', '[M–H]+', '[M−H]⁺', '(M−H)+']) {
      const [value, calcd, formula] = I.parseHrms(`HRMS (ESI) m/z: ${written} calcd for C7H7 91.0542; found 91.0540`);
      expect(value.adduct, written).toBe('[M−H]+');
      expect(value.found, written).toBe('91.0540');
      expect([calcd, formula], written).toEqual(['91.0542', 'C7H7']);
    }
    for (const written of ['[M-H]-', '[M−H]−', '[M−H]⁻', '(M−H)−', 'M−H⁻', 'M−H', 'M-H']) {
      expect(I.parseHrms(`HRMS (ESI) m/z: ${written} calcd for C7H7 91.0553; found 91.0551`)[0].adduct, written).toBe('[M−H]−');
    }
  });
  it('reads the charge of an adduct as written, or from its ions when none is written', () => {
    // (the sign is checked on the text itself: the formula and a 0.003 window can't tell ions 2 e⁻ apart)
    const cases: [string, string][] = [
      ['M-H', '[M−H]−'], ['M−H', '[M−H]−'], ['M−H⁻', '[M−H]−'], ['[M−H]⁻', '[M−H]−'], ['(M−H)−', '[M−H]−'],
      ['[M−H]⁺', '[M−H]+'], ['[M-H]+', '[M−H]+'], ['(M+H)+', '[M+H]+'], ['(M+H)⁺', '[M+H]+'],
      ['M+H', '[M+H]+'], ['M+Na', '[M+Na]+'], ['M + K', '[M+K]+'], ['M+NH4', '[M+NH4]+'], ['M+Li', '[M+Li]+'],
      ['M+Cl', '[M+Cl]−'], ['M+HCOO', '[M+HCOO]−'], ['[M+Cl]⁻', '[M+Cl]−'], ['[M+2H]²⁺', '[M+2H]2+'], ['M+', '[M]+'],
    ];
    for (const [written, want] of cases) {
      expect(I.adductText(written), written).toBe(want);
      // (found in a sentence by the pattern the report reader uses, too)
      const found = I.parseHrms(`HRMS (ESI) m/z: ${written} calcd for C7H7 91.0542; found 91.0540`)[0].adduct;
      expect(found, `in a report: ${written}`).toBe(want);
    }
  });
  it('keeps a plain + or - written after a bare adduct: M-H+ is [M−H]+, not [M−H]−', () => {
    for (const [written, want] of [['M-H+', '[M−H]+'], ['M−H+', '[M−H]+'], ['M+Na+', '[M+Na]+'], ['M+H-', '[M+H]−'], ['M-H-', '[M−H]−']]) {
      const found = I.parseHrms(`HRMS (ESI) m/z: ${written}, calcd for C7H7 91.0542; found 91.0540`)[0].adduct;
      expect(found, `in a report: ${written}`).toBe(want);
    }
    // (a + or - that starts the next group is not the charge: M+H-H2O is the loss of water)
    expect(I.parseHrms('HRMS (ESI) m/z: M+H-H2O calcd for C7H7 91.0542; found 91.0540')[0].adduct).toBe('[M+H−H2O]+');
    // (a dash that goes on with the sentence is no charge: the charge comes from the ions)
    for (const t of ['HRMS (ESI) m/z: M+H- was not seen; M+Na calcd for C7H7 91.0542; found 91.0540', 'HRMS (ESI) m/z: M+H– calcd for C7H7 91.0542; found 91.0540', 'HRMS (ESI) m/z: M+H - calcd for C7H7 91.0542; found 91.0540']) {
      expect(I.parseHrms(t)[0].adduct, t).toBe('[M+H]+');
    }
  });
  it('reads an ion formula with sodium and no adduct as [M+Na]+, not [M+H]+ of a formula with sodium', () => {
    // Methyl benzoate, C8H8O2 (PubChem CID 7150; monoisotopic mass 136.052430). Its [M+Na]+,
    // C8H8NaO2+: 136.052430 + 22.989769 (Na, NIST Atomic Weights and Isotopic Compositions)
    // − 0.000549 (e⁻, CODATA 2018) = 159.04165.
    const c = I.parseCompound('1', 'methyl benzoate', []);
    I.parseData('HRMS (ESI) m/z: calcd for C8H8NaO2+ 159.0417; found 159.0415.', c);
    expect([c.values.hrms?.adduct, c.values.hrms?.formula]).toEqual(['[M+Na]+', 'C8H8O2']);
    expect(c.warnings.join(' ')).toMatch(/fits both \[M\+Na\]\+ of C8H8O2 and \[M\+H\]\+ of C8H7NaO2/);
  });
  it('reads an ion formula with lithium and no adduct as [M+Li]+', () => {
    // Methyl benzoate, C8H8O2 (PubChem CID 7150; monoisotopic mass 136.052430). Its [M+Li]+,
    // C8H8LiO2+: 136.052430 + 7.016003 (7Li, NIST Atomic Weights and Isotopic Compositions)
    // − 0.000549 (e⁻, CODATA 2018) = 143.06788.
    const c = I.parseCompound('1', 'methyl benzoate', []);
    I.parseData('HRMS (ESI) m/z: calcd for C8H8LiO2+ 143.0679; found 143.0677.', c);
    expect([c.values.hrms?.adduct, c.values.hrms?.formula]).toEqual(['[M+Li]+', 'C8H8O2']);
  });
  it('takes the adduct off the ion formula to give M, with or without a calculated value', () => {
    expect(I.mFormula('C7H7', '[M−H]+', '91.0542')).toBe('C7H8');
    expect(I.mFormula('C7H7', '[M−H]+', '')).toBe('C7H8');
    expect(I.mFormula('C19H15', '[M-H]+', '243.1168')).toBe('C19H16');
    expect(I.mFormula('C7H7', '[M−H]−', '91.0553')).toBe('C7H8');
    // (the formula is the same either way: the sign of the adduct is checked above)
  });
});

describe('Import SI from Word: underline, character styles, raised text, styles based on others (G2-20)', () => {
  it('reads them into the runs', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const styles = `<?xml version="1.0"?><w:styles ${W}>` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Base"><w:name w:val="Base"/><w:rPr><w:i/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Derived"><w:name w:val="Derived"/><w:basedOn w:val="Base"/></w:style>' +
      '<w:style w:type="character" w:styleId="Emphasis"><w:name w:val="Emphasis"/><w:rPr><w:b/></w:rPr></w:style></w:styles>';
    const body = '<w:p><w:r><w:t xml:space="preserve">plain </w:t></w:r><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>under</w:t></w:r>' +
      '<w:r><w:rPr><w:rStyle w:val="Emphasis"/></w:rPr><w:t xml:space="preserve"> strong</w:t></w:r><w:r><w:rPr><w:position w:val="6"/></w:rPr><w:t>up</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Derived"/></w:pPr><w:r><w:t>slanted</w:t></w:r></w:p>';
    const u8 = (s: string) => new Uint8Array(strToU8(s));
    const bytes = zipSync({ 'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`), 'word/styles.xml': u8(styles) });
    const r = Rd.readSiDocx('made.docx', bytes);
    expect(r.error).toBeFalsy();
    const runs = r.paras.map((p) => runsJ(p.runs));
    expect(runs[0]).toEqual([['plain ', false, false, 'normal', false], ['under', false, false, 'normal', true], [' strong', true, false, 'normal', false], ['up', false, false, 'super', false]]);
    expect(runs[1]).toEqual([['slanted', false, true, 'normal', false]]);
  });

  it('leaves out a link\'s own underline and a baseline nudge (review F2-R13)', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const styles = `<?xml version="1.0"?><w:styles ${W}>` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>';
    const body = '<w:p><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t xml:space="preserve">doi.org/x </w:t></w:r><w:r><w:rPr><w:position w:val="2"/></w:rPr><w:t xml:space="preserve">nudged </w:t></w:r>' +
      '<w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:u w:val="single"/></w:rPr><w:t>own</w:t></w:r></w:p>';
    const u8 = (s: string) => new Uint8Array(strToU8(s));
    const bytes = zipSync({ 'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`), 'word/styles.xml': u8(styles) });
    const runs = runsJ(Rd.readSiDocx('made.docx', bytes).paras[0].runs);
    expect(runs).toEqual([['doi.org/x nudged ', false, false, 'normal', false], ['own', false, false, 'normal', true]]);
  });
});
