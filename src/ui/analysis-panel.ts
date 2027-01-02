// The Analysis panel's contents for one structure, and the journal-style text it can put in the
// drawing (HRMS and elemental analysis lines, as ACS journals write them).

import { METAL_COUNTED_INFO } from '../chem/held-ligand';
import type { FragmentResult } from '../worker/chem-worker';
import type { DescriptorKey, TextRun } from '../model';
import { parseAdduct, ionMz, MAX_ADDUCT_LENGTH, type Adduct } from '../chem/hrms';
import { elementalAnalysis, ionCounts, isotopePattern, peakWindow, labeledCounts, labeledElementalAnalysis, labeledHill, labeledIon, nuclideMass, jobackTb, type IsotopePeak, type JobackResult } from '../chem/analysis';
import type { PkaCompound, PkaFrom } from '../chem/pka-answer';
import { upgradeInfoIcons } from './info-tip';
import type { ExplainedOut, ExplainedSite, ListedSite } from '../chem/pka-sites';
import type { Explanation, Factor, FactorClass } from '../chem/pka-why';
import type { SiteForm } from '../chem/conjugate-base';
import { chargeAtEnd, chargeText, hasWildcard, hillFormula, withoutCharge } from '../chem/formula';
import { electronPrefs, roman, sup, type MetalCount } from '../chem/electrons';
import { nameRuns } from '../chem/namer';
import type { Compound } from '../chem/pubchem';
import { ownFlash, type Change } from '../chem/source-values';
import { ESTIMATE_NOTE, readBoilingPoint } from '../chem/boiling-point';
import { readDensity, readFlashPoint, readMeltingPoint, ownBoiling, ownTemperature, readPressureAt, readRefractiveIndex, labCalc, labCalcEmptyWhy, calcName, type LabCalc } from '../chem/bench';
import { DEFAULT_ANALYSIS, ROW_NAMES, SECTION_ROWS, DESC_NAMES, DESC_LABELS, analysisPrefs, calcOf, defaultDescriptors, tempText, pressureText, type AnalysisPrefs } from '../chem/analysis-prefs';
import { after, guardedAt } from '../regex-behind';
import { isElementList } from '../chem/labels';
import type { RowExport, RowMass } from '../chem/rgroup';
import type { Doc } from '../model';
import { weighLeftUnits, withoutIons, leftUnitsProblem, unitMissText, type RepeatGroup, type UnitMiss } from '../chem/polymer';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** A formula with subscript counts and a superscript charge, as HTML. */
export function formulaHtml(f: string): string {
  // the charge: + or − at the end, with its size after a space (C4H12N2 2+)
  const c = f.endsWith('-') ? null : chargeAtEnd(f);
  return esc(c?.body ?? f).replace(/([A-Za-z])(\d+)/g, '$1<sub>$2</sub>') + (c ? `<sup>${c.size}${c.sign}</sup>` : '');
}

/** An adduct label with its charge raised: [M+H]<sup>+</sup>. */
export function adductHtml(label: string): string {
  // (every sign of a charge written with several, [M−2H]−−, and each minus as a minus sign)
  return esc(label).replace(/\](\d*[+-]+)$/, (_, c) => `]<sup>${c.replace(/-/g, '−')}</sup>`);
}

export interface IonInfo {
  adduct: Adduct;
  /** Formula of the ion, without its charge (as journals write it after "calcd for"). */
  formula: string;
  mz: number;
  pattern: IsotopePeak[] | null;
}

/**
 * Ions already worked out, by what they are worked out from (the result's SMILES, element counts, whether it is labeled,
 * exact mass and charge, and the adduct): every redraw of the panel analyzes the structure again,
 * as new result objects, so they are found by content. Frozen, as each caller shares them.
 */
const ions = new Map<string, IonInfo | null>();

/** The ion of a structure for an adduct, or null when it can't be made (e.g. losing water from CH4). */
export function ionInfo(r: FragmentResult, adductText: string): IonInfo | null {
  // a wildcard atom (*) stands for any atom: no one formula, so no ion or pattern
  if (hasWildcard(r)) return null;
  // (by the adduct as it is read, without its spaces; one too long to read, from an imported
  // drawing's tag say, is no ion and is not kept, so its text isn't held on to)
  const adductKey = adductText.replace(/\s+/g, '');
  if (adductKey.length > MAX_ADDUCT_LENGTH) return null;
  const counts = r.props ? Object.entries(r.props.counts).sort((a, b) => (a[0] < b[0] ? -1 : 1)) : null;
  const key = JSON.stringify([r.smiles, counts, r.exact, r.charge, !!r.labeled, adductKey]);
  const kept = ions.get(key);
  if (kept !== undefined) return kept;
  const ion = makeIon(r, adductText);
  if (ion) { if (ion.pattern) Object.freeze(ion.pattern); Object.freeze(ion); }
  if (ions.size >= 200) ions.clear();
  ions.set(key, ion);
  return ion;
}

function makeIon(r: FragmentResult, adductText: string): IonInfo | null {
  let adduct: Adduct;
  try {
    adduct = parseAdduct(adductText);
  } catch {
    return null;
  }
  // a structure that is already charged is its own ion
  if (r.charge !== 0) adduct = { n: 1, parts: [], z: r.charge, label: '[M]' + (Math.abs(r.charge) > 1 ? Math.abs(r.charge) : '') + (r.charge > 0 ? '+' : '-') };
  const base = r.props ? new Map(Object.entries(r.props.counts)) : null;
  if (!base) return null;
  // the pattern from the atoms as labeled ([13C], [18O]), as the m/z already is: element counts
  // alone would start the pattern at the unlabeled mass; a label that can't be placed (no SMILES,
  // for a run of atoms too long for it or a numbered repeat group) or that the table doesn't know
  // gives no pattern rather than a wrong one; and when such an ion loses atoms, which of them
  // leave can't be told, so it gets no m/z either (as the sheet's HRMS)
  // (an adduct that takes away a labeled atom, [M+H-H2[18O]]+, is checked against the labels
  // placed, so it isn't turned down for the unlabeled counts' want of [18O])
  const lab = labeledIon(base, adduct, r.smiles, r.labeled);
  if (!lab || lab.loss === null) return null;
  const ionLabeled = lab.counts;
  const counts = ionLabeled ?? ionCounts(base, adduct);
  if (!counts) return null;
  // (with its labels, ¹³C apart from C, when they can be placed; a radionuclide such as ¹⁴C has no
  // isotope pattern but has a mass, so it is still written apart in the formula, as the m/z has it)
  const named = ionLabeled ?? (() => {
    const placed = r.smiles ? labeledCounts(base, r.smiles, (l) => nuclideMass(l) !== undefined) : null;
    return placed ? ionCounts(placed, adduct) : null;
  })();
  const formula = named ? labeledHill(named) : hillFormula(Object.fromEntries(counts));
  // m/z from the same masses the rest of the panel uses, less what a loss takes from labeled atoms
  // beyond the unlabeled masses it is worked out with (C[18OH] losing water loses 18O)
  // (RDKit's exact mass of a charged structure already has its electrons added or taken away)
  const mz = r.charge !== 0 ? r.exact / Math.abs(r.charge) : ionMz(r.exact, adduct) - lab.loss / Math.abs(adduct.z);
  return { adduct, formula, mz, pattern: ionLabeled ? isotopePattern(ionLabeled, adduct.z) : null };
}

/**
 * A structure's element counts with its isotope labels placed ([13C] or [14C] apart from C), from its
 * SMILES, for the elemental analysis; null when it has labels that can't be placed (no SMILES, or a
 * mass number with no known nuclide mass).
 */
function labeledBase(r: FragmentResult): Map<string, number> | null {
  if (!r.props) return null;
  const base = new Map(Object.entries(r.props.counts));
  return r.smiles ? labeledCounts(base, r.smiles, (l) => nuclideMass(l) !== undefined) : r.labeled ? null : base;
}

/**
 * Elemental analysis numbers for a structure, Hill order, with labeled atoms at their nuclide's
 * mass (a ¹³C as 13.00335 u, not carbon's 12.011; D as 2.01410 u, counted as H) and the formula
 * they are for (C¹³CH₄O₂). When its labels can't be placed (no SMILES, or a mass number with no
 * known nuclide) the labeled atoms are weighed as their element, as the formula is written.
 */
function analysisOf(r: FragmentResult): { ea: { el: string; pct: number }[]; formula: string } | null {
  if (!r.props || hasWildcard(r)) return null;
  const placed = labeledBase(r);
  const ea = placed ? labeledElementalAnalysis(placed, r.props.weights) : null;
  if (ea) return { ea, formula: labeledHill(placed!) };
  const plain = elementalAnalysis(new Map(Object.entries(r.props.counts)), r.props.weights);
  return plain ? { ea: plain, formula: withoutCharge(r.formula, r.charge) } : null;
}

/** Elemental analysis numbers for a structure, Hill order (analysisOf). */
export function analysisPercents(r: FragmentResult): { el: string; pct: number }[] | null {
  return analysisOf(r)?.ea ?? null;
}

/** Elements an elemental analysis reports: every element of the compound but oxygen (left out, as
 *  in the ACS-style line that tests/analysis.test.ts pins: caffeine's gives C, H and N), so S, P, Si,
 *  B, a halogen or a metal too; a labeled nuclide under its element ([13C] as C; D and T as H, as a
 *  combustion analysis finds them), in the order given. Oxygen alone is kept when nothing else is. */
function reported(ea: { el: string; pct: number }[]): { el: string; pct: number }[] {
  const by = new Map<string, number>();
  for (const x of ea) {
    const el = x.el === 'D' || x.el === 'T' ? 'H' : /^\[\d+([A-Z][a-z]?)\]$/.exec(x.el)?.[1] ?? x.el;
    by.set(el, (by.get(el) ?? 0) + x.pct);
  }
  const all = [...by].map(([el, pct]) => ({ el, pct }));
  const out = all.filter((x) => x.el !== 'O');
  return out.length ? out : all;
}

/** A small bar picture of an isotope pattern. */
function patternSvg(p: IsotopePeak[]): string {
  const W = 220, H = 56, pad = 4;
  const lo = p[0].mz, hi = p[p.length - 1].mz;
  const span = Math.max(hi - lo, 4);
  const x = (mz: number) => pad + ((mz - lo) / span) * (W - 2 * pad - 30) + 10;
  const bars = p.map((q) => `<line x1="${x(q.mz).toFixed(1)}" x2="${x(q.mz).toFixed(1)}" y1="${H - 12}" y2="${(H - 12 - (q.rel / 100) * (H - 18)).toFixed(1)}" />`).join('');
  return `<svg class="iso-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Isotope pattern">
    <line class="axis" x1="${pad}" x2="${W - pad}" y1="${H - 12}" y2="${H - 12}" />${bars}
    <text x="${x(p[0].mz)}" y="${H - 1}" text-anchor="middle">${p[0].mz.toFixed(1)}</text></svg>`;
}

