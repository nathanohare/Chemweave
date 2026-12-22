// Runs the shift networks in a background worker (src/worker/nmr-net-worker.ts); null where workers
// are unavailable (tests, old browsers), in which case callers run them on the spot.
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
            ? new Worker(new URL('../../worker/nmr-net-worker.ts', import.meta.url), { type: 'module' })
            : new Worker(new URL('../../worker/nmr-net-worker.ts', import.meta.url));
        worker.onmessage = (e) => {
            const m = e.data, w = waiting.get(m.id);
            if (!w)
                return;
            waiting.delete(m.id);
            if ('error' in m)
                w.reject(new Error(m.error));
            else
                w.resolve({ net: m.net, blend: m.blend });
        };
        const w = worker;
        // (undefined, not null: the next request starts a new worker; null is for "workers can't run here")
        w.onerror = () => { for (const p of waiting.values())
            p.reject(new Error('NMR prediction stopped unexpectedly. Try again.')); waiting.clear(); w.terminate(); if (worker === w)
            worker = undefined; };
    }
    catch {
        worker = null;
    }
    return worker;
}
/** The networks' shifts for every atom, worked out in the background; null when no worker can run. */
export function netInBackground(url, g, solvent) {
    const w = start();
    if (!w)
        return null;
    const id = next++;
    return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        w.postMessage({ id, url, g, solvent });
    });
}
