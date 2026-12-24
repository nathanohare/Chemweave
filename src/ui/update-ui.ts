// Checking for a newer version (desktop app only): a quiet check a few seconds after the app
// starts, which shows a small notice in the corner if there is one, and File > Check for Updates…,
// which always says what it found. Installing keeps every open tab, unsaved changes and all, and
// the app opens them again after the restart (src/keep/restart.ts); it asks first only about a tab
// that can't be kept.

import { appVersion, compareVersions, findRelease, notesSince, newestNotes, noteLine, publishedReleases, shortNotes, worthOffering, RELEASES_PAGE, type Release, type UpdateChannel } from '../updates';
import { onFootChange, windowFoot } from './float-box';
import { ask, askChoice } from './ask';

export interface UpdateHost {
  /** Names of the open tabs with unsaved changes that can't be kept over the restart (an SI project held in memory only). */
  unkept(): string[];
  /** The version the user chose not to hear about again, if any. */
  skipped(): string | null;
  skip(version: string | null): void;
  /** Stable or Latest (Edit ▸ Settings ▸ General). */
  channel(): UpdateChannel;
  /** Open a web page in the computer's browser. */
  openPage(url: string): void;
  /**
   * The app is about to close for the installer: keep the open tabs for the next start (throws,
   * stopping the update, when one with unsaved changes couldn't be kept), then tidy up as a normal
   * close does, so the next start doesn't also offer those tabs as unsaved work to recover.
   */
  closing(): Promise<void>;
  /** Keeping the tabs failed (`closing` threw before putting anything away): what was kept isn't needed. */
  keepFailed?(): void;
  /**
   * The update didn't install after `closing` put the app's safety nets away: start the app again
   * (it reopens the kept tabs, saying why). False when it couldn't restart.
   */
  notInstalled?(why: string): Promise<boolean>;
  /** Close the app (after `closing`, without asking about unsaved changes: the tabs are kept). */
  quit?(): void;
}

export class UpdateUI {
  private box: HTMLElement | null = null;
  /** The What's New card: its own, so it can show while an update offer waits (which hides until it closes). */
  private news: HTMLElement | null = null;
  /** Watches for the What's New card leaving the page some other way than its Close button. */
  private watch: MutationObserver | null = null;
  private busy = false;
  /** The version being downloaded or installed, and a newer one a check found meanwhile. */
  private installing: string | null = null;
  private newer: { r: Release; channel: UpdateChannel } | null = null;
  /** Stops following the status bar (while a card shows). */
  private following: (() => void) | null = null;
  /** Tabs the person agreed to lose unsaved changes to (Install Anyway): not kept, and not a reason to stop. */
  unkeptAgreed: string[] = [];

  constructor(private host: UpdateHost) {}

  /** The check when the app starts: says nothing unless there is a version worth offering. */
  async quietCheck(): Promise<void> {
    let r: Release | null = null;
    // (the offer names the channel that was checked, not one chosen in Settings while it was asked)
    const channel = this.host.channel();
    try { r = await findRelease(channel); } catch { return; } // offline, or GitHub unreachable: try again next time
    if (r && worthOffering(r.version, this.host.skipped())) this.offer(r, channel);
  }

  /** File > Check for Updates…: always says what it found. */
  async check(): Promise<void> {
    // (an update being downloaded or installed: its card shows, and nothing is looked up meanwhile)
    if (this.busy && this.box?.isConnected) { this.box.hidden = false; return; }
    const mine = await appVersion();
    const channel = this.host.channel(), stable = channel === 'stable';
    const where = 'Edit ▸ Settings ▸ General chooses between Stable and Latest updates.';
    let r: Release | null;
    try {
      r = await findRelease(channel);
    } catch (e) {
      // (by its name: the version is out, and each system's installer joins it when it is ready)
      if (e instanceof Error && e.name === 'InstallerNotReady') {
        await askChoice('Check for Updates', `A newer version is out, but its installer for this computer isn’t ready yet. Check again later. You have version ${mine}.`, [{ value: 'close', label: 'Close', primary: true }], 'close', where);
        return;
      }
      const why = stable ? 'Couldn’t find the stable version on GitHub (none may have been marked yet, or GitHub can’t be reached)' : 'Couldn’t reach GitHub to check for a newer version';
      await askChoice('Check for Updates', `${why} (${String(e)}). You have version ${mine}.`, [{ value: 'close', label: 'Close', primary: true }], 'close', where);
      return;
    }
    if (!r) {
      // on Stable, a version newer than the stable one (from Latest) is kept until Stable passes it
      const note = stable ? `You have the newest stable version, or a newer one (${mine}).` : `You have the newest version (${mine}).`;
      await askChoice('Check for Updates', note, [{ value: 'close', label: 'Close', primary: true }], 'close', where);
      return;
    }
    // (asked for, the offer is seen at once: an open What's New card closes for it)
    this.closeNews();
    this.offer(r, channel);
  }

