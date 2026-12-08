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

/**
 * A function giving the built-in nicknames that mean exactly a group (SMILES from where it joins).
 * Only the nicknames with the same heavy atoms are laid out and compared: all of them, one after
 * another, kept the first Contract Label waiting for hundreds of engine calls. A call the engine
 * fails (a timeout, a restart) gives no names this time and is asked again next time, not
 * remembered as failed until the program is reloaded.
 */
export function nicknameFinder(src: NicknameSource): (smiles: string) => Promise<string[]> {
  const kept = new Map<string, Promise<Map<string, string[]>>>();
  return async (smiles) => {
    if (!src.ready()) return [];
    const sig = src.signature(smiles);
    let keys = kept.get(sig);
    if (!keys) {
      const made = (async () => {
        const m = new Map<string, string[]>();
        for (const [name, smi] of src.nicknames()) {
          if (smi.includes('*') || src.signature(smi) !== sig) continue;
          const k = await src.key(smi);
          if (k) m.set(k, [...(m.get(k) ?? []), name]);
        }
        return m;
      })();
      keys = made;
      kept.set(sig, made);
      // (a failed one is dropped as soon as it fails, so the next call tries again)
      made.catch(() => { if (kept.get(sig) === made) kept.delete(sig); });
    }
    try {
      const k = await src.key(smiles);
      return (k && (await keys).get(k)) || [];
    } catch {
      return [];
    }
  };
}