function deg(k: number, prefs: AnalysisPrefs): string {
  return tempText(k - 273.15, prefs.units.temp);
}

/**
 * The panel's HTML for one structure. `i` numbers the structure's buttons
 * (data-insert="hrms:i" and so on), which the app wires up.
 */
/** A ligand's name with the digits of a written formula lowered (PPh3 as PPh₃). */
const ligandHtml = (name: string) => esc(name).replace(after(/(\d+)/g, /[A-Za-z)\]]/), '<sub>$1</sub>');

/**
 * The electron count of each metal: oxidation state, dⁿ and electrons on the first line, then
 * each ligand's class and the electrons it gives counted neutral (covalent) and ionic.
 */
export function electronsHtml(counts: MetalCount[], notes: string[] = []): string {
  // (a generic metal's label, MCl2, isn't counted: the note saying so, genericMetalNotes, after any count)
  const left = notes.filter((n) => !counts.some((c) => c.notes.includes(n))).map((n) => `<p class="muted small">${esc(n)}</p>`).join('');
  if (!counts.length) return left ? `<details class="electrons" open><summary>Electron count</summary>${left}</details>` : '';
  const neutralOn = electronPrefs.method !== 'ionic', ionicOn = electronPrefs.method !== 'neutral';
  const metal = (c: MetalCount) => {
    const plural = (n: number) => (n === 1 ? '' : ` ×${n}`);
    const kind = (r: MetalCount['ligands'][number]) => r.mm ? 'M–M' : [r.l ? 'L' + (r.l > 1 ? sub(r.l) : '') : '', r.x ? 'X' + (r.x > 1 ? sub(r.x) : '') : '', r.z ? 'Z' : ''].join('');
    const rows = c.ligands.map((r) => `<tr><td>${ligandHtml(r.name)}${plural(r.count)}</td><td>${kind(r)}</td>${neutralOn ? `<td>${r.neutral * r.count}</td>` : ''}${ionicOn ? `<td>${r.ionic * r.count}</td>` : ''}</tr>`);
    const closed = c.electrons === 18 ? ' (a closed shell)' : '';
    // (with a Z ligand, Green's valence number and dⁿ differ from the oxidation state's: both are shown, each named)
    const green = c.green
      ? `<p class="ec-green" title="Green's covalent bond classification counts each Z ligand as taking two of the metal's electrons (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127; M. L. H. Green and G. Parkin, J. Chem. Educ. 2014, 91, 807). The oxidation state above omits a Z ligand's bond (IUPAC, Pure Appl. Chem. 2016, 88, 831).">Green's CBC: valence number ${c.green.vn}, d${sup(c.green.dn)}</p>`
      : '';
    return `<p class="ec-head"><b>${esc(c.symbol)}(${roman(c.oxidation)})</b>, d${sup(c.dn)}, <b>${c.electrons} electrons</b>${closed} · ${esc(c.classification)}</p>${green}
      <table class="ec-table">
        <tr><th>Ligand</th><th>Class</th>${neutralOn ? `<th title="Neutral (covalent) counting: the metal atom's own electrons, one from each X, two from each L">Neutral</th>` : ''}${ionicOn ? `<th title="Ionic counting: the metal ion's d electrons, two from each X⁻ and each L">Ionic</th>` : ''}</tr>
        <tr><td>${esc(c.symbol)}</td><td></td>${neutralOn ? `<td>${c.group}</td>` : ''}${ionicOn ? `<td>d${sup(c.dn)}: ${c.dn}</td>` : ''}</tr>
        ${rows.join('')}
        ${c.metalCharge ? `<tr><td>Charge ${c.metalCharge > 0 ? '+' : '−'}${Math.abs(c.metalCharge)}</td><td></td>${neutralOn ? `<td>${c.metalCharge > 0 ? '−' : '+'}${Math.abs(c.metalCharge)}</td>` : ''}${ionicOn ? `<td>in d${sup(c.dn)}</td>` : ''}</tr>` : ''}
        <tr class="ec-total"><td>Total</td><td></td>${neutralOn ? `<td>${c.electrons}</td>` : ''}${ionicOn ? `<td>${c.ionicTotal}</td>` : ''}</tr>
      </table>${c.notes.map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}`;
  };
  return `<details class="electrons" open><summary title="Green's covalent bond classification: L gives two electrons, X shares one, Z takes two">Electron count</summary>${counts.map(metal).join('')}${left}</details>`;
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉';
const sub = (n: number) => String(n).replace(/\d/g, (d) => SUBS[Number(d)]);

const PKA_TIPS: Record<PkaFrom['how'], string> = {
  estimated: "Estimated in water by Perrin, Dempsey and Serjeant's rules (Hammett and Taft constants). Typical error 0.5–1 unit.",
  predicted: "Predicted by Chemweave's own model, trained on values measured in water.",
  measured: 'Measured.',
};

/** Solubility in words a chemist reads at a glance: mg/mL, or µg/mL when small. */
export function solubility(logS: number, mw: number): string {
  const mgPerMl = 10 ** logS * mw;
  // past 1000 mg/mL (more solute than the water it is in) the estimate says only "very soluble":
  // ESOL can give 10 000 mg/mL and more for sugars, which no solution holds
  if (mgPerMl > 1000) return '> 1000 mg/mL';
  // two figures, written out in full (toPrecision gives "1.0e+2" for 99.7 and "1.5e+2" for 150)
  const two = (x: number) => { const t = x.toPrecision(2); return t.includes('e') ? String(Number(t)) : t; };
  // (the unit is chosen after rounding: 0.9996 mg/mL is "1.0 mg/mL", not "1000 µg/mL")
  const rounded = Number(mgPerMl.toPrecision(2));
  return rounded >= 1 ? `${rounded >= 100 ? Math.round(mgPerMl) : two(mgPerMl)} mg/mL` : `${two(mgPerMl * 1000)} µg/mL`;
}

/** The most acidic proton and the most basic atom. */
function pkaRows(sites: ExplainedSite[]): string {
  const row = (kind: 'acid' | 'base') => {
    const s = sites.find((x) => x.kind === kind);
    return `<tr><th title="${esc(pkaRowTip(kind, s))}">p<i>K</i><sub>${kind === 'acid' ? 'a' : 'aH'}</sub>${s?.from.how === 'measured' ? '' : ' (est.)'}</th><td>${s ? pkaWithGroup(s) : '<span class="muted">—</span>'}</td></tr>`;
  };
  return row('acid') + row('base');
}
const pkaRowTip = (kind: 'acid' | 'base', s: ExplainedSite | undefined): string => `${kind === 'acid' ? 'Most acidic proton' : 'pKa of the conjugate acid of the most basic atom'}.${s ? ` ${pkaTip(s)}` : ''}`;
const pkaWithGroup = (s: ExplainedSite): string => `${pkaShown(s)} <span class="muted">(${esc(s.group)}${s.solvent === 'DMSO' ? ', in DMSO' : ''})</span>`;

/** "C–H" kept on one line. */
const bondsWhole = (html: string) => html.replace(/\b[CN]–H\b/g, '<span class="pka-bond">$&</span>');

const minus = (x: string) => x.replace('-', '−');
/** A value to one decimal, and above 25, where none is known that well, to a whole number. */
const fmtPka = (x: number, of = x) => minus(x.toFixed(of > 25 ? 0 : 1).replace(/^-(0(\.0)?)$/, '$1'));
/** A measured value as its source gives it, to two decimals at most; an approximate one as roughly as a predicted one. */
const fmtMeasured = (x: number, approx?: boolean) => (approx ? `~${fmtPka(x).replace(/\.0$/, '')}` : minus(String(Math.round(x * 100) / 100)));

const CLASS_NAMES: Record<FactorClass, string> = {
  atom: 'Atom Bearing the Charge', resonance: 'Resonance', induction: 'Induction', orbital: 'Orbital', aromaticity: 'Aromaticity',
  charge: 'Nearby Charge', 'hydrogen bond': 'Hydrogen Bond', solvation: 'Solvation',
};
const whyTip = (kind: 'acid' | 'base') => `The usual textbook effects (atom, resonance, induction, orbital and a few others), found from the structure, the largest first. Point at a site to see ${kind === 'acid' ? 'it without its H⁺' : 'the lone pair that takes the H⁺'} on the drawing, and at a reason to see what it is about: resonance structures one after another (click to step, or use the arrow keys), or arrows along the bond dipoles.`;

/** The reasons for one comparison. `of` names it for the marks on the drawing (pkaMarks). */
function reasonsHtml(e: Explanation, of: 'next' | 'known'): string {
  // (a tab stop each, so the keyboard can mark a reason's atoms too)
  const list = (l: Factor[], part: string) => `<ul>${l.map((f, i) => `<li tabindex="0" data-pka-reason="${of}:${part}:${i}"${part === 'against' && e.verdict !== 'close' ? ' class="against"' : ''}><b>${CLASS_NAMES[f.cls]} <span role="img" aria-label="${f.effect} the pKa">${f.effect === 'lowers' ? '↓' : '↑'}</span></b> ${bondsWhole(esc(f.text).replace(/\b(?:ortho|meta|para)\b/g, '<i>$&</i>'))}</li>`).join('')}</ul>`;
  return `<p class="pka-sum">${bondsWhole(esc(e.summary).replace(/pKa(H?)/g, 'p<i>K</i><sub>a$1</sub>'))}</p>${e.reasons.length ? list(e.reasons, 'reasons') : ''}${e.against.length ? `${e.reasons.length && e.verdict !== 'close' ? '<p class="muted">Opposing effects:</p>' : ''}${list(e.against, 'against')}` : ''}`;
}

/** A site's value as it is listed: one number. */
const pkaShown = (s: ExplainedSite): string => (s.from.how === 'measured' ? fmtMeasured(s.value, s.from.approx) : fmtPka(s.value));

/** A source's note, each part on its own line; how it prints the formula is of no use here. */
const sourceNote = (note = ''): string => note.split('; ').filter((x) => x && !/^Printed/.test(x)).map((x) => `\n${x}`).join('');

/** How a measured value's site was settled, where the source gives it for the compound. */
const SITE_BASIS: Record<NonNullable<Extract<PkaFrom, { how: 'measured' }>['basis']>, string> = {
  paper: 'A source assigns it to this site.',
  gap: 'The compound’s groups are of clearly different kinds, which tells which one the value belongs to.',
  symmetry: 'The compound’s sites are equivalent.',
  single: 'The compound has only this site.',
};

/** What the "i" beside a value says: where it comes from, and how far off it may be. */
export function pkaTip(s: ExplainedSite): string {
  const range = s.range && s.range[1] - s.range[0] >= 0.1 ? `${fmtPka(s.range[0], s.value)} to ${fmtPka(s.range[1], s.value)}` : '';
  const f = s.from;
  const first = f.how === 'measured' ? `Measured in ${s.solvent}: ${f.approx ? 'about ' : ''}${fmtMeasured(s.value, f.approx).replace('~', '')} (${f.name}).\n${f.paper}${f.basis && !f.coupled?.length ? `\n${SITE_BASIS[f.basis]}` : ''}${f.later?.length ? `\n${s.kind === 'acid' || s.cation ? 'This is for losing the first H⁺. Once it is gone, the next has' : 'This is for the first H⁺ it takes. Once it has that one, the next has'} ${f.later.map((v) => fmtMeasured(v, f.approx)).join(', then ')}.` : ''}${sourceNote(f.note)}${range ? `\nOther measurements: ${range}` : ''}`
    : `${PKA_TIPS[f.how]}${range ? `\nLikely range: ${range}${f.how === 'predicted' ? ' (about 4 in 5 values fall inside)' : ''}.` : ''}`;
  const dmso = s.dmso ? `\nMeasured in DMSO, not comparable with water: ${s.dmso.approx ? 'about ' : ''}${fmtMeasured(s.dmso.value, s.dmso.approx).replace('~', '')}.\n${s.dmso.paper}` : '';
  const k = f.how !== 'measured' && s.known && s.known.pka !== null ? `\nFor comparison, ${s.known.name} is ${s.known.approx ? `about ${Math.round(s.known.pka)}, extrapolated` : `${fmtMeasured(s.known.pka)}, measured`} in ${s.solvent}.\n${s.known.paper}` : '';
  return `${first}${k}${dmso}${s.caveat ? `\n${s.caveat}` : ''}${s.solvent === 'DMSO' ? '\nDon’t rank it against values in water. The same acid usually has a higher pKa in DMSO.' : ''}`;
}

const pkaInfo = (tip: string) => `<span class="info-icon info-lines" title="${esc(tip)}" aria-label="Where this comes from">i</span>`;
const positions = (x: { alike: readonly number[] }) => (x.alike.length > 1 ? ` <span class="muted">(${x.alike.length} positions)</span>` : '');

/** The sites in order, each opening to why it comes where it does, and after them those with no value (`out`), numbered on from the sites in data-pka-site. */
function pkaSitesHtml(sites: ExplainedSite[], i: number, out: readonly ExplainedOut[] = []): string {
  const all = pkaListed(sites, out);
  const part = (kind: 'acid' | 'base') => {
    const l = all.filter((s) => s.kind === kind);
    if (!l.length) return '';
    const rows = l.map((s, n) => {
      const at = `${i}:${all.indexOf(s)}`, valued = 'value' in s;
      const from = valued && s.from.how === 'measured' ? s.from : undefined, later = from?.later?.length ? `, then ${from.later.map((v) => fmtMeasured(v, from.approx)).join(', ')}` : '';
      const tag = valued ? [s.solvent === 'DMSO' ? 'in DMSO' : '', s.from.how === 'measured' ? 'measured' : ''].filter(Boolean).join(', ') : '';
      const value = valued ? `<span class="pka-v">${pkaShown(s)}${later}${tag ? ` <small>${tag}</small>` : ''}</span>${pkaInfo(pkaTip(s))}` : `<span class="muted">not estimated</span>${pkaInfo(s.why)}`;
      const head = `${l.length > 1 || !valued ? `<span class="pka-n${valued ? '' : ' pka-out'}">${valued ? n + 1 : '?'}</span>` : ''}<span class="pka-g">${bondsWhole(esc(s.group))}${positions(s)}</span>${value}`;
      // (nothing to open, but it can still be pointed at to see its conjugate base)
      // (a value that overlaps another's is said to belong to neither site alone where it is read, not only behind the "i")
      const shared = from?.coupled?.length ? sourceNote(from.note).trim() : '', said = [s.note, shared].filter(Boolean).join(' ');
      if (!s.next && !s.known && !said) return `<div class="pka-site" tabindex="0" data-pka-site="${at}">${head}</div>`;
      const note = said ? `<p class="muted">${esc(said)}</p>` : '';
      const next = s.next ? `<h4>Compared with site ${s.nextAt ?? n + 2}</h4>${reasonsHtml(s.next, 'next')}` : '';
      const solvent = valued ? s.solvent : 'water';
      const known = s.known ? `<h4>Compared with ${esc(s.known.name)} ${s.known.pka === null ? '<span>(too weak an acid to measure in water)</span>' : `<span title="${esc(`${s.known.approx ? 'Extrapolated' : 'Measured'} in ${solvent}: ${s.known.paper}`)}">(${s.known.approx ? `~${Math.round(s.known.pka)}, extrapolated` : `${fmtMeasured(s.known.pka)}, measured`}${solvent === 'DMSO' ? ' in DMSO' : ''})</span>`}</h4>${reasonsHtml(s.known, 'known')}` : '';
      return `<details class="pka-site"${n ? '' : ' open'} data-pka-site="${at}" data-keep-open="${i}:site:${all.indexOf(s)}"><summary>${head}</summary>${note}${next}${known}</details>`;
    });
    const est = l.some((s) => !('value' in s) || s.from.how !== 'measured') ? ' (est.)' : '';
    return `<details class="pka-sites" open data-pka-kind="${i}:${kind}" data-keep-open="${i}:${kind}"><summary title="${esc(`${whyTip(kind)}${kind === 'base' ? ' pKaH is the pKa of the conjugate acid: the higher it is, the stronger the base.' : ''} Each value is for that group alone; later protons of a polyprotic compound are not calculated.`)}">${kind === 'acid' ? 'Acidic Sites, p<i>K</i><sub>a</sub>' : 'Basic Sites, p<i>K</i><sub>aH</sub>'}${est}</summary>${rows.join('')}</details>`;
  };
  return part('acid') + part('base');
}
/** What was measured for the whole compound, a line for each solvent: no source says which site a value belongs to, so the sites keep their predicted ones. Of several sources, the one with the most steps in order is listed and the others are behind the "i". */
function pkaCompoundHtml(l: readonly PkaCompound[] = []): string {
  const steps = (c: PkaCompound) => c.values.every((v, n) => !n || v > c.values[n - 1]), shown = (c: PkaCompound) => c.values.map((v) => fmtMeasured(v, c.approx)).join(', ');
  const about = (c: PkaCompound) => `${c.paper}${sourceNote(c.note)}`;
  const groups = new Map<string, PkaCompound[]>();
  for (const c of l) { const k = [c.name, c.solvent, !!c.parent].join('|'); groups.set(k, [...(groups.get(k) ?? []), c]); }
  return [...groups.values()].map((g) => {
    const [c, ...others] = [...g].sort((a, b) => Number(steps(b)) - Number(steps(a)) || b.values.length - a.values.length);
    const tip = `${c.name}, in ${c.solvent}: ${shown(c)}.\n${about(c)}${others.map((o) => `\nAnother source: ${shown(o)}.\n${about(o)}`).join('')}\n${c.parent ? 'This is the neutral compound, not the ion drawn. ' : ''}The source does not say which site ${c.values.length > 1 ? 'each value' : 'the value'} belongs to, so none is given to a site above.`;
    return `<div class="pka-whole"><span class="pka-g">Measured p<i>K</i><sub>a</sub> of ${c.parent ? `neutral ${esc(/^[A-Z][a-z]/.test(c.name) ? c.name[0].toLowerCase() + c.name.slice(1) : c.name)}` : 'the compound'}</span><span class="pka-v">${shown(c)}${c.solvent === 'DMSO' ? ' <small>in DMSO</small>' : ''}</span>${pkaInfo(tip)}</div>`;
  }).join('');
}

/** Every line of the list, as data-pka-site counts them. */
export const pkaListed = (sites: readonly ExplainedSite[], out: readonly ExplainedOut[] = []): ListedSite[] => [...sites, ...out];

const reasonOf = (s: ListedSite, reason?: string): Factor | undefined => {
  const [of, part, n] = reason?.split(':') ?? [];
  return of ? (of === 'next' ? s.next : s.known)?.[part as 'reasons' | 'against']?.[Number(n)] : undefined;
};

/** What the drawing shows in place of the structure while a site, or one of its reasons, is pointed at (RDKit's atom numbers). `ring`: the atoms the reason is about, where nothing drawn says so already. */
export function pkaPreview(s: ListedSite, reason?: string): { form: SiteForm; spread: boolean; dipoles: [number, number][]; ions: number[]; ring: number[] } {
  const f = reasonOf(s, reason), charged = f?.cls === 'charge';
  return {
    form: s.kind === 'acid' ? 'base' : f?.show === 'protonated' || charged ? 'acid' : 'free',
    spread: !!f?.show,
    dipoles: f?.dipoles ?? [],
    ions: charged ? f.atoms : f?.ions ?? [],
    ring: f && !f.show && !f.dipoles ? f.atoms : [],
  };
}

/** The words under it. */
export const pkaPreviewLabel = (form: SiteForm, at: number, of: number, anion = false): string => `${{ base: 'Conjugate Base', free: anion ? 'Base' : 'Free Base', acid: 'Conjugate Acid' }[form]}${of > 1 ? `, Structure ${at + 1} of ${of}` : ''}`;

/** The number each site of a kind has in the list, and "?" for one without a value, by RDKit's atom numbers: none for a lone site. */
export function pkaNumbers(sites: readonly ListedSite[], kind: 'acid' | 'base'): { atom: number; text: string }[] {
  const l = sites.filter((x) => x.kind === kind);
  return l.length > 1 || (l.length && !('value' in l[0])) ? l.flatMap((x, n) => x.alike.map((atom) => ({ atom, text: 'value' in x ? String(n + 1) : '?' }))) : [];
}

/**
 * What to mark on the drawing for an open site, or for one of its reasons ("known:reasons:0"): the
 * atoms (RDKit's numbers) and the numbered sites of the same kind.
 */
export function pkaMarks(sites: readonly ListedSite[], at: number, reason?: string): { atoms: number[]; numbers: { atom: number; text: string }[] } {
  const s = sites[at];
  if (!s) return { atoms: [], numbers: [] };
  const f = reasonOf(s, reason);
  return { atoms: f?.atoms.length ? f.atoms : s.alike.length > 1 ? s.alike : (s.known ?? s.next)?.shared ?? [s.atom], numbers: pkaNumbers(sites, s.kind) };
}

/**
 * The drawing's atom for each atom the pKa sites count, from the molfile that was analyzed: RDKit
 * leaves drawn hydrogens out of its count. Empty when the counts can't be matched, so nothing wrong is marked.
 */
export function pkaDrawingAtoms(atoms: readonly { sym: string; iso?: number }[], map: readonly number[], counted: number | undefined): number[] {
  if (map.length === counted) return [...map];
  const heavy = map.filter((_, k) => !(atoms[k]?.sym === 'H' && !atoms[k].iso));
  return heavy.length === counted ? heavy : [];
}

/** Which of the panel's sections are open, to open them again when the panel is written anew. */
export function openSections(panel: ParentNode): Map<string, boolean> {
  return new Map([...panel.querySelectorAll<HTMLDetailsElement>('details[data-keep-open]')].map((d) => [d.dataset.keepOpen!, d.open]));
}
export function reopenSections(panel: ParentNode, was: ReadonlyMap<string, boolean>, sameStructures: boolean): void {
  upgradeInfoIcons(panel);
  for (const d of panel.querySelectorAll<HTMLDetailsElement>('details[data-keep-open]')) {
    const open = was.get(d.dataset.keepOpen!);
    // (a site is one structure's own; Properties and the lists stay as they were for the next structure too)
    if (open !== undefined && (sameStructures || !d.dataset.pkaSite)) d.open = open;
  }

}


/** Joback's critical constants and thermochemistry, and the volatility worked out from them. */
function thermoHtml(jb: JobackResult, vp: number | null, henry: number | null, tip: string, prefs: AnalysisPrefs): string {
  const v = (x: number | null | undefined, d: number, unit: string) => (x === null || x === undefined ? '<span class="muted">—</span>' : `${x.toFixed(d).replace('-', '−')} ${unit}`);
  // (past Joback's limit the critical temperature and vapor pressure are left out, as worked out
  // from the boiling point, but the rest has its own group sums: see jobackTb)
  if (jb.tb === null) return '';
  const sci = (x: number) => x.toExponential(1).replace('e', ' × 10^').replace(/\^\+?(-?\d+)$/, (_, e: string) => `<sup>${e.replace('-', '−')}</sup>`);
  const vpTip = 'Estimated at 25 °C from the boiling point (Lyman\'s Antoine-type method; solids corrected with Walden\'s rule). Rough: often within a factor of 2–3.';
  return `<details class="thermo"><summary title="${esc(tip)}">Critical point and thermochemistry (est.)</summary><table>
    <tr><th>Critical temperature</th><td>${jb.tc === null || jb.tc === undefined ? '<span class="muted">—</span>' : deg(jb.tc, prefs)}</td></tr>
    <tr><th>Critical pressure</th><td>${v(jb.pc, 1, 'bar')}</td></tr>
    <tr><th>Critical volume</th><td>${v(jb.vc, 0, 'cm³/mol')}</td></tr>
    <tr><th title="Ideal gas at 298 K">ΔH<sub>f</sub>° (gas)</th><td>${v(jb.hf, 1, 'kJ/mol')}</td></tr>
    <tr><th title="Ideal gas at 298 K">ΔG<sub>f</sub>° (gas)</th><td>${v(jb.gf, 1, 'kJ/mol')}</td></tr>
    <tr><th title="Ideal gas at 298 K">C<sub>p</sub> (gas)</th><td>${v(jb.cp, 1, 'J/(mol·K)')}</td></tr>
    <tr><th title="At the boiling point">ΔH<sub>vap</sub></th><td>${v(jb.hvap, 1, 'kJ/mol')}</td></tr>
    <tr><th>ΔH<sub>fus</sub></th><td>${v(jb.hfus, 1, 'kJ/mol')}</td></tr>
    <tr><th title="${esc(vpTip)}">Vapor pressure</th><td>${vp === null ? '—' : pressureHtml(vp / 1000, prefs)}</td></tr>
    <tr><th title="${esc('Estimated vapor pressure over estimated solubility (ESOL), 25 °C. Rough: often within a factor of 10.')}">Henry's law constant</th><td>${henry === null ? '—' : `${sci(henry)} Pa·m³/mol`}</td></tr>
    </table></details>`;
}

/** Where the systematic name of a structure in the Analysis panel has got to. */
export type NameState =
  | { kind: 'idle' }
  | { kind: 'busy'; loading: boolean }
  | { kind: 'found'; name: string }
  | { kind: 'none'; message: string };

/** An ion's label as plain text with its charge raised in Unicode ([M+H]⁺, [M+2H]²⁺, [M−H]⁻), for the ion list. */
export function adductText(label: string): string {
  const up: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻' };
  return label.replace(/\](\d*[+-])$/, (_, c: string) => ']' + [...c].map((ch) => up[ch]).join('')).replace(guardedAt(/-/g, (at, s) => s.lastIndexOf('[', at) > s.lastIndexOf(']', at)), '−');
}

