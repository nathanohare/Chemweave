// Figure, table and scheme labels of an SI project, as Chem SI Assistant works them out (its
// core/labels.py, SPEC §13k.5a): numbered in the order the items appear in the SI (General
// Information, then every section in tree order; a Data section's scheme pages that show their
// label, the files its compounds show "Inline with compound" and the X-ray structures under
// them), with the rules of Project settings ▸ Labels. A label typed over still uses up its
// number. Each item says where it is ("Optimization ▸ 3a"), so two items with the same label
// can be reported (project-warnings.ts). The compiler numbers its labels the same way.
import { textBlockName } from './front-layout';
import { compoundName, fieldsOf, valuesOf } from './project';
import { displayId } from './compound-ids';
import { fieldDef, partText } from './fields';
import { parseMarkup } from './markup';
import { ownValue, tableFile } from './tables';
import { schemeLayout } from './scheme-draw';
import { countText } from './heading-format';
export const LABEL_KINDS = ['figure', 'table', 'scheme'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const dict = (v) => (isObj(v) ? v : {});
/** Python's str(v or ''): what SI Assistant makes of a hand-edited value that is not text. */
const pyText = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? (v ? String(v) : '') : v === true ? 'True' : '');
/** Capitals and runs of spaces ignored, as SI Assistant compares labels. */
export const labelKey = (s) => s.split(/\s+/).filter(Boolean).join(' ').toLowerCase();
/** The rule in effect for each kind (Project settings ▸ Labels; a figure's word follows the journal style). */
export function labelRules(settings) {
    const journal = typeof settings.journal_style === 'string' ? settings.journal_style : 'ACS';
    const raw = dict(settings.labels);
    const out = {};
    for (const kind of LABEL_KINDS) {
        const rule = { word: kind === 'figure' && journal === 'RSC' ? 'Fig.' : kind[0].toUpperCase() + kind.slice(1), prefix: 'S', style: '1' };
        const stored = dict(raw[kind]);
        if (typeof stored.word === 'string')
            rule.word = stored.word.trim();
        if (typeof stored.prefix === 'string')
            rule.prefix = stored.prefix.trim();
        if (typeof stored.style === 'string' && ['1', 'I', 'i', 'a'].includes(stored.style))
            rule.style = stored.style;
        out[kind] = rule;
    }
    return out;
}
/** "Table S2" for the second table. */
export function autoLabel(rule, n) {
    const number = rule.prefix + countText(n, rule.style);
    return rule.word ? `${rule.word} ${number}` : number;
}
export function textObjects(text) {
    return parseMarkup(text).flatMap((p) => (p.figure ? [{ kind: 'figure', id: p.figure }] : p.table ? [{ kind: 'table', id: p.table }] : p.image ? [{ kind: 'image', id: p.image }] : []));
}
async function readJson(p, rel) {
    const t = await p.folder.readText(rel);
    if (t === null)
        return null;
    try {
        return JSON.parse(t);
    }
    catch {
        return null;
    }
}
/** Whether a compound's attached file is printed as a figure with it ("Inline with compound", with a file name). */
export function isInlineFigure(item) {
    return isObj(item) && ('placement' in item ? item.placement : 'inline') === 'inline' && !!partText(item.file);
}
/**
 * Every figure, table and scheme label of the project, in document order. `live` ({owner key:
 * text}) uses a text being edited instead of the saved one.
 */
export async function computeLabels(p, live = {}, report) {
    const rules = labelRules(p.settings);
    const counters = { figure: 0, table: 0, scheme: 0 };
    const items = [];
    const add = (kind, id, owner, index, custom, where, place) => {
        const auto = autoLabel(rules[kind], ++counters[kind]);
        const typed = pyText(custom).trim();
        items.push({ kind, id, owner, index, auto, custom: typed, label: typed || auto, where, place });
    };
    const textOwner = async (key, name, folder, text, figures, place) => {
        const found = textObjects(key in live ? live[key] : text);
        const figs = found.some((o) => o.kind === 'figure') ? await figures() : {};
        for (let index = 0; index < found.length; index++) {
            const o = found[index];
            if (o.kind === 'table') {
                const t = await readJson(p, await tableFile(p.folder, folder, o.id));
                add('table', o.id, key, index, isObj(t) ? t.label : '', name, place);
            }
            else
                add('figure', o.kind === 'figure' ? o.id : '', key, index, o.kind === 'figure' ? dict(ownValue(figs, o.id)).label : '', name, place);
        }
    };
    const xray = (s, where) => {
        if (!s.data.file)
            return;
        add('figure', s.id, s.id, 0, s.data.label, where, ['section', s.id]);
        if (!('table' in s.data) || s.data.table)
            add('table', s.id + '#table', s.id, 1, s.data.table_label, where, ['section', s.id]);
    };
    const inlineFiles = (c, where) => {
        let index = 0;
        for (const e of fieldsOf(c)) {
            const def = fieldDef(e);
            if (!def || def.kind !== 'attachments' || def.key === 'spectra')
                continue;
            const list = valuesOf(c)[def.key];
            for (const item of Array.isArray(list) ? list : []) {
                if (!isInlineFigure(item))
                    continue;
                const x = item;
                add('figure', typeof x.id === 'string' ? x.id : typeof x.id === 'number' ? String(x.id) : '', c.id, index++, x.label, where, ['compound', c.id]);
            }
        }
    };
    await textOwner('general', textBlockName(p.settings), 'front', await p.readFrontText('general'), () => p.ownerFigures('general'), ['front', 'general']);
    for (const s of p.sections) {
        if (s.type === 'text')
            await textOwner(s.id, s.name, s.folder, s.id in live ? '' : await p.readSectionText(s), () => p.ownerFigures(s), ['section', s.id]);
        else if (s.type === 'xray')
            xray(s, s.name);
        else if (s.type === 'data') {
            report ??= p.idReport();
            for (const entry of s.items) {
                const name = pyText(entry.data.name) || 'Scheme';
                if (entry.kind === 'scheme' && schemeLayout(dict(p.settings.schemes), dict(dict(entry.data.editor).layout)).show_label) {
                    add('scheme', entry.id, entry.id, 0, entry.data.label, `${s.name} ▸ ${name}`, ['scheme', entry.id]);
                }
                for (const c of entry.kind === 'scheme' ? entry.children : [entry]) {
                    const shown = displayId(report, c.id);
                    const cname = compoundName(c);
                    inlineFiles(c, `${s.name} ▸ ${shown}` + (cname ? ` (${cname})` : ''));
                    for (const x of p.anchored.get(c.id) ?? [])
                        xray(x, `${s.name} ▸ ${shown} ▸ ${x.name}`);
                }
            }
        }
    }
    const byId = new Map();
    const groups = new Map();
    for (const item of items) {
        if (item.id && !byId.has(item.id))
            byId.set(item.id, item);
        const k = labelKey(item.label);
        groups.set(k, [...(groups.get(k) ?? []), item]);
    }
    const duplicates = new Map();
    for (const group of groups.values())
        if (group.length > 1)
            duplicates.set(group[0].label, group);
    return { items, byId, duplicates };
}
