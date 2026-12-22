// The slide show (F5): slides full screen, one after another, as in PowerPoint, with their
// transitions and animations. Next (the next animation, else the next slide): click, →, ↓, Space,
// Enter, Page Down or N. Back: ←, ↑, Backspace, Page Up or P.
// Home and End go to the first and last slide; a number then Enter goes to that slide.
// B (or .) makes the screen black and W (or ,) white until a key is pressed. Esc ends the show.
// On a canvas slide, drag to look round the canvas and scroll (or + and −) to zoom; Esc, a click or
// Next glides back to where the show was. G shows every slide to pick from, M the canvas's map;
// the controls in the top right corner do the same.
// The laser pointer, pen and highlighter are on the bar at the bottom left (show-ink.ts); links,
// action buttons, zooms, videos and sounds take clicks on them (show-actions.ts).
//
// Set Up Show decides the rest: which slides play and in what order (a range, a custom show),
// going round again (loop, kiosk), timings, narration and animations. A show browsed by one
// person (and Reading View) plays in the window with Back and Next below it, not full screen.
// Rehearse Timings and Record play the show with a bar at the top that times each slide (and
// records the microphone); at the end the times (and recordings) can be kept on the slides.
import { isTauri } from '@tauri-apps/api/core';
import { shownDeck } from '../deck/shown-deck';
import { Player } from '../deck/playback';
import { onImageReady, paintFewAtATime, repaintWhenPictures } from '../render/images';
import { followLink } from './links-ui';
import { ShowActions } from './show-actions';
import { ShowInk } from './show-ink';
import { ask } from './ask';
import { modalWindowOpen } from './window-drop';
import { clockText } from '../deck/show-link';
import { Recorder } from '../deck/narration';
import { paintSlide } from '../deck/slide-view';
const NOTES_KEY = 'chem-illustrator.rehearse-notes';
/** How long the end of a rehearsal waits for the recordings to finish (ms). */
const RECORDING_WAIT_MS = 5000;
/** The wheel's travel (pixels) that is one step in the show: less than one notch of any mouse wheel, more than a trackpad's first touch. */
const WHEEL_STEP = 30;
/** Wheel events closer together than this (ms) are one gesture (a trackpad swipe and its coasting), not separate notches. */
const WHEEL_STREAM_MS = 40;
/** After a step the wheel is let go for this long (ms), and as long again after each event of the same gesture; a part step is forgotten after the stale time. */
const WHEEL_LOCK_MS = 250;
const WHEEL_STALE_MS = 400;
/** Whether the notes show under the slide in a rehearsal (on unless turned off). */
function notesWanted() {
    try {
        return localStorage.getItem(NOTES_KEY) !== 'off';
    }
    catch {
        return true;
    }
}
function rememberNotes(on) {
    try {
        localStorage.setItem(NOTES_KEY, on ? 'on' : 'off');
    }
    catch { /* for this show only */ }
}
/** Each slide's time in a rehearsal, in slide order, for the window that asks to keep them. */
export function rehearsalLines(times, recordings, count) {
    return [...times.entries()].filter(([i]) => i >= 0 && (count === 0 || i < count)).sort((a, b) => a[0] - b[0])
        .map(([i, t]) => [`Slide ${i + 1}`, `${clockText(t)}${recordings.has(i) ? '  🎙' : ''}`]);
}
// (for the tests, from the show's own module)
export { bySlideNow, shownDeck } from '../deck/shown-deck';
export class Presenter {
    root = null;
    canvas = null;
    deck = null;
    player = null;
    /** Black or white screen, or the end-of-show screen. */
    blank = null;
    typed = '';
    keyHandler = (e) => this.onKey(e);
    /** What the show asked as it last ended, answered. */
    asked = Promise.resolve();
    resizeHandler = () => { this.size(); this.paint(); };
    wasFullscreen = false;
    hideCursorTimer = 0;
    actions = null;
    ink = null;
    /** The controls in the bottom right corner (zoom, back, map, slides), and the grid of slides. */
    corner = null;
    grid = null;
    /** A drag looking round a canvas slide: where the pointer was, and whether it has moved yet. */
    drag = null;
    /** The click that ends a drag is not a click on the slide. */
    dragged = false;
    /** Called when the show ends (with the slide it ended on, to edit next, and the presentation it showed). */
    onEnd = () => { };
    /** Called with the ink drawn in the show, by slide, when the presenter keeps it (on the presentation it showed, whichever is active by then). */
    onKeepInk = () => { };
    /** Called at the end of a rehearsal or recording with the times (and recordings) to keep. */
    onRehearsed = () => { };
    opts = {};
    /** Rehearse Timings and Record: the bar at the top, when each slide started, the times so far. */
    rehearse = null;
    constructor() {
        // (not painted over a black or white screen: the next paint shows the new pictures)
        onImageReady(() => { if (this.root) {
            this.player?.forget();
            this.paint();
        } });
    }
    get running() {
        return this.root !== null;
    }
    async start(deck, from = 0, opts = {}) {
        if (this.root)
            return;
        this.deck = deck;
        this.blank = null;
        this.opts = opts;
        const root = document.createElement('div');
        root.className = 'present';
        root.classList.toggle('windowed', !!opts.windowed);
        root.tabIndex = -1;
        const canvas = document.createElement('canvas');
        root.append(canvas);
        document.body.append(root);
        this.root = root;
        this.canvas = canvas;
        const player = new Player(canvas, deck);
        player.order = opts.order ?? null;
        player.noAnimation = !!opts.noAnimation;
        player.noNarration = !!opts.noNarration;
        // a rehearsal times the slides itself (their old times don't move it on)
        player.useTimings = !opts.manual && !opts.rehearse;
        player.onPastEnd = () => {
            if ((opts.loop || opts.kiosk) && !opts.rehearse) {
                player.show(player.first, { transition: true });
                return;
            }
            this.blank = 'end';
            // a rehearsal's last slide ends here, not when the end screen is left (that wait is not its time)
            this.closeSlide();
            this.paint();
        };
        this.player = player;
        const actions = (this.actions = new ShowActions(deck, player, canvas, {
            go: (i) => this.go(i, false), next: () => this.next(), prev: () => this.prev(), end: () => this.stop(), open: (link) => void followLink(link),
            grid: () => this.openGrid(), look: () => this.updateCorner(),
        }));
        const ink = (this.ink = new ShowInk(root, canvas, { slide: () => player.i, place: () => player.slidePlace }));
        player.onChange = () => { actions.noteSlide(player.i); ink.paint(); this.slideShown(player.i); this.updateBar(); this.updateCorner(); };
        // a click on a link, action button, zoom, video or sound acts on it, as in PowerPoint's slide show; anywhere else goes on (not at a kiosk)
        root.addEventListener('click', (e) => {
            if (e.target.closest('.show-bar, .rehearse-bar, .rehearse-notes, .show-corner, .show-grid'))
                return;
            if (this.dragged) {
                this.dragged = false;
                return;
            }
            if (!this.clickThing(e) && !opts.kiosk)
                this.next();
        });
        // on a canvas slide, a drag looks round the canvas
        root.addEventListener('pointerdown', (e) => {
            this.dragged = false;
            if (opts.kiosk || e.button !== 0 || !this.player?.canLookRound || this.grid)
                return;
            if (e.target.closest('.show-bar, .rehearse-bar, .rehearse-notes, .show-corner, .show-tools'))
                return;
            if (this.ink && this.ink.tool !== 'arrow' && this.ink.tool !== 'laser')
                return;
            this.drag = { x: e.clientX, y: e.clientY, moved: false };
        });
        root.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (!d || !(e.buttons & 1))
                return;
            const dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 5)
                return;
            if (!d.moved) {
                d.moved = true;
                root.classList.add('panning');
            }
            d.x = e.clientX;
            d.y = e.clientY;
            this.player?.panBy(dx, dy);
        });
        const endDrag = () => { if (this.drag?.moved)
            this.dragged = true; this.drag = null; root.classList.remove('panning'); };
        root.addEventListener('pointerup', endDrag);
        root.addEventListener('pointercancel', endDrag);
        root.addEventListener('pointermove', (e) => { if (this.canvas)
            this.canvas.style.cursor = this.thingUnder(e) ? 'pointer' : ''; });
        // a right-click opens the show's menu (as in PowerPoint): look round freely, every slide, the map…
        root.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!opts.kiosk)
            this.showMenu(e.clientX, e.clientY); });
        root.addEventListener('wheel', (e) => {
            if (opts.kiosk || this.grid)
                return;
            // a canvas slide zooms where the pointer is; any other slide goes on or back
            if (this.player?.canLookRound) {
                e.preventDefault();
                const p = this.point(e);
                const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
                this.player.zoomAt(Math.exp(-dy * 0.0015), p.x, p.y);
                return;
            }
            this.wheelSlide(e);
        }, { passive: false });
        root.addEventListener('pointermove', () => this.showCursor());
        if (opts.windowed)
            this.addShowBar(root);
        if (!opts.kiosk)
            this.addCorner(root);
        if (opts.rehearse)
            await this.startRehearsal(root, !!opts.record);
        if (this.root !== root)
            return;
        window.addEventListener('keydown', this.keyHandler, true);
        window.addEventListener('resize', this.resizeHandler);
        root.focus();
        if (!opts.windowed)
            await this.fullscreen(true);
        // the show may have been ended while the window went full screen
        if (this.root !== root) {
            void this.fullscreen(false);
            return;
        }
        this.size();
        // the first slide comes in with its transition too, as in PowerPoint
        const start = player.order ? (player.order.includes(from) ? from : player.first) : from;
        player.show(Math.max(0, Math.min(deck.slides.length - 1, start)), { transition: true });
        if (this.rehearse?.rec)
            this.startCountdown();
        this.showCursor();
        // painted again once the fonts it asked for have come (not when none was still to come)
        if (document.fonts && document.fonts.status !== 'loaded')
            void document.fonts.ready.then(() => { if (this.player === player) {
                player.forget();
                this.paint();
            } });
    }
    /** The wheel's travel so far towards one step, when it last turned, and until when it is let go after a step. */
    wheelSum = 0;
    wheelAt = -Infinity;
    wheelLockUntil = -Infinity;
    /**
     * The wheel on a slide that isn't a canvas slide: one step (the next animation or slide, or the
     * one before) for each notch of the wheel, and one for a whole swipe on a trackpad, which sends
     * dozens of small turns, and more while it coasts. Not over the notes or the bars, which scroll.
     */
    wheelSlide(e) {
        if (e.target?.closest?.('.rehearse-notes, .show-bar, .rehearse-bar'))
            return;
        e.preventDefault();
        const now = performance.now();
        const gap = now - this.wheelAt, streaming = gap < WHEEL_STREAM_MS;
        this.wheelAt = now;
        // (the rest of a swipe after a step is let go for as long as it goes on, as is part of a step turned a while ago)
        if (now < this.wheelLockUntil) {
            if (streaming)
                this.wheelLockUntil = now + WHEEL_LOCK_MS;
            this.wheelSum = 0;
            return;
        }
        if (gap > WHEEL_STALE_MS)
            this.wheelSum = 0;
        this.wheelSum += e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
        if (Math.abs(this.wheelSum) < WHEEL_STEP)
            return;
        const down = this.wheelSum > 0;
        this.wheelSum = 0;
        this.wheelLockUntil = now + WHEEL_LOCK_MS;
        if (down)
            this.next();
        else
            this.prev();
    }
    /** Back and Next, and where the show is, below a show in the window (Reading View). */
    bar = null;
    addShowBar(root) {
        const bar = document.createElement('div');
        bar.className = 'show-bar';
        const btn = (label, title, f) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.addEventListener('click', (e) => { e.stopPropagation(); f(); root.focus(); });
            return b;
        };
        const count = document.createElement('span');
        count.className = 'show-count';
        bar.append(btn('◀ Back', 'The slide (or animation) before (←)', () => this.prev()), count, btn('Next ▶', 'The next animation or slide (→, Space or a click)', () => this.next()), btn('✕ Close', 'End the show (Esc)', () => this.stop()));
        root.append(bar);
        this.bar = { count };
    }
    updateBar() {
        const p = this.player, d = this.deck;
        if (!this.bar || !p || !d)
            return;
        const order = p.order ?? d.slides.map((_, i) => i).filter((i) => !d.slides[i].hidden);
        const k = p.order ? p.position : order.indexOf(p.i);
        this.bar.count.textContent = `Slide ${k >= 0 ? k + 1 : p.i + 1} of ${order.length}`;
    }
    /** Rehearse Timings (and Record): the bar at the top with the slide's time and the whole show's. */
    async startRehearsal(root, record) {
        let rec = null;
        if (record) {
            rec = new Recorder();
            if (!(await rec.open())) {
                rec = null;
                const warned = ask('Record', [], { ok: 'Continue', noCancel: true, note: 'The microphone could not be used (there is none, or it was not allowed), so the show will only be timed. Allow the microphone in your system settings to record narration.' });
                // a message, so a compact window (the window is in the page as soon as ask() is called)
                [...document.querySelectorAll('dialog.ask')].pop()?.classList.add('record-warning');
                await warned;
            }
        }
        // the show may have been ended while the microphone or its question was waited for
        if (this.root !== root) {
            rec?.close();
            return;
        }
        const bar = document.createElement('div');
        bar.className = 'rehearse-bar';
        const label = document.createElement('span');
        label.className = 'rh-what';
        label.textContent = rec ? '● Recording' : 'Rehearsal';
        const slide = document.createElement('span');
        slide.className = 'rh-slide';
        slide.title = 'Time on this slide';
        const total = document.createElement('span');
        total.className = 'rh-total';
        total.title = 'Time for the whole show so far';
        const b = (text, title, f) => {
            const x = document.createElement('button');
            x.type = 'button';
            x.textContent = text;
            x.title = title;
            x.addEventListener('click', (e) => { e.stopPropagation(); f(); root.focus(); });
            return x;
        };
        const next = b('Next ▶', 'Advance to the next animation or slide (→ or click)', () => this.next());
        const pause = b('❚❚ Pause', 'Stop the clock (and the recording) for now', () => this.pauseRehearsal());
        const repeat = b('↺ Repeat', 'Start this slide\'s time again (and its recording)', () => this.repeatSlide());
        const notesBtn = b('Notes', 'Show your speaker notes for each slide under it while you practice or record (only you see them here)', () => this.toggleNotes());
        bar.append(label, next, pause, slide, repeat, total, notesBtn);
        const notes = document.createElement('div');
        notes.className = 'rehearse-notes';
        notes.setAttribute('aria-live', 'polite');
        root.append(bar, notes);
        this.rehearse = {
            bar, slide, total, pause, i: -1, t0: performance.now(), paused: null, before: 0, times: new Map(), recordings: new Map(), rec, tick: 0, pending: [],
            notes, notesBtn, countdown: 0,
        };
        this.showNotes(notesWanted());
        this.rehearse.tick = window.setInterval(() => this.updateRehearsal(), 250);
    }
    /** Show or hide the notes under the slide (remembered for next time). */
    toggleNotes() {
        const r = this.rehearse;
        if (!r)
            return;
        const on = r.notes.classList.contains('off');
        this.showNotes(on);
        rememberNotes(on);
    }
    showNotes(on) {
        const r = this.rehearse;
        if (!r)
            return;
        r.notes.classList.toggle('off', !on);
        r.notesBtn.setAttribute('aria-pressed', String(on));
        r.notesBtn.classList.toggle('on', on);
        this.fillNotes();
    }
    fillNotes() {
        const r = this.rehearse, d = this.deck, p = this.player;
        if (!r || !d || !p)
            return;
        const text = d.slides[p.i]?.notes.trim() ?? '';
        r.notes.textContent = text;
        r.notes.hidden = !text || r.notes.classList.contains('off');
    }
    /**
     * Record: 3, 2, 1 on the slide before the clock and the microphone start, so the first words
     * aren't cut off. A key or click starts at once.
     */
    startCountdown() {
        const r = this.rehearse;
        if (!r || !this.root)
            return;
        this.pauseRehearsal();
        // the clock isn't paused by you: Pause waits for the countdown
        r.pause.textContent = '❚❚ Pause';
        r.pause.disabled = true;
        const box = document.createElement('div');
        box.className = 'rehearse-countdown';
        this.root.append(box);
        let n = 3;
        const done = () => {
            if (!this.rehearse || this.rehearse.countdown === 0)
                return;
            clearInterval(this.rehearse.countdown);
            this.rehearse.countdown = 0;
            box.remove();
            this.rehearse.pause.disabled = false;
            if (this.rehearse.paused !== null)
                this.pauseRehearsal();
        };
        const tick = () => {
            if (n <= 0) {
                done();
                return;
            }
            box.textContent = String(n);
            box.title = 'Recording starts at 0 (a click or key starts it now)';
            n--;
        };
        tick();
        r.countdown = window.setInterval(tick, 1000);
        box.addEventListener('click', (e) => { e.stopPropagation(); done(); });
        this.endCountdown = done;
    }
    /** Ends the countdown at once (a key or click while it runs). */
    endCountdown = null;
    elapsed() {
        const r = this.rehearse;
        if (!r || r.i < 0)
            return 0;
        return ((r.paused ?? performance.now()) - r.t0) / 1000;
    }
    updateRehearsal() {
        const r = this.rehearse;
        if (!r)
            return;
        const t = this.elapsed();
        r.slide.textContent = clockText(t);
        // (a slide visited again counts its new time in place of the old)
        r.total.textContent = clockText(r.before + t - (r.i >= 0 ? r.times.get(r.i) ?? 0 : 0));
    }
    /** A slide came on: the one before gets its time (and recording). */
    slideShown(i) {
        const r = this.rehearse;
        if (!r || i === r.i)
            return;
        this.closeSlide();
        r.i = i;
        r.t0 = performance.now();
        if (r.paused !== null)
            r.paused = r.t0;
        if (r.rec)
            r.rec.start(r.paused !== null);
        this.fillNotes();
    }
    /** Keep the time (and recording) of the slide showing in the rehearsal. */
    closeSlide() {
        const r = this.rehearse;
        if (!r || r.i < 0)
            return;
        const t = +this.elapsed().toFixed(1);
        // a slide visited again (Back, Home) has its latest visit's time, and so its recording: the total is of those
        r.before += t - (r.times.get(r.i) ?? 0);
        r.times.set(r.i, t);
        const i = r.i;
        if (r.rec)
            r.pending.push(r.rec.finish().then((blob) => { if (blob)
                r.recordings.set(i, blob); }));
        r.i = -1;
    }
    pauseRehearsal() {
        const r = this.rehearse;
        if (!r)
            return;
        if (r.paused === null) {
            r.paused = performance.now();
            r.pause.textContent = '▶ Resume';
            r.rec?.pause(true);
        }
        else {
            r.t0 += performance.now() - r.paused;
            r.paused = null;
            r.pause.textContent = '❚❚ Pause';
            r.rec?.pause(false);
        }
        this.updateRehearsal();
    }
    repeatSlide() {
        const r = this.rehearse;
        // (not on the end screen: no slide is being timed there)
        if (!r || r.i < 0)
            return;
        r.t0 = performance.now();
        if (r.paused !== null)
            r.paused = r.t0;
        if (r.rec) {
            void r.rec.finish();
            r.rec.start(r.paused !== null);
        }
        this.updateRehearsal();
    }
    /** The end of a rehearsal: ask whether to keep the new times (and recordings). */
    async endRehearsal(r, shown) {
        clearInterval(r.tick);
        if (r.countdown)
            clearInterval(r.countdown);
        this.endCountdown = null;
        // (a recording that never says it has stopped, a microphone unplugged, is not waited for long)
        await Promise.race([Promise.all(r.pending), new Promise((done) => setTimeout(done, RECORDING_WAIT_MS))]);
        r.rec?.close();
        if (!r.times.size)
            return;
        const lines = rehearsalLines(r.times, r.recordings, shown?.slides.length ?? 0);
        const recorded = r.recordings.size > 0;
        const got = await ask(r.rec ? 'Keep Recording?' : 'Keep Timings?', recorded ? [
            { name: 'narration', label: 'Keep the narration too', type: 'checkbox', value: 'true', help: 'Clear to keep only the times (the slides keep any narration they had)' },
        ] : [], {
            ok: 'Keep',
            note: `This run took ${clockText(r.before)}. Save each slide's timing${recorded ? ' and its narration' : ''} so the show advances automatically? Slides not shown keep their timings. (${recorded ? 'Narration is saved on each slide as audio that plays automatically. ' : ''}Timings can be disabled in Set Up Show.)`,
            lines,
        });
        // (waited for: the narration is converted before it goes on the slides, and a quit must not go first)
        if (got)
            await this.onRehearsed({ times: r.times, recordings: got.narration === 'false' ? new Map() : r.recordings, total: r.before }, shown);
    }
    /** End the show and wait for what it asks as it ends (keep the rehearsal timings, keep the ink): before quitting. */
    async finish() {
        this.stop();
        await this.asked;
    }
    stop() {
        this.closeMenu();
        if (!this.root)
            return;
        // (what the show ends with goes to the presentation it showed, though another show may start meanwhile)
        const shown = shownDeck(this.deck);
        // (the rehearsal is let go of now, not when its recordings have finished: a show started in the meantime has its own)
        const rehearsal = this.rehearse;
        if (rehearsal)
            this.closeSlide();
        this.rehearse = null;
        this.bar = null;
        this.corner = null;
        this.gridRepaint?.();
        this.gridRepaint = null;
        this.grid = null;
        this.drag = null;
        // (taken off first: a stroke still being drawn as the show ends is kept with the rest)
        this.ink?.remove();
        const ink = this.ink?.any ? this.ink.all() : null;
        this.ink = null;
        this.actions = null;
        window.removeEventListener('keydown', this.keyHandler, true);
        window.removeEventListener('resize', this.resizeHandler);
        clearTimeout(this.hideCursorTimer);
        const i = this.player?.i ?? 0;
        this.player?.stop();
        this.player = null;
        this.root.remove();
        this.root = null;
        this.canvas = null;
        if (!this.opts.windowed)
            void this.fullscreen(false);
        this.onEnd(i, shown);
        const after = rehearsal ? this.endRehearsal(rehearsal, shown) : Promise.resolve();
        // (a show ended while the last one still asks: a quit waits for both)
        const before = this.asked;
        this.asked = Promise.all([before, after.then(() => (ink ? askKeepInk() : false)).then((keep) => { if (keep && ink)
                this.onKeepInk(ink, shown); })]).then(() => undefined).catch((e) => console.error('Ending the show:', e));
    }
    async fullscreen(on) {
        try {
            if (isTauri()) {
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                const w = getCurrentWindow();
                if (on) {
                    this.wasFullscreen = await w.isFullscreen();
                    if (!this.wasFullscreen)
                        await w.setFullscreen(true);
                }
                else if (!this.wasFullscreen)
                    await w.setFullscreen(false);
            }
            else if (on) {
                await this.root?.requestFullscreen?.();
            }
            else if (document.fullscreenElement) {
                await document.exitFullscreen();
            }
        }
        catch {
            // the show still runs, filling the window
        }
    }
    showCursor() {
        if (!this.root)
            return;
        this.root.classList.remove('no-cursor');
        clearTimeout(this.hideCursorTimer);
        this.hideCursorTimer = window.setTimeout(() => this.root?.classList.add('no-cursor'), 2500);
    }
    point(e) {
        const r = this.canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    thingUnder(e) {
        if (!this.canvas || this.blank || !this.actions)
            return false;
        const p = this.point(e);
        return this.actions.clickable(p.x, p.y);
    }
    /** Act on what was clicked, if anything takes a click there. */
    clickThing(e) {
        if (!this.canvas || this.blank || !this.actions)
            return false;
        const p = this.point(e);
        return this.actions.click(p.x, p.y);
    }
    next() {
        if (this.rehearse?.countdown) {
            this.endCountdown?.();
            return;
        }
        if (this.blank === 'black' || this.blank === 'white') {
            this.blank = null;
            this.paint();
            this.timeShown();
            return;
        }
        if (this.blank === 'end') {
            this.stop();
            return;
        }
        this.player?.next();
    }
    /** A rehearsal times the slide showing again (it was not timed on the end screen, which ends its last slide). */
    timeShown() {
        if (this.rehearse && this.player)
            this.slideShown(this.player.i);
    }
    prev() {
        if (this.blank) {
            const fromEnd = this.blank === 'end';
            this.blank = null;
            this.paint();
            // back on the last slide from the end screen: its time starts again
            if (fromEnd || this.rehearse)
                this.timeShown();
            return;
        }
        this.player?.prev();
    }
    /** Go to a slide; `jump` (a number typed, Home, End) forgets zooms to come back from. */
    go(i, jump = true, pos) {
        this.blank = null;
        if (this.player)
            this.player.cover = null;
        this.ink?.cover(false);
        if (jump)
            this.actions?.forgetReturns();
        this.player?.show(Math.max(0, Math.min(this.deck.slides.length - 1, i)), pos !== undefined ? { pos } : {});
        this.player?.hold(false);
    }
    onKey(e) {
        if (!this.root || systemShortcut(e))
            return;
        // (but a question over the show, whether to open a link's file, has the keys until it is answered;
        // a tool window left open behind the show has none of them)
        if (modalWindowOpen())
            return;
        // every key belongs to the show while it runs
        e.preventDefault();
        e.stopPropagation();
        if (this.grid) {
            this.gridKey(e);
            return;
        }
        if (this.menu) {
            this.menuKey(e);
            return;
        }
        if (this.ink?.key(e))
            return;
        const k = e.key;
        // at a kiosk only Esc (and clicks on links and buttons) do anything: no jumping to a typed slide number either
        if (this.opts.kiosk && k !== 'Escape')
            return;
        if (/^[0-9]$/.test(k)) {
            this.typed += k;
            return;
        }
        if (k === 'Enter' && this.typed) {
            this.go(Number(this.typed) - 1);
            this.typed = '';
            return;
        }
        this.typed = '';
        if (k === 'Escape') {
            if (!this.player?.lookBack())
                this.stop();
        }
        else if (['ArrowRight', 'ArrowDown', ' ', 'Enter', 'PageDown', 'n', 'N'].includes(k))
            this.next();
        else if (['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp', 'p', 'P'].includes(k))
            this.prev();
        else if (k === 'Home')
            this.go(this.player.first);
        // (End: the last place of a custom show, which may play that slide earlier too; Home's first
        // place is the slide's first; a number typed is a slide's number, at its first place)
        else if (k === 'End')
            this.go(this.player.last, true, this.player.lastPos);
        else if (k === 'b' || k === 'B' || k === '.') {
            this.blank = this.blank === 'black' ? null : 'black';
            this.paint();
            if (!this.blank)
                this.timeShown();
        }
        else if (k === 'w' || k === 'W' || k === ',') {
            this.blank = this.blank === 'white' ? null : 'white';
            this.paint();
            if (!this.blank)
                this.timeShown();
        }
        else if (k === 'g' || k === 'G')
            this.openGrid();
        else if (k === 'm' || k === 'M')
            this.toggleMap();
        else if (k === 'l' || k === 'L')
            this.lookRound();
        else if (k === '+' || k === '=')
            this.player?.zoomAt(1.25);
        else if (k === '-' || k === '_')
            this.player?.zoomAt(0.8);
    }
    // ---------------------------------------------------------------- looking round, and every slide
    /** Zoom, back to the show, the canvas's map and every slide, in the top right corner (they fade when the mouse is still). */
    addCorner(root) {
        const el = document.createElement('div');
        el.className = 'show-corner';
        el.setAttribute('role', 'toolbar');
        el.setAttribute('aria-label', 'Show navigation');
        const btn = (label, title, f) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.setAttribute('aria-label', title);
            b.addEventListener('click', (e) => { e.stopPropagation(); f(); root.focus(); });
            el.append(b);
            return b;
        };
        const out = btn('−', 'Zoom out (−)', () => this.player?.zoomAt(0.8));
        const into = btn('+', 'Zoom in (+, or scroll)', () => this.player?.zoomAt(1.25));
        const back = btn('⤺', 'Back to where the show was (Esc)', () => this.player?.lookBack());
        const map = btn('Map', 'The canvas\'s map in the corner (M)', () => this.toggleMap());
        btn('▦', 'Every slide, to choose one (G)', () => this.openGrid());
        root.append(el);
        this.corner = { el, zoom: [out, into, map], back, map };
        this.updateCorner();
    }
    updateCorner() {
        const c = this.corner, p = this.player;
        if (!c || !p)
            return;
        const canvas = p.canLookRound;
        for (const b of c.zoom)
            b.hidden = !canvas;
        c.back.hidden = !p.lookingRound;
        c.map.setAttribute('aria-pressed', String(p.mapOn));
    }
    toggleMap() {
        const p = this.player;
        if (!p)
            return;
        p.mapOn = !p.mapOn;
        p.paint();
        this.updateCorner();
    }
    /** Every slide in the show as a picture to pick, over the show (G); Esc or G again goes back. */
    openGrid() {
        const root = this.root, d = this.deck, p = this.player;
        if (!root || !d || !p || this.grid)
            return;
        const grid = document.createElement('div');
        grid.className = 'show-grid';
        grid.setAttribute('role', 'dialog');
        grid.setAttribute('aria-label', 'Slides');
        grid.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === grid)
            this.closeGrid(); });
        const order = p.order ?? d.slides.map((_, i) => i).filter((i) => !d.slides[i].hidden);
        const W = 220, H = Math.round((W * d.size.h) / d.size.w);
        const todo = [];
        for (const [n, i] of order.entries()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'show-grid-slide';
            // (a slide a custom show plays twice is the one showing only at the place it is showing)
            if (p.order ? n === p.position : i === p.i)
                b.classList.add('now');
            b.setAttribute('aria-label', `Slide ${n + 1}`);
            const c = document.createElement('canvas');
            c.style.width = `${W}px`;
            c.style.height = `${H}px`;
            const num = document.createElement('span');
            num.textContent = String(n + 1);
            b.append(c, num);
            // a Canvas slide picked opens to look round it freely (Esc goes back to where its show starts)
            // (at its own place in the show: a slide played twice goes on from the one picked)
            b.addEventListener('click', (e) => { e.stopPropagation(); this.closeGrid(); this.go(i, true, p.order ? n : undefined); this.lookRound(true); });
            grid.append(b);
            todo.push([c, i]);
        }
        root.append(grid);
        this.grid = grid;
        grid.querySelector('.now')?.focus();
        grid.querySelector('.now')?.scrollIntoView?.({ block: 'center' });
        // the pictures a few at a time, so the grid comes up at once
        const open = () => this.grid === grid;
        const paints = todo.map(([c, i]) => () => { if (d.slides[i])
            paintSlide(c, W, H, window.devicePixelRatio || 1, d.page(i), d.docOf(i), '#fff'); });
        // (pictures still loading draw grey at first: the slides again once they are in, a few at a time too, until the grid is closed)
        this.gridRepaint = repaintWhenPictures(open, () => paintFewAtATime(paints, open));
        paintFewAtATime(paints, open);
    }
    /** Stops painting the grid's slides again as pictures load. */
    gridRepaint = null;
    /** Look round the Canvas slide showing freely (L, the show's menu, an action button). */
    lookRound(quiet = false) {
        if (this.player?.startLookRound())
            this.updateCorner();
        else if (!quiet)
            this.flashNote('Looking around works on Canvas slides.');
    }
    /** A short note over the show, fading after a moment. */
    flashNote(text) {
        const root = this.root;
        if (!root)
            return;
        root.querySelector('.show-note')?.remove();
        const n = document.createElement('div');
        n.className = 'show-note';
        n.textContent = text;
        root.append(n);
        setTimeout(() => n.remove(), 2200);
    }
    menu = null;
    /** The show's right-click menu. */
    showMenu(x, y) {
        const root = this.root, p = this.player;
        if (!root || !p)
            return;
        this.closeMenu();
        const m = document.createElement('div');
        m.className = 'show-menu';
        m.setAttribute('role', 'menu');
        const item = (label, key, run, disabled = false) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            b.disabled = disabled;
            b.innerHTML = `<span></span><kbd></kbd>`;
            b.firstElementChild.textContent = label;
            b.lastElementChild.textContent = key;
            b.addEventListener('click', (e) => { e.stopPropagation(); this.closeMenu(); run(); root.focus(); });
            m.append(b);
        };
        const line = () => m.append(Object.assign(document.createElement('hr'), { role: 'separator' }));
        item('Next', 'N', () => this.next());
        item('Previous', 'P', () => this.prev());
        item('All Slides…', 'G', () => this.openGrid());
        line();
        if (p.lookingRound)
            item('Back to the Show', 'Esc', () => { p.lookBack(); });
        else
            item('Look Around Freely', 'L', () => this.lookRound(), !p.canLookRound);
        item(p.mapOn ? 'Hide the Map' : 'Show the Map', 'M', () => this.toggleMap(), !p.canLookRound);
        line();
        item(this.blank === 'black' ? 'Back from Black' : 'Black Screen', 'B', () => { this.blank = this.blank === 'black' ? null : 'black'; this.paint(); if (!this.blank)
            this.timeShown(); });
        item('End Show', 'Esc', () => this.stop());
        m.addEventListener('click', (e) => e.stopPropagation());
        m.addEventListener('pointerdown', (e) => e.stopPropagation());
        root.append(m);
        const r = root.getBoundingClientRect();
        m.style.left = `${Math.max(4, Math.min(x - r.left, r.width - m.offsetWidth - 4))}px`;
        m.style.top = `${Math.max(4, Math.min(y - r.top, r.height - m.offsetHeight - 4))}px`;
        this.menu = m;
        m.querySelector('button:not(:disabled)')?.focus();
        const away = (e) => { if (!m.contains(e.target)) {
            e.stopPropagation();
            this.closeMenu();
            this.dragged = true;
        } };
        setTimeout(() => { if (this.menu === m) {
            root.addEventListener('pointerdown', away, true);
            this.menuAway = () => root.removeEventListener('pointerdown', away, true);
        } });
    }
    menuAway = null;
    closeMenu() {
        this.menu?.remove();
        this.menu = null;
        this.menuAway?.();
        this.menuAway = null;
    }
    menuKey(e) {
        const m = this.menu;
        const items = [...m.querySelectorAll('button:not(:disabled)')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'Escape') {
            this.closeMenu();
            this.root?.focus();
        }
        else if (e.key === 'ArrowDown')
            items[(i + 1) % items.length]?.focus();
        else if (e.key === 'ArrowUp')
            items[(i - 1 + items.length) % items.length]?.focus();
        else if (e.key === 'Enter' || e.key === ' ')
            items[i]?.click();
    }
    closeGrid() {
        this.gridRepaint?.();
        this.gridRepaint = null;
        this.grid?.remove();
        this.grid = null;
        this.root?.focus();
    }
    /** Keys while the grid of slides is up: arrows move between slides, Enter picks, Esc or G goes back. */
    gridKey(e) {
        const grid = this.grid;
        const items = [...grid.querySelectorAll('.show-grid-slide')];
        const at = Math.max(0, items.indexOf(document.activeElement));
        const cols = Math.max(1, items.filter((b) => b.offsetTop === items[0].offsetTop).length);
        const k = e.key;
        const to = (i) => items[Math.max(0, Math.min(items.length - 1, i))]?.focus();
        if (k === 'Escape' || k === 'g' || k === 'G')
            this.closeGrid();
        else if (k === 'Enter' || k === ' ')
            items[at]?.click();
        else if (k === 'ArrowRight')
            to(at + 1);
        else if (k === 'ArrowLeft')
            to(at - 1);
        // (up or down a row, to the slide below or above, the last of a shorter row; nothing past the first or last row, as in the Slide Sorter)
        else if (k === 'ArrowDown') {
            if (Math.floor(at / cols) < Math.floor((items.length - 1) / cols))
                to(at + cols);
        }
        else if (k === 'ArrowUp') {
            if (at >= cols)
                to(at - cols);
        }
        else if (k === 'Home')
            to(0);
        else if (k === 'End')
            to(items.length - 1);
    }
    size() {
        const root = this.root;
        if (!root)
            return;
        // in the window, the bar below takes its room
        const below = this.bar ? 40 : 0;
        const w = root.clientWidth || window.innerWidth, h = (root.clientHeight || window.innerHeight) - below;
        this.player?.resize(w, h, window.devicePixelRatio || 1);
        this.ink?.paint();
    }
    paint() {
        if (!this.canvas || !this.root)
            return;
        // (the ink hides under a black or white screen and the end of the show, and the pen draws nothing there)
        this.ink?.cover(!!this.blank);
        if (this.player) {
            // (the player paints the black or white screen itself, so nothing moving paints the slide over it)
            if (!!this.player.cover !== !!this.blank)
                this.player.cover = this.blank ? () => this.paintBlank() : null;
            this.player.hold(this.blank === 'black' || this.blank === 'white');
            this.player.paint();
        }
        else if (this.blank)
            this.paintBlank();
    }
    paintBlank() {
        const canvas = this.canvas, root = this.root;
        if (!canvas || !root || !this.blank)
            return;
        const w = root.clientWidth || window.innerWidth, h = root.clientHeight || window.innerHeight;
        const dpr = window.devicePixelRatio || 1;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = this.blank === 'white' ? '#fff' : '#000';
        ctx.fillRect(0, 0, w, h);
        if (this.blank === 'end') {
            ctx.fillStyle = '#bbb';
            ctx.font = '16px system-ui, sans-serif';
            ctx.fillText('End of slide show. Click or press a key to finish.', 24, 36);
        }
    }
}
/**
 * The app's own ⌘Q (Quit) and ⌘H (Hide) on a Mac: a show lets them through. A key the page takes
 * (preventDefault) never reaches the Mac's app menu, so taking every key made ⌘Q do nothing. With a
 * keyboard layout that doesn't type Latin letters (Cyrillic, Greek) the Mac's menu still answers to
 * the Q key, so the key's place counts when it types another letter.
 */
export function systemShortcut(e) {
    if (!e.metaKey || e.ctrlKey)
        return false;
    const latin = /^[a-z]$/i.test(e.key);
    const is = (letter) => (latin ? e.key.toLowerCase() === letter : e.code === `Key${letter.toUpperCase()}`);
    return is('q') || (is('h') && !e.altKey);
}
/** At the end of a show with ink: keep it on the slides, or throw it away (as PowerPoint asks). */
export async function askKeepInk() {
    const got = await ask('Keep Ink?', [], { ok: 'Keep', note: 'Do you want to keep your ink annotations? Kept annotations are added to slides as editable shapes (and exported to PowerPoint). Cancel discards them.' });
    return !!got;
}