/** The ion list that stands in for the m/z row's label: "m/z" and a short drop-down of the common ions. */
export function ionSelectHtml(chosen: string, ions: readonly string[]): string {
  const list = ions.includes(chosen) ? ions : [chosen, ...ions];
  return `<span class="an-ion"><i>m</i>/<i>z</i> <select data-adduct title="The ion for m/z, the isotope pattern and the HRMS text" aria-label="Ion">${list.map((a) => `<option value="${esc(a)}"${a === chosen ? ' selected' : ''}>${esc(adductText(a))}</option>`).join('')}</select></span>`;
}

/**
 * The structure's systematic name, written after its formula (C5H5N – pyridine). The namer starts
 * by itself a few seconds after the first structure is analysed; until it has a name the place is
 * empty, or says it is naming.
 */
export function nameHtml(state: NameState): string {
  if (state.kind === 'idle') return '';
  if (state.kind === 'busy') return `<span class="an-iupac muted" title="${state.loading ? 'Loading the offline naming engine (first time this session)' : 'Generating the systematic name'}"> – naming…</span>`;
  if (state.kind === 'none') return `<span class="an-iupac muted" title="${esc(state.message)}"> – no name</span>`;
  const html = nameRuns(state.name).map((r) => (r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text))).join('');
  return `<span class="an-iupac"> – <span class="iupac" title="Systematic name (OpenClatura), checked by reading it back with OPSIN">${html}</span></span>`;
}


