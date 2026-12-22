// Reading a structure from a picture on this computer, with MolScribe (Qian et al., J. Chem. Inf.
// Model. 2023, 63, 1925; MIT licence), converted to ONNX by scripts/recognition/export.py. Three
// parts: the picture's encoder, one step of the decoder (which writes the structure as SMILES
// characters, each atom followed by its place in the picture), and the bond reader, which says
// how each pair of atoms is joined. This file is the decoding logic only; the runtime that runs
// the parts is passed in, so the same code runs in the app's worker and in tests.
const PAD = 0, SOS = 1, EOS = 2, UNK = 3;
/** ImageNet grey: the picture as the encoder wants it (3 × size × size). `rgba` is the picture already cropped and resized to size × size. */
export function imageTensor(rgba, size) {
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const n = size * size;
    const out = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
        const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3] / 255;
        // transparent counts as white paper; grey as OpenCV makes it
        const grey = ((0.299 * r + 0.587 * g + 0.114 * b) * a + 255 * (1 - a)) / 255;
        for (let c = 0; c < 3; c++)
            out[c * n + i] = (grey - mean[c]) / std[c];
    }
    return out;
}
export async function readStructure(run, v, image) {
    return graphFrom(run, v, await decodeTokens(run, v, image));
}
/** The encoder, then the decoder step by step (greedy). The desktop app does the same natively (src-tauri/src/recognise_model.rs). */
export async function decodeTokens(run, v, image) {
    const isX = (t) => t >= v.offset && t < v.offset + v.maxx;
    const isY = (t) => t >= v.offset + v.maxx;
    const { ck, cv } = await run.encode(image);
    let pk = run.empty(), pv = run.empty();
    let tok = SOS;
    const seq = [], scores = [], hidden = [];
    for (let pos = 0; pos < v.maxLen; pos++) {
        const r = await run.step(tok, pos, pk, pv, ck, cv);
        pk = r.nk;
        pv = r.nv;
        const logp = r.logp;
        // after an x place only a y place; after a y place no place
        let lo = 0, hi = logp.length;
        if (isX(tok))
            lo = v.offset + v.maxx;
        else if (isY(tok))
            hi = v.offset;
        let best = -1, bestP = -Infinity;
        for (let i = lo; i < hi; i++) {
            if (pos === 0 && i === EOS)
                continue;
            if (logp[i] > bestP) {
                bestP = logp[i];
                best = i;
            }
        }
        hidden.push(r.hidden);
        seq.push(best);
        scores.push(bestP);
        tok = best;
        if (best === EOS)
            break;
    }
    const dim = hidden[0]?.length ?? 0;
    const flat = new Float32Array(hidden.length * dim);
    hidden.forEach((h, i) => flat.set(h, i * dim));
    return { seq, scores, hidden: flat, dim };
}
/** The structure the decoder's tokens describe: atoms and their places, how sure it was, and the bond reader's bonds. */
export async function graphFrom(run, v, d) {
    const { seq, scores, hidden, dim } = d;
    const g = parseSequence(v, seq);
    const tokenScore = Math.exp(scores.reduce((s, x) => s + x, 0) / Math.max(1, scores.length));
    const atomScores = g.indices.map((ix, i) => {
        // (the atom's tokens, not its letters: <unk> is one token of five letters)
        const len = g.sizes[i];
        let p = 1;
        for (let k = ix - 3 - len + 1; k <= ix - 3; k++)
            p *= Math.exp(scores[k] ?? 0);
        return p ** (1 / len);
    });
    const k = g.symbols.length;
    if (!k)
        return { smiles: g.smiles, symbols: [], coords: [], edges: [], atomScores: [], confidence: 0, smilesAtoms: [] };
    const h = new Float32Array(k * dim);
    g.indices.forEach((ix, i) => h.set(hidden.subarray(ix * dim, (ix + 1) * dim), i * dim));
    const P = await run.edges(h, k);
    const { edges, edgeScores } = bondsFrom(P, k);
    let prod = 1;
    for (const row of edgeScores)
        for (const s of row)
            prod *= s;
    return { smiles: g.smiles, symbols: g.symbols, coords: g.coords, edges, atomScores, confidence: tokenScore * Math.sqrt(prod), smilesAtoms: g.smilesAtoms };
}
/** The decoder's tokens as SMILES, atoms, their places, and where each atom's hidden state is. */
export function parseSequence(v, seq) {
    const isX = (t) => t >= v.offset && t < v.offset + v.maxx;
    const isY = (t) => t >= v.offset + v.maxx;
    const isSym = (t) => (t >= v.special && t < v.offset) || t === UNK;
    const str = (t) => v.itos[t] ?? '';
    const isAtom = (t) => {
        if (t >= v.offset)
            return false;
        const s = str(t);
        return /^[A-Za-z]+$/.test(s) || s.startsWith('[') || s === '*' || s === '<unk>';
    };
    let smiles = '';
    const symbols = [], coords = [], indices = [];
    /** How many of the decoder's tokens each atom was written in. */
    const sizes = [];
    /** Each symbol's atom in the SMILES, and how many atoms the SMILES has so far. */
    const smilesAtoms = [];
    let atomsWritten = 0;
    let i = 0;
    while (i < seq.length) {
        const t = seq[i];
        if (t === EOS || t === PAD)
            break;
        if (isX(t) || isY(t)) {
            i++;
            continue;
        }
        if (!isAtom(t)) {
            smiles += str(t);
            i++;
            continue;
        }
        let j;
        if (str(t) === '[') {
            j = i + 1;
            while (j < seq.length) {
                if (!isSym(seq[j]))
                    break;
                if (str(seq[j]) === ']') {
                    j++;
                    break;
                }
                j++;
            }
        }
        else if (i + 1 < seq.length && isSym(seq[i + 1]) && ((str(t) === 'C' && str(seq[i + 1]) === 'l') || (str(t) === 'B' && str(seq[i + 1]) === 'r')))
            j = i + 2;
        else
            j = i + 1;
        let token = '';
        for (let k = i; k < j; k++)
            token += str(seq[k]);
        smiles += token;
        const atom = atomsWritten++;
        if (j + 2 < seq.length && isX(seq[j]) && isY(seq[j + 1])) {
            coords.push([(seq[j] - v.offset) / (v.maxx - 1), (seq[j + 1] - v.offset - v.maxx) / (v.maxy - 1)]);
            symbols.push(token);
            smilesAtoms.push(atom);
            sizes.push(j - i);
            indices.push(j + 2);
            i = j + 2;
        }
        else
            i = j;
    }
    return { smiles, symbols, coords, indices, sizes, smilesAtoms };
}
/** Each pair's bond, averaging both directions (a wedge from a to b is a hash read from b to a's side the other way round). */
export function bondsFrom(P, k) {
    const p = (a, b, t) => P[(a * k + b) * 7 + t];
    const prob = [];
    for (let a = 0; a < k; a++) {
        prob.push([]);
        for (let b = 0; b < k; b++)
            prob[a].push([0, 1, 2, 3, 4, 5, 6].map((t) => p(a, b, t)));
    }
    for (let a = 0; a < k; a++) {
        for (let b = a + 1; b < k; b++) {
            for (let t = 0; t < 5; t++)
                prob[a][b][t] = prob[b][a][t] = (prob[a][b][t] + prob[b][a][t]) / 2;
            const w = (prob[a][b][5] + prob[b][a][6]) / 2, hh = (prob[a][b][6] + prob[b][a][5]) / 2;
            prob[a][b][5] = w;
            prob[a][b][6] = hh;
            prob[b][a][5] = hh;
            prob[b][a][6] = w;
        }
    }
    const edges = prob.map((row) => row.map((ps) => ps.indexOf(Math.max(...ps))));
    const edgeScores = prob.map((row) => row.map((ps) => Math.max(...ps)));
    return { edges, edgeScores };
}
