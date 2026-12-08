// Worker errors after start-up (coordination batch 806, part 2): a 3-D model, a name or a name
// reading still waiting when its worker fails is answered with the reason instead of waiting for
// ever, and the next request starts the worker afresh. The workers are stand-ins that answer
// "ready" and then fail; no chemistry values are involved.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Model3dBuilder } from '../src/chem/model3d';
import { StructureNamer } from '../src/chem/namer';
import { NameReader } from '../src/chem/names';

interface FakeWorker { onmessage: ((e: { data: unknown }) => void) | null; onerror: ((e: { message: string }) => void) | null; posted: { type: string }[]; terminated: boolean }
let made: FakeWorker[] = [];

function stubWorkers(): void {
  made = [];
  vi.stubGlobal('Worker', class {
    onmessage: FakeWorker['onmessage'] = null;
    onerror: FakeWorker['onerror'] = null;
    posted: { type: string }[] = [];
    terminated = false;
    constructor() { made.push(this as unknown as FakeWorker); }
    postMessage(m: { type: string }) {
      this.posted.push(m);
      if (m.type === 'init') queueMicrotask(() => this.onmessage?.({ data: { type: 'ready', ms: 1 } }));
    }
    terminate() { this.terminated = true; }
  });
}

/** Waits until the stand-in worker has been sent a request of this type. */
async function sent(w: FakeWorker, type: string): Promise<void> {
  for (let i = 0; i < 50 && !w.posted.some((m) => m.type === type); i++) await new Promise((r) => setTimeout(r, 0));
}

afterEach(() => vi.unstubAllGlobals());

describe('a worker that fails after it has started', () => {
  it('3-D model: the waiting build is refused with the reason, and the next build starts a new worker', async () => {
    stubWorkers();
    const b = new Model3dBuilder('res/');
    const p = b.build('molblock');
    await sent(made[0], 'build');
    made[0].onerror!({ message: 'out of memory' });
    await expect(p).rejects.toThrow('The 3-D model builder failed: out of memory');
    expect(made[0].terminated).toBe(true);
    void b.build('molblock').catch(() => undefined);
    await sent(made[1] ?? made[0], 'init');
    expect(made).toHaveLength(2);
  });

  it('namer: the waiting name is refused with the reason, and the next name starts a new worker', async () => {
    stubWorkers();
    const n = new StructureNamer('py/', 'wheel/');
    const p = n.propose({ atoms: [], bonds: [] } as never);
    await sent(made[0], 'name');
    made[0].onerror!({ message: 'out of memory' });
    await expect(p).rejects.toThrow('The namer failed: out of memory');
    expect(n.ready).toBe(false);
    void n.propose({ atoms: [], bonds: [] } as never).catch(() => undefined);
    await sent(made[1] ?? made[0], 'init');
    expect(made).toHaveLength(2);
  });

  it('name reader: the waiting reading comes back failed with the reason, and the next one starts a new worker', async () => {
    stubWorkers();
    const r = new NameReader('data/');
    const p = r.read('ethanol');
    await sent(made[0], 'parse');
    made[0].onerror!({ message: 'out of memory' });
    await expect(p).resolves.toMatchObject({ ok: false, message: 'The name reader failed: out of memory' });
    void r.read('methanol');
    await sent(made[1] ?? made[0], 'init');
    expect(made).toHaveLength(2);
  });
});
