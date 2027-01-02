// Small windows that ask for a value or two (Rotate…, Scale…). The desktop app can't rely on
// the browser's own prompt boxes, so these are drawn by the page.

import { dialogChanged, markDialogChanged } from './outside-click';
import { macKeys } from './mac-keys';
import { bindNumericStep, keepInRange, setAutoNumber } from './num-range';
import { previewSlot, showDialog } from './dialog-host';
import { addInfo } from './info-tip';
export interface Field {
  name: string;
  label: string;
  /** Use a compact window when this is the only field. */
  compact?: boolean;
  value: string;
  /** Text after the box, such as a unit. */
  unit?: string;
  /** A checkbox gives 'true' or 'false', or 'mixed' (shown with a dash) when that was its value and it wasn't clicked. A heading is a subheading over the fields after it (no box; its help goes in an "i" beside it). */
  type?: 'number' | 'text' | 'textarea' | 'checkbox' | 'color' | 'password' | 'heading';
  /** Grey example text shown in an empty box. */
  placeholder?: string;
  /** The gray text again as another field is changed by the person (undefined leaves it). */
  placeholderFor?: (values: Record<string, string>, changed: string) => Promise<string | undefined>;
  /** Grow a textarea from three to eight rows as lines are entered. */
  growRows?: boolean;
  /** A textarea that Enter sends while its text is one line (a line break at its end, as pasted, not counted); Shift+Enter starts a new line. */
  enterSubmits?: boolean;
  /** A number box's range: what is typed outside it is brought back to the nearest end. */
  min?: number;
  max?: number;
  /** Increment for a number box's spinner and Up/Down arrows (Shift: ×5). */
  step?: number;
  /** Fields that follow each other with the same group share one row under that name, each with its own small label (Left, Center, Right). */
  group?: string;
  /** What a blank number box stands for when its placeholder is a word ("Automatic"): its first step goes from here. */
  auto?: number;
  /** Visually indent a dependent sub-option under the setting above it. */
  indent?: boolean;
  /** Optional rich HTML example badge shown beside the control (e.g. `PdCl2 → <b>PdCl<sub>2</sub></b>`). */
  exampleHtml?: string;
  /** Optional section anchor (`data-sec`) on a heading row so deep-links can scroll directly to it. */
  sec?: string;
  /** Pick one of these instead of typing. */
  options?: { value: string; label: string }[];
  /** Offered in a list under a text box, which can still be typed in. */
  suggestions?: string[];
  /** Help for the field, behind an "i" beside its name. */
  help?: string;
  /** A small picture of the choice beside the box, drawn again as it or another field changes. */
  inline?: (value: string, values: Record<string, string>) => Node;
  /** A drop-down list only as wide as its choices, with its picture (`inline`) right beside it. */
  short?: boolean;
  /** A drop-down list of its own on the same row, after the label (a checkbox's units, say); its value comes back under its own name. */
  beside?: { name: string; value: string; options: { value: string; label: string }[]; label: string };
  /** Color boxes after a drop-down list, on its row, shown while the list's value is `when` (an orbital's two phase colors); each value comes back under its own name. */
  colors?: { when: string; items: { name: string; value: string; label: string }[] };
  /** When another field is changed by the person, this field may change with it: gets all the values and the changed field's name, returns this field's new value (or undefined to leave it). The person can still type over it. */
  follow?: (values: Record<string, string>, changed: string) => string | undefined;
  /** Whether the field is switched off (dimmed and not typed into) given the values now, checked when the window opens and as any field is changed; its value still comes back. */
  disabledWhen?: (values: Record<string, string>) => boolean;
  /** A text box's Insert drop-down: picking an item types its `text` at the caret (Insert Page Number and the like). */
  inserts?: { label: string; items: { text: string; label: string }[] };
}