/** A bench value: measured (from PubChem) or estimated here; `at`, the temperature a measured vapor pressure is for (°C, null when its source doesn't say); `q`, the < > ~ its source writes before it; `from`, the measurement under vacuum (°C, and its pressure as PubChem gives it) that a boiling point at 1 atm was worked out from; `how`, what the compound does at a melting or boiling point besides or instead of melting or boiling. */
export interface BenchValue { v: number; measured: boolean; how?: Change; at?: number | null; q?: string; from?: { c: number; pressure: string } }
/** The bench values of a structure, as far as they are known: °C, g/mL, kPa and n. */
export type Bench = Partial<Record<'density' | 'bp' | 'mp' | 'vp' | 'flash' | 'ri', BenchValue>>;

/**
 * A structure's bench values: PubChem's measured ones when it has been looked up, else the
 * estimates (Girolami density, Joback boiling and melting points, the vapor pressure from them).
 */
export function benchValues(r: FragmentResult, c?: Compound | null): Bench {
  const out: Bench = {};
  const m = (k: keyof Bench, v: number | null) => { if (v !== null && isFinite(v)) out[k] = { v, measured: true }; };
  if (c) {
    m('density', readDensity(c.density, c.title));
    // (one measured only under vacuum is worked out at 1 atm, and is an estimate)
    // (a solution's values left out, as Physical Constants does: 111 °C is hypochlorite solution's)
    const bp = readBoilingPoint(c.boilingPoint.map((t) => ownBoiling(t, r.smiles)));
    if (bp && isFinite(bp.c)) out.bp = { v: bp.c, measured: !bp.estimate, ...(bp.how ? { how: bp.how } : {}), ...(bp.q ? { q: bp.q } : {}), ...(bp.from ? { from: bp.from } : {}) };
    const mp = readMeltingPoint(c.meltingPoint.map(ownTemperature));
    if (mp && isFinite(mp.c)) out.mp = { v: mp.c, measured: true, ...(mp.how ? { how: mp.how } : {}), ...(mp.q ? { q: mp.q } : {}) };
    const vp = readPressureAt(c.vaporPressure ?? [], r.smiles);
    // (just 1 atm, with no temperature, for a compound that boils below room temperature only says it is a gas)
    const gas = vp && vp.at === null && Math.abs(vp.kPa - 101.325) < 0.01 && out.bp && out.bp.v < 20 && out.bp.q !== '>';
    if (vp && isFinite(vp.kPa) && !gas) out.vp = { v: vp.kPa, measured: true, at: vp.at, ...(vp.q ? { q: vp.q } : {}) };
    m('flash', readFlashPoint((c.flashPoint ?? []).map(ownFlash)));
    m('ri', readRefractiveIndex(c.refractiveIndex ?? []));
  }
  const p = r.props;
  const e = (k: keyof Bench, v: number | null | undefined) => { if (!out[k] && v !== null && v !== undefined && isFinite(v)) out[k] = { v, measured: false }; };
  if (p && !p.countsOnly) {
    e('density', p.density);
    e('bp', jobackTb(p.joback) === null ? null : jobackTb(p.joback)! - 273.15);
    e('mp', p.joback.tm === null ? null : p.joback.tm - 273.15);
    e('vp', p.vp === null ? null : p.vp / 1000);
  }
  return out;
}

/** Liquid at room temperature (25 °C), as far as the melting and boiling points tell; null when unknown. */
export function isLiquid(b: Bench): boolean | null {
  // ("<50 °C" and ">-20 °C" don't say on which side of 25 °C it melts)
  if (b.mp && b.mp.v > 25 && b.mp.q !== '<') return false;
  if (b.bp && b.bp.v < 25 && b.bp.q !== '>') return false;
  return b.mp && (b.mp.v > 25 ? false : b.mp.q !== '>') ? true : null;
}

/** A lab calculation's parts for a structure ("39.6 mg", "40.3 µL"). */
export function calcParts(c: LabCalc, r: FragmentResult, b: Bench): string[] {
  return labCalc(c, { mw: r.mw, density: b.density?.v ?? null, liquid: isLiquid(b) });
}

