// A cheap fingerprint of a group's SMILES: which heavy atoms it has, and how many of each. Two
// groups with different fingerprints can't be the same group, so only the built-in abbreviations
// with the same fingerprint need the chemistry engine's canonical SMILES to be compared.
/** Element symbols as SMILES writes them: bracket atoms, then the organic subset (two letters first). */
const ATOM = /\[\d*([A-Z][a-z]?|se|as|[bcnops])[^\]]*\]|Cl|Br|[BCNOPSFI]|[bcnops]|\*/g;
/**
 * The heavy atoms of a SMILES with their counts, in a fixed order ("C6", "C2N1O1"). Hydrogens, charges,
 * bonds, rings and isotopes are left out, so the result only ever agrees more often than the full
 * comparison does, never less.
 */
export function atomSignature(smiles) {
    const counts = new Map();
    for (const m of smiles.matchAll(ATOM)) {
        const raw = m[1] ?? m[0];
        if (raw === 'H')
            continue;
        // (aromatic atoms are written in lower case: c is carbon like C)
        const sym = raw.length === 1 ? raw.toUpperCase() : raw[0].toUpperCase() + raw.slice(1);
        counts.set(sym, (counts.get(sym) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k}${n}`).join('');
}
