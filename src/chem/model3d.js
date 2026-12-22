// Main-thread side of the 3-D model worker (see src/worker/model3d-worker.ts). It starts only
// when a 3-D model is first asked for.
export class Model3dBuilder {
    resourcesUrl;
    worker = null;
    started = null;
    /** Fails the start still under way (Stop pressed while the worker loads). */
    failStart = null;
    nextId = 1;
    pending = new Map();
    poses = new Map();
    progress = new Map();
    others = new Map();
    /** How long starting took (download and set-up of the force field tables), once ready. */
    loadMs = 0;
    constructor(resourcesUrl) {
        this.resourcesUrl = resourcesUrl;
    }
    /** Starts the worker if needed; resolves when it is ready, or rejects with a readable reason. */
    start() {
        if (this.started)
            return this.started;
        this.started = new Promise((resolve, reject) => {
            this.failStart = reject;
            try {
                this.worker = import.meta.env.DEV
                    ? new Worker(new URL('../worker/model3d-worker.ts', import.meta.url), { type: 'module' })
                    : new Worker(new URL('../worker/model3d-worker.ts', import.meta.url));
            }
            catch (e) {
                reject(new Error('The 3-D model builder could not start: ' + String(e)));
                return;
            }
            this.worker.onmessage = (e) => {
                const m = e.data;
                if (m.type === 'ready') {
                    this.loadMs = m.ms;
                    resolve();
                }
                else if (m.type === 'error' && m.id === undefined)
                    reject(new Error(m.message));
                else if (m.type === 'build') {
                    const cb = this.pending.get(m.id);
                    if (cb) {
                        this.pending.delete(m.id);
                        cb(m);
                    }
                }
                else if (m.type === 'progress') {
                    this.progress.get(m.id)?.(m.done, m.total);
                }
                else if (m.type === 'pose') {
                    const cb = this.poses.get(m.id);
                    if (cb) {
                        this.poses.delete(m.id);
                        cb(m.result);
                    }
                }
                else if (m.type === 'rotamers' || m.type === 'scan') {
                    const cb = this.others.get(m.id);
                    if (cb) {
                        this.others.delete(m.id);
                        cb(m);
                    }
                }
            };
            // (after it has started too: the calls waiting on it get the reason, and the next one starts it afresh)
            // (only this worker's: a late error from one already ended doesn't end the one in its place)
            const w = this.worker;
            w.onerror = (e) => { if (this.worker === w)
                this.halt('The 3-D model builder failed: ' + (e.message || 'unknown error')); };
            this.send({ type: 'init', resources: this.resourcesUrl });
        });
        // let a later call try again after a failure
        const started = this.started;
        // (only if it is still the start in hand: Stop may have begun another since)
        started.catch(() => { if (this.started !== started)
            return; this.worker?.terminate(); this.worker = null; this.started = null; });
        return started;
    }
    send(m) {
        this.worker?.postMessage(m);
    }
    /** Up to `count` conformers of a molecule (a molfile), lowest energy first. Rejects with a readable reason. */
    async build(molblock, count = 10, seed = 1) {
        await this.start();
        const id = this.nextId++;
        const r = await new Promise((resolve) => {
            this.pending.set(id, resolve);
            this.send({ type: 'build', id, molblock, count, seed });
        });
        if (!r.model)
            throw new Error(r.message ?? 'Could not build a 3-D model of this structure.');
        return r.model;
    }
    /**
     * A conformer search (hundreds of starting points relaxed, duplicates dropped, populations),
     * `progress` told as it goes. Rejects with a readable reason, or 'stopped' after stop().
     */
    async search(molblock, opts, progress) {
        await this.start();
        const id = this.nextId++;
        if (progress)
            this.progress.set(id, progress);
        try {
            const r = await new Promise((resolve) => {
                this.pending.set(id, resolve);
                this.send({ type: 'search', id, molblock, opts, seed: 1 });
            });
            if (!r.model)
                throw new Error(r.message ?? 'Could not search the conformers of this structure.');
            return r.model;
        }
        finally {
            this.progress.delete(id);
        }
    }
    /** Stop whatever the worker is doing (a long search): it is started afresh when next needed, and calls waiting get 'stopped'. */
    stop() {
        this.halt('stopped');
    }
    /** Ends the worker; a start under way and every call waiting get `message`. */
    halt(message) {
        // (a call waiting for the worker to start would otherwise wait for ever)
        this.failStart?.(new Error(message));
        this.failStart = null;
        this.worker?.terminate();
        this.worker = null;
        this.started = null;
        for (const [id, cb] of this.pending)
            cb({ type: 'build', id, model: null, message });
        this.pending.clear();
        for (const [, cb] of this.poses)
            cb({ problem: 'build', message });
        this.poses.clear();
        for (const [id, cb] of this.others)
            cb({ type: 'scan', id, result: null, message });
        this.others.clear();
        this.progress.clear();
    }
    /** The bond t[1]–t[2] turned to its other staggered rotamers from each starting conformer, each relaxed (Newman projections). */
    async rotamers(molblock, starts, t) {
        await this.start();
        const id = this.nextId++;
        const r = await new Promise((resolve) => {
            this.others.set(id, resolve);
            this.send({ type: 'rotamers', id, molblock, starts, t });
        });
        if (r.type !== 'rotamers')
            throw new Error(r.message ?? 'stopped');
        return r.conformers;
    }
    /** A relaxed scan of the torsion t (3-D model atoms) from conformer `xyz`, in `step` degree steps. Rejects with a readable reason, or 'stopped'. */
    async scan(molblock, xyz, t, step, progress) {
        await this.start();
        const id = this.nextId++;
        if (progress)
            this.progress.set(id, progress);
        try {
            const r = await new Promise((resolve) => {
                this.others.set(id, resolve);
                this.send({ type: 'scan', id, molblock, xyz, t, step });
            });
            if (r.type !== 'scan' || !r.result)
                throw new Error(r.message ?? 'The scan failed.');
            return r.result;
        }
        finally {
            this.progress.delete(id);
        }
    }
    /** The drawing's own shape in 3-D (for the 3-D Perspective tool), picked by its wedges and bold bonds. */
    async pose(molblock, cues, L) {
        await this.start();
        const id = this.nextId++;
        return new Promise((resolve) => {
            this.poses.set(id, resolve);
            this.send({ type: 'pose', id, molblock, cues, L });
        });
    }
}