/** Why calcParts gives nothing for a compound, in a few words. */
export function calcEmptyWhy(c: LabCalc, r: FragmentResult, b: Bench): string {
  return labCalcEmptyWhy(c, { mw: r.mw, density: b.density?.v ?? null, liquid: isLiquid(b) });
}

const BENCH_TIPS: Record<string, string> = {
  density: 'Estimated by Girolami\'s method (J. Chem. Educ. 1994, 71, 962), typical error 0.05 g/mL',
  bp: 'Estimated by Joback–Reid group contributions; typical error 10–25 °C',
  mp: 'Estimated by Joback–Reid group contributions; typical error 10–25 °C, often more',
  vp: 'Estimated at 25 °C from the boiling point; often within a factor of 2–3',
};

/** A pressure (kPa) as the panel writes it, in the chosen unit, its power of ten raised. */
function pressureHtml(kPa: number, prefs: AnalysisPrefs): string {
  return esc(pressureText(kPa, prefs.units.pressure)).replace(/\^([−-]?\d+)/, (_, e: string) => `<sup>${e.replace('-', '−')}</sup>`);
}

/** A bench value as the panel writes it, in the chosen units: HTML, or with `plain` text. */
function benchText(k: string, x: BenchValue, prefs: AnalysisPrefs, plain = false): string {
  if (k === 'density') return `${x.v.toFixed(x.measured ? 3 : 2)} g/mL`;
  if (k === 'ri') return x.v.toFixed(4);
  if (k === 'vp') return esc(x.q ?? '') + pressureHtml(x.v, prefs);
  // ("250 °C (dec.)", as papers write it)
  return (plain ? x.q ?? '' : esc(x.q ?? '')) + tempText(x.v, prefs.units.temp) + (x.how ? ` (${x.how === 'decomposes' ? 'dec.' : x.how})` : '');
}

/** Why the estimates worked out from the drawn structure are not given for one with a numbered repeat group counted unit by unit. */
export const COUNTS_ONLY_WHY = 'Not estimated: this structure has a numbered repeat group counted unit by unit, so logP, polar surface area, H-bond counts, solubility, pKa and the other estimates would be for one unit, not the whole structure. The formula and masses are the whole structure\'s.';

/** What an estimated bench value's tooltip says: how it was worked out, and from which measurement if from one. */
const estimateTip = (key: string, x: BenchValue, prefs: AnalysisPrefs): string => (x.from
  ? `Measured: ${tempText(x.from.c, prefs.units.temp)} at ${x.from.pressure} (PubChem). Shown: ${ESTIMATE_NOTE}` : BENCH_TIPS[key] ?? 'Estimated');

/** A property as a row of its own: its value (HTML) and the note behind its name; null when the structure has none. */
function propertyCell(key: string, r: FragmentResult): { value: string; plain: string; title: string } | null {
  const p = r.props;
  if (!p || p.countsOnly) return null;
  const num = (v: number, d: number) => { const t = v.toFixed(d).replace('-', '−'); return { value: t, plain: t }; };
  switch (key) {
    case 'clogp': return p.clogp === null ? null : { ...num(p.clogp, 2), title: 'Wildman–Crippen logP' };
    case 'molref': return p.mr === null ? null : { ...num(p.mr, 2), title: 'Wildman–Crippen molar refractivity' };
    case 'tpsa': return { value: `${p.tpsa.toFixed(1)} Å²`, plain: `${p.tpsa.toFixed(1)} Å²`, title: 'Topological polar surface area (Ertl)' };
    case 'hbd': return { ...num(p.hbd, 0), title: 'OH and NH hydrogens (Lipinski)' };
    case 'hba': return { ...num(p.hba, 0), title: 'N and O atoms (Lipinski)' };
    case 'rotb': return { ...num(p.rotb, 0), title: 'Rotatable bonds' };
    case 'heavy': return { ...num(p.heavy, 0), title: 'Atoms other than hydrogen' };
    case 'fsp3': return { ...num(p.fsp3, 2), title: 'Fraction of carbons that are sp³' };
    case 'logs': {
      if (p.logS === null) return null;
      const t = p.logS.toFixed(2).replace('-', '−');
      return { value: `${t} <span class="muted">(${solubility(p.logS, r.mw)})</span>`, plain: solubility(p.logS, r.mw), title: "Water solubility at 25 °C by Delaney's ESOL equation (J. Chem. Inf. Comput. Sci. 2004, 44, 1000), log mol/L; estimated, typical error 0.8 log units" };
    }
    case 'pka': case 'pkah': {
      const kind = key === 'pka' ? 'acid' : 'base', s = p.pka.find((x) => x.kind === kind);
      if (!s) return null;
      return { value: pkaWithGroup(s), plain: `${pkaShown(s)}${s.solvent === 'DMSO' ? ' (DMSO)' : ''}`, title: pkaRowTip(kind, s) };
    }
  }
  return null;
}

/** A line of the ribbon's Analysis box: its label (HTML), a short label for the Simplified ribbon, and the value (`title`: its tooltip when that says more than the value; `italic`: worked out from a measurement under vacuum, as the panel shows it). */
export interface RibbonRow { label: string; short: string; value: string; title?: string; italic?: boolean }
const SHORT: Record<string, string> = { exact: 'Exact', mw: 'MW', mz: 'm/z', density: 'd', bp: 'bp', mp: 'mp', vp: 'vp', flash: 'Flash', ri: 'n' };

/** What the ribbon box writes for a row the settings put there, or null when the structure has none. */
export function ribbonRow(key: string, r: FragmentResult, adductText: string, prefs: AnalysisPrefs, bench: Bench): RibbonRow | null {
  if (r.error || !key) return null;
  switch (key) {
    case 'exact': return { label: 'Exact mass', short: SHORT.exact, value: r.exact.toFixed(prefs.dp.exact) };
    case 'mw': return { label: 'Mol. wt.', short: SHORT.mw, value: r.mw.toFixed(prefs.dp.mw) };
    case 'mz': {
      const ion = ionInfo(r, adductText);
      return ion ? { label: `<i>m</i>/<i>z</i> ${adductHtml(ion.adduct.label)}`, short: SHORT.mz, value: ion.mz.toFixed(prefs.dp.mz) } : null;
    }
    case 'ea': {
      const ea = analysisPercents(r);
      return ea ? { label: 'Anal.', short: '%', value: reported(ea).map((x) => `${x.el} ${x.pct.toFixed(prefs.dp.ea)}`).join(', ') } : null;
    }
    case 'density': case 'bp': case 'mp': case 'vp': case 'flash': case 'ri': {
      const x = bench[key];
      if (!x) return null;
      // plain text (the box writes values as text): raised exponents as superscript digits
      const v = key === 'vp' ? (x.q ?? '') + pressureText(x.v, prefs.units.pressure).replace(/\^([−-]?\d+)/, (_m, e: string) => [...e].map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? '⁻').join('')) : benchText(key, x, prefs, true);
      // (a vapor pressure with the temperature it is for, as in the panel: 25 °C for an estimate)
      const at = key !== 'vp' ? null : !x.measured ? 25 : x.at ?? null;
      return { label: ROW_NAMES[key] + (x.measured ? '' : ' <i class="cr-an-est">est.</i>'), short: SHORT[key], value: at !== null ? `${v} (${tempText(at, prefs.units.temp)})` : v,
        ...(x.measured ? {} : { title: estimateTip(key, x, prefs) }), ...(x.from ? { italic: true } : {}) };
    }
    case 'clogp': case 'molref': case 'tpsa': case 'hbd': case 'hba': case 'rotb': case 'heavy': case 'fsp3': case 'logs': case 'pka': case 'pkah': {
      const x = propertyCell(key, r);
      const label = key === 'pka' ? 'p<i>K</i><sub>a</sub> (most acidic)' : key === 'pkah' ? 'p<i>K</i><sub>aH</sub> (most basic)' : esc(ROW_NAMES[key]);
      const short = key === 'pka' ? 'p<i>K</i><sub>a</sub>' : key === 'pkah' ? 'p<i>K</i><sub>aH</sub>' : esc(ROW_NAMES[key].replace(/ \(.*\)$/, ''));
      return x ? { label, short, value: x.plain } : null;
    }
    default: {
      const c = calcOf(prefs, key);
      if (!c) return null;
      const parts = calcParts(c, r, bench);
      return parts.length ? { label: esc(calcName(c)), short: esc(`${c.amount} ${c.unit === 'uL' ? 'µL' : c.unit}`), value: parts.join(' · ') } : null;
    }
  }
}

/** Icons for the two journal-text buttons that sit at the end of their rows (m/z over a line; % over a line). */
const HRMS_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 12.5h12"/><text x="8" y="9" font-size="7" font-style="italic" font-weight="500" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif">m/z</text></svg>';
const EA_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 13.5h12"/><circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="9.5" r="1.6"/><path d="M11.5 2.5l-7 8.5"/></svg>';
export const GEAR_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="8" cy="8" r="4.4"/><circle cx="8" cy="8" r="1.6"/><path d="M12.6 8L14.6 8M11.25 11.25L12.67 12.67M8 12.6L8 14.6M4.75 11.25L3.33 12.67M3.4 8L1.4 8M4.75 4.75L3.33 3.33M8 3.4L8 1.4M11.25 4.75L12.67 3.33" stroke-width="2.2"/></svg>';
const GRIP = '<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true" fill="currentColor"><circle cx="3" cy="3" r="1.1"/><circle cx="7" cy="3" r="1.1"/><circle cx="3" cy="7" r="1.1"/><circle cx="7" cy="7" r="1.1"/><circle cx="3" cy="11" r="1.1"/><circle cx="7" cy="11" r="1.1"/></svg>';

/** In customize mode, a row's grip and check box. */
function control(key: string, on: boolean, name: string): string {
  return `<span class="an-ctl"><span class="an-grip" data-grip title="Drag to move ${esc(name)}">${GRIP}</span><input type="checkbox" data-show="${esc(key)}"${on ? ' checked' : ''} aria-label="Show ${esc(name)}"></span>`;
}

export interface PanelExtras {
  ions?: readonly string[];
  stereo?: string;
  /** How the more stable chair of its cyclohexane ring stands, as HTML. */
  chair?: string;
  /** An R or S among them counts a metal the atom is on: the row says what that means. */
  metalCounted?: boolean;
  unknown?: string[];
  pubchem?: string;
  electrons?: string;
  rGroups?: string[];
  name?: string;
  cas?: { row: string; button: string };
  /** The settings to draw by (rows, order, decimals, units, calculations). */
  prefs?: AnalysisPrefs;
  /** Bench values as known (see benchValues). */
  bench?: Bench;
  /** Customize mode: every row with a grip and check box, hidden ones dimmed. */
  customize?: boolean;
  /** A text box read as chemistry, with no atoms to tie descriptors to: they are added under it once. */
  textBox?: boolean;
}

