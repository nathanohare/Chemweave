// Import SI, spectra (SPEC §13u.8): which compound each spectrum of an imported SI belongs to and
// what it is (¹H, ¹³C, …), from a Word file's embedded MestReNova spectra or a PDF's spectrum
// pages (SI Assistant's si_import_spectra.py).
//
// * Word: an Mnova object is stored with the picture Word shows of it (an EMF, converted like a
//   pasted Mnova spectrum). Its compound is, in this order: the one whose peak report its printed
//   peak labels clearly fit; the one a header picture next to it names (Mnova's structure + ID +
//   title); the one whose ID labels a ChemDraw drawing grouped with it, else whose structure is
//   drawn there, else the compound whose text the group is in (not when its peaks contradict it).
// * PDF: each spectrum page is cut at its headers ("2a — ¹H NMR (500 MHz, CDCl₃)", "¹H NMR of 2"),
//   one picture per spectrum; the compound is the ID in the header, else the only compound label
//   on the page.
// * The nucleus comes from a header or title naming it, else from the ppm axis (its range).
//
// What can't be matched is listed (cid "") for the user to assign in the review window.
import { readChemdrawObject } from '../io/chemdraw-object';
import { peaks as reportPeaks } from './nmr';
import { plainMinus } from '../chem/nmr/peak-details';
import { reportNucleus } from './fields';
import { headerEnd } from './blocks';
import { drawingLabels, drawingStructures } from './si-import-structures';
import { linePlain, toLines } from './si-import-read';
import { guarded, notAfter } from '../regex-behind';
import { twoD } from './spectrum-2d';
// a nucleus or another spectrum type named in a header or title
// (the mass number in plain or superscript digits: "1H NMR" or "¹H NMR"; decoupled nuclei and dashes as si-import.ts NMR_HEAD)
const NUCLEUS_SRC = String.raw `(?<mass>[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s*(?<el>[A-Z][a-z]?)(?:\s*\{\s*(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*)?[A-Z][a-z]?(?:\s*,\s*(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*)?[A-Z][a-z]?)*\s*\})?(?:\s*(?:[-‐‑−]\s*)?|[–—]\s?|\s[–—]\s?(?=NMR\s?[(:]))NMR\b`;
const TWO_D_SRC = String.raw `\b(?:2D\s+NMR|COSY|HSQC|HMBC|HMQC|NOESY|ROESY|TOCSY)\b`;
const HPLC_SRC = String.raw `\b(?:HPLC|SFC|chromatogram)\b`;
const IR_SRC = String.raw `\bIR\s+spectrum\b|\bFT-?IR\b`;
// (a nucleus does not start inside a word or a brace)
const NUCLEUS = notAfter(new RegExp(NUCLEUS_SRC), /[\w{]/);
const TWO_D = new RegExp(TWO_D_SRC);
const HPLC = new RegExp(HPLC_SRC, 'i');
const IR = new RegExp(IR_SRC);
/** A spectrum's header line (any of the above). */
export const HEADER = guarded(new RegExp(`${TWO_D_SRC}|${NUCLEUS_SRC}|${HPLC_SRC}|${IR_SRC}`, 'i'), (m, s) => m.groups.mass === undefined || m.index === 0 || !/[\w{]/.test(s[m.index - 1]));
const OWN_TYPES = ['1H', '13C', '19F', '31P', '11B'];
const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const plainDigits = (s) => s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUPERSCRIPT_DIGITS.indexOf(c)));
export const newSpectrum = (kind, data, type, extra = {}) => ({ kind, data, type, cid: '', where: '', title: '', how: '', keep: true, shows_structure: false, ...extra });
/** The spectrum type a header or title names ('' if none). */
export function typeFromText(text) {
    // ("1D NOESY" is a 1-D proton experiment: the file-name guess's list, twoD)
    const m = NUCLEUS.exec(text);
    if (m) {
        // (the first nucleus named wins; "2D NMR" read as one is not deuterium but a 2-D spectrum, and "2d NMR" is compound 2d's)
        if (plainDigits(m.groups.mass) === '2' && m.groups.el === 'D' && twoD(text.slice(m.index)))
            return '2D NMR';
        const nucleus = `${plainDigits(m.groups.mass)}${m.groups.el}`;
        return OWN_TYPES.includes(nucleus) ? nucleus : 'Other NMR';
    }
    if (TWO_D.test(text)) {
        if (twoD(text))
            return '2D NMR';
        // (a 1-D experiment of another nucleus named with no "NMR", "19F 1D NOESY": its nucleus; else a proton's)
        // (the first of the nuclei it names that has a type of its own: "400 MHz 19F 1D NOESY" is 19F, not "400M")
        for (const m of text.matchAll(/(?:^|[^\w{])([\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s*([A-CE-Z][a-z]?)(?![a-z])/g)) {
            const nucleus = `${plainDigits(m[1])}${m[2]}`;
            if (OWN_TYPES.includes(nucleus))
                return nucleus;
        }
        return '1H';
    }
    if (HPLC.test(text))
        return 'HPLC/SFC';
    if (IR.test(text))
        return 'IR';
    return '';
}
/** ¹H or ¹³C (or ¹⁹F) from the numbers on a ppm axis: their range. */
export function typeFromAxis(numbers) {
    if (numbers.length < 3)
        return '';
    const lo = Math.min(...numbers), hi = Math.max(...numbers);
    if (lo >= -3 && hi <= 16)
        return '1H';
    if (lo >= -20 && hi >= 90 && hi <= 260)
        return '13C';
    if (lo <= -40 && hi <= 20)
        return '19F';
    return '';
}
const utf16 = new TextDecoder('utf-16le');
/** Each EMF record: [type, offset, size]. */
function* records(data) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let pos = 0; pos + 8 <= data.length;) {
        const kind = v.getUint32(pos, true), size = v.getUint32(pos + 4, true);
        if (size < 8 || pos + size > data.length)
            return;
        yield [kind, pos, size, v];
        pos += size;
    }
}
/** The text of an EMR_EXTTEXTOUTW record (null if it holds none). */
function recordText(data, v, pos, size) {
    const chars = v.getUint32(pos + 44, true), off = v.getUint32(pos + 48, true);
    if (!(chars > 0 && chars < 4096 && off + 2 * chars <= size))
        return null;
    return utf16.decode(data.subarray(pos + off, pos + off + 2 * chars));
}
/** The texts an EMF draws (its EMR_EXTTEXTOUTW records), in order. */
export function emfTexts(data) {
    const out = [];
    for (const [kind, pos, size, v] of records(data)) {
        if (kind === 84 && size >= 76) {
            const t = recordText(data, v, pos, size);
            if (t !== null)
                out.push(t);
        }
    }
    return out;
}
/**
 * The peak positions printed on a spectrum picture (EMF): Mnova and most NMR programs write them
 * above the peaks, turned by 90°, a character at a time. Characters standing one above the other
 * form one label ("39.52"), read upwards (or downwards for text turned the other way).
 */
export function emfPeaks(data) {
    const fonts = new Map();
    let current = [0, 10];
    const chars = [];
    for (const [kind, pos, size, v] of records(data)) {
        if (kind === 82 && size >= 32) { // EMR_EXTCREATEFONTINDIRECTW
            const handle = v.getUint32(pos + 8, true), height = v.getInt32(pos + 12, true), escapement = v.getInt32(pos + 20, true);
            fonts.set(handle, [escapement, Math.abs(height) || 10]);
        }
        else if (kind === 37 && size >= 12) { // EMR_SELECTOBJECT
            const f = fonts.get(v.getUint32(pos + 8, true));
            if (f)
                current = f;
        }
        else if (kind === 84 && size >= 76 && (current[0] === 900 || current[0] === 2700)) { // EMR_EXTTEXTOUTW
            const t = recordText(data, v, pos, size);
            if (t !== null)
                chars.push([v.getInt32(pos + 36, true), v.getInt32(pos + 40, true), current[0], t]);
        }
    }
    if (!chars.length)
        return [];
    const height = fonts.size ? Math.max(...[...fonts.values()].map((f) => f[1])) : 10;
    chars.sort((a, b) => a[0] - b[0]);
    const columns = [];
    for (const c of chars) {
        const last = columns[columns.length - 1];
        if (last && Math.abs(c[0] - last[last.length - 1][0]) <= height * 0.4)
            last.push(c);
        else
            columns.push([c]);
    }
    const out = [];
    for (const col of columns) {
        const upward = col[0][2] === 900;
        const text = [...col].sort((a, b) => (upward ? b[1] - a[1] : a[1] - b[1])).map((c) => c[3]).join('');
        const m = /^\s*(-?\d{1,3}\.\d{1,3})/.exec(plainMinus(text.trim()));
        if (m)
            out.push(Number(m[1]));
    }
    return out;
}
/**
 * How well a spectrum's peaks fit a peak report (0–1): mostly the share of the report's peaks
 * found in the spectrum (a range "7.38 – 7.29" counts if any peak is in it), a little the share
 * of the spectrum's peaks the report explains.
 */
export function matchScore(peaks, report, kind) {
    if (peaks.length < 3)
        return 0;
    const reported = parsedReport(report);
    if (!reported.length)
        return 0;
    const tol = kind === '13C' ? 0.06 : kind === '19F' ? 0.15 : 0.02;
    const spans = reported.map((p) => {
        const [lo, hi] = p.end !== null ? [p.shift, p.end] : [p.shift, p.shift];
        return [Math.min(lo, hi) - tol, Math.max(lo, hi) + tol];
    });
    const found = spans.filter(([lo, hi]) => peaks.some((x) => lo <= x && x <= hi)).length;
    const explained = peaks.filter((x) => spans.some(([lo, hi]) => lo <= x && x <= hi)).length;
    return 0.75 * found / spans.length + 0.25 * explained / peaks.length;
}
const reportsOf = (c, kind) => (c?.values.nmr ?? []).filter((r) => typeof r.nucleus === 'string' && reportNucleus(r.nucleus) === kind).map((r) => r.text ?? '');
/** Each report's peaks, read once (every spectrum of an import is matched against every report). */
const parsedReports = new Map();
function parsedReport(report) {
    let got = parsedReports.get(report);
    if (!got) {
        if (parsedReports.size >= 5000)
            parsedReports.clear();
        got = reportPeaks(report);
        parsedReports.set(report, got);
    }
    return got;
}
/** [the compound whose report of this nucleus the peaks fit clearly best, its score]; ['', 0] when none fits well or two fit about as well. */
export function bestByPeaks(peaks, kind, compounds) {
    const scored = [];
    for (const c of compounds) {
        const reports = reportsOf(c, kind);
        if (reports.length)
            scored.push([Math.max(...reports.map((t) => matchScore(peaks, t, kind))), c.cid]);
    }
    scored.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
    if (!scored.length || scored[0][0] < 0.6)
        return ['', 0];
    if (scored.length > 1 && scored[0][0] - scored[1][0] < 0.1)
        return ['', 0];
    return [scored[0][1], scored[0][0]];
}
function axisNumbers(texts) {
    const out = [];
    for (let t of texts) {
        t = plainMinus(t.trim());
        if (/^-?\d{1,3}(?:\.\d{1,2})?$/.test(t))
            out.push(Number(t));
    }
    return out;
}
const AXIS_WORDS = new Set(['ppm', 'f1 (ppm)', 'δ (ppm)', 'min', 'time (min)']);
/** Whether a picture (EMF) is a spectrum: it has an axis (in ppm, or several numbers in a row along it, as a chromatogram's minutes). */
export function isSpectrumPicture(data) {
    const texts = emfTexts(data);
    if (texts.some((t) => AXIS_WORDS.has(t.trim().toLowerCase())))
        return true;
    return axisNumbers(texts).length >= 5;
}
/** [type, title] of a MestReNova picture: a title naming the nucleus, else its axis. */
export function typeOfEmf(data) {
    const texts = emfTexts(data);
    for (const t of texts) {
        const found = typeFromText(t);
        if (found)
            return [found, t.trim()];
    }
    const found = typeFromText(texts.join(' '));
    if (found)
        return [found, ''];
    // the axis: the tick labels are the numbers printed before "ppm"
    const at = texts.indexOf('ppm');
    return [typeFromAxis(axisNumbers(at >= 0 ? texts.slice(0, at) : texts)) || 'Other NMR', ''];
}
// ---------------------------------------------------------------------- Word
/**
 * What tells two structures apart, as keys that match when the structures are the same: the
 * InChIKey, else its pieces' SMILES. Its first block (the connectivity) matches too when either side
 * has no stereo or isotope layer, so a drawing without wedges matches its compound drawn with them
 * and the other way round, while two drawings with stereo must have the same full key, so an
 * enantiomer never matches the other. (The InChIKey's second block holds the stereo and isotope
 * layers, UHFFFAOY when there are none: IUPAC InChI Technical Manual, InChIKey.) `drawn`: the keys
 * of a drawing, looked up among those of the compounds (drawn false).
 */
function structureKeys(f, drawn) {
    if (!f)
        return [];
    if (f.inchikey) {
        const first = f.inchikey.slice(0, 14), flat = f.inchikey.slice(15, 23) === 'UHFFFAOY';
        // a compound gives "any:" (found by a flat drawing) and, when flat, "flat:" (found by any drawing)
        if (!drawn)
            return [f.inchikey, `any:${first}`, ...(flat ? [`flat:${first}`] : [])];
        return [f.inchikey, flat ? `any:${first}` : `flat:${first}`];
    }
    const smiles = f.pieces.map((p) => p.smiles).sort().join('.');
    return smiles ? [smiles] : [];
}
/** The MestReNova spectra of a Word SI (the plan's objects), each with its compound if it could be told. */
export async function wordSpectra(plan, tools) {
    const objects = plan.objects;
    const known = new Set(plan.compounds.map((c) => c.cid));
    const owner = new Map();
    plan.compounds.forEach((c, k) => { for (const o of plan.own_objects[k] ?? [])
        owner.set(o, c.cid); });
    const withStructure = plan.compounds.filter((c) => c.structure);
    const compoundFacts = withStructure.length ? await tools.facts(withStructure.map((c) => c.structure)) : [];
    const byStructure = new Map();
    withStructure.forEach((c, i) => { for (const k of structureKeys(compoundFacts[i] ?? null, false)) {
        if (!byStructure.has(k))
            byStructure.set(k, new Set());
        byStructure.get(k).add(c.cid);
    } });
    const headers = pairedHeaders(objects, known);
    const groups = new Map();
    for (const o of objects) {
        const key = o.group ?? o;
        if (!groups.has(key))
            groups.set(key, []);
        groups.get(key).push(o);
    }
    const out = [];
    let number = 0;
    for (const members of groups.values()) {
        number++;
        // (an Mnova page can hold just a molecule: without an axis it is no spectrum)
        const spectra = members.filter((o) => o.kind === 'mnova' && o.picture && isSpectrumPicture(o.picture));
        if (!spectra.length)
            continue;
        let cid = '', how = '';
        const labels = new Set();
        const mols = [];
        for (const d of members) {
            if (d.kind !== 'chemdraw' || !d.cdx)
                continue;
            let cdxml;
            try {
                cdxml = readChemdrawObject(d.cdx, undefined, { pictures: false }).text;
            }
            catch {
                continue;
            }
            for (const l of drawingLabels(cdxml))
                if (known.has(l))
                    labels.add(l);
            for (const s of drawingStructures(cdxml, tools))
                if (s.atoms > 1 && !s.listed)
                    mols.push(s.molblock);
        }
        const drawnKeys = new Set();
        if (mols.length)
            (await tools.facts(mols)).forEach((f) => { for (const k of structureKeys(f ?? null, true))
                drawnKeys.add(k); });
        const types = spectra.map((o) => typeOfEmf(o.picture)[0]);
        const unambiguous = types.length === new Set(types).size; // (at most one spectrum per nucleus)
        const labeled = labels.size === 1 && unambiguous;
        if (labeled) {
            [cid, how] = [[...labels][0], 'by the ID under the structure next to it'];
        }
        else {
            // (the same structure first; only when none has it, the same connectivity with one side drawn without stereo)
            const found = (partial) => new Set([...drawnKeys].filter((k) => /^(?:any|flat):/.test(k) === partial).flatMap((k) => [...(byStructure.get(k) ?? [])]));
            let matches = found(false);
            if (!matches.size)
                matches = found(true);
            if (matches.size === 1)
                [cid, how] = [[...matches][0], 'by the structure drawn next to it'];
            else {
                const owners = new Set(members.filter((o) => owner.has(o)).map((o) => owner.get(o)));
                if (owners.size === 1)
                    [cid, how] = [[...owners][0], 'it is in the compound’s text'];
            }
        }
        for (const o of spectra) {
            let [kind, title] = typeOfEmf(o.picture);
            // The peaks decide when they clearly fit one compound's report; the drawing next to it
            // only when they can't tell (no peaks printed, no such report).
            const peaks = emfPeaks(o.picture);
            const [byPeaks, score] = bestByPeaks(peaks, kind, plan.compounds);
            let head = headers.get(o) ?? null;
            if (head && !head.sameGroup && cid && labeled && head.cid !== cid)
                head = null; // (the ID in its own group beats a neighbor's header)
            if (head && !title)
                title = head.title;
            let ownCid, ownHow;
            if (byPeaks) {
                ownCid = byPeaks;
                ownHow = `its peaks fit the ${kind} NMR report of ${byPeaks} (${Math.round(score * 100)}%)`;
                if (head && head.cid !== byPeaks)
                    ownHow += `; the header next to it says ${head.cid}: check it`;
            }
            else if (head) {
                [ownCid, ownHow] = [head.cid, `by the header next to it (${head.cid})`];
            }
            else {
                [ownCid, ownHow] = [cid, how];
                // A drawing next to it is weaker evidence than peaks: not when its compound has a
                // report of this nucleus that the peaks don't fit.
                const reports = reportsOf(plan.compounds.find((c) => c.cid === cid), kind);
                if (cid && peaks.length >= 3 && reports.length && Math.max(...reports.map((t) => matchScore(peaks, t, kind))) < 0.5)
                    [ownCid, ownHow] = ['', ''];
            }
            if (!kind)
                kind = 'Other NMR';
            out.push(newSpectrum('emf', o.picture, kind, { cid: ownCid, where: `spectrum group ${number}`, title, how: ownHow }));
        }
    }
    settle(out);
    return out;
}
/**
 * {spectrum object: its header} from the header pictures next to the spectra: a picture that is
 * no spectrum but writes a compound's ID (and usually a title, "¹H NMR (CDCl3, 500 MHz)"), e.g.
 * an Mnova page holding the structure, the ID and the title above the spectrum. Each header goes
 * to the nearest spectrum of its type within three objects of it (in the same group first), each
 * spectrum to one header.
 */
function pairedHeaders(objects, known) {
    const spectraAt = [];
    const heads = [];
    objects.forEach((o, i) => {
        if ((o.kind !== 'mnova' && o.kind !== 'other') || !o.picture)
            return;
        if (isSpectrumPicture(o.picture)) {
            spectraAt.push(i);
            return;
        }
        const raw = emfTexts(o.picture);
        const texts = raw.map((t) => t.trim());
        const ids = texts.filter((t) => known.has(t));
        if (new Set(ids).size !== 1)
            return;
        heads.push([i, ids[0], typeFromText(texts.join(' ').replace(/(\d)\s+([A-Z])/g, '$1$2')), titleOf(raw)]);
    });
    const pairs = [];
    for (const [hi, cid, kind, title] of heads) {
        for (const si of spectraAt) {
            if (Math.abs(si - hi) > 3)
                continue;
            const skind = typeOfEmf(objects[si].picture)[0];
            if (kind && skind && kind !== skind)
                continue;
            pairs.push([objects[si].group !== objects[hi].group, Math.abs(si - hi), hi, si, cid, kind, title]);
        }
    }
    pairs.sort((a, b) => Number(a[0]) - Number(b[0]) || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    const out = new Map();
    const usedH = new Set(), usedS = new Set();
    for (const [otherGroup, , hi, si, cid, kind, title] of pairs) {
        if (usedH.has(hi) || usedS.has(si))
            continue;
        usedH.add(hi);
        usedS.add(si);
        out.set(objects[si], { cid, type: kind, title, sameGroup: !otherGroup });
    }
    return out;
}
/** "1H NMR (CDCl3, 500 MHz)" from a header's pieces of text (as drawn: their own spaces kept). */
function titleOf(texts) {
    const all = texts.join('');
    const m = /[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s*[A-Z][a-z]?(?:\{[^}]*\})?[\s\-‐‑–—−]*NMR\s*\([^)]*\)/.exec(all);
    if (!m)
        return '';
    // (to the bracket that closes the header's, after a solvent with brackets of its own: "((CD3)2SO, 500 MHz)")
    const from = m[0].indexOf('('), header = all.slice(m.index, m.index + from + 200), close = headerEnd(header, from);
    return (close >= 0 ? header.slice(0, close + 1) : m[0]).replace(/\s+/g, ' ').trim();
}
/**
 * A compound that has a spectrum matched by its peaks for a nucleus doesn't also get one of that
 * nucleus by a drawing next to it only (that one is someone else's). Two matched by their peaks
 * are both kept, with a note (the SI may hold it twice).
 */
function settle(spectra) {
    const byPeaks = new Set(spectra.filter((s) => s.cid && (s.how ?? '').startsWith('its peaks')).map((s) => `${s.cid}\n${s.type}`));
    for (const s of spectra)
        if (s.cid && !(s.how ?? '').startsWith('its peaks') && byPeaks.has(`${s.cid}\n${s.type}`)) {
            s.cid = '';
            s.how = '';
        }
    const count = new Map();
    for (const s of spectra)
        if (s.cid)
            count.set(`${s.cid}\n${s.type}`, (count.get(`${s.cid}\n${s.type}`) ?? 0) + 1);
    for (const s of spectra) {
        const n = s.cid ? count.get(`${s.cid}\n${s.type}`) : 0;
        if (n > 1)
            s.how += ` (${s.cid} has ${n} ${s.type} spectra: uncheck the ones you don't want)`;
    }
}
// ---------------------------------------------------------------------- PDF
// STEREO (si-import.ts) without its "?", ending the text before the ID, itself not inside a word
const STEREO_BEFORE = /(?:^|[^\w-])(?:\((?:[RSEZ](?:,\s*[RSEZ])*|rac|ent|±|[+−-])\)-|rac-|ent-|\(±\)-)$/;
const WORDLIKE = /[\w-]/;
const ID_THEN_NUCLEUS = /^\d{1,3}[A-Z]/;
// a figure's, scheme's, table's or page's number written before the place ("Figure S1", "Fig. 2", "page S5"): not an ID
const NUMBERED_BEFORE = /(?:^|[^\w])(?:Figures?|Figs?\.?|Schemes?|Tables?|Charts?|Pages?|pp?\.)\s*$/i;
// a nucleus after a number ID, perhaps with a space ("1H NMR", "1 H NMR", "13 C{1H} NMR"): the number is its mass, not an ID
const NUCLEUS_AFTER = /^\s?[A-Z][a-z]?(?:\s*\{[^}]*\})?[\s\-‐‑–—−]*NMR\b/;
/**
 * Where compound ID `cid` is written in `text` on its own (found by a plain text search, not a
 * pattern made from the ID): not inside a word, or after its stereo prefix ("(±)-3", "(S)-2a",
 * "rac-5", which is not part of the ID), and followed by the end, a character not of a word, or a
 * nucleus run on ("9a13C NMR").
 */
