// @vitest-environment jsdom
//
// The structure reader on the desktop: a picture that is waiting to be sent to the worker when
// another one makes the reader fall back to WebAssembly is read, not dropped with an error, and a
// native read that never answers is given up after a time instead of holding up every picture
// behind it.

import { describe, it, expect, vi } from 'vitest';
import { pageDecoder, NativeReadError } from '../src/recognise/native-read';

let nativeReady = true;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: { name?: string }) => {
    if (cmd === 'recognise_native_ready') {
      if (!nativeReady) throw 'no';
      return null;
    }
    if (cmd === 'recognise_native_release') return null;
    if (cmd === 'pack_read') {
      if (args.name === 'vocab.json') return new TextEncoder().encode(JSON.stringify({ layers: 1, heads: 1, dk: 2, size: 384 })).buffer;
      return new ArrayBuffer(8);
    }
    throw new Error('unexpected ' + cmd);
  },
}));

class FakeWorker {
  static started: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  terminated = false;
  constructor() { FakeWorker.started.push(this); }
  postMessage(m: { type: string; id?: number }) {
    const send = (data: unknown) => setTimeout(() => { if (!this.terminated) this.onmessage?.({ data }); }, 0);
    if (m.type === 'init') send({ type: 'ready', ms: 1 });
    if (m.type === 'read') send({ type: 'read', id: m.id, graph: { smiles: 'ok', symbols: [], coords: [], edges: [], atomScores: [], confidence: 1 }, w: 1, h: 1, ms: 1, modelMs: 1 });
  }
  terminate() { this.terminated = true; }
}
vi.stubGlobal('Worker', FakeWorker);
const { LocalReader } = await import('../src/recognise/reader');
const pixels = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) };

describe('structure reader fallback race', () => {
  it('a picture whose reader was replaced while it waited is read by the new one', async () => {
    const r = new LocalReader();
    await r.read(pixels); // loaded
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const waiting = r.read(pixels);
    // (another picture failed natively just now: the worker goes and a WebAssembly one is to start)
    (r as unknown as { useWasm(why: string): void }).useWasm('out of memory');
    const got = await waiting;
    warn.mockRestore();
    expect(got.kind === 'graph' && got.graph.smiles).toBe('ok');
    expect(FakeWorker.started).toHaveLength(2);
  });
});

describe('a native read that never answers', () => {
  it('fails as a native failure after the time, so the page falls back', async () => {
    vi.useFakeTimers();
    try {
      const posted: number[] = [];
      const d = pageDecoder((m) => { posted.push(m.req); }, 1000);
      const first = d.decode(new Uint8ClampedArray(4));
      const caught = first.catch((e) => e);
      await vi.advanceTimersByTimeAsync(1001);
      const e = await caught;
      expect(e).toBeInstanceOf(NativeReadError);
      // an answer that comes late is ignored, and a read that is answered in time is not failed
      d.answer({ type: 'decoded', req: posted[0], seq: new Int32Array([1]), scores: new Float32Array([0]), hidden: new Float32Array([0, 0]), dim: 2 });
      const second = d.decode(new Uint8ClampedArray(4));
      d.answer({ type: 'decoded', req: posted[1], seq: new Int32Array([1]), scores: new Float32Array([0]), hidden: new Float32Array([0, 0]), dim: 2 });
      await expect(second).resolves.toMatchObject({ dim: 2 });
      await vi.advanceTimersByTimeAsync(5000);
    } finally {
      vi.useRealTimers();
    }
  });
});