/**
 * Why a generic structure has no masses, and where to get each compound's: the R-Group Table for
 * R groups, Expand Generic Structure when an element list ([Cl, Br, I]) is among them.
 */
function genericNote(names: string[]): string {
  if (!names.length) return '<p class="muted small">Part of the structure is undefined, so there are no masses.</p>';
  const lists = names.some((g) => isElementList(g));
  const what = lists && names.every((g) => isElementList(g)) ? 'more than one element' : 'anything';
  const where = lists ? 'Expand Generic Structure… draws' : 'R-Group Table… calculates';
  return `<p class="muted small">${names.map(esc).join(', ')} could be ${what}, so there are no masses. Chemistry ▸ Polymers and R-Groups ▸ ${where} each compound.</p>`;
}

export function analysisHtml(r: FragmentResult, i: number, adductText: string, extras: PanelExtras): string {
  if (r.error) return `<div class="frag"><p class="warn">${esc(r.error)}</p></div>`;
  const prefs = extras.prefs ?? DEFAULT_ANALYSIS;
  const edit = !!extras.customize;
  // A generic structure supplies only the known core.
  const names = extras.rGroups ?? [];
  // (a wildcard atom, *, or a label written as one, stands for any atom: no one formula or mass, as FORMULA and MW in a sheet)
  const core = r.partial || names.length > 0 || hasWildcard(r);
  const ion = core ? null : ionInfo(r, adductText);
  const ea = core ? null : analysisPercents(r);
  const bench = extras.bench ?? benchValues(r);
  const p = r.props;
  const on = new Map(prefs.rows.map((x) => [x.key as string, x.on]));
  const hrmsBtn = ion ? `<button type="button" class="an-icon-btn an-act" data-insert="hrms:${i}" title="Add an HRMS line under the structure (ACS style); type the found value into it" aria-label="HRMS text">${HRMS_ICON}</button>` : '';
  const eaBtn = ea ? `<button type="button" class="an-icon-btn an-act" data-insert="ea:${i}" title="Add an elemental analysis (Anal.) line under the structure (ACS style)" aria-label="Anal. text">${EA_ICON}</button>` : '';
  let hrmsPlaced = false, eaPlaced = false;

  /** A line of the table for this key, or '' when it has nothing to show. */
  const line = (key: string): string => {
    const row = (label: string, value: string, act = '', title = '') =>
      `<tr data-row="${esc(key)}"${on.get(key) === false ? ' class="an-off"' : ''}><th${title ? ` title="${esc(title)}"` : ''}>${edit ? control(key, on.get(key) !== false, ROW_NAMES[key] ?? key) : ''}${label}</th><td>${value}</td><td class="an-act-cell">${act}</td></tr>`;
    switch (key) {
      case 'exact': return core ? '' : row('Exact mass', r.exact.toFixed(prefs.dp.exact));
      case 'mw': return core ? '' : row('Mol. wt.', r.mw.toFixed(prefs.dp.mw));
      case 'mz':
        if (core) return '';
        hrmsPlaced = !!hrmsBtn;
        // the ion list stands in for the row's label; a charged structure is its own ion, so it has none
        if (r.charge === 0) return row(ionSelectHtml(adductText, extras.ions ?? [adductText]), ion ? ion.mz.toFixed(prefs.dp.mz) : '<span class="muted" title="This ion can\'t be made from this structure">—</span>', hrmsBtn);
        return ion ? row(`<i>m</i>/<i>z</i> ${adductHtml(ion.adduct.label)}`, ion.mz.toFixed(prefs.dp.mz), hrmsBtn) : '';
      case 'ea':
        if (!ea) return '';
        eaPlaced = true;
        return row('Elemental', reported(ea).map((x) => `${x.el}, ${x.pct.toFixed(prefs.dp.ea)}`).join('; '), eaBtn);
      case 'stereo': return extras.stereo ? row(extras.metalCounted ? `<span data-info="${esc(METAL_COUNTED_INFO)}">Stereo</span>` : 'Stereo', esc(extras.stereo)) : '';
      case 'chair': return extras.chair ? row('Chair', `${extras.chair} <button type="button" class="an-chairs" data-chairs="${i}" title="Show both chairs and what each one costs">Chairs</button>`) : '';
      case 'cas': return extras.cas && !core ? extras.cas.row.replace(/<tr( class="([^"]*)")?/, (_m, _c, cls = '') => `<tr data-row="cas" class="${cls}${on.get('cas') === false ? ' an-off' : ''}"`).replace(/<th([^>]*)>/, (m) => (edit ? m + control('cas', on.get('cas') !== false, 'CAS RN') : m)) : '';
      case 'density': case 'bp': case 'mp': case 'vp': case 'flash': case 'ri': {
        if (core) return '';
        const x = bench[key];
        const name = ROW_NAMES[key];
        if (!x) return row(name, '<span class="muted">—</span>', '', key === 'flash' || key === 'ri' ? 'Measured values come from PubChem: click Look Up on PubChem' : '');
        const tag = x.measured ? '<span class="an-src" title="Measured, as PubChem\'s sources report it">PubChem</span>' : `<span class="an-est" title="${esc(estimateTip(key, x, prefs))}">est.</span>`;
        // (an estimate is for 25 °C; a measured one for the temperature its source gives, if it gives one)
        const at = key !== 'vp' ? null : !x.measured ? 25 : x.at ?? null;
        return row(at !== null ? `${name} <span class="muted">${esc(tempText(at, prefs.units.temp))}</span>` : name, `${x.from ? `<i>${benchText(key, x, prefs)}</i>` : benchText(key, x, prefs)}${tag}`);
      }
      case 'clogp': case 'molref': case 'tpsa': case 'hbd': case 'hba': case 'rotb': case 'heavy': case 'fsp3': case 'logs': case 'pka': case 'pkah': {
        if (core) return '';
        const x = propertyCell(key, r);
        const label = key === 'pka' ? 'p<i>K</i><sub>a</sub> (most acidic)' : key === 'pkah' ? 'p<i>K</i><sub>aH</sub> (most basic)' : esc(ROW_NAMES[key]);
        // (a repeat group counted unit by unit: the dash says why, as the Properties section does)
        const why = !x && p?.countsOnly ? COUNTS_ONLY_WHY : '';
        return row(label, x ? x.value : `<span class="muted"${why ? ` title="${esc(why)}"` : ''}>—</span>`, '', x?.title ?? why);
      }
      default: {
        const c = calcOf(prefs, key);
        if (!c || core) return '';
        const parts = calcParts(c, r, bench);
        const why0 = parts.length ? '' : calcEmptyWhy(c, r, bench);
        const why = why0.charAt(0).toUpperCase() + why0.slice(1);
        return row(esc(calcName(c)), parts.length ? `<b>${parts.map(esc).join('</b> · <b>')}</b>` : `<span class="muted" title="${esc(why)}">—</span>`, '', 'Lab calculation (Edit ▸ Settings ▸ Analysis)');
      }
    }
  };

  /** A section under the table for this key, or ''. */
  const section = (key: string): string => {
    const wrap = (html: string) => (edit ? `<div class="an-sec${on.get(key) === false ? ' an-off' : ''}" data-row="${esc(key)}">${control(key, on.get(key) !== false, ROW_NAMES[key])}<div class="an-sec-body">${html || `<span class="muted small">${ROW_NAMES[key]}</span>`}</div></div>` : html);
    switch (key) {
      case 'electrons': return extras.electrons ? wrap(extras.electrons) : '';
      case 'iso': {
        if (!ion) return '';
        if (!(ion.pattern && ion.pattern.length)) return wrap('<p class="muted small">No isotope pattern for this ion: an element or isotope label in it isn\'t in the isotope table, or the ion loses a labeled atom.</p>');
        // the peaks of 0.5 % or more (with any between), so a Br6 or Cl4 cluster shows its tallest peaks
        const pat = ion.pattern;
        const [first, last] = peakWindow(pat.map((q) => q.rel), 0.5) ?? [0, 5];
        const top = pat.slice(first, last + 1);
        return wrap(`<details class="iso"><summary>Isotope pattern ${adductHtml(ion.adduct.label)}</summary>
      ${patternSvg(top)}
      <table class="iso-table">${top.map((q) => `<tr><td>${q.mz.toFixed(4)}</td><td>${q.rel.toFixed(1)}%</td></tr>`).join('')}</table></details>`);
      }
      case 'props': return !core && p ? wrap(p.countsOnly ? `<p class="muted small">${esc(COUNTS_ONLY_WHY)}</p>` : propsHtml(r, i, p, prefs)) : '';
      case 'pubchem': return !core && extras.pubchem ? wrap(extras.pubchem) : '';
      // (the NMR section is put here when it is made)
      case 'nmr': return wrap('<div class="an-nmr-slot"></div>');
      // (and the Partial Charges section here)
      case 'charges': return core ? '' : wrap('<div class="an-charge-slot"></div>');
    }
    return '';
  };

  const buttons = `<div class="an-buttons">
      ${core ? '' : `${extras.textBox
    ? `<button type="button" data-insert="formula:${i}" title="Add the formula and masses under the text, as a text box of their own: it doesn't follow the text or update when the text changes">Add Descriptors</button>`
    : `<button type="button" data-insert="formula:${i}" title="Attach the formula and masses under the structure: they follow it and update when it changes (choose what is shown in the Style panel)">Attach Descriptors</button>`}<button type="button" class="an-icon-btn an-gear" data-analysis-settings="descriptors" title="Attached descriptor settings: what they show, in what order, and how each line is written" aria-label="Attached descriptor settings">${GEAR_ICON}</button>`}
      @@HRMS@@
      ${core ? '' : extras.cas?.button ?? ''}
    </div>`;

  // the rows in order: lines of the table run together; a section ends the table above it
  let html = '';
  let table = '';
  let buttonsPlaced = false;
  const flush = () => { if (table) html += `<table class="an-table">${table}</table>`; table = ''; };
  for (const rr of prefs.rows) {
    if (rr.key === 'name') continue;
    if (!rr.on && !edit) continue;
    if (SECTION_ROWS.includes(rr.key)) {
      // the buttons go before PubChem or NMR, whichever comes first
      if ((rr.key === 'pubchem' || rr.key === 'nmr') && !buttonsPlaced) { flush(); html += buttons; buttonsPlaced = true; }
      const sec = section(rr.key);
      if (sec) { flush(); html += sec; }
    } else table += line(rr.key);
  }
  flush();
  if (!buttonsPlaced) html += buttons;
  // the journal-text buttons whose rows are hidden go with the others
  html = html.replace('@@HRMS@@', (hrmsPlaced ? '' : hrmsBtn.replace('an-icon-btn an-act', 'an-icon-btn')) + (eaPlaced ? '' : eaBtn.replace('an-icon-btn an-act', 'an-icon-btn')));
  const nameOn = on.get('name') !== false;
  const name = core ? `${names.map((g) => `·${esc(g)}`).join('')} <span class="muted">(core only)</span>`
    : edit ? `<label class="an-name-ctl" title="Show the systematic name"><input type="checkbox" data-show="name"${nameOn ? ' checked' : ''}> name</label>${nameOn ? extras.name ?? '' : ''}`
    : nameOn ? extras.name ?? '' : '';
  return `<div class="frag${edit ? ' an-customize' : ''}">
    <div class="formula"><b>${formulaHtml(r.formula)}</b>${name}</div>
    ${core ? genericNote(names) : ''}
    ${html}
    ${extras.unknown?.length ? `<p class="warn">Not recognized (skipped): ${extras.unknown.map(esc).join(', ')}</p>` : ''}
    ${edit ? `<div class="an-buttons an-edit-add"><button type="button" data-analysis-calc="new" title="A row that calculates an amount for the selection: mass, volume or mmol">Add Lab Calculation…</button></div>` : ''}
  </div>`;
}

