// For a test file whose code under test saves or checks a moment after typing (SiRichBox: 350 and
// 700 ms): a timer still waiting as the file ends would run once jsdom is gone and fail the run with
// "HTMLElement is not defined", though every test passed. Call dropTimersAtEnd() at the top of the file.

import { afterAll, beforeAll } from 'vitest';

/** Every timer set in this file and still waiting when its tests are done is dropped. */
export function dropTimersAtEnd(): { waiting(): number } {
  const ids = new Set<ReturnType<typeof setTimeout>>();
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  beforeAll(() => {
    globalThis.setTimeout = ((f: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => {
      const id = real.set(() => { ids.delete(id); f(...a); }, ms);
      ids.add(id);
      return id;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id?: ReturnType<typeof setTimeout>) => { if (id !== undefined) ids.delete(id); real.clear(id); }) as typeof clearTimeout;
  });
  afterAll(() => {
    for (const id of ids) real.clear(id);
    ids.clear();
    globalThis.setTimeout = real.set;
    globalThis.clearTimeout = real.clear;
  });
  return { waiting: () => ids.size };
}
