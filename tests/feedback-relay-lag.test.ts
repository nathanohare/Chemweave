// @vitest-environment jsdom
//
// The feedback relay when its KV list lags behind a write (a first report must not be refused
// because its own claim is not listed yet), and the app telling the sender what the relay said:
// the email could not be saved for a reply, or the text was shortened.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
// @ts-expect-error plain JavaScript (it runs on Cloudflare, not in the app)
import { takeTurn } from '../feedback-relay/worker.js';
import { relayReport, sendReport, type Feedback } from '../src/feedback';
import { FeedbackDialog } from '../src/ui/feedback-dialog';

/** A KV store whose list leaves out the newest keys, as a list that lags behind a write does. */
class LaggyKv {
  m = new Map<string, string>();
  constructor(private hidden = 1) {}
  async get(k: string) { return this.m.get(k) ?? null; }
  async put(k: string, v: string) { this.m.set(k, v); }
  async delete(k: string) { this.m.delete(k); }
  async list(o: { prefix?: string; limit?: number } = {}) {
    const all = [...this.m.keys()].filter((k) => k.startsWith(o.prefix ?? '')).sort();
    return { keys: all.slice(0, Math.max(0, all.length - this.hidden)).slice(0, o.limit ?? 1000).map((name) => ({ name })) };
  }
}

describe('the hourly limit when the list has not caught up', () => {
  // (each request a few milliseconds after the last, so the claims sort in the order they were made)
  let t = Date.UTC(2026, 0, 1, 10, 0, 0);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
  const tick = () => vi.setSystemTime((t += 5));
  it('lets a first report through though its own claim is not listed yet', async () => {
    const kv = new LaggyKv(1);
    tick(); expect(await takeTurn(kv, '203.0.113.1', 2)).toBe(true);
    // the count kept includes it
    expect([...kv.m.entries()].find(([k]) => k.startsWith('rate:'))?.[1]).toBe('1');
  });

  it('still turns away a sender who is over the limit', async () => {
    const kv = new LaggyKv(1);
    tick(); expect(await takeTurn(kv, '203.0.113.2', 2)).toBe(true);
    tick(); expect(await takeTurn(kv, '203.0.113.2', 2)).toBe(true);
    // two earlier claims fill the limit: the third is refused, and its claim is taken back
    kv.hidden = 1;
    const before = [...kv.m.keys()].filter((k) => k.startsWith('claim:')).length;
    tick(); expect(await takeTurn(kv, '203.0.113.2', 2)).toBe(false);
    expect([...kv.m.keys()].filter((k) => k.startsWith('claim:')).length).toBe(before);
  });
});

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

describe('what the sender is told about their report', () => {
  const f: Feedback = { kind: 'idea', title: 'Tables', details: 'Please.' };
  const answer = (body: object) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

  it('sendReport passes the relay\'s "contact" and "cut" answers on', async () => {
    const out = await sendReport(relayReport(f, 'public', 'jdoe@example.org'), 'https://relay.example', answer({ number: 5, visibility: 'public', contact: false, cut: true }));
    expect(out).toMatchObject({ number: 5, contact: false, cut: true });
    const plain = await sendReport(relayReport(f, 'public'), 'https://relay.example', answer({ number: 6, visibility: 'public' }));
    expect(plain.contact).toBeUndefined();
    expect(plain.cut).toBeUndefined();
  });

  describe('in the window', () => {
    beforeEach(() => { document.body.innerHTML = ''; });
    const run = async (reply: object, email = 'jdoe@example.org') => {
      const dlg = new FeedbackDialog({
        openWebPage: vi.fn(), copyText: vi.fn(), about: () => ({}), relay: 'https://relay.example',
        send: async () => ({ number: 9, visibility: 'public', ...reply }),
      } as never);
      dlg.open('idea');
      const d = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
      d.querySelector<HTMLInputElement>('input[type=text]')!.value = 'Tables';
      d.querySelector<HTMLInputElement>('input[type=email]')!.value = email;
      d.querySelector<HTMLFormElement>('form')!.requestSubmit();
      await new Promise((r) => setTimeout(r, 0));
      const text = d.textContent ?? '';
      d.close();
      return text;
    };
    it('says when the email could not be saved, and when the text was shortened', async () => {
      const bad = await run({ contact: false, cut: true });
      expect(bad).toContain('Your report was filed, but your email couldn’t be saved for a reply.');
      expect(bad).not.toContain('Any reply goes to');
      expect(bad).toContain('The report was long and was shortened');
    });
    it('says nothing extra when all went through', async () => {
      const ok = await run({});
      expect(ok).toContain('Any reply goes to jdoe@example.org.');
      expect(ok).not.toContain('shortened');
      expect(ok).not.toContain('couldn’t be saved');
    });
  });
});
