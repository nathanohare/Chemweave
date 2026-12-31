// The Assistant's prompt bar (review item 35, layout C): a slim bar at the bottom of the work
// area, opened with Ctrl+/ or Edit > Assistant, in every mode. Answers and the changes they
// propose show just above it; "Open as Pane" makes it a taller pane down the right for a long
// chat, and "Float as Window" a window of its own to move and size (layout B). The look chosen
// is kept. Under the box, "Will send" names each thing a question would carry (click one to leave
// it out), and Local only can be switched on right there. Nothing is sent until the person has
// turned the Assistant on once, having been told what goes where.

import { aiAsk, aiName, aiBase, isLocalAddress, localOnlyBlock, wholeDocumentOf, WHOLE_DOCUMENT, type AiPrefs, type AssistantLook, type WholeDocument } from '../ai/link';
import { buildQuestion, clearRequestLog, logRequest, parseAnswer, proposalWillLeaveOut, requestLog, requestLogPlace, sendSummary, type AssistantAction, type AssistantMode, type SendItem } from '../ai/assistant';
import { showDialog } from './dialog-host';
import { dragPress } from './drag-press';
import { onFootChange, windowFoot } from './float-box';

export interface AssistantHost {
  prefs(): AiPrefs;
  savePrefs(p: AiPrefs): void;
  mode(): AssistantMode;
  /** What could be sent from the page as it is now; null when another tab, slide or page came to the front while it was being read. */
  items(): Promise<SendItem[] | null>;
  /** Carry out an accepted proposal (one step of Undo); what happened. */
  apply(a: AssistantAction): Promise<string>;
  /** Select a scheme step's arrow; false when there is no such step. */
  markStep(n: number): boolean;
  undo(): void;
  /**
   * Where the page's Undo history stands now, as a few values that are the same only while nothing
   * has been done since (a card's Undo takes back its own proposal, never a later change).
   */
  position?(): readonly unknown[];
  /** Edit ▸ Settings ▸ AI and Online. */
  openSettings(): Promise<void>;
  /** The work area, to sit over. */
  area(): DOMRect | null;
  /** The tab in use: the conversation starts afresh in another one. */
  tab(): object;
  /**
   * Which page the tab shows now (its drawing, a slide or a Design page), as a few values that are
   * the same only while the same page is in front: a proposal is for the page the question was about.
   */
  page?(): readonly unknown[];
}

const MODE_HINT: Record<AssistantMode, string> = {
  drawing: 'Ask about the structure or scheme, or ask for one: "draw the Boc-protected amine"',
  slides: 'Ask about the structures on this slide, or ask for one',
  design: 'Ask about the structures on this page, or ask for one',
  document: 'Ask for help writing: "write the experimental for step 2", "tighten this paragraph"',
  sheet: 'Ask about the selected cells',
  si: 'Ask about chemistry or writing: nothing from the project is sent',
};

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(label: string, run: () => void, cls = '', title = ''): HTMLButtonElement {
  const b = h('button', cls, label);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', run);
  return b;
}

export class AssistantBar {
  readonly el: HTMLDivElement;
  private msgs: HTMLDivElement;
  private input: HTMLTextAreaElement;
  private sendBtn: HTMLButtonElement;
  private local: HTMLInputElement;
  private chips: HTMLDivElement;
  private looks: HTMLSpanElement;
  private head: HTMLDivElement;
  private items: SendItem[] = [];
  /** What the person switched on or off (either way) in each tab, kept between questions. */
  private choices = new WeakMap<object, Map<SendItem['id'], boolean>>();
  /** When each tab's whole document is sent, where it was set here rather than in Settings (this file only, while it is open). */
  private whole = new WeakMap<object, WholeDocument>();
  /** The tab the list was read for. */
  private itemsTab: object | null = null;
  /** Counts the readings of the list, so a slow one never replaces a newer one. */
  private reads = 0;
  /** The bar is opening (its list just read). */
  private opening = false;
  /** Changes when the conversation starts afresh (another tab); a reply to an older one is not shown. */
  private convo = 0;
  private tab: object | null = null;
  /** Where the floating window was left, and whether it has been given its size yet. */
  private at: { x: number; y: number } | null = null;
  private sized = false;

