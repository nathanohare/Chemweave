// R/S and E/Z labels for every structure in a drawing, kept up to date in the background.
// After an edit only the structures that changed are worked out again, and results are kept
// by molfile, so moving a structure, undoing or pasting a copy costs nothing.
import { toMolfile } from './molfile';
import { mayHaveStereo } from './stereo';
import { flatStandIn } from './ring-views';
/** Structures sent to the chemistry engine at a time, so edits in between are picked up quickly. */
const BATCH = 150;
const CACHE_MAX = 20000;
export class LiveStereo {
    doc;
    run;
    /** Called with the atoms and bonds whose labels changed (to repaint around them). */
    onChange = () => { };
    /** Incremented whenever a label changes. */
    version = 0;
    atomLabels = new Map();
    bondLabels = new Map();
    /** Atoms whose structure has been worked out (no label there means "not a stereocentre"). */
    known = new Set();
    /** Atoms and bonds whose label the rules can't decide (an R group sets the order). */
    undecidedAtoms = new Set();
    undecidedBonds = new Set();
    /** What the rules first worked out for each thing asked about (asFirst). */
    first = new Map();
    cache = new Map();
    watch;
    running = null;
    again = false;
    /** Atoms of structures the engine failed on (it stopped or was restarted): worked out again by retry(). */
    failed = new Set();
    constructor(doc, run) {
        this.doc = doc;
        this.run = run;
        this.watch = doc.watchAtoms();
    }
    atom(id) {
        const l = this.atomLabels.get(id);
        if (l)
            return l;
        return this.known.has(id) ? null : undefined;
    }
    bond(id) {
        const l = this.bondLabels.get(id);
        if (l)
            return l.label;
        if (this.undecidedBonds.has(id))
            return undefined;
        const b = this.doc.bonds.get(id);
        return b && this.known.has(b.a1) ? null : undefined;
    }
    asFirst(kind, id) {
        const d = kind === 'a' ? this.atom(id) : this.bond(id);
        if (d === undefined)
            return true;
        const key = kind + id;
        if (!this.first.has(key))
            this.first.set(key, d);
        return this.first.get(key) === d;
    }
    undecided(kind, id) {
        return kind === 'a' ? this.undecidedAtoms.has(id) : this.undecidedBonds.has(id);
    }
    /** All atoms with an R/S label, and all bonds with an E/Z label. */
    atomEntries() { return this.atomLabels.entries(); }
    bondEntries() { return [...this.bondLabels].map(([id, l]) => [id, l.label]); }
    /** Bring the labels up to date with the drawing; resolves when they are. */
    update() {
        if (this.running) {
            this.again = true;
            return this.running;
        }
        this.running = (async () => {
            try {
                do {
                    this.again = false;
                    await this.pass();
                } while (this.again || this.watch.all || this.watch.ids.size);
            }
            finally {
                this.running = null;
            }
        })();
        return this.running;
    }
    /** Work out again the structures the engine failed on, e.g. once it has restarted. */
    retry() {
        if (!this.failed.size)
            return this.running ?? Promise.resolve();
        for (const id of this.failed)
            this.watch.ids.add(id);
        this.failed.clear();
        return this.update();
    }
    async pass() {
        const doc = this.doc, w = this.watch;
        const changedAtoms = new Set(), changedBonds = new Set();
        let frags;
        if (w.all) {
            this.failed.clear();
            for (const id of this.atomLabels.keys())
                changedAtoms.add(id);
            for (const id of this.bondLabels.keys())
                changedBonds.add(id);
            for (const id of this.undecidedAtoms)
                changedAtoms.add(id);
            for (const id of this.undecidedBonds)
                changedBonds.add(id);
            this.first.clear();
            this.atomLabels.clear();
            this.bondLabels.clear();
            this.known.clear();
            this.undecidedAtoms.clear();
            this.undecidedBonds.clear();
            frags = doc.fragments();
        }
        else {
            frags = [];
            const seen = new Set();
            for (const id of w.ids) {
                if (!doc.atoms.has(id)) {
                    if (this.atomLabels.delete(id))
                        changedAtoms.add(id);
                    this.known.delete(id);
                    this.undecidedAtoms.delete(id);
                    continue;
                }
                if (seen.has(id))
                    continue;
                const f = doc.fragmentOf(id);
                for (const x of f)
                    seen.add(x);
                frags.push(f);
            }
        }
        w.all = false;
        w.ids.clear();
        // E/Z labels of bonds that are gone
        for (const [id] of this.bondLabels)
            if (!doc.bonds.has(id)) {
                this.bondLabels.delete(id);
                changedBonds.add(id);
            }
        for (const id of this.undecidedBonds)
            if (!doc.bonds.has(id))
                this.undecidedBonds.delete(id);
        const pending = [];
        for (const frag of frags) {
            // (a ring drawn as a chair or boat shows its stereo by its shape, with no wedge)
            if (!mayHaveStereo(doc, frag) && !flatStandIn(doc, frag)) {
                this.apply(frag, [], { ok: true, atoms: [], bonds: [] }, changedAtoms, changedBonds);
                continue;
            }
            const ex = toMolfile(doc, frag, '', { stereo: true });
            const key = ex.molblock + '|' + ex.inLabel.join(',') + '|' + ex.generic.map(([i, l]) => i + ':' + l).join(',');
            const hit = this.cache.get(key);
            if (hit)
                this.apply(frag, ex.map, hit, changedAtoms, changedBonds);
            else
                pending.push({ frag, map: ex.map, key, job: { molblock: ex.molblock, skip: ex.inLabel, generic: ex.generic } });
        }
        this.report(changedAtoms, changedBonds);
        for (let i = 0; i < pending.length; i += BATCH) {
            const part = pending.slice(i, i + BATCH);
            let results;
            try {
                results = await this.run(part.map((p) => p.job));
            }
            catch {
                // the engine failed: these structures keep showing what was saved with them until retry()
                for (const p of part)
                    for (const id of p.frag)
                        this.failed.add(id);
                continue;
            }
            if (this.cache.size > CACHE_MAX)
                this.cache.clear();
            part.forEach((p, k) => {
                this.cache.set(p.key, results[k]);
                // a structure edited meanwhile (its atoms changed or gone) is worked out again on the next
                // pass: labels from the drawing as it was are not shown on it, even for a moment
                const edited = w.all || [...p.frag].some((id) => w.ids.has(id) || !doc.atoms.has(id));
                if (!edited)
                    this.apply(p.frag, p.map, results[k], changedAtoms, changedBonds);
            });
            this.report(changedAtoms, changedBonds);
        }
    }
    apply(frag, map, r, atoms, bonds) {
        const doc = this.doc;
        const next = new Map();
        for (const [i, l] of r.atoms) {
            const id = map[i];
            if (id !== undefined && id >= 0)
                next.set(id, l);
        }
        const bondOf = (i, j) => (map[i] >= 0 && map[j] >= 0 ? doc.bondBetween(map[i], map[j]) : undefined);
        const nextB = new Map();
        for (const [i, j, l] of r.bonds) {
            const b = bondOf(i, j);
            if (b)
                nextB.set(b.id, l);
        }
        const undA = new Set((r.undecided ?? []).map((i) => map[i]));
        const undB = new Set();
        for (const [i, j] of r.undecidedBonds ?? []) {
            const b = bondOf(i, j);
            if (b)
                undB.add(b.id);
        }
        for (const id of frag) {
            const l = next.get(id);
            if (this.atomLabels.get(id) !== l) {
                if (l)
                    this.atomLabels.set(id, l);
                else
                    this.atomLabels.delete(id);
                atoms.add(id);
            }
            let knownChanged = false;
            if (r.ok && !undA.has(id)) {
                if (!this.known.has(id)) {
                    this.known.add(id);
                    knownChanged = true;
                }
            }
            else if (this.known.delete(id))
                knownChanged = true;
            if (undA.has(id) !== this.undecidedAtoms.has(id)) {
                if (undA.has(id))
                    this.undecidedAtoms.add(id);
                else
                    this.undecidedAtoms.delete(id);
                knownChanged = true;
            }
            if (knownChanged)
                atoms.add(id);
            for (const bid of doc.adj.get(id) ?? []) {
                const b = doc.bonds.get(bid);
                if (b.a1 !== id)
                    continue;
                const lb = nextB.get(bid);
                const und = undB.has(bid);
                if (this.bondLabels.get(bid)?.label !== lb || und !== this.undecidedBonds.has(bid)) {
                    if (lb)
                        this.bondLabels.set(bid, { label: lb, a1: b.a1 });
                    else
                        this.bondLabels.delete(bid);
                    if (und)
                        this.undecidedBonds.add(bid);
                    else
                        this.undecidedBonds.delete(bid);
                    bonds.add(bid);
                }
                else if (knownChanged && (b.order === 2 || this.bondLabels.has(bid)))
                    bonds.add(bid);
            }
        }
    }
    report(atoms, bonds) {
        if (!atoms.size && !bonds.size)
            return;
        this.version++;
        this.onChange([...atoms], [...bonds]);
        atoms.clear();
        bonds.clear();
    }
}
