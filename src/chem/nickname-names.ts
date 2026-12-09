// The built-in names that mean exactly a group (Contract Label offers one as the label): the
// canonical SMILES of the nicknames with the same heavy atoms are worked out once and kept.

export interface NicknameSource {
  /** Whether the chemistry engine can be asked. */
  ready(): boolean;
  /** The heavy atoms of a group's SMILES, as a text that equal groups share. */
  signature(smiles: string): string;
  /** Every built-in nickname with its SMILES. */
  nicknames(): Iterable<[string, string]>;
  /** The canonical SMILES of a group (from where it joins), or null when it can't be read; rejects when the engine fails. */
  key(smiles: string): Promise<string | null>;
}

interface Entry {
  /** Canonical SMILES to the nicknames that have it. */
  names: Map<string, string[]>;
  /** The nicknames the engine failed on, asked again (only these) the next time. */
  failed: [string, string][];
}

/** After this many failures in a row the engine is taken to be down, and the rest aren't tried now. */
const GIVE_UP = 3;

/**
 * A function giving the built-in nicknames that mean exactly a group (SMILES from where it joins),
 * or null when that couldn't be found out (the engine is not ready, or failed on the group or on a
 * nickname it had to be compared with, and no name found says otherwise).
 *
 * Only the nicknames with the same heavy atoms are laid out and compared: all of them, one after
 * another, kept the first Contract Label waiting for hundreds of engine calls. Each nickname is
 * asked about on its own: one the engine can't lay out (it fails every time) leaves the others'
 * answers kept, and only the failed ones are asked again, next time, so a restart of the engine
 * heals and one bad nickname doesn't cost hundreds of calls on each use.
 */
export function nicknameFinder(src: NicknameSource): (smiles: string) => Promise<string[] | null> {
  const kept = new Map<string, Promise<Entry>>();
  const learn = async (e: Entry, todo: [string, string][]): Promise<void> => {
    const failed: [string, string][] = [];
    let row = 0;
    for (const [name, smi] of todo) {
      if (row >= GIVE_UP) { failed.push([name, smi]); continue; }
      try {
        const k = await src.key(smi);
        row = 0;
        if (k) e.names.set(k, [...(e.names.get(k) ?? []), name]);
      } catch {
        row++;
        failed.push([name, smi]);
      }
    }
    e.failed = failed;
  };
  return async (smiles) => {
    try {
      if (!src.ready()) return null;
      const sig = src.signature(smiles);
      let entry = kept.get(sig);
      if (!entry) {
        const made = (async () => {
          const e: Entry = { names: new Map(), failed: [] };
          await learn(e, [...src.nicknames()].filter(([, smi]) => !smi.includes('*') && src.signature(smi) === sig));
          return e;
        })();
        entry = made;
        kept.set(sig, made);
        // (one that fails altogether is dropped, so the next call starts again)
        made.catch(() => { if (kept.get(sig) === made) kept.delete(sig); });
      }
      const e = await entry;
      const k = await src.key(smiles);
      if (!k) return [];
      if (e.failed.length) await learn(e, e.failed);
      return e.names.get(k) ?? (e.failed.length ? null : []);
    } catch {
      return null;
    }
  };
}