  constructor(private host: AssistantHost) {
    this.el = h('div', 'ai-bar');
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Assistant');
    this.head = h('div', 'ai-head');
    this.head.append(h('span', 'ai-title', 'Assistant'), button('×', () => this.close(), 'ai-x', 'Close (Esc)'));
    this.wireDrag(this.head);
    this.msgs = h('div', 'ai-msgs');
    this.msgs.setAttribute('aria-live', 'polite');

    const box = h('div', 'ai-in');
    const row = h('div', 'ai-row');
    const spark = h('span', 'ai-spark', '✦');
    spark.setAttribute('aria-hidden', 'true');
    this.input = h('textarea');
    this.input.rows = 1;
    this.input.setAttribute('aria-label', 'Ask the Assistant');
    this.input.addEventListener('input', () => this.fit());
    this.input.addEventListener('focus', () => { if (this.opening) this.opening = false; else void this.reread(); });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.send(); }
    });
    const tog = h('label', 'ai-tog');
    this.local = h('input');
    this.local.type = 'checkbox';
    this.local.addEventListener('change', () => this.setLocalOnly(this.local.checked));
    tog.append(this.local, document.createTextNode('Local only'));
    tog.title = 'Only a model on this computer is asked; nothing is sent anywhere else';
    this.sendBtn = button('Send', () => void this.send(), 'primary', 'Send (Enter); Shift+Enter starts a new line');
    const close = button('×', () => this.close(), 'ai-x', 'Close (Esc)');
    row.append(spark, this.input, tog, this.sendBtn, close);

    const foot = h('div', 'ai-foot');
    this.chips = h('div', 'ai-chips');
    const links = h('div', 'ai-links');
    this.looks = h('span', 'ai-looks');
    links.append(
      button('Request Log', () => this.showLog(), 'ai-link', `Every question sent, kept ${requestLogPlace()}`),
      this.looks,
      button('Settings', () => void this.host.openSettings().then(() => { this.applyLook(); return this.refresh(); }), 'ai-link', 'Edit ▸ Settings ▸ AI and Online'),
    );
    foot.append(this.chips, links);
    box.append(row, foot);
    this.el.append(this.head, this.msgs, box);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    document.body.append(this.el);
    onFootChange(() => { if (this.open) this.place(); });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  async show(): Promise<void> {
    this.el.hidden = false;
    // a conversation is about one tab's page; Accept on another's proposals would land in the wrong place
    const tab = this.host.tab();
    if (tab !== this.tab) { this.tab = tab; this.msgs.replaceChildren(); this.convo++; }
    this.applyLook();
    this.input.placeholder = MODE_HINT[this.host.mode()];
    await this.refresh();
    // (just read: the box taking the focus doesn't read it again)
    this.opening = true;
    this.input.focus();
    this.opening = false;
  }

  close(): void {
    this.el.hidden = true;
  }

  toggle(): void {
    if (this.open && (document.activeElement === this.input || this.el.contains(document.activeElement))) this.close();
    else void this.show();
  }

  private get look(): AssistantLook {
    return this.host.prefs().assistantLook ?? 'bar';
  }

  /** Show it as a bar, a pane or a floating window, and keep that for next time. */
  private setLook(look: AssistantLook): void {
    const { assistantLook: _old, ...p } = this.host.prefs();
    this.host.savePrefs(look === 'bar' ? p : { ...p, assistantLook: look });
    this.applyLook();
  }

  private applyLook(): void {
    const look = this.look;
    this.el.classList.toggle('wide', look !== 'bar');
    this.el.classList.toggle('float', look === 'window');
    this.head.hidden = look !== 'window';
    const names: Record<AssistantLook, [string, string]> = {
      bar: ['Make Bar', 'A slim bar at the bottom of the page'],
      pane: ['Open as Pane', 'A taller pane down the right, for a longer conversation'],
      window: ['Float as Window', 'A window of its own that you can move and size'],
    };
    this.looks.replaceChildren(...(['bar', 'pane', 'window'] as const).filter((l) => l !== look).map((l) => button(names[l][0], () => this.setLook(l), 'ai-link', names[l][1])));
    this.place();
  }

  /** Sit over the bottom middle of the work area, down its right side as a pane, or where the window was left. */
  private place(): void {
    const a = this.host.area();
    if (!a) return;
    const s = this.el.style;
    const look = this.look;
    if (look === 'window') {
      if (!this.sized) {
        s.width = `${Math.min(420, a.width - 24)}px`;
        s.height = `${Math.min(560, a.height - 24)}px`;
        this.sized = true;
      }
      s.maxHeight = `${windowFoot()}px`;
      const w = this.el.offsetWidth || 420, ht = this.el.offsetHeight || 560;
      const at = this.at ?? { x: a.right - w - 12, y: a.top + 12 };
      s.left = `${Math.max(0, Math.min(at.x, window.innerWidth - w))}px`;
      const foot = windowFoot(), top = Math.max(0, Math.min(at.y, foot - ht));
      s.top = `${top}px`;
      // (so sizing it from its corner stops at the status bar too)
      s.maxHeight = `${foot - top}px`;
      s.bottom = '';
      return;
    }
    s.height = s.maxHeight = '';
    this.sized = false;
    s.bottom = `${Math.max(8, window.innerHeight - a.bottom + 12)}px`;
    if (look === 'pane') {
      const w = Math.min(420, a.width - 24);
      s.width = `${w}px`;
      s.left = `${a.right - w - 12}px`;
      s.top = `${a.top + 12}px`;
    } else {
      const w = Math.min(760, a.width - 32);
      s.width = `${w}px`;
      s.left = `${a.left + (a.width - w) / 2}px`;
      s.top = '';
    }
  }

  /** The floating window moves by its title bar. */
  private wireDrag(head: HTMLElement): void {
    head.addEventListener('pointerdown', (e) => {
      if (!dragPress(e) || (e.target as HTMLElement).closest('button')) return;
      const r = this.el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => { this.at = { x: m.clientX - dx, y: m.clientY - dy }; this.place(); };
      const up = () => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
      e.preventDefault();
    });
  }

  private fit(): void {
    this.input.style.height = 'auto';
    this.input.style.height = `${Math.min(140, this.input.scrollHeight)}px`;
  }

  /** The Local only box, the "Will send" list, and the setup or opt-in when either is still needed. */
  private async refresh(): Promise<void> {
    const p = this.host.prefs();
    this.local.checked = p.localOnly;
    this.el.querySelector('.ai-setup')?.remove();
    const ready = p.provider !== 'none' && p.assistant;
    this.input.disabled = this.sendBtn.disabled = !ready;
    if (p.provider === 'none') this.setup();
    else if (!p.assistant) this.consent(p);
    const read = ++this.reads;
    const got = await this.fetchItems();
    if (read !== this.reads) return;
    this.listed(got);
  }

  /**
   * The list read again as the person goes back to the question box: another structure, text or cells
   * may be selected since (or another tab be in front). Sending reads it once more.
   */
  private async reread(): Promise<void> {
    if (this.input.disabled) return;
    const read = ++this.reads;
    const got = await this.fetchItems();
    if (!got || read !== this.reads) return;
    this.listed(got);
  }

  /**
   * What could be sent now: each item as the page offers it, unless the person turned it on or off.
   * Null when another tab, slide or page came to the front while it was read (what was read is of
   * the page that was left, so none of it is used), 'unread' when the page couldn't be read.
   */
  private async fetchItems(): Promise<SendItem[] | null | 'unread'> {
    // (what was left out or added is about the tab in front, and is kept for it while others are)
    const tab = this.host.tab();
    let got: SendItem[] | null;
    try { got = await this.host.items(); } catch { return 'unread'; }
    if (!got || this.host.tab() !== tab) return null;
    const choice = this.choices.get(tab);
    const whole = this.wholeFor(tab) === 'always' && !got.some((i) => i.id === 'text');
    return got.map((i) => ({ ...i, on: choice?.get(i.id) ?? (i.on || (i.id === 'document' && whole)) }));
  }

  /** When this tab's whole document is sent: as set here for it, or as Settings has it. */
  private wholeFor(tab: object): WholeDocument {
    return this.whole.get(tab) ?? wholeDocumentOf(this.host.prefs());
  }

  /** The list of when the whole document is sent, for the file in front (its default is in Settings). */
  private wholeSelect(tab: object): HTMLSelectElement {
    const s = h('select', 'ai-whole');
    s.setAttribute('aria-label', 'Whole document, for this file');
    s.title = 'When the whole document\'s text is sent, for this file only. The default for new files is in Settings ▸ AI and Online';
    for (const o of WHOLE_DOCUMENT) s.append(new Option(o.label, o.value));
    s.value = this.wholeFor(tab);
    s.addEventListener('change', () => {
      if (this.host.tab() !== tab) { void this.reread(); return; }
      const on = this.items.some((i) => i.id === 'document' && i.on);
      this.whole.set(tab, s.value as WholeDocument);
      // (stays on: on now, it isn't turned off by choosing so)
      if (s.value === 'stay' && on) this.choices.set(tab, (this.choices.get(tab) ?? new Map<SendItem['id'], boolean>()).set('document', true));
      // (on from now on: whatever it was turned off for before)
      if (s.value === 'always') this.choices.get(tab)?.delete('document');
      void this.reread();
    });
    return s;
  }

  /** The question has gone: a whole document that was turned on for it alone is off again. */
  private documentSent(tab: object): void {
    const it = this.items.find((i) => i.id === 'document');
    if (this.wholeFor(tab) !== 'once' || (it && !it.on)) return;
    // (nor is it left on for the next question when the document had nothing to send this time)
    if (it || this.choices.get(tab)?.get('document')) this.choices.get(tab)?.delete('document');
    if (!it) return;
    it.on = false;
    this.drawChips();
  }

  /** What "Will send" last listed as on for each tab, with its text. */
  private shown = new WeakMap<object, Map<SendItem['id'], string>>();

  /** Show the list as read just now. One that couldn't be read leaves the last one, when it is of the same tab. */
  private listed(got: SendItem[] | null | 'unread'): void {
    const tab = this.host.tab();
    if (got !== 'unread') this.items = got ?? [];
    else if (tab !== this.itemsTab) this.items = [];
    // (nothing was read of a tab that came to the front meanwhile, or that couldn't be read, so nothing of it is listed yet)
    this.itemsTab = got === null || (got === 'unread' && tab !== this.itemsTab) ? {} : tab;
    if (Array.isArray(got)) this.shown.set(tab, new Map(got.flatMap((i) => (i.on ? [[i.id, i.text] as const] : []))));
    this.drawChips();
  }

  private drawChips(): void {
    const c = this.chips;
    // (made again: the keys stay on the list of when the whole document is sent)
    const had = document.activeElement instanceof HTMLSelectElement && c.contains(document.activeElement);
    c.replaceChildren(h('span', 'ai-muted', 'Will send:'));
    for (const it of this.items) {
      const b = button(it.label, () => {
        // (another tab came to the front: the list is still the last one's, so it is read again)
        if (this.host.tab() !== this.itemsTab) { void this.reread(); return; }
        it.on = !it.on;
        const tab = this.host.tab();
        const choice = this.choices.get(tab) ?? new Map<SendItem['id'], boolean>();
        this.choices.set(tab, choice.set(it.id, it.on));
        this.drawChips();
      }, 'ai-chip' + (it.on ? '' : ' off'), (it.on ? 'Sent with your question. Click to leave it out.' : 'Left out. Click to send it.') + '\n\n' + it.text.slice(0, 600) + (it.text.length > 600 ? '…' : ''));
      b.setAttribute('aria-pressed', String(it.on));
      c.append(b);
      if (it.id === 'document' && this.itemsTab) {
        const s = this.wholeSelect(this.itemsTab);
        c.append(s);
        if (had) s.focus({ preventScroll: true });
      }
    }
    c.append(h('span', 'ai-chip fixed', 'your question'));
    const p = this.host.prefs();
    if (p.provider !== 'none') {
      const local = isLocalAddress(aiBase(p));
      c.append(h('span', 'ai-muted' + (local ? ' ai-local' : ''), `to ${aiName(p)}${local ? ' (this computer)' : ''}`));
    }
  }

  /** No AI model linked yet. */
  private setup(): void {
    const d = h('div', 'ai-it ai-setup');
    d.append(h('p', '', 'The Assistant uses an AI model you link: Claude, ChatGPT or Gemini with your API key, or a local model (Ollama or LM Studio) so nothing leaves this computer.'));
    d.append(button('Link an AI Model…', () => void this.host.openSettings().then(() => this.refresh()), 'primary'));
    this.msgs.prepend(d);
  }

  /** The first time: what is sent, where, and that nothing goes until it is turned on. */
  private consent(p: AiPrefs): void {
    const local = isLocalAddress(aiBase(p));
    const d = h('div', 'ai-it ai-setup');
    d.append(h('b', '', 'Turn on the Assistant?'));
    const ul = h('ul');
    for (const t of [
      `Questions go to ${aiName(p)}${local ? ', on this computer: nothing leaves it.' : ', over the internet. It is billed to your account there, and its own terms say what it keeps.'}`,
      'Each question sends only what\'s listed under “Will send” (such as the selected structure\'s SMILES or the selected text). Click an item to exclude it. Other files, tabs, file names and your key are never sent.',
      'The Assistant only proposes. Nothing on the page changes until you click Accept, and Undo reverses it.',
      `Every question sent is kept in a Request Log ${requestLogPlace()}, which you can read or clear.`,
      ...(local ? [] : ['For unpublished structures, check Local only and use a model on this computer.']),
    ]) ul.append(h('li', '', t));
    d.append(ul);
    const row = h('div', 'ai-actions');
    row.append(
      button('Turn On Assistant', () => { this.host.savePrefs({ ...this.host.prefs(), assistant: true }); void this.refresh().then(() => this.input.focus()); }, 'primary'),
      button('Not Now', () => this.close()),
    );
    d.append(row);
    this.msgs.prepend(d);
  }

  private setLocalOnly(on: boolean): void {
    const p = { ...this.host.prefs(), localOnly: on };
    this.host.savePrefs(p);
    const blocked = localOnlyBlock(p);
    if (blocked) this.note(blocked, 'warn');
    this.drawChips();
  }

  private note(text: string, cls = ''): HTMLDivElement {
    const d = h('div', 'ai-it' + (cls ? ' ' + cls : ''), text);
    this.msgs.append(d);
    this.msgs.scrollTop = this.msgs.scrollHeight;
    return d;
  }

  private async send(): Promise<void> {
    const question = this.input.value.trim();
    const p = this.host.prefs();
    if (!question || p.provider === 'none' || !p.assistant) return;
    const blocked = localOnlyBlock(p);
    if (blocked) { this.note(blocked, 'warn'); return; }
    // another tab chosen while the bar stayed open: a new conversation, about that tab's page
    const tab = this.host.tab();
    if (tab !== this.tab) { this.tab = tab; this.msgs.replaceChildren(); this.convo++; }
    // the box is emptied before anything is awaited, so Enter twice sends one question, not two
    this.input.value = '';
    this.fit();
    const convo = this.convo;
    // what is on the page now (the selection may have changed since the bar opened)
    const page = this.pageNow();
    this.reads++;
    const got = await this.fetchItems();
    if (got === null || this.host.tab() !== tab || !this.samePosition(page, this.pageNow())) {
      // (reading the page takes a moment: if another tab, slide or page came to the front, what was read is of that one)
      if (convo === this.convo && !this.input.value) { this.input.value = question; this.fit(); }
      if (convo === this.convo) this.note('Another tab or page came to the front while the question was being prepared, so nothing was sent. Try again.', 'warn');
      return;
    }
    // (nothing of a tab goes before "Will send" lists it for that tab: the list was still empty, or showed what the last tab had. What it listed there before, word for word, goes at once)
    const first = this.itemsTab === null, unseen = this.itemsTab !== tab && got !== 'unread' && got.some((i) => i.on && this.shown.get(tab)?.get(i.id) !== i.text);
    this.listed(got);
    if (unseen) {
      if (convo === this.convo) {
        if (!this.input.value) { this.input.value = question; this.fit(); }
        this.note(`${first ? '' : 'Another tab is in front now. '}Check what is listed under “Will send”, then send your question again.`, 'warn');
      }
      return;
    }
    // (the settings as they are now: Local Only ticked, or the Assistant or its service turned off, while the page was read)
    const now = this.host.prefs();
    const stopped = now.provider === 'none' || !now.assistant ? 'The Assistant was turned off while the question was being prepared, so nothing was sent.' : localOnlyBlock(now);
    if (stopped) {
      if (convo === this.convo) {
        if (!this.input.value) { this.input.value = question; this.fit(); }
        this.note(stopped, 'warn');
      }
      return;
    }
    if (got === 'unread') {
      if (convo === this.convo && !this.input.value) { this.input.value = question; this.fit(); }
      this.note('What is on the page couldn’t be read, so nothing was sent. Try again.', 'warn');
      return;
    }
    const mode = this.host.mode();
    const q = buildQuestion(this.items, question, mode);
    logRequest({ time: Date.now(), service: aiName(now), local: isLocalAddress(aiBase(now)), sent: sendSummary(this.items), text: q.text, images: q.images?.length ?? 0 });
    this.documentSent(tab);
    this.msgs.append(h('div', 'ai-me', question));
    const wait = this.note('Thinking…', 'ai-muted');
    // (a second question while this one is out is fine: each answer is shown when it arrives)
    try {
      const answer = await aiAsk(now, q);
      if (convo !== this.convo) { wait.remove(); return; }
      this.answer(answer, tab, page, mode, wait);
    } catch (e) {
      if (convo !== this.convo) { wait.remove(); return; }
      // (in the place of its Thinking… line: under its own question, however the answers are ordered)
      const said = this.note(`The model didn't answer: ${e instanceof Error ? e.message : String(e)}`, 'warn');
      if (wait.isConnected) wait.replaceWith(said);
    }
  }

  /** The answer's words, then a card for each change it proposes. `mode`: what the question was asked in (another tab may be in front by now). */
  private answer(text: string, tab: object, page: readonly unknown[], mode: AssistantMode, wait?: HTMLElement): void {
    const { prose, actions } = parseAnswer(text);
    const d = h('div', 'ai-it');
    for (const para of prose.split(/\n{2,}/).filter((x) => x.trim())) d.append(h('p', '', para.trim()));
    for (const a of actions) d.append(this.card(a, tab, page, mode));
    if (!d.childNodes.length) d.append(h('p', 'ai-muted', '(No answer.)'));
    // in the place of its Thinking… line, so each answer sits under its own question
    if (wait?.isConnected) wait.replaceWith(d); else this.msgs.append(d);
    this.msgs.scrollTop = this.msgs.scrollHeight;
  }

  /** Where the page's history stands (nothing to tell it by when the host doesn't say). */
  private position(): readonly unknown[] {
    return this.host.position?.() ?? [];
  }

  /** Which page the tab shows (nothing to tell it by when the host doesn't say). */
  private pageNow(): readonly unknown[] {
    return this.host.page?.() ?? [];
  }

  private samePosition(a: readonly unknown[], b: readonly unknown[]): boolean {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }

  private card(a: AssistantAction, tab: object, page: readonly unknown[], mode: AssistantMode): HTMLElement {
    const c = h('div', 'ai-prop');
    if (a.type === 'check') {
      c.append(h('b', '', 'Check'));
      const ul = h('ul', 'ai-checks');
      for (const f of a.findings) {
        const li = h('li', 'ai-' + f.level);
        li.append(h('span', 'ai-level', f.level === 'warn' ? 'Problem' : f.level === 'ok' ? 'OK' : 'Note'), document.createTextNode(' ' + f.text + ' '));
        if (f.step !== undefined) {
          const n = f.step;
          li.append(button(`Show step ${n}`, () => { if (!this.host.markStep(n)) this.note(`There is no step ${n} on this page.`, 'ai-muted'); }, 'ai-link'));
        }
        ul.append(li);
      }
      c.append(ul);
      return c;
    }
    const head = h('div', 'ai-actions');
    if (a.type === 'structure') {
      head.append(h('b', '', a.replace ? 'Proposed: in place of the selected structure' : 'Proposed: a new structure'));
      c.append(head);
      if (a.name) c.append(h('div', '', a.name));
      c.append(h('code', 'ai-smiles', a.smiles));
      // (what the drawing would leave out of it, said before Accept as well as after)
      const lost = proposalWillLeaveOut(a.smiles, mode);
      if (lost) c.append(h('div', 'ai-muted ai-left-out', lost));
    } else {
      head.append(h('b', '', a.replace ? 'Proposed: in place of the selected text' : 'Proposed: text to add'));
      c.append(head, h('div', 'ai-text', a.text));
    }
    const row = h('div', 'ai-actions');
    const status = h('span', 'ai-muted');
    // a proposal is for the tab it was asked in: the bar can stay open while another tab is chosen
    const accept = button('Accept', () => void (async () => {
      if (this.host.tab() !== tab) { status.textContent = 'This was asked about another tab. Go back to that tab to accept it.'; return; }
      if (!this.samePosition(page, this.pageNow())) { status.textContent = 'This was asked about another slide or page. Go back to it to accept it.'; return; }
      accept.disabled = reject.disabled = true;
      const start = this.position();
      const said = await this.host.apply(a).catch((e) => `Could not: ${String(e)}`);
      status.textContent = said;
      // nothing was changed (the message says why, often "try again"): Accept and Reject stay usable.
      // Not when something was (a failure after the structure was drawn): a second Accept would draw it twice.
      if (!/^(Replaced|Drew|Added)/.test(said)) {
        // (another tab, slide or page showing by now has a history of its own, which says nothing of this one's: the host's message stands. A failure part way keeps Accept off)
        const elsewhere = this.host.tab() !== tab || !this.samePosition(page, this.pageNow());
        if (elsewhere ? !said.startsWith('Could not') : this.samePosition(start, this.position())) accept.disabled = reject.disabled = false;
        else if (elsewhere) reject.disabled = false;
        // (the drawing changed meanwhile, by this or by the person: Accept stays off, so the host's message, which may say to try again, is
        // replaced rather than added to; Reject is usable, so the card can be dismissed)
        else {
          // (a failure that says what went wrong, "Could not: …", is kept: it was not a refusal, and says what part failed)
          const off = 'The drawing changed while this was being applied, so Accept is off for it: ask again if you still want it.';
          status.textContent = said.startsWith('Could not') ? `${said} ${off}` : off;
          reject.disabled = false;
        }
        return;
      }
      const after = this.position();
      const undo = button('Undo', () => {
        // only while this proposal is still the last thing done: Undo would otherwise take back something later
        if (!this.samePosition(after, this.position())) {
          status.textContent = 'Something else was changed after this. Use Edit ▸ Undo to go back step by step.';
        } else {
          this.host.undo();
          status.textContent = 'Undone.';
        }
        undo.remove();
      }, '', 'Undo (Ctrl+Z)');
      row.append(undo);
    })(), 'primary');
    const reject = button('Reject', () => { accept.disabled = reject.disabled = true; status.textContent = 'Rejected.'; });
    row.append(accept, reject, status);
    c.append(row);
    return c;
  }

  /** The Request Log: every question sent, newest first, with Clear. */
  private showLog(): void {
    const d = h('dialog', 'ai-log');
    d.setAttribute('aria-label', 'Request Log');
    const fill = () => {
      const list = requestLog();
      const body = h('div', 'ai-log-list');
      if (!list.length) body.append(h('p', 'ai-muted', 'Nothing has been sent.'));
      for (const e of list) {
        const det = h('details');
        const sum = h('summary');
        sum.textContent = `${new Date(e.time).toLocaleString()} · ${e.service}${e.local ? ' (this computer)' : ''} · ${e.sent}${e.images ? ` · ${e.images} picture${e.images > 1 ? 's' : ''}` : ''}`;
        det.append(sum, h('pre', '', e.text));
        body.append(det);
      }
      d.replaceChildren(
        h('h2', '', 'Request Log'),
        h('p', 'ai-muted', `Every question the Assistant sent, and everything sent with it. Kept ${requestLogPlace()} only (the last 200).`),
        body,
        (() => {
          const row = h('div', 'ai-actions');
          row.append(button('Clear Log', () => { clearRequestLog(); fill(); }, '', 'Forget every request kept here'), h('span', 'grow'), button('Close', () => d.close(), 'primary'));
          return row;
        })(),
      );
    };
    fill();
    d.addEventListener('close', () => d.remove());
    showDialog(d);
  }
}
