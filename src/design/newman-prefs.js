// Settings ▸ Newman Projections: how projections look (the circle, the bonds, and how the largest,
// middle and smallest group on each atom are written) and the defaults for torsion energy charts.
// Kept apart from the drawing code so the settings file can read them.
export const EYE_STYLES = ['plain', 'inner', 'pupil', 'almond', 'lashes'];
/** How projections drawn before these settings existed look: a solid black arc and the plain eye. */
export const OLD_RING_ARC = { line: 'solid', color: '#000000', bonds: false };
export const NEWMAN_LOOK = {
    radius: 0.62,
    reach: 0.78,
    offset: 12,
    dot: false,
    dotSize: 1.6,
    ranks: [
        { color: '#e00000', bold: false, italic: false, bond: false },
        { color: '#000000', bold: false, italic: false, bond: false },
        { color: '#000000', bold: false, italic: false, bond: false },
    ],
    arc: { line: 'dashed', color: '#808080', bonds: false },
    eye: 'pupil',
    ideal: true,
    text: { auto: true },
    wedges: true,
    rs: false,
};
export const DEFAULT_NEWMAN_PREFS = {
    look: NEWMAN_LOOK,
    kind: 'newman',
    mark: true,
    markColor: '#1a56db',
    method: 'mmff',
    chart: { unit: 'kcal/mol', insets: 'all', names: 'textbook', barriers: true, barrierColor: '#1a56db', layout: 'rows' },
};
const isColour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const pick = (v, ok, d) => (ok.includes(v) ? v : d);
/** Newman settings read back from storage, anything missing or wrong taken from the defaults. */
export function parseNewmanPrefs(raw) {
    const r = (raw && typeof raw === 'object' ? raw : {});
    const D = DEFAULT_NEWMAN_PREFS, l = (r.look && typeof r.look === 'object' ? r.look : {});
    const ranks = D.look.ranks.map((d, i) => {
        const x = (Array.isArray(l.ranks) && l.ranks[i] && typeof l.ranks[i] === 'object' ? l.ranks[i] : {});
        return { color: isColour(x.color) ? x.color : d.color, bold: typeof x.bold === 'boolean' ? x.bold : d.bold, italic: typeof x.italic === 'boolean' ? x.italic : d.italic, bond: typeof x.bond === 'boolean' ? x.bond : d.bond };
    });
    const c = (r.chart && typeof r.chart === 'object' ? r.chart : {});
    const a = (l.arc && typeof l.arc === 'object' ? l.arc : {}), da = D.look.arc;
    const t = (l.text && typeof l.text === 'object' ? l.text : {});
    const text = {
        ...(typeof t.font === 'string' && t.font.trim() ? { font: t.font.trim().slice(0, 80) } : {}),
        ...(typeof t.size === 'number' && isFinite(t.size) ? { size: Math.max(4, Math.min(72, t.size)) } : {}),
        ...(t.bold === true ? { bold: true } : {}), ...(t.italic === true ? { italic: true } : {}),
        auto: typeof t.auto === 'boolean' ? t.auto : true,
    };
    const flag = (v, d) => (typeof v === 'boolean' ? v : d);
    const arc = { line: pick(a.line, ['solid', 'dashed'], da.line), color: isColour(a.color) ? a.color : da.color, bonds: typeof a.bonds === 'boolean' ? a.bonds : da.bonds };
    return {
        look: { radius: num(l.radius, 0.2, 2, D.look.radius), reach: num(l.reach, 0.1, 3, D.look.reach), offset: num(l.offset, -45, 45, D.look.offset), dot: typeof l.dot === 'boolean' ? l.dot : D.look.dot, dotSize: num(l.dotSize, 0.5, 5, D.look.dotSize ?? 1.6), ranks, arc, eye: pick(l.eye, EYE_STYLES, D.look.eye), ideal: flag(l.ideal, true), text, wedges: flag(l.wedges, true), rs: flag(l.rs, false) },
        kind: pick(r.kind, ['newman', 'sawhorse'], D.kind),
        mark: typeof r.mark === 'boolean' ? r.mark : D.mark,
        markColor: isColour(r.markColor) ? r.markColor : D.markColor,
        method: pick(r.method, ['mmff', 'xtb'], D.method),
        chart: {
            unit: pick(c.unit, ['kcal/mol', 'kJ/mol'], D.chart.unit),
            insets: pick(c.insets, ['all', 'minima', 'none'], D.chart.insets),
            names: pick(c.names, ['textbook', 'klyne', 'none'], D.chart.names),
            barriers: typeof c.barriers === 'boolean' ? c.barriers : D.chart.barriers,
            barrierColor: isColour(c.barrierColor) ? c.barrierColor : D.chart.barrierColor,
            layout: pick(c.layout, ['rows', 'follow'], D.chart.layout),
        },
    };
}
