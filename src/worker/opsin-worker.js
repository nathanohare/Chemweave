// Background worker for name to structure. OPSIN (compiled to JavaScript, see opsin-js/) runs
// here so reading a name never holds up drawing. It starts only when first needed.
import '../old-webkit';
import { gunzipSync } from 'fflate';
import { load, parse } from '../vendor/opsin/opsin.js';
const post = (m) => self.postMessage(m);
async function init(url) {
    const t0 = performance.now();
    const res = await fetch(url);
    if (!res.ok || !res.body)
        throw new Error(`could not load its data (${res.status})`);
    // (older systems have no DecompressionStream)
    const bytes = typeof DecompressionStream === 'undefined'
        ? gunzipSync(new Uint8Array(await res.arrayBuffer())).slice().buffer
        : await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const err = load(new Int8Array(bytes));
    if (err)
        throw new Error(err);
    parse('methane'); // OPSIN sets itself up on the first name; do it now, not when the person is waiting
    post({ type: 'ready', ms: Math.round(performance.now() - t0) });
}
self.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'init') {
        init(m.data).catch((err) => post({ type: 'error', message: 'The name reader failed to start: ' + (err?.message ?? String(err)) }));
    }
    else if (m.type === 'parse') {
        let json;
        try {
            json = parse(m.name);
        }
        catch (err) {
            json = JSON.stringify({ ok: false, message: String(err) });
        }
        post({ type: 'parse', id: m.id, json });
    }
};
