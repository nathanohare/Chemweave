// Checking for a newer version (desktop app only): a quiet check a few seconds after the app
// starts, which shows a small notice in the corner if there is one, and File > Check for Updates…,
// which always says what it found. Installing keeps every open tab, unsaved changes and all, and
// the app opens them again after the restart (src/keep/restart.ts); it asks first only about a tab
// that can't be kept.

import { bundledVersions, readNotes, versionsSince } from '../whats-new';
import { WhatsNewWindow } from './whats-new-window';
import { appVersion, compareVersions, InstalledNotRestarted, findRelease, shortNotes, worthOffering, RELEASES_PAGE, type Release, type UpdateChannel } from '../updates';
import { onFootChange, windowFoot } from './float-box';
import { ask, askChoice } from './ask';

export interface UpdateHost {
  /** Names of the open tabs with unsaved changes that can't be kept over the restart (an SI project held in memory only). */
  unkept(): string[];
  /** The version the user chose not to hear about again, if any. */
  skipped(): string | null;
  skip(version: string | null): void;
  /** The version that ran before the last update, if this copy of the app was updated. */
  updatedFrom?(): string | null;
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
  private busy = false;
  /** The update on the card failed to install: the card says why, so it stays in sight. */
  private failed = false;
  /** The version being downloaded or installed, and a newer one a check found meanwhile. */
  private installing: string | null = null;
  private newer: { r: Release; channel: UpdateChannel } | null = null;
  /** Stops following the status bar (while a card shows). */
  private following: (() => void) | null = null;
  /** Tabs the person agreed to lose unsaved changes to (Install Anyway): not kept, and not a reason to stop. */
  unkeptAgreed: string[] = [];

  private news: WhatsNewWindow;

  constructor(private host: UpdateHost) {
    this.news = new WhatsNewWindow(() => this.host.openPage(RELEASES_PAGE), () => this.placeCard());
  }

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
    // (asked for, the offer is seen at once: an open What's New window closes for it)
    this.news.close();
    this.offer(r, channel);
  }

  private offer(r: Release, channel: UpdateChannel = this.host.channel()): void {
    // (an update being downloaded or installed keeps its card: another check
    // meanwhile leaves it as it is, as a new card would leave the download's progress and any failure writing
    // into one no longer shown. One newer than what is being installed is said on that card)
    if (this.busy && this.box?.isConnected) {
      if (this.installing && compareVersions(r.version, this.newer?.r.version ?? this.installing) > 0) { this.newer = { r, channel }; this.sayNewer(); }
      return;
    }
    this.box?.remove();
    this.failed = false;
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
    const away = () => { box.remove(); this.box = null; this.placeCard(); };
    button('What’s New', () => void this.whatsNewIn(r)).title = 'See every change since the version you have';
    button('Later', away);
    button('Skip This Version', () => { this.host.skip(r.version); away(); });
    box.append(h, p, bar, row);
    document.body.append(box);
    this.box = box;
    this.placeCard();
  }

  /**
   * The offer's card in the corner, above the status bar. It would lie over the What's New window, so
   * it waits until that closes, unless an update is being installed: its progress keeps showing.
   */
  private placeCard(): void {
    const box = this.box?.isConnected ? this.box : null;
    if (box) box.hidden = this.news.isOpen && !this.busy && !this.failed;
    if (box) { box.style.bottom = `${window.innerHeight - windowFoot() + 16}px`; this.following ??= onFootChange(() => this.placeCard()); }
    else { this.following?.(); this.following = null; }
  }

  /** On the card of an update being installed: that a still newer version is out, to get after this one (it is offered at the next start), or now if this one failed. */
  private sayNewer(): void {
    const box = this.box, found = this.newer;
    if (!box?.isConnected || !found) return;
    let p = box.querySelector<HTMLParagraphElement>('.update-newer');
    if (!p) { p = document.createElement('p'); p.className = 'muted update-newer'; box.append(p); }
    p.replaceChildren(`Version ${found.r.version} is out too${this.busy ? ': it will be offered after this one is installed.' : '. '}`);
    if (this.busy) return;
    const get = document.createElement('button');
    get.type = 'button';
    get.textContent = `Get Version ${found.r.version}`;
    get.addEventListener('click', () => { this.newer = null; this.offer(found.r, found.channel); });
    p.append(get);
  }

  /**
   * After an update: a note in the status bar, never a window over the canvas (S86). Clicking it
   * shows every change since the version that ran last. Nothing when there are none to show.
   */
  async whatsNewNote(before: string, now: string): Promise<void> {
    if (!versionsSince(await bundledVersions(), before, now).some((v) => v.changes.length || v.highlights?.length)) return;
    document.getElementById('status-whats-new')?.remove();
    const note = document.createElement('button');
    note.type = 'button';
    note.id = 'status-whats-new';
    note.textContent = `Updated to ${now}: What’s New`;
    note.title = 'See what changed in this version (also in Help ▸ What’s New)';
    note.addEventListener('click', () => { note.remove(); void this.news.open({ upTo: now, after: before }); });
    const status = document.getElementById('status');
    if (!status) return;
    status.insertBefore(note, document.getElementById('status-side'));
  }

  /** Help ▸ What's New: the changes since the version run before this one (the releases page when none can be read). */
  async whatsNew(): Promise<void> {
    const now = await appVersion();
    document.getElementById('status-whats-new')?.remove();
    const kept = this.host.updatedFrom?.() ?? '';
    const from = /^\d+(\.\d+)+/.test(kept) ? kept : '';
    const upTo = now === 'web' ? '' : now;
    // (a version older than the one before, after going back to an earlier one, is no update)
    if (!await this.news.open({ upTo, after: upTo && from && compareVersions(from, upTo) < 0 ? from : '' })) this.host.openPage(RELEASES_PAGE);
  }

  /** What an update on offer brings: every change since the version running. */
  private async whatsNewIn(r: Release): Promise<void> {
    const now = await appVersion();
    await this.news.open({ upTo: r.version.replace(/^v/, ''), after: now === 'web' ? '' : now, offered: readNotes(r.notes, r.version) });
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
    this.failed = false;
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
      const installed = e instanceof InstalledNotRestarted;
      const said = installed ? why : `The update didn’t install: ${why}`;
      const wait = at.wait;
      if (at.stage === 'closed' && wait) {
        // the app can't go on safely as it is (AutoSave and recovery copies stopped): start again, the tabs as they were
        const w = wait;
        if (!installed) restartText(w, `${said}. Chemweave restarts, and your tabs will be restored.`);
        // (installed, but the restart itself failed: closing by hand is what is left)
        if (installed || !(await this.host.notInstalled?.(why).catch(() => false))) {
          // (no going on working here: AutoSave, recovery copies and the SI projects' locks are put away,
          // and closing would ask about nothing, so what was typed now would be lost; what was kept
          // comes back at the next start)
          restartText(w, `${said}. Close Chemweave and start it again to carry on: your tabs, unsaved changes included, will be restored.`);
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
      bar.textContent = said;
      this.failed = true;
      row.hidden = false;
      // (taller now, with its reason and its buttons back. It stays over an open What's New window, so the failure is seen)
      this.placeCard();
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
