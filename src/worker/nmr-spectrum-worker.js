// Background worker for predicted 1H spectra: the exact simulation of a large coupled cluster can
// take seconds (Accurate, clusters of up to 10 spins), which would freeze the drawing on the main thread.
import '../old-webkit';
import { predictSpectrum } from '../chem/nmr/spectrum';
const scope = self;
scope.onmessage = (e) => {
    const { id, g, h1, codes, sf, quality, pj, gap } = e.data;
    try {
        const spec = predictSpectrum(g, h1, codes, sf, quality, undefined, pj, gap);
        scope.postMessage({ id, spec }, [spec.lines.hz.buffer, spec.lines.intensity.buffer, spec.lines.width.buffer]);
    }
    catch (err) {
        scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
};