/** A bigger picture of what the settings will look like, beside them (the Settings window's right-hand pane), drawn again as anything changes. */
export interface AskPreview {
  title: string;
  /** Under the fields, rather than in the Settings window's right-hand pane. */
  below?: boolean;
  /** A wider right-hand pane, for a preview that is wider than tall (a reaction scheme). */
  wide?: boolean;
  /** `focus` names the field being hovered or typed in (a preview can show what it sets). */
  draw: (values: Record<string, string>, focus?: string) => Node;
}

/** Buttons in an ask window that act at once rather than when it is saved. */
export interface AskActions {
  label: string;
  help?: string;
  buttons: { text: string; run: (say: (text: string) => void) => void }[];
}

/** An ask window that can be put aside (see ask's `onOpen`). */
export interface AskWindow { el: HTMLDialogElement; hide(): void; show(): void; cancel(): void }

/** What a box holds, as the caller gets it. */
const valueOf = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string =>
  !(el instanceof HTMLInputElement && el.type === 'checkbox') ? el.value : el.indeterminate ? 'mixed' : String(el.checked);

/** Show the fields; resolves with what was entered, or null if the window was cancelled. */
export function ask(title: string, fields: Field[], opts: { ok?: string; note?: string; /** The note is shown as text, not behind the title's "i", also with fields (a message with a Don't show this again box). */ showNote?: boolean; className?: string; /** Only an OK button, for a message. */ noCancel?: boolean; /** A short list under the note (two columns: what, and its value). */ lines?: [string, string][]; /** A list of points under the note (each a line of its own, left aligned). */ points?: string[]; preview?: AskPreview; /** Called with the values as they are typed or picked (a live preview). */ onInput?: (values: Record<string, string>) => void; /** Looks at what was entered before the window closes: what is wrong with it (said in the window, which stays open), or null. */ check?: (values: Record<string, string>) => string | null; /** A row of buttons under the fields that act at once (Export Settings…), with a name, its help behind an "i", and a line they can write to. */ actions?: AskActions; /** Something of the caller's own under the fields (a table to edit), read by the caller when the window is saved. */ body?: HTMLElement; /** Given, as the window opens, what puts it aside while something else has the screen (a group drawn on the drawing area, which a modal window would cover) and brings it back as it was. */ onOpen?: (w: AskWindow) => void } = {}): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = opts.className ? `ask ${opts.className}` : 'ask';
    if (fields.length === 1 && fields[0].compact) d.classList.add('ask-compact');
    const form = document.createElement('form');
    form.className = 'ask-form';
    form.noValidate = true;
    const h = document.createElement('h2');
    h.textContent = title;
    form.append(h);
    // the window's help sits in an "i" beside its title; a window with nothing to fill in (no
    // fields, nothing of the caller's own) is a message, and its note is the message
    if (opts.note && !opts.showNote && (fields.length || opts.body)) addInfo(h, opts.note);
    else if (opts.note) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = macKeys(opts.note);
      if (opts.showNote) { p.id = 'ask-shown-note'; d.setAttribute('aria-describedby', p.id); }
      form.append(p);
    }
    if (opts.lines?.length) {
      const t = document.createElement('table');
      t.className = 'ask-lines';
      for (const [a, b] of opts.lines) {
        const tr = t.insertRow();
        tr.insertCell().textContent = a;
        tr.insertCell().textContent = b;
      }
      form.append(t);
    }
    if (opts.points?.length) {
      const ul = document.createElement('ul');
      ul.className = 'ask-points';
      for (const x of opts.points) ul.appendChild(document.createElement('li')).textContent = x;
      form.append(ul);
    }
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    const inlines: (() => void)[] = [];
    for (const f of fields) {
      if (f.type === 'heading') {
        const sub = document.createElement('h3');
        sub.className = 'ask-subhead';
        if (f.sec) sub.dataset.sec = f.sec;
        sub.textContent = f.label;
        if (f.help) addInfo(sub, f.help);
        form.append(sub);
        continue;
      }
      const row = document.createElement('label');
      row.className = 'ask-row' + (f.indent ? ' ask-indent' : '');
      row.dataset.field = f.name;
      const name = document.createElement('span');
      name.className = 'ask-name';
      name.textContent = f.label;
      let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (f.type === 'textarea') {
        const ta = document.createElement('textarea');
        ta.rows = 8;
        ta.value = f.value;
        ta.spellcheck = false;
        if (f.growRows) {
          ta.classList.add('ask-growing');
          const resize = () => { ta.rows = Math.max(3, Math.min(8, ta.value.split('\n').length)); };
          resize();
          ta.addEventListener('input', resize);
        }
        if (f.enterSubmits) {
          ta.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !ta.value.trim().includes('\n')) {
              e.preventDefault();
              // (an empty box has nothing to send yet: the window stays open)
              if (ta.value.trim()) ta.form?.requestSubmit();
            }
          });
        }
        if (f.placeholder) ta.placeholder = f.placeholder;
        input = ta;
        row.classList.add('ask-wide');
      } else if (f.type === 'checkbox') {
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.checked = f.value === 'true';
        inp.indeterminate = f.value === 'mixed';
        input = inp;
        row.classList.add('ask-check');
      } else if (f.options) {
        const sel = document.createElement('select');
        for (const o of f.options) sel.add(new Option(o.label, o.value, false, o.value === f.value));
        input = sel;
      } else {
        const inp = document.createElement('input');
        inp.type = f.type ?? 'text';
        if (inp.type === 'number') {
          inp.step = f.step !== undefined ? String(f.step) : 'any';
          if (f.min !== undefined || f.max !== undefined) keepInRange(inp, f.min ?? -Infinity, f.max ?? Infinity, f.unit, f.step);
          else if (f.step !== undefined) bindNumericStep(inp, f.step);
        }
        inp.value = f.value;
        if (f.placeholder) inp.placeholder = f.placeholder;
        if (f.auto !== undefined) setAutoNumber(inp, f.auto);
        if (f.suggestions) {
          const dl = document.createElement('datalist');
          dl.id = `ask-list-${f.name}-${Math.random().toString(36).slice(2, 8)}`;
          for (const sg of f.suggestions) dl.append(new Option(sg));
          inp.setAttribute('list', dl.id);
          row.append(dl);
        }
        input = inp;
      }
      inputs.set(f.name, input);
      if (f.type === 'checkbox') row.append(input, name); else row.append(name, input);
      if (f.unit) {
        const u = document.createElement('span');
        u.className = 'muted';
        u.textContent = f.unit;
        row.append(u);
      }
      if (f.inserts && input instanceof HTMLInputElement) {
        const box = input, sel = document.createElement('select');
        sel.className = 'ask-inserts';
        sel.setAttribute('aria-label', `${f.inserts.label} in ${f.label}`);
        sel.title = `${f.inserts.label}: inserts at the cursor`;
        sel.add(new Option(`${f.inserts.label} ▾`, '', true, true));
        sel.options[0].disabled = true;
        for (const it of f.inserts.items) sel.add(new Option(it.label, it.text));
        sel.addEventListener('change', (e) => {
          e.stopPropagation();
          const t = sel.value;
          sel.selectedIndex = 0;
          if (!t) return;
          const at = box.selectionStart ?? box.value.length, to = box.selectionEnd ?? at;
          box.setRangeText(t, at, to, 'end');
          box.focus();
          box.dispatchEvent(new Event('input', { bubbles: true }));
        });
        sel.addEventListener('input', (e) => e.stopPropagation());
        row.append(sel);
      }
      if (f.beside) {
        const sel = document.createElement('select');
        sel.className = 'ask-beside';
        sel.setAttribute('aria-label', f.beside.label);
        for (const o of f.beside.options) sel.add(new Option(o.label, o.value, false, o.value === f.beside.value));
        row.classList.add('ask-has-beside');
        row.append(sel);
        inputs.set(f.beside.name, sel);
      }
      if (f.colors && input instanceof HTMLSelectElement) {
        const sel = input, when = f.colors.when;
        const box = document.createElement('span');
        box.className = 'ask-colors';
        for (const c of f.colors.items) {
          const inp = document.createElement('input');
          inp.type = 'color';
          inp.value = c.value;
          inp.title = c.label;
          inp.setAttribute('aria-label', c.label);
          box.append(inp);
          inputs.set(c.name, inp);
        }
        const shown = () => { box.hidden = sel.value !== when; };
        shown();
        sel.addEventListener('change', shown);
        row.append(box);
      }
      if (f.inline) {
        const slot = document.createElement('span');
        slot.className = 'ask-inline';
        slot.setAttribute('aria-hidden', 'true');
        if (f.short && f.type !== 'checkbox') {
          // the list and its picture together, in the boxes' column
          const pair = document.createElement('span');
          pair.className = 'ask-pair';
          input.replaceWith(pair);
          pair.append(input, slot);
        } else row.append(slot);
        if (f.type === 'checkbox') row.classList.add('ask-has-inline');
        const el = input;
        inlines.push(() => slot.replaceChildren(f.inline!(valueOf(el), values())));
      }
      if (f.exampleHtml) {
        const ex = document.createElement('span');
        ex.className = 'ask-example';
        ex.setAttribute('aria-hidden', 'true');
        ex.innerHTML = f.exampleHtml;
        row.classList.add('ask-has-example');
        row.append(ex);
      }
      if (f.help) addInfo(name, f.help);
      if (f.group) {
        // (said whole for a screen reader: "Header: Left")
        input.setAttribute('aria-label', `${f.group}: ${f.label}`);
        let set = form.lastElementChild as HTMLElement | null;
        if (!set || set.dataset.group !== f.group) {
          set = document.createElement('div');
          set.className = 'ask-group';
          set.dataset.group = f.group;
          const title = document.createElement('span');
          title.className = 'ask-name';
          title.textContent = f.group;
          set.append(title, Object.assign(document.createElement('div'), { className: 'ask-group-boxes' }));
          form.append(set);
        }
        set.lastElementChild!.append(row);
      } else form.append(row);
    }
    if (opts.actions) {
      const row = document.createElement('div');
      row.className = 'ask-row ask-actions';
      const name = document.createElement('span');
      name.className = 'ask-name';
      name.textContent = opts.actions.label;
      const out = document.createElement('span');
      out.className = 'muted small';
      out.setAttribute('aria-live', 'polite');
      const say = (t: string) => { out.textContent = t; };
      const btns = document.createElement('span');
      btns.className = 'ask-action-buttons';
      for (const a of opts.actions.buttons) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = a.text;
        b.addEventListener('click', () => a.run(say));
        btns.append(b);
      }
      row.append(name, btns, out);
      if (opts.actions.help) addInfo(name, opts.actions.help);
      form.append(row);
    }
    if (opts.body) form.append(opts.body);
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'primary';
    ok.textContent = opts.ok ?? 'OK';
    if (opts.noCancel) buttons.append(ok);
    else buttons.append(cancel, ok);
    form.append(buttons);
    d.append(form);

    let finished = false;
    const done = (v: Record<string, string> | null) => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve(v);
    };
    const values = () => {
      const out: Record<string, string> = {};
      for (const [k, el] of inputs) out[k] = valueOf(el);
      return out;
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const got = values(), wrong = opts.check?.(got);
      if (!wrong) { done(got); return; }
      let say = form.querySelector<HTMLElement>('.ask-wrong');
      if (!say) {
        say = document.createElement('p');
        say.className = 'ask-help link-error ask-wrong';
        say.setAttribute('role', 'alert');
        form.insertBefore(say, buttons);
      }
      say.textContent = wrong;
    });
    // fields that follow another (Method after Program): changed at once, so the person sees it before saving
    const followers = fields.filter((f) => f.follow);
    if (followers.length) {
      const nameOf = new Map<EventTarget, string>();
      for (const [k, el] of inputs) nameOf.set(el, k);
      const follow = (e: Event) => {
        const changed = e.target ? nameOf.get(e.target) : undefined;
        if (!changed) return;
        for (const f of followers) {
          const el = inputs.get(f.name);
          if (!el || f.name === changed) continue;
          const v = f.follow!(values(), changed);
          const box = el instanceof HTMLInputElement && el.type === 'checkbox' ? el : null;
          if (v === undefined || v === (box ? String(box.checked) : el.value)) continue;
          if (box) box.checked = v === 'true'; else el.value = v;
          // (the preview and live listeners hear it as a change by the person)
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      form.addEventListener('change', follow);
    }
    const hinted = fields.filter((f) => f.placeholderFor);
    if (hinted.length) {
      let asked = 0;
      const shownFor = new Map<string, number>();
      form.addEventListener('change', (e) => {
        const changed = [...inputs].find(([, el]) => el === e.target)?.[0];
        if (!changed) return;
        const mine = ++asked;
        for (const f of hinted) {
          void f.placeholderFor!(values(), changed).then((text) => {
            const el = inputs.get(f.name);
            // (an answer that comes after a later change's is for a choice no longer showing; a change with no answer is none)
            if (text === undefined || mine < (shownFor.get(f.name) ?? 0) || !el || !('placeholder' in el)) return;
            shownFor.set(f.name, mine);
            el.placeholder = text;
          }, () => {});
        }
      });
    }
    // fields switched off by another's value (their own values still come back)
    const gated = fields.filter((f) => f.disabledWhen);
    if (gated.length) {
      const gate = () => {
        const now = values();
        for (const f of gated) {
          const off = f.disabledWhen!(now);
          for (const name of [f.name, f.beside?.name]) {
            const el = name ? inputs.get(name) : undefined;
            if (el) el.disabled = off;
          }
          inputs.get(f.name)?.closest('.ask-row')?.classList.toggle('ask-off', off);
        }
        // (a group's name goes with its fields: dimmed when they are all off)
        for (const g of form.querySelectorAll('.ask-group')) g.classList.toggle('ask-off', !g.querySelector('.ask-row:not(.ask-off)'));
      };
      gate();
      form.addEventListener('input', gate);
      form.addEventListener('change', gate);
    }
    if (opts.onInput) {
      const live = () => opts.onInput!(values());
      form.addEventListener('input', live);
      form.addEventListener('change', live);
      queueMicrotask(live);
    }
    cancel.addEventListener('click', () => done(null));
    // (put aside, its close is no Cancel; its close event comes a moment later, maybe once it shows again)
    let aside = false, changed = false;
    d.addEventListener('close', () => { if (!aside && !d.open) done(null); });
    showDialog(d);
    opts.onOpen?.({
      el: d,
      hide: () => { if (finished || aside) return; aside = true; changed = dialogChanged(d); d.close(); },
      show: () => { if (finished || !aside) return; aside = false; if (!d.open) d.showModal(); if (changed) markDialogChanged(d); },
      cancel: () => done(null),
    });
    // the pictures of the choices, drawn now and again as anything changes
    let big: HTMLElement | null = null;
    if (opts.preview) {
      big = opts.preview.below ? null : previewSlot(opts.preview.title, opts.preview.wide);
      if (!big && opts.preview.below) {
        // a heading and the picture after the last field
        const h = document.createElement('h3');
        h.className = 'ask-preview-title';
        h.textContent = opts.preview.title;
        big = document.createElement('div');
        big.className = 'ask-preview ask-preview-below';
        form.insertBefore(h, buttons);
        form.insertBefore(big, buttons);
      } else if (!big) {
        big = document.createElement('div');
        big.className = 'ask-preview';
        form.insertBefore(big, form.querySelector('.ask-row'));
      }
    }
    // the field being pointed at, or else typed in: the preview can show what it sets
    let hovered: string | undefined, focused: string | undefined, shownFor: string | undefined;
    const fieldOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest<HTMLElement>('[data-field]')?.dataset.field) : undefined);
    const drawBig = () => {
      shownFor = hovered ?? focused;
      if (big && opts.preview) big.replaceChildren(opts.preview.draw(values(), shownFor));
    };
    const redraw = () => {
      for (const f of inlines) f();
      drawBig();
    };
    if (inlines.length || big) {
      redraw();
      form.addEventListener('input', redraw);
      form.addEventListener('change', redraw);
    }
    if (big) {
      const moved = () => { if ((hovered ?? focused) !== shownFor) drawBig(); };
      form.addEventListener('mouseover', (e) => { hovered = fieldOf(e.target); moved(); });
      form.addEventListener('mouseleave', () => { hovered = undefined; moved(); });
      form.addEventListener('focusin', (e) => { focused = fieldOf(e.target); moved(); });
      form.addEventListener('focusout', (e) => { if (!fieldOf(e.relatedTarget)) { focused = undefined; moved(); } });
    }
    // (a page of the Settings window takes no focus: src/ui/dialog-host.ts)
    if (d.classList.contains('embedded')) return;
    // (a body of the caller's own may name its box to start in)
    const first = form.querySelector<HTMLInputElement>('input[data-first]') ?? form.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox], [type=color], :disabled), textarea:not(:disabled)');
    first?.focus();
    first?.select();
    // a message with only its one button (About): that button has the focus, not a link in the message
    // (a message with a checkbox too: Space must not tick it unread)
    if (!first && ((!fields.length && opts.noCancel) || opts.showNote)) ok.focus();
  });
}

