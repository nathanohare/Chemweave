// Reads a PubChem compound record (PUG View JSON) into a CompoundRecord, keeping only values from
// sources whose terms allow reuse: HSDB, NIOSH, NOAA CAMEO, OSHA and DOE PAC (US government, public
// domain). Sources without a reuse licence (Haz-Map, ILO cards, NITE) are skipped. Used by
// scripts/kb/build-compounds.mjs, which builds the bundled tables. Plain functions, no imports to run.
/** Sources whose values may be shipped, in order of preference. */
export const OPEN_SOURCES = ['Hazardous Substances Data Bank (HSDB)', 'The National Institute for Occupational Safety and Health (NIOSH)', 'CAMEO Chemicals', 'Occupational Safety and Health Administration (OSHA)', 'PAC Chemical Database, U.S. Department of Energy'];
const SHORT = {
    'Hazardous Substances Data Bank (HSDB)': 'HSDB',
    'The National Institute for Occupational Safety and Health (NIOSH)': 'NIOSH',
    'CAMEO Chemicals': 'CAMEO',
    'Occupational Safety and Health Administration (OSHA)': 'OSHA',
    'PAC Chemical Database, U.S. Department of Energy': 'DOE PAC',
};
/** Every Information item under a heading, with its source's name. */
function items(record, heading) {
    const refs = new Map((record.Reference ?? []).map((r) => [r.ReferenceNumber, r]));
    const out = [];
    const walk = (s) => {
        for (const x of s.Section ?? []) {
            if (x.TOCHeading === heading)
                for (const i of x.Information ?? []) {
                    const ref = refs.get(i.ReferenceNumber ?? -1);
                    const v = i.Value ?? {};
                    const text = (v.StringWithMarkup ?? []).map((m) => m.String).join(' ').trim()
                        || (v.Number ? `${v.Number.join(', ')}${v.Unit ? ' ' + v.Unit : ''}` : '');
                    out.push({ source: ref?.SourceName ?? '', url: ref?.URL ?? '', name: i.Name ?? '', text });
                }
            walk(x);
        }
    };
    walk(record);
    return out;
}
const usable = (i) => OPEN_SOURCES.includes(i.source) && !!i.text && !/please visit/i.test(i.text);
/** Every value under a heading from the first open source that has one (several pKa values, say). */
function pickAll(record, heading, accept = () => true) {
    const all = items(record, heading).filter((i) => usable(i) && accept(i));
    for (const s of OPEN_SOURCES) {
        const mine = all.filter((i) => i.source === s);
        if (mine.length)
            return { text: [...new Set(mine.map((i) => i.text.replace(/\s+/g, ' ').trim()))].join('; ').slice(0, 240), source: SHORT[s] };
    }
    return null;
}
/** The first value from an open source, in order of preference (a test picks among several). */
function pick(record, heading, prefer = () => true, accept = () => true) {
    const all = items(record, heading).filter((i) => usable(i) && accept(i));
    for (const s of OPEN_SOURCES) {
        const mine = all.filter((i) => i.source === s);
        const best = mine.find(prefer) ?? mine[0];
        if (best)
            return { text: best.text.replace(/\s+/g, ' ').slice(0, 160), source: SHORT[s] };
    }
    return null;
}
const at25 = (i) => /25 ?°C|77 ?°F/.test(i.text);
/** A vapour pressure near room temperature, or one that names no temperature. */
const roomTemp = (i) => {
    if (/room temp/i.test(i.text))
        return true;
    const c = [...i.text.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*C/g)].map((m) => Number(m[1]));
    const f = [...i.text.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*F/g)].map((m) => Number(m[1]));
    const k = [...i.text.matchAll(/(\d+(?:\.\d+)?)\s*K\b/g)].map((m) => Number(m[1]));
    if (!c.length && !f.length && !k.length)
        return true;
    return c.some((t) => t >= 15 && t <= 30) || f.some((t) => t >= 59 && t <= 86) || k.some((t) => t >= 288 && t <= 303);
};
/** A CompoundRecord from a compound's PubChem record and computed properties. */
export function compoundRecordFrom(c) {
    const rec = c.view;
    return {
        name: c.name,
        cid: c.cid,
        formula: c.formula ?? null,
        mw: c.mw ? Number(c.mw) : null,
        smiles: c.smiles ?? null,
        vp: pick(rec, 'Vapor Pressure', at25, roomTemp),
        bp: pick(rec, 'Boiling Point', (i) => /760|°C/.test(i.text)),
        mp: pick(rec, 'Melting Point', (i) => /°C/.test(i.text)),
        density: pick(rec, 'Density', (i) => /g\/cu cm|g\/mL|g\/cm3/i.test(i.text)),
        flash: pick(rec, 'Flash Point', (i) => /°C/.test(i.text)),
        // for the pKa in Water table
        pka: pickAll(rec, 'Dissociation Constants', (i) => /pK|\d/.test(i.text)),
    };
}
/** True when an open source gave a physical constant for the Physical Constants table. */
export function hasConstants(r) {
    return !!(r.mp || r.bp || r.density || r.flash || r.vp);
}
