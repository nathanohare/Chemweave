// What the Analysis panel shows and how (Settings ▸ Analysis, and the panel's own gear for quick
// changes; both change these same settings): its rows in order, which are shown, decimal places
// and units; the lab calculations; what the ribbon's Analysis box shows; and what Attach
// Descriptors writes under a structure.
import { cutAt } from '../feedback';
import { newCalc } from './bench';
/** The rows that are sections of their own rather than lines of the table. */
export const SECTION_ROWS = ['iso', 'electrons', 'props', 'pubchem', 'nmr'];
export const ROW_NAMES = {
    name: 'Systematic name', exact: 'Exact mass', mw: 'Mol. wt.', mz: 'm/z', ea: 'Elemental analysis', stereo: 'Stereo', cas: 'CAS RN',
    density: 'Density', bp: 'Boiling point', mp: 'Melting point', vp: 'Vapor pressure', flash: 'Flash point', ri: 'Refractive index',
    clogp: 'cLogP', molref: 'Molar refractivity', tpsa: 'tPSA', hbd: 'H-bond donors', hba: 'H-bond acceptors', rotb: 'Rotatable bonds', heavy: 'Heavy atoms', fsp3: 'Fsp3', logs: 'Water solubility (logS)', pka: 'pKa (most acidic)', pkah: 'pKaH (most basic)',
    iso: 'Isotope pattern', electrons: 'Electron count', props: 'Properties', pubchem: 'PubChem', nmr: 'NMR (predicted)',
};
export const DESC_NAMES = { formula: 'Formula', name: 'Name', exact: 'Exact mass', mw: 'Molecular weight', mz: 'm/z of the ion', ea: 'Elemental analysis (%)', hrms: 'HRMS line' };
/** Each descriptor line's own words before its value, as journals write them (blank: the line has none). */
export const DESC_LABELS = { formula: '', name: '', exact: 'Exact Mass:', mw: 'Mol. Wt.:', mz: 'm/z:', ea: 'Elemental Analysis:', hrms: '' };
export const DEFAULT_ROWS = [
    { key: 'name', on: true }, { key: 'exact', on: true }, { key: 'mw', on: true }, { key: 'mz', on: true }, { key: 'ea', on: true },
    { key: 'stereo', on: true }, { key: 'cas', on: true },
    { key: 'density', on: true }, { key: 'bp', on: true }, { key: 'mp', on: true }, { key: 'vp', on: false }, { key: 'flash', on: false }, { key: 'ri', on: false },
    { key: 'clogp', on: false }, { key: 'molref', on: false }, { key: 'tpsa', on: false }, { key: 'hbd', on: false }, { key: 'hba', on: false }, { key: 'rotb', on: false },
    { key: 'heavy', on: false }, { key: 'fsp3', on: false }, { key: 'logs', on: false }, { key: 'pka', on: false }, { key: 'pkah', on: false },
    { key: 'calc:1', on: true },
    { key: 'electrons', on: true }, { key: 'iso', on: true }, { key: 'props', on: true }, { key: 'pubchem', on: true }, { key: 'nmr', on: true },
];
export const DEFAULT_ANALYSIS = {
    rows: DEFAULT_ROWS,
    dp: { exact: 4, mw: 2, mz: 4, ea: 2 },
    units: { temp: '°C', pressure: 'kPa' },
    calcs: [newCalc('1')],
    ribbon: { lines: ['mw', 'exact', 'mz'], simple: 'mw' },
    descriptors: [
        { key: 'formula', on: true, label: '', dp: null }, { key: 'name', on: false, label: '', dp: null }, { key: 'exact', on: true, label: DESC_LABELS.exact, dp: 4 }, { key: 'mw', on: true, label: DESC_LABELS.mw, dp: 2 },
        { key: 'mz', on: false, label: DESC_LABELS.mz, dp: 4 }, { key: 'ea', on: false, label: DESC_LABELS.ea, dp: 2 }, { key: 'hrms', on: false, label: '', dp: null },
    ],
    autoName: true,
    autoPubchem: false,
    labCalcLook: 'guided',
};
const copy = (p) => structuredClone(p);
/** The most lab calculations kept: the Settings page and the panel tell the person when they are all used. */
export const MAX_CALCS = 20;
// (a key is one of the tables' own: not 'constructor' or 'toString' from an object's prototype)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isRow = (k, calcs) => typeof k === 'string' && (own(ROW_NAMES, k) || (k.startsWith('calc:') && calcs.some((c) => `calc:${c.id}` === k)));
const isDesc = (k, calcs) => typeof k === 'string' && (own(DESC_NAMES, k) || (k.startsWith('calc:') && calcs.some((c) => `calc:${c.id}` === k)));
const dp = (v, d) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 8 ? v : d);
const UNITS = ['mmol', 'mol', 'equiv', 'mg', 'g', 'uL', 'mL'];
function parseCalc(v) {
    if (!v || typeof v !== 'object')
        return null;
    const o = v;
    if (typeof o.id !== 'string' || !o.id)
        return null;
    const c = newCalc(o.id);
    if (typeof o.name === 'string')
        c.name = cutAt(o.name, 40);
    if (typeof o.amount === 'number' && o.amount > 0 && isFinite(o.amount))
        c.amount = o.amount;
    if (UNITS.includes(o.unit))
        c.unit = o.unit;
    if (typeof o.scale === 'number' && o.scale > 0 && isFinite(o.scale))
        c.scale = o.scale;
    for (const k of ['mass', 'volume', 'mmol'])
        if (typeof o[k] === 'boolean')
            c[k] = o[k];
    c.solution = typeof o.solution === 'number' && o.solution > 0 && isFinite(o.solution) ? o.solution : null;
    if (typeof o.sig === 'number' && Number.isInteger(o.sig) && o.sig >= 1 && o.sig <= 6)
        c.sig = o.sig;
    return c;
}
/**
 * The settings as saved, checked; anything missing or unreadable takes its default. Rows added to
 * the program since are put in where the default list has them, so a saved order keeps working.
 */