  /** Closes the What's New card, if it shows, and shows an offer that waited under it. */
  private closeNews(): void {
    this.news?.remove();
    this.newsGone();
  }

  /** The What's New card left the page (its Close button, or any other way): an offer under it shows again. */
  private newsGone(): void {
    if (this.news?.isConnected) return;
    this.news = null;
    this.watch?.disconnect();
    this.watch = null;
    if (this.box?.isConnected) this.box.hidden = false;
    this.placeCards();
  }

  private offer(r: Release, channel: UpdateChannel = this.host.channel()): void {
    // (an update being downloaded or installed keeps its card, showing even under What's New: another check
    // meanwhile leaves it as it is, as a new card would leave the download's progress and any failure writing
    // into one no longer shown. One newer than what is being installed is said on that card)
    if (this.busy && this.box?.isConnected) {
      if (this.installing && compareVersions(r.version, this.newer?.r.version ?? this.installing) > 0) { this.newer = { r, channel }; this.sayNewer(); }
      return;
    }
    this.box?.remove();
    const box = document.createElement('div');
    box.className = 'update-box';
    box.setAttribute('role', 'status');
    const h = document.createElement('strong');
    h.textContent = `Chemweave ${r.version}${channel === 'stable' ? ' (stable)' : ''} is ready`;
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = r.notes ? shortNotes(r.notes) : 'A newer version is available.';
    const bar = document.createElement('div');
    bar.className = 'update-progress';
    bar.hidden = true;
    const row = document.createElement('div');
    row.className = 'update-buttons';
    const button = (label: string, fn: () => void, main = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (main) b.className = 'primary';
      b.addEventListener('click', fn);
      row.append(b);
      return b;
    };
    button('Install and Restart', () => void this.install(r, bar, row), true);
    const away = () => { box.remove(); this.box = null; this.placeCards(); };
    button('Later', away);
    button('Skip This Version', () => { this.host.skip(r.version); away(); });
    box.append(h, p, bar, row);
    // (found by the quiet check, under an open What's New card it waits, and shows when that card goes)
    this.newsGone();
    box.hidden = !!this.news?.isConnected;
    document.body.append(box);
    this.box = box;
    this.placeCards();
  }

  /** Both cards in the corner: above the status bar, and What's New above an offer that shows. */
  private placeCards(): void {
    const foot = window.innerHeight - windowFoot() + 16;
    const offer = this.box?.isConnected ? this.box : null;
    if (offer) offer.style.bottom = `${foot}px`;
    if (this.news?.isConnected) this.news.style.bottom = `${offer && !offer.hidden ? foot + offer.getBoundingClientRect().height + 8 : foot}px`;
    if ((offer || this.news?.isConnected) && !this.following) this.following = onFootChange(() => this.placeCards());
    else if (!offer && !this.news?.isConnected) { this.following?.(); this.following = null; }
  }

  /** On the card of an update being installed: that a still newer version is out, to get after this one (it is offered at the next start), or now if this one failed. */
  private sayNewer(): void {
    const box = this.box, found = this.newer;
    if (!box?.isConnected || !found) return;
    let p = box.querySelector<HTMLParagraphElement>('.update-newer');
    if (!p) { p = document.createElement('p'); p.className = 'muted update-newer'; box.append(p); }
    p.replaceChildren(`Version ${found.r.version} is out too${this.busy ? ': it will be offered after this one is installed.' : '. '}`);
    // (the card is taller now: the notes over it move up)
    this.placeCards();
    if (this.busy) return;
    const get = document.createElement('button');
    get.type = 'button';
    get.textContent = `Get Version ${found.r.version}`;
    get.addEventListener('click', () => { this.newer = null; this.offer(found.r, found.channel); });
    p.append(get);
    this.placeCards();
  }

