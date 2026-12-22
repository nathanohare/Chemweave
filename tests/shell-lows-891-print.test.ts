// @vitest-environment jsdom
//
// Batch 891, File ▸ Print in the Windows app: pages given backward or past the last page are
// refused in the app's own Print window, with a message, rather than sent to WebView2, whose
// refusal sent the printing to the system's Print window and lost the printer and copies chosen.

import { describe, it, expect, vi } from 'vitest';

const calls: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: (cmd: string) => {
    calls.push(cmd);
    if (cmd === 'printers') return Promise.resolve({ names: ['Office laser'], default: 'Office laser' });
    return Promise.reject('unsupported: the page range is not valid');
  },
}));
const answers: Record<string, string>[] = [];
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async (_t: string, fields: { name: string; value: string }[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...answers.shift() })) }));
const errors: string[] = [];
vi.mock('../src/io/files', () => ({ showError: vi.fn(async (m: string) => { errors.push(m); }) }));

const { printPages } = await import('../src/ui/print');
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('printing in the Windows app ▸ pages that are not there', () => {
  for (const pages of ['5-2', '0', '2-9']) {
    it(`refuses "${pages}" of three pages with a message`, async () => {
      calls.length = errors.length = 0;
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130', configurable: true });
      window.print = vi.fn();
      answers.push({ printer: 'Office laser', copies: '2', pages });
      printPages({ pages: ['<svg/>', '<svg/>', '<svg/>'], w: 612, h: 792 });
      await settle();
      expect(calls).not.toContain('print_page');
      expect(window.print).not.toHaveBeenCalled();
      expect(errors.join('\n')).toContain(`Pages ${pages} can't be printed`);
      expect(document.getElementById('print-root')).toBeNull();
    });
  }
});

describe('printing in the Windows app ▸ a comma left out', () => {
  const print = async (pages: string) => {
    calls.length = errors.length = 0;
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130', configurable: true });
    window.print = vi.fn();
    answers.push({ printer: 'Office laser', copies: '1', pages });
    printPages({ pages: Array.from({ length: 12 }, () => '<svg/>'), w: 612, h: 792 });
    await settle();
  };
  it('refuses "1 2" of twelve pages rather than printing page 12', async () => {
    await print('1 2');
    expect(calls).not.toContain('print_page');
    expect(errors.join('\n')).toContain('separated by commas');
  });
  it('takes spaces beside a comma or a hyphen', async () => {
    await print(' 1 - 3 , 5 ');
    expect(errors).toEqual([]);
    expect(calls).toContain('print_page');
    document.getElementById('print-root')?.remove();
  });
});
