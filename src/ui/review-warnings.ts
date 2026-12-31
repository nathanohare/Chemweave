// Review Warnings: goes through a file's warnings one at a time, as Word's spelling and grammar review does,
// with the same choices as in the Warnings list. Which types it stops on is chosen in Settings ▸ Warnings
// (the Review boxes), apart from which are listed.

import { warningPath, warningType } from '../warnings/types';
import { FloatBox } from './float-box';
import { fileWord, type WarningItem, type WarningsHost } from './warnings-view';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class ReviewWarnings {
  private box: FloatBox | null = null;
  private host: WarningsHost | null = null;
  private at = 0;
  private key = '';
  /** The item last drawn, so a refresh with nothing new leaves the pane (and the keys in it) alone. */
  private drawn = '';
  private timer = 0;
  /** One of the pane's own buttons changed something: the review goes on to the warning that comes next. */
  private acted = false;
  /** How many there were when it was drawn. */
  private count = 0;

  get open(): boolean {
    return !!this.box?.open;
  }

  /** Start at the first warning (or where `near` says), or say there is none. */
  start(host: WarningsHost, near?: string): void {
    this.host = host;
    if (!this.box) {
      this.box = new FloatBox('Review Warnings', () => this.box!.dock(!this.box!.docked), () => { this.host = null; });
      this.box.el.classList.add('review-warnings');
      this.box.el.setAttribute('aria-label', 'Review Warnings');
    }
    const list = host.items('review');
    this.at = Math.max(0, near ? list.findIndex((x) => x.key === near) : 0);
    this.key = '';
    this.drawn = '';
    this.draw(list, true);
    this.box.show();
    this.focusFirst();
  }

  close(): void {
    this.box?.close();
  }

  /** The file or the settings changed: the same warning if it is still there, else the one now in its place. */
  refresh(): void {
    // (in a moment: going to a warning can turn to another slide, whose drawing is not there yet)
    if (this.open && !this.timer) this.timer = window.setTimeout(() => this.again(), 0);
  }

  /** What the warnings are made from has been read since the review started: the first one is gone to, if it had none. */
  ready(): void {
    if (this.open && this.host && !this.key) this.draw(this.host.items('review'), true);
  }

  private again(): void {
    this.timer = 0;
    if (!this.open || !this.host) return;
    const list = this.host.items('review'), same = list.findIndex((x) => x.key === this.key), fewer = list.length < this.count;
    if (same >= 0) this.at = same;
    // (the change can come later than its button: a project is written first)
    // (of two of the same words in a text, the second is the first once that one is put right)
    const go = this.acted && (same < 0 || fewer);
    this.draw(list, go);
  }

  private draw(list: WarningItem[], go: boolean): void {
    const box = this.box!, host = this.host!;
    this.count = list.length;
    if (go) this.acted = false;
    if (this.at >= list.length) this.at = 0;
    const x = list[this.at] as WarningItem | undefined, t = x && warningType(x.type);
    const drawn = x ? `${this.at}/${list.length}\n${x.key}\n${x.text}\n${x.fix?.label ?? ''}` : 'none';
    if (drawn === this.drawn) return;
    const first = !this.drawn, inside = box.el.contains(document.activeElement);
    this.drawn = drawn;
    this.key = x?.key ?? '';
    const more = x?.choices?.() ?? [];
    box.title = x ? `Review Warnings (${this.at + 1} of ${list.length})` : 'Review Warnings';
    box.body.innerHTML = x
      ? `<p class="rw-cat">${esc([x.where ?? '', t ? warningPath(t) : ''].filter(Boolean).join(' · '))}</p><p class="rw-text" aria-live="polite">${esc(x.text)}</p><p class="rw-why">${esc(t?.why ?? '')}</p>`
        + `<div class="rw-acts">${x.fix ? `<button type="button" class="primary rw-wide" data-a="fix">${esc(x.fix.label)}</button>` : ''}${more.map((c, i) => `<button type="button"${c.all || (i === more.length - 2 && i % 2 === 0) ? ' class="rw-wide"' : ''} data-a="choice" data-i="${i}" title="${esc(c.title)}">${esc(c.label)}</button>`).join('')}`
        + '<button type="button" data-a="ignore" title="Stop flagging this one until it changes (saved with the file)">Ignore</button><button type="button" data-a="all" title="Ignore every warning of this type here now (saved with the file)">Ignore All Like This</button>'
        + `<button type="button" class="rw-wide" data-a="here" title="Stop showing this type of warning in this file (saved with it)">Turn Off for This ${fileWord(host)}</button>`
        + '<button type="button" class="rw-wide" data-a="everywhere" title="Stop showing this type of warning in every file">Turn Off Everywhere</button></div>'
        + `<div class="rw-foot"><button type="button" data-a="prev"${list.length < 2 ? ' disabled' : ''}>‹ Previous</button><button type="button" data-a="next"${list.length < 2 ? ' disabled' : ''}>Next ›</button><button type="button" class="link" data-a="types" title="Settings ▸ Warnings: which types a review includes">Choose Types</button></div>`
      : `<p class="rw-text">${first ? 'No warnings to review.' : 'Review complete. There are no more warnings.'}</p><div class="rw-foot"><button type="button" data-a="close">Close</button><button type="button" class="link" data-a="types" title="Settings ▸ Warnings: which types a review includes">Choose Types</button></div>`;
    for (const b of box.body.querySelectorAll<HTMLButtonElement>('[data-a]')) b.addEventListener('click', () => {
      const a = b.dataset.a!;
      if (a === 'close') this.close();
      else if (a === 'types') host.settings();
      else if (a === 'prev' || a === 'next') this.step(a === 'next' ? 1 : -1);
      else if (!x) return;
      else {
        this.acted = true;
        if (a === 'fix') x.fix?.run();
        else if (a === 'choice') more[Number(b.dataset.i)].run();
        else if (a === 'ignore') host.ignore([x]);
        else if (a === 'all') host.ignore(host.items('review').filter((y) => y.type === x.type));
        else if (a === 'here') host.setOffHere(x.type, true);
        else host.setOffEverywhere(x.type, true);
      }
    });
    if (host.readOnly?.()) for (const b of box.body.querySelectorAll<HTMLButtonElement>('[data-a="fix"], [data-a="choice"], [data-a="ignore"], [data-a="all"], [data-a="here"]')) { b.disabled = true; b.title = 'This file is open read-only'; }
    if (inside) this.focusFirst();
    // (gone to when the review reaches it, not when something else on the page changes)
    if (x && go) x.goTo();
  }

  private step(by: number): void {
    const list = this.host!.items('review');
    if (list.length) this.at = (this.at + by + list.length) % list.length;
    this.draw(list, true);
  }

  private focusFirst(): void {
    this.box!.body.querySelector<HTMLButtonElement>('[data-a="fix"]:enabled, [data-a="ignore"]:enabled, [data-a="next"]:enabled, [data-a="close"]')?.focus({ preventScroll: true });
  }
}
