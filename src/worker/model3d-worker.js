// Background worker for 3-D models: OpenChemLib (BSD-3, Idorsia) builds conformers from its
// torsion library and relaxes them with the MMFF94s+ force field. It starts only when a 3-D
// model is first asked for, as its tables are large.
import '../old-webkit';
import { Resources } from 'openchemlib';
import { buildModel, searchModel } from '../chem/model3d-build';
import { buildPose } from '../chem/pose3d';
import { bondRotamers, scanTorsion } from '../chem/torsion-scan';
const post = (m) => self.postMessage(m);
self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'init') {
        const t0 = performance.now();
        try {
            await Resources.registerFromUrl(m.resources);
            post({ type: 'ready', ms: Math.round(performance.now() - t0) });
        }
        catch (err) {
            post({ type: 'error', message: 'The 3-D model builder failed to start: ' + String(err?.message ?? err) });
        }
    }
    else if (m.type === 'build') {
        try {
            const model = buildModel(m.molblock, m.count, m.seed);
            post({ type: 'build', id: m.id, model, message: model ? undefined : 'Could not build a 3-D model of this structure.' });
        }
        catch (err) {
            post({ type: 'build', id: m.id, model: null, message: 'Could not build a 3-D model: ' + String(err?.message ?? err) });
        }
    }
    else if (m.type === 'search') {
        try {
            const model = searchModel(m.molblock, { ...m.opts, progress: (done, total) => post({ type: 'progress', id: m.id, done, total }) }, m.seed);
            post({ type: 'build', id: m.id, model, message: model ? undefined : 'Could not search the conformers of this structure.' });
        }
        catch (err) {
            post({ type: 'build', id: m.id, model: null, message: 'Could not search the conformers: ' + String(err?.message ?? err) });
        }
    }
    else if (m.type === 'rotamers') {
        try {
            post({ type: 'rotamers', id: m.id, conformers: bondRotamers(m.molblock, m.starts, m.t) });
        }
        catch (err) {
            post({ type: 'rotamers', id: m.id, conformers: [], message: String(err?.message ?? err) });
        }
    }
    else if (m.type === 'scan') {
        try {
            const result = scanTorsion(m.molblock, m.xyz, m.t, { step: m.step, progress: (done, total) => post({ type: 'progress', id: m.id, done, total }) });
            post({ type: 'scan', id: m.id, result, message: result ? undefined : 'This bond can\'t turn (it is in a ring), or no 3-D shape could be built.' });
        }
        catch (err) {
            post({ type: 'scan', id: m.id, result: null, message: 'The scan failed: ' + String(err?.message ?? err) });
        }
    }
    else if (m.type === 'pose') {
        try {
            post({ type: 'pose', id: m.id, result: buildPose(m.molblock, m.cues, m.L) });
        }
        catch (err) {
            post({ type: 'pose', id: m.id, result: { problem: 'build', message: 'No 3-D shape could be built: ' + String(err?.message ?? err) } });
        }
    }
};