/**
 * A message with a button for each choice (the primary one last, as the system's own windows
 * have it), and more about it behind an "i" beside the title; resolves with the choice picked.
 * Escape, or closing the window, picks `dismiss`. `tick`: a checkbox under the message ("Don't ask
 * again…"), told whether it is on when a choice other than `dismiss` is picked.
 */
export function askChoice<T extends string>(title: string, message: string, choices: { value: T; label: string; primary?: boolean; /** The button Enter presses and that has the focus when the window opens, when not the primary one (a choice that can't be undone shouldn't be it). */ focus?: boolean; /** Not pressed by the second click of a double-click that began on what was there before the window. */ careful?: boolean }[], dismiss: T, info?: string, tick?: { label: string; set: (on: boolean) => void }): Promise<T> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask';
    const form = document.createElement('form');
    form.className = 'ask-form';
    form.noValidate = true;
    const h = document.createElement('h2');
    h.textContent = title;
    if (info) addInfo(h, info);
    const p = document.createElement('p');
    p.className = 'muted ask-message';
    p.textContent = message;
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons';
    let finished = false;
    const box = tick ? document.createElement('input') : null;
    const done = (v: T) => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      if (tick && box && v !== dismiss) tick.set(box.checked);
      resolve(v);
    };
    let primary: HTMLButtonElement | null = null;
    let focused: HTMLButtonElement | null = null;
    const shown = performance.now();
    for (const c of choices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.label;
      if (c.primary) { b.className = 'primary'; primary = b; }
      if (c.focus) focused = b;
      b.addEventListener('click', (e) => {
        // (a key press has detail 0; some browsers count the clicks afresh on a new element, so the time counts too)
        if (c.careful && (e.detail > 1 || (e.detail > 0 && performance.now() - shown < 500))) return;
        done(c.value);
      });
      buttons.append(b);
    }
    form.append(h, p);
    if (tick && box) {
      box.type = 'checkbox';
      const row = document.createElement('label');
      row.className = 'ask-tick';
      row.append(box, ' ', tick.label);
      form.append(row);
    }
    form.append(buttons);
    form.addEventListener('submit', (e) => e.preventDefault());
    d.append(form);
    d.addEventListener('close', () => done(dismiss));
    showDialog(d);
    (focused ?? primary)?.focus();
  });
}