  /**
   * After an update: a note in the status bar, never a card over the canvas (S86). Clicking it
   * shows what changed since the version that ran last (from the releases on GitHub). Nothing when
   * GitHub can't be reached or there are no notes; Help ▸ What's New shows them any time.
   */
  async whatsNewNote(before: string, now: string): Promise<void> {
    let found: { version: string; notes: string }[];
    try { found = notesSince(await publishedReleases(), before, now); } catch { return; }
    if (!found.length) return;
    document.getElementById('status-whats-new')?.remove();
    const note = document.createElement('button');
    note.type = 'button';
    note.id = 'status-whats-new';
    note.textContent = `Updated to ${now}: What’s New`;
    note.title = 'See what changed in this version (also in Help ▸ What’s New)';
    note.addEventListener('click', () => { note.remove(); this.showWhatsNew(found, now); });
    const status = document.getElementById('status');
    if (!status) return;
    status.insertBefore(note, document.getElementById('status-side'));
  }

  /** Help ▸ What's New: the notes of the newest versions up to this one (the web version opens the releases page). */
  async whatsNew(): Promise<void> {
    const now = await appVersion();
    let found: { version: string; notes: string }[] = [];
    if (now !== 'web') try { found = newestNotes(await publishedReleases(), now); } catch { /* offline: the page says it */ }
    if (!found.length) { this.host.openPage(RELEASES_PAGE); return; }
    document.getElementById('status-whats-new')?.remove();
    this.showWhatsNew(found, now);
  }

  /** The card in the corner with the notes, opened from the status-bar note or the Help menu. */
  private showWhatsNew(found: { version: string; notes: string }[], now: string): void {
    // (a card taken off the page some other way doesn't count as showing; an update offer, or the
    // progress of its download, waits hidden under the notes and shows again when they close)
    if (this.news?.isConnected) return;
    this.newsGone();
    const box = document.createElement('div');
    box.className = 'update-box whats-new';
    box.setAttribute('role', 'status');
    const h = document.createElement('strong');
    h.textContent = `What’s New in Chemweave ${now}`;
    const list = document.createElement('div');
    list.className = 'whats-new-list';
    // every change of each version, under its kind (Added, Fixed…), so whoever reported a problem
    // can find its fix; the list scrolls when it is long
    for (const r of found.slice(0, 5)) {
      const sec = document.createElement('section');
      const v = document.createElement('b');
      v.textContent = r.version;
      sec.append(v);
      const lines = r.notes.split('\n').map(noteLine);
      // an older release (before change files) has no kinds of change: its first lines, as before
      if (!lines.some((l) => l.heading)) {
        const p = document.createElement('p');
        p.textContent = shortNotes(r.notes, 3);
        sec.append(p);
      }
      let ul: HTMLUListElement | null = null;
      for (const line of lines.some((l) => l.heading) ? lines : []) {
        if (line.heading) {
          const kind = document.createElement('div');
          kind.className = 'whats-new-kind';
          kind.textContent = line.heading;
          sec.append(kind);
          ul = null;
        } else if (line.text) {
          if (!ul) { ul = document.createElement('ul'); sec.append(ul); }
          const li = document.createElement('li');
          li.textContent = line.text;
          ul.append(li);
        }
      }
      list.append(sec);
    }
    const row = document.createElement('div');
    row.className = 'update-buttons';
    const all = document.createElement('button');
    all.type = 'button';
    all.textContent = 'All Release Notes';
    all.addEventListener('click', () => this.host.openPage(RELEASES_PAGE));
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'primary';
    ok.textContent = 'Close';
    ok.addEventListener('click', () => this.closeNews());
    row.append(ok, all);
    box.append(h, list, row);
    const offer = this.box?.isConnected ? this.box : null;
    // (an update being installed keeps its progress showing: the notes go above it)
    if (offer && !this.busy) offer.hidden = true;
    document.body.append(box);
    this.news = box;
    this.placeCards();
    if (typeof MutationObserver !== 'undefined') {
      this.watch = new MutationObserver(() => { if (!box.isConnected) this.newsGone(); });
      this.watch.observe(document.body, { childList: true });
    }
  }

