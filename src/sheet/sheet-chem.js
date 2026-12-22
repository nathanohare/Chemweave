// The chemistry a workbook asks for, worked out in the background and kept. A formula that
// needs a structure's properties gets #BUSY! the first time; the question goes to the chemistry
// engine with any others asked at the same moment, and when the answers come back the sheets
// are worked out again. Answers are kept by structure (a structure is never changed in place,
// so its id stands for its drawing), by SMILES text, and by query for substructure searches.
import { ChemistryEngineError, ERR } from './values';
import { engineDownText } from '../chem/engine-down';
/** How long building inputs may hold the window before letting it paint and take input, in ms. */
const SLICE_MS = 40;
/** How soon settled() first looks whether a loading engine has come up or failed, in ms (then less often, to ENGINE_LOOK_MAX_MS). */
const ENGINE_LOOK_MS = 100;
const ENGINE_LOOK_MAX_MS = 1000;
/**
 * Answers kept at most (the least recently used go first; they're worked out again if needed).
 * An answer read since the last answers arrived is never dropped, however many there are: the
 * sheets worked out again then still need it, and dropping it would ask for it again for ever.
 */
const KEEP = 20000;
export class SheetChem {
    engine;
    molfile;
    /** Called when answers have arrived: work the sheets out again. */
    onAnswers = () => { };
    byStructure = new Map();
    bySmiles = new Map();
    /** Substructure answers by query and structure; null when the engine could not tell (see matchErrors). */
    matches = new Map();
    /** Why the engine could not answer a substructure query, by query id. */
    matchErrors = new Map();
    hammetts = new Map();
    /** Counts the rounds of answers: the sheets are worked out again after each. */
    epoch = 0;
    /** Hammett questions not sent yet, by reference: the molecules asked about, by key. */
    wantHammett = new Map();
    queryIds = new WeakMap();
    nextQuery = 1;
    /** Questions not sent yet. */
    wantProps = new Map();
    wantMatch = new Map();
    scheduled = false;
    /** Questions were answered with the engine's failure (so they are asked again if it comes up after all). */
    answeredFailure = false;
    inFlight = 0;
    waiters = [];
    /**
     * @param engine the chemistry engine
     * @param molfile a structure's drawing as a molfile, or null (with the reason) when it has no structure in it;
     * `style` is the drawing style of its workbook, when known
     */
    constructor(engine, molfile) {
        this.engine = engine;
        this.molfile = molfile;
    }
    structure(s, style) {
        const got = this.got(this.byStructure, s.id);
        if (got)
            return got;
        const key = `s${s.id}`;
        if (!this.wantProps.has(key)) {
            this.wantProps.set(key, {
                input: () => {
                    const m = this.molfile(s.contents, undefined, style);
                    if (!m.molblock) {
                        this.keep(this.byStructure, s.id, ERR.value(m.problem ?? 'There is no structure in this cell'));
                        return null;
                    }
                    return m.molblock;
                },
                store: (a) => this.keep(this.byStructure, s.id, a),
            });
            this.schedule();
        }
        return ERR.busy();
    }
    smiles(text) {
        const got = this.got(this.bySmiles, text);
        if (got)
            return got;
        const key = `t${text}`;
        if (!this.wantProps.has(key)) {
            this.wantProps.set(key, { input: () => text, store: (a) => this.keep(this.bySmiles, text, a) });
            this.schedule();
        }
        return ERR.busy();
    }
    substructure(s, query) {
        let qid = this.queryIds.get(query);
        if (!qid) {
            qid = this.nextQuery++;
            this.queryIds.set(query, qid);
        }
        const key = `${qid}|${s.id}`;
        const got = this.got(this.matches, key);
        if (got !== undefined)
            return got;
        let q = this.wantMatch.get(qid);
        if (!q) {
            q = { qid, query, items: new Map() };
            this.wantMatch.set(qid, q);
        }
        if (!q.items.has(key)) {
            q.items.set(key, { key, input: () => this.molfile(s.contents) });
            this.schedule();
        }
        return null;
    }
    /**
     * The Hammett groups on a molecule's ring, counted from the reference (an attachment point kind,
     * or a core in SMILES; see src/chem/hammett-match.ts). The molecule is a cell's structure (its
     * attachment points written with their kinds) or SMILES text. #BUSY! while being worked out.
     */
    hammett(mol, ref, style) {
        const id = typeof mol === 'string' ? `t${mol}` : `s${mol.id}`;
        const key = `${ref}\n${id}`;
        const got = this.got(this.hammetts, key);
        if (got)
            return got;
        // (an engine that failed says why, as commands that need it do)
        if (!this.engine.hammett)
            return ERR.na(this.failure() ? engineDownText(this.engine) : 'Hammett constants need the chemistry engine');
        let want = this.wantHammett.get(ref);
        if (!want) {
            want = new Map();
            this.wantHammett.set(ref, want);
        }
        if (!want.has(id)) {
            want.set(id, typeof mol === 'string' ? () => mol : () => {
                const m = this.molfile(mol.contents, { attachKinds: true }, style);
                if (!m.molblock) {
                    this.keep(this.hammetts, key, { error: m.problem ?? 'There is no structure in this cell' });
                    return null;
                }
                return m.molblock;
            });
            this.schedule();
        }
        return ERR.busy();
    }
    /** Why the engine could not answer a substructure query (its rows then can't be told), or undefined. */
    substructureError(query) {
        const qid = this.queryIds.get(query);
        return qid ? this.matchErrors.get(qid) : undefined;
    }
    /**
     * Waits until every question asked so far has its answer (an error, once the engine has failed for
     * good). While the engine is loading it waits for it, and looks at the engine itself now and then,
     * so an engine that comes up, or fails, without flush() being called (a stand-in) is seen too.
     */
    settled() {
        if (!this.busy || this.disposed)
            return Promise.resolve();
        const p = new Promise((resolve) => this.waiters.push(resolve));
        this.watchEngine();
        return p;
    }
    /** The next look at the engine for settled() (see watchEngine), or null when none is due. */
    watchTimer = null;
    /** How long until that look: from ENGINE_LOOK_MS, twice as long each time nothing changed, to ENGINE_LOOK_MAX_MS. */
    watchDelay = ENGINE_LOOK_MS;
    disposed = false;
    /**
     * While someone waits in settled(): sends the questions held back for a loading engine once it
     * comes up or fails. It looks for as long as someone waits, less often as time goes on, and stops
     * when no one waits (or on dispose); it starts again when questions are held back again, by an
     * engine restarted after a flush say.
     */
    watchEngine() {
        if (this.watchTimer || this.disposed || !this.waiters.length)
            return;
        this.watchTimer = setTimeout(this.look, this.watchDelay);
    }
    look = () => {
        this.watchTimer = null;
        if (this.disposed || !this.waiters.length || !this.busy) {
            this.watchDelay = ENGINE_LOOK_MS;
            return;
        }
        // (questions held back while the engine loaded: it is up, or has failed for good, so they go now)
        const held = !this.scheduled && this.inFlight === 0;
        if (held && (this.engine.ready || this.engine.error)) {
            this.watchDelay = ENGINE_LOOK_MS;
            this.flush();
        }
        else
            this.watchDelay = Math.min(this.watchDelay * 2, ENGINE_LOOK_MAX_MS);
        this.watchEngine();
    };
    /** Stop looking at the engine, and let anyone waiting in settled() go (nothing more is answered). */
    dispose() {
        this.disposed = true;
        if (this.watchTimer)
            clearTimeout(this.watchTimer);
        this.watchTimer = null;
        const w = this.waiters;
        this.waiters = [];
        for (const f of w)
            f();
    }
    /** Why the chemistry engine cannot answer (it failed to load, or stopped for good), or undefined while it works or is still loading. */
    failure() {
        return !this.engine.ready && this.engine.error ? this.engine.error : undefined;
    }
    get busy() {
        return this.scheduled || this.inFlight > 0 || this.wantProps.size > 0 || this.wantMatch.size > 0 || this.wantHammett.size > 0;
    }
    /** Send what's waiting (call when the engine has just become ready). */
    flush() {
        this.scheduled = false;
        // (an engine that has failed for good answers every question with its error, so nothing waits for
        // ever; one still loading holds them, and settled() looks at it until it is up or has failed)
        if (!this.engine.ready && !this.engine.error) {
            this.watchEngine();
            return;
        }
        if (!this.engine.ready)
            this.answeredFailure = true;
        else if (this.answeredFailure) {
            // the engine came up after answering with its failure (a load error, then ready): those answers are asked again
            this.answeredFailure = false;
            this.clear();
            this.onAnswers();
        }
        void this.send();
    }
    /** Forget everything (when the way properties are worked out changes). */
    clear() {
        this.byStructure.clear();
        this.bySmiles.clear();
        this.matches.clear();
        this.matchErrors.clear();
        this.hammetts.clear();
    }
    schedule() {
        if (this.scheduled)
            return;
        this.scheduled = true;
        queueMicrotask(() => this.flush());
    }
    /** A kept answer, marked as read in this round (and moved to the back of the line to drop). */
    got(map, key) {
        const e = map.get(key);
        if (!e)
            return undefined;
        if (e.at !== this.epoch) {
            e.at = this.epoch;
            map.delete(key);
            map.set(key, e);
        }
        return e.v;
    }
    /** Keep an answer; past KEEP, drop the least recently used ones not read in this round. */
    keep(map, key, v) {
        map.delete(key);
        map.set(key, { v, at: this.epoch });
        while (map.size > KEEP) {
            const [oldest, e] = map.entries().next().value;
            if (e.at === this.epoch)
                break;
            map.delete(oldest);
        }
    }
    /**
     * Each item's input (a molfile built from a drawn structure, or SMILES), in slices of about
     * SLICE_MS with the window free between them: thousands of drawn rows would otherwise hold it
     * for most of a second. A short list is read in one go, as before.
     */
    async inputs(items, input) {
        const out = [];
        let t0 = performance.now();
        for (const it of items) {
            out.push(input(it));
            if (performance.now() - t0 > SLICE_MS) {
                await new Promise((r) => setTimeout(r, 0));
                t0 = performance.now();
            }
        }
        return out;
    }
    engineFailure(code, reason) {
        return new ChemistryEngineError(code, this.failure() ?? `The chemistry engine failed: ${String(reason)}`);
    }
    async send() {
        const props = [...this.wantProps.values()];
        const matches = [...this.wantMatch.values()];
        const hammetts = [...this.wantHammett.entries()];
        this.wantProps.clear();
        this.wantMatch.clear();
        this.wantHammett.clear();
        // busy (for settled()) from here: the inputs may be built over several tasks
        this.inFlight++;
        const jobs = [];
        try {
            if (props.length) {
                const asked = [];
                const inputs = [];
                const got = await this.inputs(props, (p) => p.input());
                props.forEach((p, i) => { const input = got[i]; if (input !== null) {
                    asked.push(p);
                    inputs.push(input);
                } });
                if (inputs.length) {
                    jobs.push(this.engine.props(inputs).then((res) => res.forEach((r, i) => {
                        if ('error' in r)
                            asked[i].store(r.engineFailed ? new ChemistryEngineError('#VALUE!', r.error) : ERR.value(r.error));
                        else
                            asked[i].store(r);
                    }), (e) => asked.forEach((p) => p.store(this.engineFailure('#VALUE!', e)))));
                }
            }
            for (const q of matches) {
                const qRes = this.molfile(q.query);
                const qm = qRes.molblock;
                const items = [...q.items.values()];
                // a part to look for that can't be written as a structure: no row can be told, and why is kept
                if (!qm) {
                    for (const it of items)
                        this.keep(this.matches, it.key, null);
                    if (!this.matchErrors.has(q.qid))
                        this.matchErrors.set(q.qid, qRes.problem ?? 'The part to look for could not be read as a structure.');
                    continue;
                }
                const asked = [];
                const inputs = [];
                const got = await this.inputs(items, (it) => it.input());
                items.forEach((it, i) => {
                    const m = got[i];
                    if (!m.molblock) {
                        this.keep(this.matches, it.key, null);
                        if (!this.matchErrors.has(q.qid))
                            this.matchErrors.set(q.qid, m.problem ?? 'A structure could not be read.');
                        return;
                    }
                    asked.push(it.key);
                    inputs.push(m.molblock);
                });
                if (!inputs.length)
                    continue;
                // a molecule the engine could not check (a query too deep, a failed engine) is neither a
                // match nor a miss: null, with the reason kept for the query
                const failed = (why) => { this.matchErrors.set(q.qid, why); };
                jobs.push(this.engine.substructure(qm, inputs).then((res) => {
                    asked.forEach((k, i) => {
                        const r = res.results[i];
                        if (typeof r === 'boolean')
                            this.keep(this.matches, k, r);
                        else {
                            this.keep(this.matches, k, null);
                            failed(res.error ?? 'The chemistry engine could not check this structure');
                        }
                    });
                }, (e) => { asked.forEach((k) => this.keep(this.matches, k, null)); failed(`The chemistry engine stopped${e instanceof Error && e.message ? `: ${e.message}` : ''}.`); }));
            }
            for (const [ref, want] of hammetts) {
                const ids = [], inputs = [];
                const all = [...want];
                const got = await this.inputs(all, ([, input]) => input());
                all.forEach(([id], i) => { const text = got[i]; if (text !== null) {
                    ids.push(id);
                    inputs.push(text);
                } });
                if (!inputs.length)
                    continue;
                const keep = (i, r) => this.keep(this.hammetts, `${ref}\n${ids[i]}`, r);
                jobs.push(this.engine.hammett(ref, inputs).then((res) => res.forEach((r, i) => {
                    keep(i, 'engineFailed' in r && r.engineFailed ? new ChemistryEngineError('#N/A', r.error) : r);
                }), (e) => ids.forEach((_, i) => keep(i, this.engineFailure('#N/A', e)))));
            }
            await Promise.all(jobs);
        }
        finally {
            this.inFlight--;
        }
        // a new round: the sheets are worked out again, reading (and so keeping) what they still use
        this.epoch++;
        this.onAnswers();
        if (!this.busy) {
            const w = this.waiters;
            this.waiters = [];
            for (const f of w)
                f();
        }
    }
}
