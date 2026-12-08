// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { aboutBody } from '../src/ui/about';
import { ask } from '../src/ui/ask';

// jsdom has no showModal
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('About Chemweave', () => {
  it('keeps the notices in sections and opens references through the host', () => {
    const open = vi.fn();
    const body = aboutBody('web', open);
    expect([...body.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'About', 'License and Source', 'Data', 'Trademarks and History',
    ]);
    expect(body.textContent).toContain('Version for the browser (beta)');
    expect(body.textContent).toContain('Help ▸ Report a Problem');
    expect(body.textContent).toContain('nmrshiftdb2 Database License');
    expect(body.textContent).toContain('NMRexp (CC BY 4.0)');
    expect(body.textContent).toContain('formerly called Chem Illustrator');
    const source = [...body.querySelectorAll('a')].find((a) => a.textContent === 'source on GitHub')!;
    source.click();
    expect(open).toHaveBeenCalledWith(source.href);
  });

  it('opens with Close focused, so Enter closes the window rather than opening a link', async () => {
    const shown = ask('About Chemweave', [], { ok: 'Close', noCancel: true, body: aboutBody('web', vi.fn()) });
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const close = [...d.querySelectorAll('button')].find((b) => b.textContent === 'Close')!;
    expect(document.activeElement).toBe(close);
    d.querySelector('form')!.requestSubmit();
    expect(await shown).toEqual({});
  });
});
