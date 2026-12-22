// The shift lookup shipped as public/nmr/nmr-hose.dat (built by scripts/nmr/train_lookup.py from
// NMRShiftDB2 and CC BY NMRBank lists). Each section holds sorted environment codes for one
// nucleus, radius and (optionally) solvent, with the median shift, its spread and how many
// measured atoms stand behind it.
import { envCodes } from './env';
export class ShiftTable {
    params;
    scale;
    sources;
    sec = new Map();
    constructor(buf) {
        const dv = new DataView(buf);
        const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
        if (magic !== 'NMRH')
            throw new Error('Not an NMR shift table');
        const len = dv.getUint32(8, true);
        const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len)));
        if (head.version !== 1)
            throw new Error(`NMR shift table version ${head.version} is not supported`);
        this.params = head.params;
        this.scale = head.scale;
        this.sources = head.sources ?? {};
        let off = 12 + len;
        off += (8 - (off % 8)) % 8;
        const take = (make, bytes, n) => {
            const a = make(off, n);
            off += bytes * n;
            off += (8 - (off % 8)) % 8;
            return a;
        };
        for (const s of head.sections) {
            const codes = take((o, n) => new Float64Array(buf, o, n), 8, s.count);
            const med = take((o, n) => new Int16Array(buf, o, n), 2, s.count);
            const mad = take((o, n) => new Uint16Array(buf, o, n), 2, s.count);
            const n = take((o, k) => new Uint16Array(buf, o, k), 2, s.count);
            this.sec.set(key(s.nuc, s.r, s.solvent), { ...s, codes, med, mad, n });
        }
    }
    find(nuc, r, solvent, code) {
        const s = this.sec.get(key(nuc, r, solvent));
        if (!s)
            return null;
        let lo = 0, hi = s.count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const c = s.codes[mid];
            if (c === code)
                return [s.med[mid] / this.scale[nuc], s.mad[mid] / this.scale[nuc], s.n[mid]];
            if (c < code)
                lo = mid + 1;
            else
                hi = mid - 1;
        }
        return null;
    }
    /** One atom's shift from its environment codes (radius 0 first), blending the deepest radii. */
    predict(nuc, codes, solvent) {
        const p = this.params[nuc];
        if (!p)
            return null;
        const mins = p.min_n ?? 1, depth = p.depth ?? 1, decay = p.decay ?? 0.35, c = p.c ?? 1;
        const hits = [];
        for (let r = Math.min(p.maxr, codes.length - 1); r >= 0; r--) {
            const code = parseInt(codes[r], 16);
            let s = solvent && p.solvent !== false ? this.find(nuc, r, solvent, code) : null;
            if (!s)
                s = this.find(nuc, r, null, code);
            if (!s || s[2] < (r > 0 ? mins : 0))
                continue;
            hits.push([r, s]);
            if (hits.length > depth)
                break;
        }
        if (!hits.length)
            return null;
        const top = hits[0][0];
        let num = 0, den = 0;
        for (const [r, [med, , n]] of hits) {
            const w = decay ** (top - r) * (n / (n + c));
            num += w * med;
            den += w;
        }
        const [r0, [, mad0, n0]] = hits[0];
        return { value: num / den, spread: mad0, radius: r0, n: n0 };
    }
    /** 13C and 1H shifts for every atom of a structure (no 13C shift for a carbon labeled [12C] or [14C]: see {@link hasC13Signal}). */
    predictAll(g, solvent = 'CDCl3') {
        const codes = envCodes(g);
        return g.atoms.map((a, i) => ({
            atom: i,
            c13: hasC13Signal(a) ? this.predict('13C', codes[i], solvent) : null,
            h1: a.h > 0 ? this.predict('1H', codes[i], solvent) : null,
            hCount: a.h,
        }));
    }
}
/**
 * Whether an atom gives a 13C signal: a carbon that is unlabeled or labeled 13C. Unlabeled carbon is
 * natural carbon (about 1.1% 13C: IUPAC, Isotopic compositions of the elements 2013, Pure Appl.
 * Chem. 2016, 88, 293), which a 13C spectrum shows; an atom labeled with another mass number
 * ([12C], [11C], [14C]) is that nuclide alone at that place, with no 13C to give a 13C signal (its
 * own resonance, if it has a spin, is not a 13C one: IUPAC, NMR nomenclature: nuclear spin
 * properties, Pure Appl. Chem. 2001, 73, 1795). The same rule as the 19F and 31P rows of the NMR
 * panel and SI Assistant's 13C signal count.
 */
export function hasC13Signal(a) {
    return a.el === 'C' && (!a.iso || a.iso === 13);
}
const key = (nuc, r, solvent) => `${nuc}|${r}|${solvent ?? ''}`;
