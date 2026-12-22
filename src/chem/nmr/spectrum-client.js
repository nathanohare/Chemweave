// Runs predictSpectrum in a background worker; null where workers are unavailable (tests, old
// browsers), in which case callers simulate on the spot.
let worker;
let next = 1;
const waiting = new Map();
function start() {
    if (worker !== undefined)
        return worker;
    try {
        if (typeof Worker === 'undefined')
            return (worker = null);
        worker = import.meta.env.DEV
            ? new Worker(new URL('../../worker/nmr-spectrum-worker.ts', import.meta.url), { type: 'module' })
            : new Worker(new URL('../../worker/nmr-spectrum-worker.ts', import.meta.url));
        worker.onmessage = (e) => {
            const m = e.data, w = waiting.get(m.id);
            if (!w)
                return;
            waiting.delete(m.id);
            if ('spec' in m)
                w.resolve(m.spec);
            else
                w.reject(new Error(m.error));
        };
        const w = worker;
        // (undefined, not null: the next request starts a new worker; null is for "workers can't run here")
        w.onerror = () => { for (const p of waiting.values())
            p.reject(new Error('The spectrum simulation stopped unexpectedly. Try again.')); waiting.clear(); w.terminate(); if (worker === w)
            worker = undefined; };
    }
    catch {
        worker = null;
    }
    return worker;
}
/** The spectrum, simulated in the background; null when no worker can run. */
export function spectrumInBackground(g, h1, codes, sf, quality, pj, gap) {
    const w = start();
    if (!w)
        return null;
    const id = next++;
    return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        w.postMessage({ id, g, h1, codes, sf, quality, pj, gap });
    });
}
