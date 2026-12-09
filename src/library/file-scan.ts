// The Compound Library's look through a file's structures after it is saved or opened (src/main.ts,
// noteFileCompounds): it waits until the app is idle, so it is only kept when it still reads the
// file as it was saved, and only the newest one for a tab goes ahead (Ctrl+S pressed again and again
// queues no copies of it).

export class FileScans<K extends object> {
  private newest = new WeakMap<K, number>();
  private n = 0;

  /**
   * A scan of `k` starts, as `stamp()` reads now (the file as saved or opened). The answer says
   * whether it may still go ahead: it is the newest scan of `k`, and `stamp()` reads the same.
   */
  start(k: K, stamp: () => string): () => boolean {
    const me = ++this.n;
    this.newest.set(k, me);
    const was = stamp();
    return () => this.newest.get(k) === me && stamp() === was;
  }
}
