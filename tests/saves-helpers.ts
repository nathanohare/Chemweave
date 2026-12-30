import type { Saves } from '../src/keep/saves';

/** A save of `owner`'s (a tab, or a stand-in) in a workspace that goes on until `until` ends. */
export function holdSave(ws: unknown, owner: object, until: Promise<unknown>): void {
  void (ws as { saves: Saves }).saves.save({ owner, ref: { kind: 'none' }, prepare: () => 0, write: () => until, apply: () => {}, failed: () => {} });
}