export function parseAnalysisPrefs(v) {
    const out = copy(DEFAULT_ANALYSIS);
    if (!v || typeof v !== 'object')
        return out;
    const o = v;
    if (Array.isArray(o.calcs)) {
        const seen = new Set();
        out.calcs = o.calcs.map(parseCalc).filter((c) => !!c && !seen.has(c.id) && !!seen.add(c.id)).slice(0, MAX_CALCS);
    }
    if (Array.isArray(o.rows)) {
        const rows = [];
        for (const r of o.rows) {
            const x = r;
            if (isRow(x?.key, out.calcs) && !rows.some((y) => y.key === x.key))
                rows.push({ key: x.key, on: x.on !== false });
        }
        // rows the saved list lacks: after the default row before them
        DEFAULT_ROWS.forEach((d, i) => {
            if (rows.some((y) => y.key === d.key) || (d.key.startsWith('calc:') && !out.calcs.some((c) => `calc:${c.id}` === d.key)))
                return;
            const before = DEFAULT_ROWS.slice(0, i).reverse().find((p) => rows.some((y) => y.key === p.key));
            const at = before ? rows.findIndex((y) => y.key === before.key) + 1 : 0;
            rows.splice(at, 0, { ...d });
        });
        out.rows = rows;
    }
    else
        out.rows = out.rows.filter((r) => !r.key.startsWith('calc:') || out.calcs.some((c) => `calc:${c.id}` === r.key));
    // each calculation has a row (also when the rows were not given, as when the rows are reset: a calculation of the person's own keeps its row)
    for (const c of out.calcs) {
        if (out.rows.some((y) => y.key === `calc:${c.id}`))
            continue;
        const at = out.rows.findIndex((y) => SECTION_ROWS.includes(y.key));
        out.rows.splice(at < 0 ? out.rows.length : at, 0, { key: `calc:${c.id}`, on: true });
    }
    if (o.dp && typeof o.dp === 'object') {
        const d = o.dp;
        out.dp = { exact: dp(d.exact, 4), mw: dp(d.mw, 2), mz: dp(d.mz, 4), ea: dp(d.ea, 2) };
    }
    if (o.units && typeof o.units === 'object') {
        const u = o.units;
        if (u.temp === '°C' || u.temp === '°F' || u.temp === 'K')
            out.units.temp = u.temp;
        if (u.pressure === 'kPa' || u.pressure === 'mmHg' || u.pressure === 'Pa' || u.pressure === 'bar')
            out.units.pressure = u.pressure;
    }
    if (o.ribbon && typeof o.ribbon === 'object') {
        const r = o.ribbon;
        const line = (x) => (x === '' ? '' : isRow(x, out.calcs) && !SECTION_ROWS.includes(x) && x !== 'name' ? x : '');
        if (Array.isArray(r.lines))
            out.ribbon.lines = [line(r.lines[0]), line(r.lines[1]), line(r.lines[2])];
        if ('simple' in r)
            out.ribbon.simple = line(r.simple);
    }
    if (Array.isArray(o.descriptors)) {
        const list = [];
        for (const r of o.descriptors) {
            const x = r;
            if (!isDesc(x?.key, out.calcs) || list.some((y) => y.key === x.key))
                continue;
            // a line saved without its decimal places takes the line's own default (4 for m/z), not 2
            const def = DEFAULT_ANALYSIS.descriptors.find((d) => d.key === x.key)?.dp;
            list.push({ key: x.key, on: x.on === true, label: typeof x.label === 'string' ? cutAt(x.label, 40) : DESC_LABELS[x.key] ?? '', dp: x.dp === null || (x.dp === undefined && def === null) ? null : dp(x.dp, def ?? 2) });
        }
        // lines added to the program since: after the default line before them
        DEFAULT_ANALYSIS.descriptors.forEach((d, i) => {
            if (list.some((y) => y.key === d.key))
                return;
            const before = DEFAULT_ANALYSIS.descriptors.slice(0, i).reverse().find((x) => list.some((y) => y.key === x.key));
            list.splice(before ? list.findIndex((y) => y.key === before.key) + 1 : 0, 0, { ...d });
        });
        out.descriptors = list;
    }
    if (typeof o.autoName === 'boolean')
        out.autoName = o.autoName;
    if (typeof o.autoPubchem === 'boolean')
        out.autoPubchem = o.autoPubchem;
    if (o.labCalcLook === 'standard' || o.labCalcLook === 'compact' || o.labCalcLook === 'guided')
        out.labCalcLook = o.labCalcLook;
    return out;
}
// ---------------------------------------------------------------- the settings in use
let current = copy(DEFAULT_ANALYSIS);
const listeners = new Set();
export function analysisPrefs() {
    return current;
}
/** Use these settings (from Settings ▸ Analysis, the panel's gear, or a settings file); whatever shows them is told. */
export function setAnalysisPrefs(p) {
    current = parseAnalysisPrefs(JSON.parse(JSON.stringify(p)));
    for (const f of listeners)
        f();
}
export function onAnalysisPrefs(f) {
    listeners.add(f);
    return () => listeners.delete(f);
}
/** The calculation a row or descriptor key names. */
export function calcOf(p, key) {
    return key.startsWith('calc:') ? p.calcs.find((c) => `calc:${c.id}` === key) : undefined;
}
/** A free id for a new calculation. */
export function nextCalcId(p) {
    let n = 1;
    while (p.calcs.some((c) => c.id === String(n)))
        n++;
    return String(n);
}
/** The descriptors a new descriptor caption shows, in order. */
export function defaultDescriptors(p = current) {
    return p.descriptors.filter((d) => d.on).map((d) => d.key);
}
// ---------------------------------------------------------------- units
export function tempText(c, u) {
    const v = u === '°C' ? c : u === '°F' ? (c * 9) / 5 + 32 : c + 273.15;
    return `${Math.round(v)}${u === 'K' ? ' K' : ` ${u}`}`.replace('-', '−');
}
export function pressureText(kPa, u) {
    const v = u === 'kPa' ? kPa : u === 'mmHg' ? kPa / 0.133322 : u === 'Pa' ? kPa * 1000 : kPa / 100;
    // (from 99.5 two figures round up to 100, which toPrecision would write as 1.0e+2)
    const s = v >= 99.5 ? String(Math.round(v)) : v >= 0.1 ? v.toPrecision(2) : v.toExponential(1).replace('e', ' × 10^');
    return `${s.replace(/\^([+−-]?\d+)$/, (_, e) => '^' + e.replace('+', ''))} ${u === 'mmHg' ? 'mmHg' : u}`;
}