/** Joback groups as the Properties tooltip lists them ("5 × -CH₂- (ring)"): the table's keys, with real subscripts. */
export function jobackGroupList(groups: Record<string, number>): string {
  return Object.entries(groups).map(([g, n]) => `${n} × ${g.replace(after(/\d+/g, /[A-Za-z]/), (d) => sub(Number(d)))}`).join(', ');
}

/** The Properties section: Crippen, Lipinski, Joback, ESOL and pKa estimates. */
function propsHtml(r: FragmentResult, i: number, p: NonNullable<FragmentResult['props']>, prefs: AnalysisPrefs): string {
  const jb = p.joback;
  const groups = jobackGroupList(jb.groups);
  const tip = `Joback–Reid group contributions (Chem. Eng. Commun. 1987, 57, 233). Rough: typical errors are 10–25 °C, more for large molecules.${groups ? ' Groups: ' + groups + '.' : ''}`;
  return `<details class="props" data-keep-open="${i}:props"><summary>Properties</summary><table>
      <tr><th title="Wildman–Crippen logP">cLogP</th><td>${p.clogp === null ? '<span class="muted">—</span>' : p.clogp.toFixed(2).replace('-', '−')}</td></tr>
      <tr><th title="Wildman–Crippen molar refractivity">Molar refractivity</th><td>${p.mr === null ? '<span class="muted">—</span>' : p.mr.toFixed(2)}</td></tr>
      <tr><th title="Topological polar surface area (Ertl), Å²">tPSA</th><td>${p.tpsa.toFixed(1)} Å²</td></tr>
      <tr><th title="OH and NH hydrogens (Lipinski)">H-bond donors</th><td>${p.hbd}</td></tr>
      <tr><th title="N and O atoms (Lipinski)">H-bond acceptors</th><td>${p.hba}</td></tr>
      <tr><th>Rotatable bonds</th><td>${p.rotb}</td></tr>
      <tr><th>Heavy atoms</th><td>${p.heavy}</td></tr>
      <tr><th title="Fraction of carbons that are sp³">Fsp<sup>3</sup></th><td>${p.fsp3.toFixed(2)}</td></tr>
      <tr><th title="${esc(tip)}">Boiling point (est.)</th><td>${jobackTb(jb) === null ? '<span class="muted">—</span>' : deg(jobackTb(jb)!, prefs)}</td></tr>
      <tr><th title="${esc(tip)}">Melting point (est.)</th><td>${jb.tm === null ? '<span class="muted">—</span>' : deg(jb.tm, prefs)}</td></tr>
      ${p.density === null || p.density === undefined ? '' : `<tr><th title="${esc(BENCH_TIPS.density)}">Density (est.)</th><td>${p.density.toFixed(2)} g/mL</td></tr>`}
      <tr><th title="Water solubility at 25 °C by Delaney's ESOL equation (J. Chem. Inf. Comput. Sci. 2004, 44, 1000), log mol/L. Typical error 0.8 log units.">logS (est.)</th><td>${p.logS === null ? '<span class="muted">—</span>' : `${p.logS.toFixed(2).replace('-', '−')} <span class="muted">(${solubility(p.logS, r.mw)})</span>`}</td></tr>
      ${pkaRows(p.pka)}
      </table>${jb.missing ? `<p class="muted small">${esc(jb.missing)}</p>` : ''}${pkaCompoundHtml(p.pkaCompound)}${pkaSitesHtml(p.pka, i, p.pkaLeftOut)}${p.pkaNote ? `<p class="muted small">${esc(p.pkaNote)}</p>` : ''}${thermoHtml(jb, p.vp, p.henry, tip, prefs)}</details>`;
}

/** Runs for a formula in formula style (digits lowered). */
const f = (text: string): TextRun => ({ text, formula: true });
/** A formula with its charge raised (formula style raises a + only, and not its size). */
const fc = (formula: string, charge: number): TextRun[] =>
  charge ? [f(withoutCharge(formula, charge)), { text: chargeText(charge).trim(), sup: true }] : [f(formula)];

/** The text a button puts in the drawing, as caption runs. Null when it can't be made. */
export function analysisRuns(kind: 'formula' | 'hrms' | 'ea', r: FragmentResult, adductText: string): TextRun[] | null {
  if (r.partial) return null;
  if (kind === 'formula') {
    return [...fc(r.formula, r.charge), { text: `\nExact Mass: ${r.exact.toFixed(4)}\nMol. Wt.: ${r.mw.toFixed(2)}` }];
  }
  if (kind === 'hrms') {
    const ion = ionInfo(r, adductText);
    if (!ion) return null;
    const label = ion.adduct.label.replace(/^\[(.*)\](\d*[+-])$/, (_, body: string, c: string) => `[${body.replace(/([+-])/g, ' $1 ').replace(/-/g, '−')}]${c}`);
    const m = /^(.*\])(\d*[+-])$/.exec(label)!;
    return [
      { text: 'HRMS (ESI) ' }, { text: 'm/z', italic: true }, { text: `: ${m[1]}` }, { text: m[2].replace('-', '−'), sup: true },
      { text: ' Calcd for ' }, f(ion.formula), { text: ` ${ion.mz.toFixed(4)}; Found ${ion.mz.toFixed(4).replace(/\d/g, '0')}.` },
    ];
  }
  const an = analysisOf(r);
  if (!an) return null;
  const rep = reported(an.ea);
  return [
    { text: 'Anal. Calcd for ' }, f(an.formula), { text: `: ${rep.map((x) => `${x.el}, ${x.pct.toFixed(2)}`).join('; ')}. Found: ${rep.map((x) => `${x.el}, 00.00`).join('; ')}.` },
  ];
}

/** What descriptors a structure can show, in the order of the settings, with their names (calculations too). */
export function descriptorChoices(prefs: AnalysisPrefs = analysisPrefs()): { key: DescriptorKey; label: string }[] {
  const out: { key: DescriptorKey; label: string }[] = prefs.descriptors.map((d) => ({ key: d.key, label: DESC_NAMES[d.key] ?? calcName(calcOf(prefs, d.key)!) }));
  for (const c of prefs.calcs) if (!out.some((x) => x.key === `calc:${c.id}`)) out.push({ key: `calc:${c.id}`, label: calcName(c) });
  return out;
}

/** The descriptors a new descriptor caption shows (Settings ▸ Analysis; formula, exact mass and weight unless changed). */
export function newDescriptors(prefs: AnalysisPrefs = analysisPrefs()): DescriptorKey[] {
  return defaultDescriptors(prefs);
}

/** A descriptor line's words before its value, with "m/z" in italics. */
function labelRuns(label: string): TextRun[] {
  if (!label) return [];
  const m = /^(.*?)\bm\/z\b(.*)$/.exec(label);
  return m ? [...(m[1] ? [{ text: m[1] }] : []), { text: 'm/z', italic: true }, { text: m[2] + ' ' }] : [{ text: label + ' ' }];
}

/**
 * A structure's descriptors as caption text, one per line: its formula, exact mass, molecular
 * weight, m/z of the ion, elemental analysis, an HRMS line and lab calculations, as chosen, in the
 * order and with the words and decimal places of Settings ▸ Analysis.
 */
/** `name`: the structure's systematic name when known (the Name line is left out until it is). */
export function descriptorRuns(r: FragmentResult, show: DescriptorKey[], adductText: string, prefs: AnalysisPrefs = analysisPrefs(), bench?: Bench, name?: string | null): TextRun[] {
  const out: TextRun[] = [];
  const line = (runs: TextRun[]) => { if (out.length) out.push({ text: '\n' }); out.push(...runs); };
  const order = descriptorChoices(prefs).map((d) => d.key);
  const keys = [...new Set(show)].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const fmt = (k: DescriptorKey) => prefs.descriptors.find((d) => d.key === k);
  const dpOf = (k: DescriptorKey, d: number) => fmt(k)?.dp ?? d;
  const label = (k: DescriptorKey) => fmt(k)?.label ?? DESC_LABELS[k] ?? '';
  for (const k of keys) {
    // (nor has a polymer a mass: one unit's, with its ends, is another compound's)
    if ((r.partial || r.polymer) && k !== 'formula') continue;
    // (a polymer's formula has each part's charge in it: none for the whole at its end)
    if (k === 'formula') line([...labelRuns(label(k)), ...fc(r.formula, r.polymer ? 0 : r.charge)]);
    else if (k === 'name') { if (name) line([...labelRuns(label(k)), ...nameRuns(name)]); }
    else if (k === 'exact') line([...labelRuns(label(k)), { text: r.exact.toFixed(dpOf(k, 4)) }]);
    else if (k === 'mw') line([...labelRuns(label(k)), { text: r.mw.toFixed(dpOf(k, 2)) }]);
    else if (k === 'mz') {
      const ion = ionInfo(r, adductText);
      if (ion) line([...labelRuns(label(k)), { text: `${ion.mz.toFixed(dpOf(k, 4))} (${ion.adduct.label.replace(/\](\d*)-$/, ']$1−')})` }]);
    } else if (k === 'ea') {
      const ea = analysisPercents(r);
      if (ea) line([...labelRuns(label(k)), { text: reported(ea).map((x) => `${x.el}, ${x.pct.toFixed(dpOf(k, 2))}`).join('; ') }]);
    } else if (k === 'hrms') {
      const runs = analysisRuns('hrms', r, adductText);
      if (runs) line(runs);
    } else {
      const c = calcOf(prefs, k);
      const parts = c ? calcParts(c, r, bench ?? benchValues(r)) : [];
      if (c && parts.length) line([...labelRuns(label(k) || `${calcName(c)}:`), { text: parts.join(', ') }]);
    }
  }
  return out.length ? out : [{ text: '' }];
}

