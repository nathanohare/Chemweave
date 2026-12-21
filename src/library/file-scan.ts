// The Compound Library's look through a file's structures after it is saved or opened (src/main.ts,
// noteFileCompounds): it waits until the app is idle, so it is only kept when it still reads the
// file as it was saved, and only the newest one for a tab goes ahead (Ctrl+S pressed again and again
// queues no copies of it).

export class FileScans<K extends object> {
  private newest = new WeakMap<K, number>();
  private n = 0;

  /**
   * A scan of `k` starts, as `stamp()` reads now (the file as saved or opened). The answer says
   * whether it may still go ahead: it is the newest scan of `k`, and `stamp()` reads the same. With
   * `asSaved` false (it was changed while its file was being written) it never does: `k` holds more
   * than the file, and its next save starts another.
   */
  start(k: K, stamp: () => string, asSaved = true): () => boolean {
    const me = ++this.n;
    this.newest.set(k, me);
    if (!asSaved) return () => false;
    const was = stamp();
    return () => this.newest.get(k) === me && stamp() === was;
  }
}
