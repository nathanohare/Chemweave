// The Hotkeys window (Edit > Hotkeys…): every action, the keys that do it, and a way to change
// them by pressing the new key. Changes take effect and are saved straight away. Taking a key
// that another action had is allowed (the window says what changed), never blocked.
import { showDialog } from './dialog-host';
import { addInfo, foldIntoInfo, infoFromAttrs } from './info-tip';
import { keyBoard } from './key-board';
import { keymap, CONTEXTS, DEFAULT_KEYS, actionsFor, actionName, displayChord, chordOf, parseAction } from '../editor/keymap';
import { Doc } from '../model';
import { Renderer } from '../render/renderer';
import { Editor } from '../editor/editor';
import { freeRing, placeRing, sprout } from '../chem/chemgeom';
/**
 * The action each row of the table stands for, kept beside the row rather than in its attributes:
 * a label key's action holds the label typed ("label OTBS"), which stays out of the page.
 */
const ROW_ACTION = new WeakMap();
export class HotkeysDialog {
    opts;
    d;
    body;
    search;
    status;
    where;
    keepBox;
    stickyBox;
    resetAllBtn;
    recording = null;
    resetTimer = 0;
    demoWrap;
    demoStage;
    demoReadout;
    demoDoc = null;
    demoRenderer = null;
    demoEditor = null;
    demoResizeObs = null;
    activeCtx = 'atom';
    constructor(opts) {
        this.opts = opts;
        const d = (this.d = document.createElement('dialog'));
        d.className = 'hotkeys';
        d.setAttribute('aria-label', 'Keyboard Shortcuts');
        // every change is kept as it is made (Close takes nothing back): a click outside just closes it
        d.dataset.outsideClick = 'cancel';
        d.innerHTML = `
      <div class="hk-head">
        <h2>Keyboard Shortcuts</h2>
        <span class="hk-views" role="group" aria-label="Show the keys as">
          <button type="button" data-view="board" aria-pressed="true">Keyboard</button><button type="button" data-view="list" aria-pressed="false">List</button>
        </span>
        <input type="search" placeholder="Find an action or a key" aria-label="Find an action or a key" />
      </div>
      <div class="hk-board"></div>
      <p class="muted hk-how">Click <b>+</b> next to an action and press the shortcut you want. Click <b>×</b> on a shortcut to remove it. Shortcuts are case-sensitive: <kbd>f</kbd> and <kbd>Shift+F</kbd> differ.</p>
      <label class="hk-opt small"><input type="checkbox" data-opt="keep" /><span data-info="As ChemDraw does: pressing 1 three times adds three bonds. Off: the highlight moves to the new atom, so 1 1 1 draws a chain.">Keep the highlight on the atom after <kbd>1</kbd> or <kbd>0</kbd></span></label>
      <label class="hk-opt small"><input type="checkbox" data-opt="sticky" /><span data-info="As ChemDraw does: it gives way when the mouse rests on another atom or bond. Off: the highlight follows the mouse as soon as it moves.">Keep the highlight in place when the mouse moves off</span></label>
      <p class="hk-status" role="status" aria-live="polite"></p>
      <div class="hk-body"></div>
      <div class="hk-foot">
        <span class="muted small">Saved in <code class="hk-where"></code></span>
        <span class="hk-buttons">
          <button type="button" data-act="export" title="Save your keys to a file, to back them up or use them on another computer">Export…</button>
          <button type="button" data-act="import" title="Use keys saved with Export">Import…</button>
          <button type="button" data-act="reset-all">Reset All to ChemDraw-Style Defaults</button>
          <button type="button" data-act="close" class="primary">Close</button>
        </span>
      </div>`;
        // help in "i" tips, never lines of their own (UI rule 2)
        foldIntoInfo(d.querySelector('.hk-how'), d.querySelector('.hk-head h2'));
        infoFromAttrs(d);
        this.body = d.querySelector('.hk-body');
        this.search = d.querySelector('input[type=search]');
        this.status = d.querySelector('.hk-status');
        this.where = d.querySelector('.hk-where');
        this.keepBox = d.querySelector('input[data-opt=keep]');
        this.stickyBox = d.querySelector('input[data-opt=sticky]');
        this.resetAllBtn = d.querySelector('[data-act=reset-all]');
        this.search.addEventListener('input', () => this.applyFilter());
        this.keepBox.addEventListener('change', () => {
            opts.keepHotspot.set(this.keepBox.checked);
            if (this.demoEditor)
                this.demoEditor.options.keepHotspotOnBond = this.keepBox.checked;
        });
        this.stickyBox.addEventListener('change', () => {
            opts.stickyHotspot.set(this.stickyBox.checked);
            if (this.demoEditor)
                this.demoEditor.options.stickyHotspot = this.stickyBox.checked;
        });
        d.querySelector('[data-act=close]').addEventListener('click', () => d.close());
        d.querySelector('[data-act=export]').addEventListener('click', () => opts.exportKeys());
        d.querySelector('[data-act=import]').addEventListener('click', () => opts.importKeys());
        this.resetAllBtn.addEventListener('click', () => this.resetAll());
        this.body.addEventListener('click', (e) => this.onClick(e));
        // the keyboard, or the list of actions
        const boardBox = d.querySelector('.hk-board');
        boardBox.append(keyBoard({
            mac: opts.mac,
            bind: (ctx, chord, action) => {
                if (action)
                    this.say(this.assign(ctx, action, chord));
                else {
                    const was = keymap.lookup(ctx, chord);
                    keymap.bind(ctx, chord, null);
                    this.say(was ? `${displayChord(chord, opts.mac)} no longer does “${actionName(was)}”.` : '');
                }
            },
            onContextChange: (ctx) => {
                this.activeCtx = ctx;
                this.syncDemoVisibility();
            },
        }));
        boardBox.append(this.buildDemoSandbox());
        const show = (view) => {
            d.dataset.view = view;
            for (const b of d.querySelectorAll('[data-view]'))
                b.setAttribute('aria-pressed', String(b.dataset.view === view));
            if (view === 'board')
                requestAnimationFrame(() => this.resizeDemo(false));
            else
                this.setDemoPaused(true);
        };
        for (const b of d.querySelectorAll('[data-view]'))
            b.addEventListener('click', () => show(b.dataset.view));
        // typing in the search box goes to the list
        this.search.addEventListener('input', () => { if (this.search.value)
            show('list'); });
        show('board');
        // while waiting for a key, every key press is the new key (Esc cancels)
        d.addEventListener('keydown', (e) => this.onRecordKey(e), true);
        d.addEventListener('cancel', (e) => { if (this.recording) {
            e.preventDefault();
            this.stopRecording('Canceled: no key changed.');
        } });
        d.addEventListener('close', () => { this.stopRecording(''); this.setDemoPaused(true); });
        keymap.onChange(() => { if (d.open)
            this.render(); });
        document.body.append(d);
    }
    open() {
        this.status.textContent = '';
        this.search.value = '';
        this.keepBox.checked = this.opts.keepHotspot.get();
        this.stickyBox.checked = this.opts.stickyHotspot.get();
        this.render();
        void this.opts.location().then((w) => { this.where.textContent = w; });
        showDialog(this.d);
        this.ensureDemoEditor();
        this.syncDemoVisibility();
        requestAnimationFrame(() => this.resizeDemo(false));
        if (!this.d.classList.contains('embedded'))
            this.search.focus();
    }
    isCanvasDemoCtx(ctx) {
        const def = CONTEXTS.find((c) => c.id === ctx);
        return !!def?.canvas || ctx === 'command';
    }
    syncDemoVisibility() {
        if (!this.demoWrap)
            return;
        const show = this.isCanvasDemoCtx(this.activeCtx);
        this.demoWrap.hidden = !show;
        if (!show)
            this.setDemoPaused(true);
        else
            requestAnimationFrame(() => this.resizeDemo(false));
    }
    setDemoPaused(paused) {
        if (this.demoEditor)
            this.demoEditor.paused = paused || !!this.recording;
    }
    buildDemoSandbox() {
        const wrap = (this.demoWrap = document.createElement('div'));
        wrap.className = 'kb-demo';
        wrap.dataset.noDirty = '';
        const bar = document.createElement('div');
        bar.className = 'kb-demo-bar';
        const title = document.createElement('span');
        title.className = 'kb-demo-title';
        title.textContent = 'Try Canvas Shortcuts';
        addInfo(title, 'Move the pointer over an atom, bond, or empty space on the sample canvas below and press shortcuts (such as 1, 6, o, n, w, Space, or Ctrl+Z) to test them live without closing Settings.');
        const readout = (this.demoReadout = document.createElement('span'));
        readout.className = 'kb-demo-readout muted';
        readout.textContent = 'Point at an atom, bond, or empty space below and press a key';
        const actions = document.createElement('span');
        actions.className = 'kb-demo-actions';
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.textContent = 'Reset Sample';
        resetBtn.addEventListener('click', () => { this.populateDemoSample(); this.demoStage.focus(); });
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.textContent = 'Clear';
        clearBtn.addEventListener('click', () => { this.clearDemoCanvas(); this.demoStage.focus(); });
        actions.append(resetBtn, clearBtn);
        bar.append(title, readout, actions);
        const stage = (this.demoStage = document.createElement('div'));
        stage.className = 'kb-demo-stage';
        stage.tabIndex = 0;
        stage.setAttribute('role', 'application');
        stage.setAttribute('aria-label', 'Live Canvas shortcut sandbox');
        wrap.append(bar, stage);
        return wrap;
    }
    ensureDemoEditor() {
        if (this.demoEditor) {
            this.demoEditor.options.keepHotspotOnBond = this.keepBox.checked;
            this.demoEditor.options.stickyHotspot = this.stickyBox.checked;
            return;
        }
        try {
            const scene = document.createElement('canvas');
            const overlay = document.createElement('canvas');
            scene.className = 'kb-demo-canvas';
            overlay.className = 'kb-demo-canvas kb-demo-overlay';
            this.demoStage.append(scene, overlay);
            const doc = (this.demoDoc = new Doc());
            const r = (this.demoRenderer = new Renderer(scene, overlay));
            r.showWarnings = false;
            const ed = (this.demoEditor = new Editor(doc, r, this.demoStage));
            ed.allowDialogHost = true;
            ed.paused = true;
            ed.options.keepHotspotOnBond = this.keepBox.checked;
            ed.options.stickyHotspot = this.stickyBox.checked;
            ed.runCommand = (cmd) => {
                if (cmd === 'undo') {
                    ed.undo();
                    return true;
                }
                if (cmd === 'redo') {
                    ed.redo();
                    return true;
                }
                if (cmd === 'select-all') {
                    ed.selectAll();
                    return true;
                }
                if (cmd === 'fixed-length') {
                    ed.options.fixedLength = !ed.options.fixedLength;
                    return true;
                }
                if (cmd === 'fixed-angles') {
                    ed.options.fixedAngles = !ed.options.fixedAngles;
                    return true;
                }
                if (cmd === 'zoom-fit' || cmd === 'zoom-actual') {
                    this.resizeDemo(true);
                    return true;
                }
                return false;
            };
            const syncActive = () => {
                const inside = this.demoStage.matches(':hover') || document.activeElement === this.demoStage || this.demoStage.contains(document.activeElement);
                this.setDemoPaused(!inside);
            };
            const updateReadout = (lastChord, lastAct) => {
                const hs = ed.hotspot();
                const where = hs?.kind === 'atom' ? 'Atom highlighted' : hs?.kind === 'bond' ? 'Bond highlighted' : 'Empty space';
                const toolLabel = actionName(`tool ${ed.toolName}`).replace(/\s+tool$/i, '');
                this.demoReadout.textContent = lastChord && lastAct
                    ? `${where} · ${displayChord(lastChord, this.opts.mac)} → ${actionName(lastAct)}`
                    : `${where} · ${toolLabel}`;
            };
            this.demoStage.addEventListener('pointerenter', () => { this.setDemoPaused(false); updateReadout(); });
            this.demoStage.addEventListener('pointermove', () => updateReadout());
            this.demoStage.addEventListener('pointerdown', () => { this.demoStage.focus({ preventScroll: true }); this.setDemoPaused(false); });
            this.demoStage.addEventListener('pointerleave', () => { syncActive(); });
            this.demoStage.addEventListener('focusin', () => { this.setDemoPaused(false); updateReadout(); });
            this.demoStage.addEventListener('focusout', () => { syncActive(); });
            window.addEventListener('keydown', (e) => {
                if (ed.paused || this.recording)
                    return;
                const chord = chordOf(e);
                if (!chord)
                    return;
                const hs = ed.hotspot();
                const place = hs?.kind === 'atom' ? 'atom' : hs?.kind === 'bond' ? 'bond' : 'space';
                const act = keymap.lookup(place, chord) ?? keymap.lookup('command', chord);
                if (act)
                    queueMicrotask(() => updateReadout(chord, act));
            });
            if (typeof ResizeObserver !== 'undefined') {
                this.demoResizeObs = new ResizeObserver(() => this.resizeDemo(false));
                this.demoResizeObs.observe(this.demoStage);
            }
            this.populateDemoSample();
        }
        catch {
            /* Headless test environments without canvas support leave the stage static */
        }
    }
    populateDemoSample() {
        const doc = this.demoDoc, ed = this.demoEditor;
        if (!doc || !ed)
            return;
        const fresh = new Doc();
        const L = fresh.style.bondLength;
        fresh.bulk(() => {
            const ring = placeRing(fresh, freeRing({ x: -L * 1.1, y: 0 }, 6, L), { aromatic: true });
            const c = sprout(fresh, ring[1]);
            sprout(fresh, c.id, 2, 'solid', 8);
            sprout(fresh, c.id, 1, 'solid', 6);
        });
        doc.loadFrom(fresh, true);
        ed.clearSelection();
        ed.setTool('select');
        this.resizeDemo(true);
        this.demoReadout.textContent = 'Point at an atom, bond, or empty space below and press a key';
    }
    clearDemoCanvas() {
        const doc = this.demoDoc, ed = this.demoEditor;
        if (!doc || !ed)
            return;
        doc.loadFrom(new Doc(), true);
        ed.clearSelection();
        ed.setTool('bond-single');
        this.resizeDemo(true);
        this.demoReadout.textContent = 'Empty space · Press Space, x, j, or click and drag to draw';
    }
    resizeDemo(recenter) {
        const r = this.demoRenderer, ed = this.demoEditor;
        if (!r || !ed || !this.demoStage.isConnected)
            return;
        const w = Math.max(240, this.demoStage.clientWidth || 560);
        const h = Math.max(140, this.demoStage.clientHeight || 168);
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const changed = r.resize(w, h, dpr);
        if (recenter || changed || r.view.ox === 0) {
            r.view = { scale: 1.55, ox: w / 2, oy: h / 2 };
        }
        ed.requestScene();
        ed.requestOverlay();
    }
    /** Say something at the top of the window (after an import, say). */
    say(msg) {
        this.status.textContent = msg;
    }
    // ------------------------------------------------------------------ the list
    actions(ctx) {
        const list = actionsFor(ctx);
        if (ctx === 'atom') {
            // labels have no fixed list: show ChemDraw's and any the person added
            const labels = [];
            for (const a of [...Object.values(DEFAULT_KEYS.atom), ...keymap.entries('atom').map(([, a]) => a)]) {
                if (a.startsWith('label ') && !labels.includes(a))
                    labels.push(a);
            }
            list.unshift(...labels);
        }
        if (ctx === 'space') {
            // tools that have a key first
            const keyed = list.filter((a) => keymap.keysFor(ctx, a).length);
            return [...keyed, ...list.filter((a) => !keyed.includes(a))];
        }
        return list;
    }
    render() {
        const keep = this.recording ? { ctx: this.recording.ctx, action: this.recording.action } : null;
        const scroll = this.body.scrollTop;
        this.body.replaceChildren();
        for (const c of CONTEXTS) {
            const sec = document.createElement('section');
            sec.dataset.ctx = c.id;
            const h = document.createElement('h3');
            h.textContent = c.title;
            const note = document.createElement('p');
            note.className = 'muted small';
            note.textContent = c.note;
            sec.append(h, note);
            if (c.id === 'atom')
                sec.append(this.addLabelRow());
            const table = document.createElement('table');
            table.className = 'hk-table';
            const tb = table.createTBody();
            for (const action of this.actions(c.id))
                tb.append(this.row(c.id, action));
            sec.append(table);
            this.body.append(sec);
        }
        this.body.scrollTop = scroll;
        this.applyFilter();
        if (keep) {
            const row = [...this.body.querySelectorAll(`section[data-ctx="${keep.ctx}"] tr`)].find((tr) => ROW_ACTION.get(tr) === keep.action);
            const btn = row?.querySelector('button.hk-add');
            if (btn) {
                this.recording = { ...keep, button: btn };
                btn.textContent = 'Press a key…';
                btn.classList.add('recording');
            }
        }
    }
    row(ctx, action) {
        const tr = document.createElement('tr');
        ROW_ACTION.set(tr, action);
        const changed = !keymap.actionIsDefault(ctx, action);
        if (changed)
            tr.className = 'changed';
        const name = tr.insertCell();
        name.className = 'hk-name';
        name.textContent = actionName(action);
        const cell = tr.insertCell();
        const keys = document.createElement('div');
        keys.className = 'hk-keys';
        cell.append(keys);
        for (const k of keymap.keysFor(ctx, action)) {
            const chip = document.createElement('span');
            chip.className = 'hk-chip';
            const kbd = document.createElement('kbd');
            kbd.textContent = displayChord(k, this.opts.mac);
            const x = document.createElement('button');
            x.type = 'button';
            x.className = 'hk-remove';
            x.dataset.chord = k;
            x.title = `Take ${displayChord(k, this.opts.mac)} away from this action`;
            x.setAttribute('aria-label', x.title);
            x.textContent = '×';
            chip.append(kbd, x);
            keys.append(chip);
        }
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'hk-add';
        add.textContent = '+';
        add.title = 'Give this action a key: click, then press the key';
        add.setAttribute('aria-label', `Add a key for ${actionName(action)}`);
        keys.append(add);
        const reset = tr.insertCell();
        reset.className = 'hk-reset';
        if (changed) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'link';
            b.dataset.act = 'reset';
            b.textContent = DEFAULT_KEYS[ctx] && Object.values(DEFAULT_KEYS[ctx]).includes(action) ? 'Reset' : 'Remove';
            b.title = b.textContent === 'Reset' ? 'Restore the default (ChemDraw-style) keyboard shortcuts for this action' : 'Remove the shortcuts you added';
            reset.append(b);
        }
        return tr;
    }
    addLabelRow() {
        const div = document.createElement('div');
        div.className = 'hk-addlabel';
        div.innerHTML = `<label>New label key: <input type="text" placeholder="e.g. OTBS, NHBoc, Ar" aria-label="Label text" /></label>
      <button type="button" class="hk-add" data-label="1">Choose its key…</button>`;
        return div;
    }
    applyFilter() {
        const q = this.search.value.trim();
        const lower = q.toLowerCase();
        for (const sec of this.body.querySelectorAll('section')) {
            const ctx = sec.dataset.ctx;
            let shown = 0;
            for (const tr of sec.querySelectorAll('tr')) {
                let hit = !q;
                if (q) {
                    const keys = keymap.keysFor(ctx, ROW_ACTION.get(tr) ?? '');
                    // one character is a key ("k", "F"); longer text also matches names
                    hit = keys.includes(q) || (q.length > 1 && (tr.cells[0].textContent.toLowerCase().includes(lower)
                        || keys.some((k) => displayChord(k, this.opts.mac).toLowerCase() === lower)));
                }
                tr.hidden = !hit;
                if (hit)
                    shown++;
            }
            sec.hidden = !!q && !shown;
        }
    }
    // ------------------------------------------------------------------ changing keys
    onClick(e) {
        const btn = e.target.closest('button');
        if (!btn)
            return;
        const sec = btn.closest('section');
        const ctx = sec?.dataset.ctx;
        if (!ctx)
            return;
        if (btn.dataset.label) {
            const input = sec.querySelector('.hk-addlabel input');
            const text = input.value.trim();
            if (!text) {
                this.say('Type the label first (for example OTBS), then choose its key.');
                input.focus();
                return;
            }
            if (/\s/.test(text)) {
                this.say('A label key can’t have spaces in it.');
                input.focus();
                return;
            }
            this.startRecording(ctx, `label ${text}`, btn);
            return;
        }
        const tr = btn.closest('tr');
        const action = tr ? ROW_ACTION.get(tr) : undefined;
        if (!action)
            return;
        if (btn.classList.contains('hk-add')) {
            if (this.recording?.button === btn)
                this.stopRecording('Canceled: no key changed.');
            else
                this.startRecording(ctx, action, btn);
        }
        else if (btn.classList.contains('hk-remove')) {
            const chord = btn.dataset.chord;
            keymap.bind(ctx, chord, null);
            this.say(`${displayChord(chord, this.opts.mac)} no longer does “${actionName(action)}”.`);
        }
        else if (btn.dataset.act === 'reset') {
            keymap.resetAction(ctx, action);
            this.say(`“${actionName(action)}” has its default (ChemDraw-style) keys again.`);
        }
    }
    startRecording(ctx, action, button) {
        this.stopRecording('');
        this.recording = { ctx, action, button };
        this.setDemoPaused(true);
        button.dataset.text = button.textContent ?? '';
        button.textContent = 'Press a key…';
        button.classList.add('recording');
        this.say(`Press the new key for “${actionName(action)}” (Esc cancels).`);
    }
    stopRecording(msg) {
        const r = this.recording;
        this.recording = null;
        if (r) {
            r.button.textContent = r.button.dataset.text || '+';
            r.button.classList.remove('recording');
        }
        if (msg)
            this.say(msg);
    }
    onRecordKey(e) {
        if (!this.recording)
            return;
        const chord = chordOf(e);
        e.preventDefault();
        e.stopPropagation();
        if (!chord)
            return; // a modifier on its own: wait for the rest
        if (chord === 'Escape') {
            this.stopRecording('Canceled: no key changed.');
            return;
        }
        const { ctx, action } = this.recording;
        this.stopRecording('');
        this.say(this.assign(ctx, action, chord));
    }
    /** Give `action` the key; returns what to tell the person. */
    assign(ctx, action, chord) {
        const shown = displayChord(chord, this.opts.mac);
        const before = keymap.lookup(ctx, chord);
        if (before === action)
            return `${shown} already does “${actionName(action)}”.`;
        keymap.bind(ctx, chord, action);
        if (ctx === 'atom' && parseAction(action).verb === 'label') {
            const input = this.body.querySelector('.hk-addlabel input');
            if (input)
                input.value = '';
        }
        let msg = `${shown} now does “${actionName(action)}”.`;
        if (before) {
            msg += ` It used to do “${actionName(before)}”`;
            msg += keymap.keysFor(ctx, before).length ? '.' : ', which has no key now (Reset restores it).';
        }
        // a plain key for a menu command only works when it isn't used where the mouse points
        if (ctx === 'command') {
            const places = CONTEXTS.filter((c) => c.id === 'atom' || c.id === 'bond' || c.id === 'space')
                .filter((c) => keymap.lookup(c.id, chord))
                .map((c) => c.title.replace(/\s*\(Canvas\)$/i, '').toLowerCase());
            if (places.length)
                msg += ` When ${places.join(' or ')}, ${shown} does that place’s action instead.`;
        }
        return msg;
    }
    resetAll() {
        if (!this.resetAllBtn.classList.contains('confirm')) {
            this.resetAllBtn.classList.add('confirm');
            this.resetAllBtn.textContent = 'Click again to reset every key';
            clearTimeout(this.resetTimer);
            this.resetTimer = window.setTimeout(() => {
                this.resetAllBtn.classList.remove('confirm');
                this.resetAllBtn.textContent = 'Reset All to ChemDraw-Style Defaults';
            }, 4000);
            return;
        }
        clearTimeout(this.resetTimer);
        this.resetAllBtn.classList.remove('confirm');
        this.resetAllBtn.textContent = 'Reset All to ChemDraw-Style Defaults';
        keymap.resetAll();
        this.say('Every key is back to its ChemDraw-style default. (Export first next time if you want to keep a copy of yours.)');
    }
}
