// Chemistry engine running off the main thread so drawing never waits for it.
// Loads RDKit (WebAssembly) and answers requests (chem-respond.ts): formula and masses, R/S and
// E/Z labels, SMILES in and out, and the properties and substructure searches of Sheet mode.
/// <reference lib="webworker" />
import '../old-webkit';
import { respond, engineWorks } from './chem-respond';
let RDKit = null;
const post = (m) => self.postMessage(m);
// The built app runs this worker as a classic script, where importScripts loads RDKit.
// The development server runs it as a module, where importScripts is not allowed, so
// RDKit's loader is imported instead and its CommonJS export caught on a stand-in `module`.
async function loadRDKitScript(url) {
    const g = self;
    try {
        g.importScripts(url);
        return g.initRDKitModule;
    }
    catch (e) {
        if (!(e instanceof TypeError))
            throw e;
        g.module = { exports: {} };
        g.exports = g.module.exports;
        try {
            await import(/* @vite-ignore */ url);
            return g.module.exports;
        }
        finally {
            delete g.module;
            delete g.exports;
        }
    }
}
/** For long batches: tell the client now and then that work goes on (see client.ts's watchdog). */
let lastBeat = 0;
function beat() {
    const now = performance.now();
    if (now - lastBeat > 1000) {
        lastBeat = now;
        post({ type: 'alive' });
    }
}
self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'init') {
        try {
            const t0 = performance.now();
            const initRDKitModule = await loadRDKitScript(m.js);
            RDKit = await initRDKitModule({ locateFile: () => m.wasm });
            post({ type: 'ready', ms: performance.now() - t0, version: RDKit.version() });
        }
        catch (err) {
            post({ type: 'error', message: String(err) });
        }
        return;
    }
    const id = m.id;
    if (!RDKit) {
        post({ type: 'error', id, message: 'Chemistry engine not loaded yet' });
        return;
    }
    lastBeat = performance.now();
    // (the answer is held until the engine is known to still work: if it broke, the client is told
    // so instead, and restarts the worker)
    let answer;
    try {
        answer = respond(RDKit, m, beat);
    }
    catch (err) {
        answer = { type: 'error', id, message: String(err), ...(err instanceof WebAssembly.RuntimeError ? { fatal: true } : {}) };
    }
    if (!(answer.type === 'error' && answer.fatal) && !engineWorks(RDKit))
        answer = { type: 'error', id, message: 'The chemistry engine broke while working on this.', fatal: true };
    post(answer);
};