/**
 * A tied descriptor text box's text for a structure as it is now: as `descriptorRuns` gives it, but its formula where nothing that
 * is shown is left, since the text of the structure as it was would be wrong for it: a name after an edit to one that can't be named
 * (a polymer), or masses after one to a group that could be anything (an R). The box keeps what it shows (`show`) for when there is
 * something again.
 */
export function tiedDescriptorRuns(r: FragmentResult, show: DescriptorKey[], adductText: string, prefs: AnalysisPrefs = analysisPrefs(), bench?: Bench, name?: string | null): TextRun[] {
  const runs = descriptorRuns(r, show, adductText, prefs, bench, name);
  // (only when something is chosen to show: a box set to show nothing stays empty)
  return show.length && !runs.some((x) => x.text.trim()) ? descriptorRuns(r, ['formula'], adductText, prefs, bench, name) : runs;
}

/** A repeat group's unit, as the chemistry engine weighed it. */
export interface RepeatUnit {
  text: string;
  count: number | null;
  counts: Record<string, number>;
  exact: number;
  mw: number;
  partial?: boolean;
  /** The unit's net charge, when it has one: a group of 3 charged units adds it twice more. */
  charge?: number;
}

/**
 * A structure's numbers with its repeat groups counted. A numbered group (×3) is added that many
 * times in all, so the result is an ordinary molecule. A polymer (n) can't be weighed whole: its
 * formula is written with the unit in brackets, (C2H4)n, and `polymer` describes the parts.
 */
export function withRepeats(r: FragmentResult, units: RepeatUnit[]): { r: FragmentResult; polymer?: { ends: string; units: { text: string; formula: string; exact: number; mw: number; charge?: number }[]; endExact: number; endMw: number; partial?: boolean; wildEnds?: boolean } } {
  if (units.some((u) => u.partial)) r = { ...r, partial: true };
  if (!units.length || r.error || !r.props) return { r };
  let counts = { ...r.props.counts };
  let exact = r.exact, mw = r.mw, charge = r.charge;
  const add = (c: Record<string, number>, k: number) => { for (const [el, n] of Object.entries(c)) counts[el] = (counts[el] ?? 0) + k * n; };
  for (const u of units.filter((x) => x.count !== null)) {
    add(u.counts, u.count! - 1);
    exact += (u.count! - 1) * u.exact;
    mw += (u.count! - 1) * u.mw;
    charge += (u.count! - 1) * (u.charge ?? 0);
  }
  const letters = units.filter((x) => x.count === null);
  if (!letters.length) {
    counts = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
    const formula = hillFormula(counts, charge);
    // (a group counted more than once makes the graph's own values (logP, tPSA, Joback, pKa …)
    // those of one unit: only the counts are the whole structure's)
    const repeated = units.some((u) => u.count !== null && u.count !== 1);
    return { r: { ...r, formula, exact, mw, charge, props: { ...r.props, counts, ...(repeated ? { countsOnly: true } : {}) } } };
  }
  // a polymer: the end groups, then each unit in brackets with its letter
  // (a charged unit's charge goes with its own formula, not the end groups', and a numbered group's is counted)
  let endCharge = charge;
  for (const u of letters) { add(u.counts, -1); exact -= u.exact; mw -= u.mw; endCharge -= u.charge ?? 0; }
  counts = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  const ends = Object.keys(counts).length ? hillFormula(counts, endCharge) : '';
  const parts = letters.map((u) => ({ text: u.text, formula: hillFormula(u.counts, u.charge ?? 0), exact: u.exact, mw: u.mw, ...(u.charge ? { charge: u.charge } : {}) }));
  const formula = ends + parts.map((p) => `(${p.formula})${p.text}`).join('');
  // (its charge is the end groups' own, as its masses are: a charged unit's is given with the unit,
  // never one copy of it as the whole polymer's)
  return { r: { ...r, formula, exact, mw, charge: endCharge, props: undefined, polymer: true }, polymer: { ends, units: parts, endExact: exact, endMw: mw, partial: r.partial } };
}

/**
 * The Analysis panel's numbers for a structure with the repeat groups `expandNumbered` left (its
 * `withUnits`): each unit weighed and counted as its label says (a polymer's n is written
 * (unit)n). A numbered group counted this way has its mass and formula only, so the SMILES of
 * the single unit is not given; one that can't be counted rightly (leftUnitsProblem: a count too
 * big, a group inside another that is repeated, no element counts) gives an error, not a wrong
 * formula, as the command line does. `ex.map` gives each molfile atom's drawn atom id (-1 for one
 * made for a drawn-out unit); `groups` are the drawing's repeat groups. Null when `stale` says
 * another run came up while the engine worked.
 */
export async function withLeftUnits(
  doc: Doc,
  groups: readonly RepeatGroup[],
  ex: Parameters<typeof weighLeftUnits>[1] & { left: RepeatGroup[] },
  r: FragmentResult,
  fragments: Parameters<typeof weighLeftUnits>[3],
  stale: () => boolean = () => false,
): Promise<ReturnType<typeof withRepeats> | null> {
  // a wildcard atom (*, or a label written as one) stands for any atom, so the structure has only
  // its core, as one with R groups (FORMULA, MW and ISOMZ in a sheet refuse it too): no masses for
  // the whole, with numbered repeat groups or without. A polymer's units are known on their own (a
  // * in one makes that unit partial), so they keep their masses; its end groups have none.
  if (r.error) return { r };
  const wild = hasWildcard(r);
  // (brackets marked ‡ or •, or with a charge, hold a transition state, a radical or an ion, which
  // repeats nothing: the file writers leave all of them out, so the numbers here say the same)
  ex = { ...ex, left: withoutIons(ex.left) };
  groups = withoutIons(groups);
  if (!ex.left.length) return { r: wild ? { ...r, partial: true } : r };
  const problem = leftUnitsProblem(groups, ex.left, new Set(ex.map.filter((id) => id >= 0)), !!r.props, doc);
  if (problem) return { r: { ...r, formula: '', smiles: '', error: problem } };
  const misses: (UnitMiss | null)[] = [];
  const weighed = await weighLeftUnits(doc, ex, ex.left, fragments, stale, misses);
  if (!weighed) return null;
  // (a group whose unit couldn't be cut out and weighed, one with no bond across its brackets round the
  // whole molecule, would otherwise be left out: the numbers of one unit, given as the whole, as the
  // command line refuses them too)
  // (saying why: no bond across its brackets, a hapto bond across them, or no answer from the engine)
  const lostAt = ex.left.findIndex((g, k) => !weighed[k] && g.count !== 1);
  if (lostAt >= 0) return { r: { ...r, formula: '', smiles: '', error: unitMissText(misses[lostAt] ?? 'noPiece', ex.left[lostAt].count !== null) } };
  const w = withRepeats(r, weighed.filter((u): u is RepeatUnit => !!u));
  if (w.polymer) return wild ? { r: { ...w.r, partial: true }, polymer: { ...w.polymer, wildEnds: true } } : w;
  const numbered = ex.left.some((g) => g.count !== null && g.count > 1);
  return numbered || wild ? { r: { ...w.r, ...(numbered ? { smiles: '' } : {}), ...(wild ? { partial: true } : {}) } } : w;
}

/**
 * One compound of the R-Group Table with the repeat groups left in it (rowMolfiles) counted as this panel counts
 * them: a polymer's formula in parts, with no mass, or null for one that can't be counted.
 */
export async function countedRow(doc: Doc, m: RowExport, r: FragmentResult, fragments: Parameters<typeof weighLeftUnits>[3]): Promise<RowMass> {
  const w = await withLeftUnits(doc, m.groups, m, r, fragments);
  if (!w || w.r.error || w.r.partial) return null;
  return w.polymer ? { formula: w.polymer.ends, units: w.polymer.units, mw: null, exact: null } : { formula: w.r.formula, mw: w.r.mw, exact: w.r.exact };
}

/** A polymer's formula as HTML: (C<sub>2</sub>H<sub>4</sub>)<i>n</i>. */
export function polymerFormulaHtml(ends: string, units: { text: string; formula: string }[]): string {
  return formulaHtml(ends) + units.map((u) => `(${formulaHtml(u.formula)})<sub><i>${esc(u.text)}</i></sub>`).join('');
}

/** A structure's card with a line at its foot for each note (a repeat bracket left out of the count). */
export function withNotes(html: string, notes: readonly string[]): string {
  if (!notes.length) return html;
  const end = html.lastIndexOf('</div>');
  return `${html.slice(0, end)}${[...new Set(notes)].map((n) => `<p class="muted small">${esc(n)}</p>`).join('')}${html.slice(end)}`;
}

/** The panel for a structure holding a polymer's repeat unit: its formula and the masses of the parts. */
export function polymerHtml(p: NonNullable<ReturnType<typeof withRepeats>['polymer']>, names: string[] = []): string {
  const formula = polymerFormulaHtml(p.ends, p.units);
  if (p.partial || names.length) return `<div class="frag"><div class="formula"><b>${formula}</b> <span class="muted">(core only)</span></div>${genericNote(names)}</div>`;
  const rows = p.units.map((u) => `<tr><th>Unit (${formulaHtml(u.formula)})<sub><i>${esc(u.text)}</i></sub></th><td>${u.exact.toFixed(4)}<br>${u.mw.toFixed(2)} g/mol</td></tr>`);
  // (end groups with a wildcard atom, *, stand for any atom: no mass)
  if (p.wildEnds) rows.push(`<tr><th>End groups${p.ends ? ` ${formulaHtml(p.ends)}` : ''} and a wildcard atom (*)</th><td>—</td></tr>`);
  else if (p.ends) rows.push(`<tr><th>End groups ${formulaHtml(p.ends)}</th><td>${p.endExact.toFixed(4)}<br>${p.endMw.toFixed(2)} g/mol</td></tr>`);
  const tip = `A polymer: exact mass and molecular weight per repeat unit (and of the end groups). Type a number in place of ${p.units[0].text} for a molecule of that length.`;
  return `<div class="frag">
    <div class="formula" data-info="${esc(tip)}"><b>${formula}</b></div>
    <table>${rows.join('')}</table>
  </div>`;
}
