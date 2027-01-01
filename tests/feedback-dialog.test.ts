// @vitest-environment jsdom
// The Send Feedback window: Send goes through the relay with who can read it, the email and a
// picture; a failure keeps the text; without a relay it opens GitHub as before.
import { beforeEach, describe, expect, it } from 'vitest';
import { FeedbackDialog } from '../src/ui/feedback-dialog';
import type { Picture, RelayReport } from '../src/feedback';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
function setup(send: (r: RelayReport) => Promise<{ number: number; visibility: 'private' | 'public'; url?: string }>, relay = 'https://relay.example', redraw?: (f: Blob) => Promise<Picture | null>) {
  const opened: string[] = [];
  const sent: RelayReport[] = [];
  const dlg = new FeedbackDialog({
    openWebPage: (u) => { opened.push(u); },
    copyText: async () => {},
    about: () => ({ Version: 'Version 1', Computer: 'Linux', Mode: 'drawing' }),
    pagePicture: () => PNG,
    relay,
    redraw,
    send: async (r) => { sent.push(r); return send(r); },
  });
  dlg.open('problem');
  const d = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
  const q = <T extends Element>(s: string) => d.querySelector<T>(s)!;
  return { d, q, opened, sent };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Send Feedback', () => {
  it('sends a private report by default, and a public one with the picture when chosen', async () => {
    const { d, q, sent } = setup(async (r) => ({ number: 42, visibility: r.visibility, url: r.visibility === 'public' ? 'https://github.com/o/p/issues/42' : undefined }));
    q<HTMLInputElement>('input[type=text]').value = 'Wedge flips';
    expect(q('.feedback-visibility [aria-checked="true"]').textContent).toBe('Only the Chemweave team');
    q<HTMLButtonElement>('.feedback-visibility [data-vis="public"]').click();
    q<HTMLInputElement>('#feedback-picture').click();
    expect(q('.feedback-picture-note').textContent).toBe('The picture will be public too, with any names in it.');
    q<HTMLInputElement>('input[type=email]').value = 'me@lab.edu';
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(sent[0]).toMatchObject({ visibility: 'public', title: '[Bug] Wedge flips', email: 'me@lab.edu', picture: { type: 'image/png', name: 'page.png' } });
    expect(d.textContent).toContain('Sent. Thank you!');
    expect(d.textContent).toContain('report 42');
    expect(d.textContent).toContain('See it on GitHub');
    d.close();
  });
  it('keeps the text and offers Try Again when sending fails', async () => {
    const { d, q } = setup(async () => { throw new Error('Couldn’t send (no internet connection?).'); });
    q<HTMLInputElement>('input[type=text]').value = 'Wedge flips';
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(q('.name-status').textContent).toContain('no internet');
    expect(q<HTMLButtonElement>('button[type=submit]').textContent).toBe('Try Again');
    expect(q<HTMLInputElement>('input[type=text]').value).toBe('Wedge flips');
    d.close();
  });
  it('opens GitHub as before when no relay is set up', async () => {
    const { d, q, opened, sent } = setup(async () => ({ number: 1, visibility: 'private' }), '');
    expect(q('button[type=submit]').textContent).toBe('Open on GitHub');
    expect(q<HTMLElement>('.feedback-visibility').hidden).toBe(true);
    q<HTMLInputElement>('input[type=text]').value = 'Wedge flips';
    q<HTMLFormElement>('form').requestSubmit();
    expect(opened[0]).toContain('/issues/new?title=');
    expect(sent).toHaveLength(0);
    expect(d.open).toBe(false);
  });

  describe('an error report while a draft is kept', () => {
    beforeEach(() => { document.body.innerHTML = ''; });
    function make(relay = 'https://relay.example', send: () => Promise<{ number: number; visibility: 'private' | 'public' }> = async () => ({ number: 7, visibility: 'private' })) {
      const copied: string[] = [];
      const dlg = new FeedbackDialog({
        openWebPage: () => {},
        copyText: async (t) => { copied.push(t); },
        about: () => ({ Version: 'Version 1' }),
        relay,
        send,
      });
      const dialog = () => document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
      const field = (sel: string) => dialog().querySelector<HTMLInputElement & HTMLTextAreaElement>(sel)!;
      // (the Close button, as a person would)
      const closeIt = () => [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click();
      // an unsent idea, closed by mistake
      dlg.open('idea');
      field('input[type=text]').value = 'Add a ring tool';
      field('textarea').value = 'A ring with seven atoms.';
      dialog().querySelector<HTMLButtonElement>('[data-vis=public]')!.click();
      closeIt();
      return { dlg, dialog, field, copied, closeIt };
    }
    const report = { title: 'Error: boom', extra: 'stack lines' };

    it('opens the report clean and brings the draft back when the report is closed', () => {
      const { dlg, dialog, field, closeIt } = make();
      dlg.open('problem', report);
      expect(field('input[type=text]').value).toBe('Error: boom');
      expect(field('textarea').value).toBe('');
      closeIt();
      dlg.open();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      expect(field('textarea').value).toBe('A ring with seven atoms.');
      expect(dialog().querySelector<HTMLInputElement>('input[name=feedback-kind]:checked')!.value).toBe('idea');
      expect(dialog().querySelector<HTMLElement>('.feedback-extra')!.hidden).toBe(true);
      closeIt();
    });
    it('brings the draft back after the report is sent', async () => {
      const { dlg, dialog, field, closeIt } = make();
      dlg.open('problem', report);
      dialog().querySelector<HTMLFormElement>('form')!.requestSubmit();
      await flush();
      expect(dialog().querySelector('.feedback-sent')).not.toBeNull();
      closeIt();
      dlg.open();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      closeIt();
    });
    it('keeps the error details\' box when it is emptied, and what was typed there while the report was being sent', async () => {
      const { dlg, dialog, field, closeIt } = make();
      dlg.open('problem', report);
      const box = dialog().querySelector<HTMLTextAreaElement>('.feedback-extra-text')!;
      const type = (t: string) => { box.value = t; box.dispatchEvent(new Event('input', { bubbles: true })); };
      type('');
      dialog().querySelector<HTMLInputElement>('input[value=problem]')!.dispatchEvent(new Event('change', { bubbles: true }));
      expect(dialog().querySelector<HTMLElement>('.feedback-extra')!.hidden).toBe(false);
      type('stack lines');
      dialog().querySelector<HTMLFormElement>('form')!.requestSubmit();
      type('stack lines, and what I saw');
      await flush();
      expect(dialog().textContent).toContain('What you changed while it was being sent is not in it');
      closeIt();
      dlg.open();
      expect(field('textarea').value).toContain('and what I saw');
      closeIt();
    });
    it('brings the draft back after the report is copied', async () => {
      const { dlg, dialog, field, copied, closeIt } = make();
      dlg.open('problem', report);
      dialog().querySelector<HTMLButtonElement>('.feedback-other-ways button:last-child')!.click();
      expect(copied[0]).toContain('boom');
      // (the window closes once the clipboard has the text)
      await flush();
      expect(dialog()).toBeNull();
      dlg.open();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      closeIt();
    });
    it('brings the draft back when Send Another starts a new window', async () => {
      const { dlg, dialog, field, closeIt } = make();
      dlg.open('problem', report);
      dialog().querySelector<HTMLFormElement>('form')!.requestSubmit();
      await flush();
      const again = [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Send Another')!;
      again.click();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      closeIt();
    });
    it('does not put the report in the draft when a second report replaces the first', () => {
      const { dlg, dialog, field, closeIt } = make();
      dlg.open('problem', report);
      closeIt();
      dlg.open('problem', { title: 'Error: again' });
      expect(field('input[type=text]').value).toBe('Error: again');
      closeIt();
      dlg.open();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      closeIt();
    });
    const visibility = () => document.querySelector('dialog.feedback-dialog [data-vis][aria-checked=true]')!.getAttribute('data-vis');

    it('opens the report as private even when the earlier draft was public, and the earlier choice comes back', () => {
      const { dlg, dialog, closeIt } = make();
      dlg.open();
      expect(visibility()).toBe('public');
      closeIt();
      dlg.open('problem', report);
      expect(visibility()).toBe('private');
      closeIt();
      dlg.open();
      expect(visibility()).toBe('public');
      expect(dialog()).not.toBeNull();
      closeIt();
    });
    it('keeps the earlier draft when the window is closed while the report is still sending', async () => {
      let finish!: (r: { number: number; visibility: 'private' }) => void;
      const { dlg, dialog, field, closeIt } = make('https://relay.example', () => new Promise((res) => { finish = res; }));
      dlg.open('problem', report);
      dialog().querySelector<HTMLFormElement>('form')!.requestSubmit();
      await flush();
      closeIt();
      finish({ number: 8, visibility: 'private' });
      await flush();
      dlg.open();
      expect(field('input[type=text]').value).toBe('Add a ring tool');
      expect(field('textarea').value).toBe('A ring with seven atoms.');
      closeIt();
    });
    it('keeps an error report that is closed by mistake when there was no earlier draft', () => {
      document.body.innerHTML = '';
      const dlg = new FeedbackDialog({ openWebPage: () => {}, copyText: async () => {}, about: () => ({ Version: 'Version 1' }), relay: 'https://relay.example' });
      dlg.open('problem', report);
      const dialog = () => document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
      dialog().querySelector<HTMLTextAreaElement>('textarea')!.value = 'It happened while I was drawing.';
      // Esc
      dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
      dialog().close();
      dlg.open();
      expect(dialog().querySelector<HTMLInputElement>('input[type=text]')!.value).toBe('Error: boom');
      expect(dialog().querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('It happened while I was drawing.');
      expect(dialog().querySelector<HTMLElement>('.feedback-extra')!.hidden).toBe(false);
    });
  });
});

describe('a picture file attached to a report', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  const choose = (q: <T extends Element>(s: string) => T, f: File) => {
    const pick = q<HTMLInputElement>('.feedback-picture input[type=file]');
    Object.defineProperty(pick, 'files', { value: [f], configurable: true });
    pick.dispatchEvent(new Event('change'));
  };
  const photo = () => new File(['the file as it was'], 'J Doe bench.jpg', { type: 'image/jpeg' });
  it('goes as it was drawn again, without the file or its name', async () => {
    const drawn: Picture = { name: 'picture.jpg', type: 'image/jpeg', data: 'AAAA' };
    const { d, q, sent } = setup(async (r) => ({ number: 1, visibility: r.visibility }), undefined, async () => drawn);
    q<HTMLInputElement>('input[type=text]').value = 'x';
    choose(q, photo());
    await flush();
    expect(q<HTMLImageElement>('.feedback-picture img').src).toBe('data:image/jpeg;base64,AAAA');
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(sent[0].picture).toEqual(drawn);
    expect(JSON.stringify(sent[0])).not.toMatch(/Doe|bench/);
    d.close();
  });
  it('isn’t attached, and the window says so, when it can’t be drawn', async () => {
    const { d, q, sent } = setup(async (r) => ({ number: 1, visibility: r.visibility }), undefined, async () => null);
    q<HTMLInputElement>('input[type=text]').value = 'x';
    choose(q, photo());
    await flush();
    expect(q('.name-status').textContent).toContain('isn’t attached');
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(sent[0].picture).toBeUndefined();
    d.close();
  });
  it('is the last one chosen, whichever is read first, and one that can’t be read takes the one before it off', async () => {
    const reads: ((p: Picture | null) => void)[] = [];
    const { d, q, sent } = setup(async (r) => ({ number: 1, visibility: r.visibility }), undefined, () => new Promise((done) => { reads.push(done); }));
    const pic = (data: string): Picture => ({ name: 'picture.jpg', type: 'image/jpeg', data, drawn: true });
    q<HTMLInputElement>('input[type=text]').value = 'x';
    choose(q, photo());
    choose(q, photo());
    reads[1](pic('BBBB'));
    await flush();
    reads[0](pic('AAAA'));
    await flush();
    expect(q<HTMLImageElement>('.feedback-picture img').src).toContain('BBBB');
    choose(q, photo());
    q<HTMLFormElement>('form').requestSubmit();
    expect(sent).toHaveLength(0);
    reads[2](null);
    await flush();
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(sent[0].picture).toBeUndefined();
    d.close();
  });
  it('is left out when its box is unchecked while it is being read', async () => {
    let done!: (p: Picture | null) => void;
    const { d, q, sent } = setup(async (r) => ({ number: 1, visibility: r.visibility }), undefined, () => new Promise((f) => { done = f; }));
    q<HTMLInputElement>('input[type=text]').value = 'x';
    const box = q<HTMLInputElement>('#feedback-picture');
    box.checked = true;
    choose(q, photo());
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    done({ name: 'picture.png', type: 'image/png', data: 'AAAA', drawn: true });
    await flush();
    expect(box.checked).toBe(false);
    q<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(sent[0].picture).toBeUndefined();
    d.close();
  });
});
