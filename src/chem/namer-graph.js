// The structure graph the systematic namer (OpenClatura, run in Python by src/worker/namer-worker.ts)
// reads, made here from RDKit so the namer needs no RDKit of its own. It carries what OpenClatura's
// own reader (graph_io.py) takes from RDKit: Kekulé bond orders, aromatic atoms, hydrogen counts,
// tetrahedral parities, R/S and E/Z labels, and which bonds lie in small rings.
import { SYMBOLS } from './elements';
/** The namer's graph of an RDKit molecule (from RDKit's JSON and its CIP labels). */
export function namerGraph(mol) {
    const j = JSON.parse(mol.get_json());
    const m = j.molecules[0];
    const rep = (m.extensions ?? []).find((e) => e.name === 'rdkitRepresentation') ?? {};
    const arom = new Set(rep.aromaticAtoms ?? []);
    const legacy = new Map(rep.cipCodes ?? []);
    const tags = JSON.parse(mol.get_stereo_tags());
    const bare = (l) => l.replace(/[()]/g, '');
    const cip = new Map(tags.CIP_atoms.map(([i, l]) => [i, bare(l)]).filter(([, l]) => /^[RSrs]$/.test(l)));
    const pair = (u, v) => `${Math.min(u, v)},${Math.max(u, v)}`;
    const ez = new Map(tags.CIP_bonds.map(([a, b, l]) => [pair(a, b), bare(l)]).filter(([, l]) => l === 'E' || l === 'Z'));
    const rings = (rep.atomRings ?? []).filter((r) => r.length >= 3 && r.length <= 7);
    const inSmallRing = (u, v) => rings.some((r) => {
        const i = r.indexOf(u), k = r.indexOf(v);
        return i >= 0 && k >= 0 && (Math.abs(i - k) === 1 || Math.abs(i - k) === r.length - 1);
    });
    const degree = m.atoms.map(() => 0);
    for (const b of m.bonds) {
        degree[b.atoms[0]]++;
        degree[b.atoms[1]]++;
    }
    const atoms = m.atoms.map((a0, i) => {
        const a = { ...j.defaults.atom, ...a0 };
        const tag = a.stereo === 'cw' ? 'CW' : a.stereo === 'ccw' ? 'CCW' : null;
        const el = SYMBOLS[a.z] || '*';
        const xh = a.impHs && ((arom.has(i) && el !== 'C') || tag) ? a.impHs : 0;
        return { el, q: a.chg, iso: a.isotope, legacy: legacy.get(i) ?? null, cip: cip.get(i) ?? null, tag, arom: arom.has(i), xh, h: a.impHs, rad: a.nRad, deg: degree[i] + a.impHs };
    });
    const bonds = m.bonds.map((b0) => {
        const b = { ...j.defaults.bond, ...b0 };
        const [u, v] = b.atoms;
        return { u, v, o: b.bo, ez: ez.get(pair(u, v)) ?? null, ring: inSmallRing(u, v) };
    });
    return { atoms, bonds };
}
