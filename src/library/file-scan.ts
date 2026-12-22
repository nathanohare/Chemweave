// The Compound Library's look through a file's structures after it is saved or opened (src/main.ts,
// noteFileCompounds): it waits until the app is idle, so it is only kept when it still reads the
// file as it was saved, and only the newest one for a tab goes ahead (Ctrl+S pressed again and again
// queues no copies of it).

export class FileScans<K extends object> {
  private newest = new WeakMap<K, number>();
  private skipped = new WeakSet<K>();
  private n = 0;

  /**
   * A scan of `k` starts, as `stamp()` reads now (the file as saved or opened). The answer says
   * whether it may still go ahead: it is the newest scan of `k`, and `stamp()` reads the same. With
   * `asSaved` false (it was changed while its file was being written) it never does: `k` holds more
   * than the file, and its next save, AutoSave's too, starts another (owed), or its turning clean (due).
   */
  start(k: K, stamp: () => string, asSaved = true): () => boolean {
    const me = ++this.n;
    this.newest.set(k, me);
    if (!asSaved) { this.skipped.add(k); return () => false; }
    this.skipped.delete(k);
    const was = stamp();
    return () => {
      if (this.newest.get(k) !== me) return false;
      if (stamp() === was) return true;
      this.skipped.add(k);
      return false;
    };
  }

  /** The last scan of `k` was given up because `k` had changed: its next save makes up for it, whoever asked for that save. */
  owed(k: K): boolean { return this.skipped.has(k); }

  /**
   * Those of `all` whose scan is owed and that hold what their file holds again (the change made
   * meanwhile was taken back as if never made, as Cancel in Add Section does): no save will come to
   * make up for the scan, so it is made now.
   */
  due(all: readonly K[], asSaved: (k: K) => boolean): K[] { return all.filter((k) => this.owed(k) && asSaved(k)); }
}