function idPlaces(text, cid) {
    const out = [];
    for (let at = text.indexOf(cid); at >= 0; at = text.indexOf(cid, at + 1)) {
        const end = at + cid.length;
        const after = end >= text.length || !WORDLIKE.test(text[end]) || ID_THEN_NUCLEUS.test(text.slice(end));
        const before = at === 0 || !WORDLIKE.test(text[at - 1]) || STEREO_BEFORE.test(text.slice(Math.max(0, at - 40), at));
        if (after && before && !NUMBERED_BEFORE.test(text.slice(Math.max(0, at - 12), at)))
            out.push(at);
    }
    return out;
}
/** The first compound ID in a header ("2a — 1H NMR…", "1H NMR of 2", "9a13C NMR"). */
export function findId(text, ids) {
    let best = null;
    for (const cid of ids) {
        if (!cid)
            continue;
        for (const index of idPlaces(text, cid)) {
            const end = index + cid.length;
            // not the nucleus itself ("1H", "13C": an ID "1" or "13" must not match there)
            if ((/^[A-Z][a-z]?\b/.test(text.slice(end)) || NUCLEUS_AFTER.test(text.slice(end))) && /^\d+$/.test(cid))
                continue;
            if (!best || index < best[0] || (index === best[0] && cid.length > best[1].length))
                best = [index, cid];
        }
    }
    return best ? best[1] : '';
}
/** The spectra on a PDF SI's spectrum pages: each page cut at its headers (one picture per spectrum, trimmed to its ink), with the compound the header names. */
export async function pdfSpectra(pdf, plan, pages, progress) {
    const ids = plan.compounds.map((c) => c.cid).sort((a, b) => b.length - a.length);
    const out = [];
    for (let k = 0; k < pages.length; k++) {
        const n = pages[k];
        if (progress?.(k, pages.length) === false)
            return out; // (stopped)
        let spans, size;
        try {
            spans = await pdf.spans(n);
            size = await pdf.size(n);
        }
        catch {
            continue;
        }
        const [width, height] = size;
        const lines = toLines(spans);
        const headers = lines.filter((L) => { const t = linePlain(L); return HEADER.test(t) && t.length < 160; });
        // (each different short line once)
        const pageIds = new Set([...new Set(lines.map((L) => linePlain(L)))].filter((t) => /^[\w′'\-\s()±+−,]{1,40}$/.test(t)).map((t) => findId(t, ids)).filter(Boolean));
        const left = spans.length ? Math.min(...spans.map((s) => s.x0)) : 36;
        const right = spans.length ? Math.max(...spans.map((s) => s.x1)) : 576;
        const bottomText = lines.filter((L) => L.base > 0.9 * height); // (page numbers, footers)
        const pageBottom = bottomText.length ? Math.min(...bottomText.map((L) => L.base - L.size)) : height - 20;
        const heads = headers.length ? headers : [null];
        for (let h = 0; h < heads.length; h++) {
            const head = heads[h];
            const title = head ? linePlain(head).replace(/\s*([—–])\s*/g, ' $1 ') : ''; // ("2a — ¹H NMR": a superscript's space is easily lost)
            const top = head ? head.base + 0.3 * head.size : 20;
            const next = heads[h + 1];
            const end = next ? next.base - next.size - 2 : pageBottom - 2;
            if (end - top < 60)
                continue;
            let cut = null;
            try {
                cut = await pdf.cut(n, [Math.max(0, left - 6), top, Math.min(width, right + 6), end]);
            }
            catch {
                cut = null;
            }
            if (!cut)
                continue;
            let cid = title ? findId(title, ids) : '';
            let how = cid ? 'by the ID in its header' : '';
            if (!cid && pageIds.size === 1)
                [cid, how] = [[...pageIds][0], 'by the compound label on its page'];
            out.push(newSpectrum('pdf', cut.data, typeFromText(title) || 'Other NMR', { cid, where: `page ${n}`, title, how, shows_structure: true, ext: cut.ext }));
        }
    }
    progress?.(pages.length, pages.length);
    return out;
}