  private async install(r: Release, bar: HTMLElement, row: HTMLElement): Promise<void> {
    if (this.busy) return;
    const open = this.host.unkept();
    if (open.length) {
      const ok = await ask('Install the Update?', [], {
        ok: 'Install Anyway',
        note: `The app restarts to install version ${r.version}. Other tabs reopen as they are, but these can’t be kept and will lose their unsaved changes: ${open.join(', ')}. Choose Cancel to save them first.`,
      });
      if (!ok) return;
    }
    this.unkeptAgreed = open;
    this.busy = true;
    this.installing = r.version;
    // (one newer than this, found before, is still said and still to be had should this fail again)
    if (this.newer && compareVersions(this.newer.r.version, r.version) <= 0) this.newer = null;
    this.box?.querySelector('.update-newer')?.remove();
    this.sayNewer();
    row.hidden = true;
    bar.hidden = false;
    bar.textContent = 'Downloading…';
    // 'closing': the tabs are being kept; 'closed': kept, and the app's safety nets put away for the installer
    const at: { stage: 'download' | 'closing' | 'closed'; wait: HTMLDialogElement | null } = { stage: 'download', wait: null };
    try {
      await r.install((done) => {
        bar.textContent = done === null ? 'Downloading…' : done >= 1 ? 'Installing…' : `Downloading… ${Math.round(done * 100)}%`;
      }, async () => {
        at.stage = 'closing';
        // nothing typed from here on would be in what is kept
        at.wait = restartWindow(`Restarting to install version ${r.version}…`);
        await this.host.closing();
        at.stage = 'closed';
      });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      const wait = at.wait;
      if (at.stage === 'closed' && wait) {
        // the app can't go on safely as it is (AutoSave and recovery copies stopped): start again, the tabs as they were
        const w = wait;
        restartText(w, `The update didn’t install: ${why}. Chemweave restarts, and your tabs will be restored.`);
        if (!(await this.host.notInstalled?.(why).catch(() => false))) {
          // (no going on working here: AutoSave, recovery copies and the SI projects' locks are put away,
          // and closing would ask about nothing, so what was typed now would be lost; what was kept
          // comes back at the next start)
          restartText(w, `The update didn’t install: ${why}. Close Chemweave and start it again to carry on: your tabs, unsaved changes included, will be restored.`);
          const quit = this.host.quit;
          if (quit) {
            const go = document.createElement('button');
            go.type = 'button';
            go.textContent = 'Close Chemweave';
            go.addEventListener('click', () => quit());
            w.append(go);
          }
        }
        return;
      }
      if (wait) endWindow(wait);
      if (at.stage === 'closing') this.host.keepFailed?.();
      bar.textContent = `The update didn’t install: ${why}`;
      row.hidden = false;
      // (taller now, with its reason and its buttons back: the notes over it move up)
      this.placeCards();
    } finally {
      this.busy = false;
      this.installing = null;
      // (this one failed: the newer one can be had now)
      if (at.stage !== 'closed') this.sayNewer();
    }
  }
}

/** The window shown while the app closes for the installer: it takes the keys and clicks, so nothing is typed after the tabs are kept. */
function restartWindow(text: string): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = 'update-restart';
  d.dataset.outsideClick = 'keep';
  const p = document.createElement('p');
  p.textContent = text;
  d.append(p);
  // (Esc doesn't close it: the key is stopped too, as Chromium lets a page refuse 'cancel' only once
  // until the next click; and closed some other way, it shows again until endWindow() takes it away)
  d.addEventListener('cancel', (e) => e.preventDefault());
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
  d.addEventListener('close', () => { if (d.isConnected && !d.open && !ended.has(d)) showWait(d); });
  document.body.append(d);
  showWait(d);
  return d;
}

/** Restart windows endWindow() has taken away: these stay closed. */
const ended = new WeakSet<HTMLDialogElement>();

function showWait(d: HTMLDialogElement): void {
  // (where windows can't be shown as modal, as in tests, it is just there)
  try { d.showModal(); } catch { d.setAttribute('open', ''); }
}

function restartText(d: HTMLDialogElement, text: string): void {
  d.querySelector('p')!.textContent = text;
}

function endWindow(d: HTMLDialogElement): void {
  ended.add(d);
  try { d.close(); } catch { /* not shown as modal */ }
  d.remove();
}
