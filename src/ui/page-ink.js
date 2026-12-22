// The Draw tab in Document and Spreadsheet modes: the Pen, the Highlighter, the Ink Eraser and Lasso
// Select over a page or a sheet's cells. The drawing area has its own (editor.ts); both make the
// same lines of ink (design/ink.ts) with the same pens. Everything here is in points.
import { insidePolygon } from '../chem/label-align';
import { lineNear, thinLine } from '../design/ink';
import { inkClipHtml, inkFromClip } from '../design/ink-clip';
import { inkCursor } from '../editor/cursors';
export class PageInk {
    host;
    pens;
    /** The lines Lasso Select chose. */
    selected = new Set();
    press = null;
    canvas = null;
    fingers = new Map();
    /** The page the selected lines are on. */
    on = null;
    cursorSet = false;
    asked = 0;
    constructor(host, pens) {
        this.host = host;
        this.pens = pens;
        const el = host.el, root = el.parentElement ?? el;
        // (on the way down to the page, before the page's own listeners)
        const on = (type, fn) => root.addEventListener(type, (e) => {
            // (the page's keys come from the hidden box it is typed in)
            const t = e.target;
            if (!(el.contains(t) || (/^(keydown|copy|cut)$/.test(type) && t.matches?.('.doc-input'))) || !fn(e))
                return;
            e.stopImmediatePropagation();
            e.preventDefault();
        }, { capture: true, passive: false });
        on('pointerdown', (e) => this.down(e));
        on('pointermove', (e) => this.move(e));
        on('pointerup', (e) => this.up(e, false));
        on('pointercancel', (e) => this.up(e, true));
        on('pointerover', (e) => { if (e.pointerType !== 'mouse')
            this.touchAction(e.pointerType); return false; });
        on('dblclick', () => this.tool() !== null);
        // (a stylus writing doesn't open the menu by being held still)
        on('contextmenu', () => this.press !== null);
        on('keydown', (e) => this.key(e));
        on('copy', (e) => this.copy(e, false));
        on('cut', (e) => this.copy(e, true));
        // (an Apple Pencil's stroke never scrolls the page: Safari reads touch-action too early for a pen with no hover)
        on('touchstart', (e) => this.drawsWith('pen') && [...e.changedTouches].some((t) => t.touchType === 'stylus') && e.cancelable);
        el.addEventListener('scroll', () => this.paint());
    }
    /** The tool as things are here. */
    tool() { return this.host.ready() && !this.host.waiting() ? this.pens.tool() : null; }
    drawsWith(pointer) { return this.host.ready() && !this.host.waiting() && (this.pens.tool() !== null || (pointer === 'pen' && this.pens.always() !== null)); }
    touchAction(pointer) {
        this.host.el.style.touchAction = this.drawsWith(pointer) ? 'none' : '';
    }
    /** The tool changed, or another page shows. */
    refresh() {
        if (this.pens.tool() !== 'lasso')
            this.clear();
        this.touchAction('');
        if (this.pens.tool() === null)
            this.host.el.style.cursor = '';
    }
    /** Nothing selected any more. */
    clear() {
        if (this.selected.size) {
            this.selected.clear();
            this.pens.changed();
        }
        this.paint();
    }
    /** The page changed: lines gone from it are selected no longer. */
    update() {
        if (!this.selected.size)
            return;
        if (this.on !== this.host.page()) {
            this.clear();
            return;
        }
        const there = new Set(this.host.lines().map((l) => l.id));
        const gone = [...this.selected].filter((id) => !there.has(id));
        for (const id of gone)
            this.selected.delete(id);
        if (gone.length)
            this.pens.changed();
        this.paint();
    }
    toolFor(e) {
        if (!this.host.ready() || this.host.waiting())
            return null;
        // (the eraser end of a stylus, whatever tool is picked)
        if (e.pointerType === 'pen' && (e.button === 5 || (e.button === 0 && (e.buttons & 32) !== 0)))
            return 'eraser';
        if (e.button !== 0)
            return null;
        return this.pens.tool() ?? (e.pointerType === 'pen' ? this.pens.always() : null);
    }
    inside(e) {
        const r = this.host.el.getBoundingClientRect();
        return e.clientX - r.left < this.host.el.clientWidth && e.clientY - r.top < this.host.el.clientHeight;
    }
    down(e) {
        // (its end was never told: it ends here, and this press is a new one)
        // (a line a hand began beside a stylus just put down is no line)
        if (this.press && e.pointerType === 'pen' && this.fingers.has(this.press.id))
            this.drop();
        else if (this.press && (e.pointerId === this.press.id || e.pointerType === 'pen'))
            this.finish(this.press, false);
        // (another pointer while one draws: a palm beside a pen does nothing, and a second finger turns the first's line into a pinch)
        if (this.press) {
            if (e.pointerType !== 'touch' || this.fingers.size !== 1)
                return true;
            this.drop();
            this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            return true;
        }
        if (this.fingers.size && e.pointerType === 'touch') {
            this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            return true;
        }
        const tool = this.toolFor(e);
        if (!tool || !this.inside(e))
            return false;
        if (e.pointerType === 'pen') {
            this.pens.penSeen = true;
            this.fingers.clear();
        }
        if (e.pointerType === 'touch') {
            this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.host.el.setPointerCapture?.(e.pointerId);
            if (this.pens.penSeen)
                return true;
        }
        this.update();
        this.host.begin(e.clientX, e.clientY, tool);
        this.host.el.setPointerCapture?.(e.pointerId);
        if (tool !== 'eraser' && tool !== 'lasso' && !this.host.on(e.clientX, e.clientY))
            return true;
        const p = this.host.toPage(e.clientX, e.clientY), at = { x: e.clientX, y: e.clientY };
        const id = e.pointerId, pane = this.host.pane?.(e.clientX, e.clientY);
        if (tool === 'eraser') {
            this.press = { id, kind: 'erase', ids: new Set(), lines: this.host.lines(), last: p, pane };
            if (pane !== null)
                this.rub(this.press, p);
        }
        else if (tool === 'lasso') {
            if (pane === null)
                return true;
            const box = this.box();
            const m = 4 / this.host.scale();
            if (box && p.x >= box.x1 - m && p.x <= box.x2 + m && p.y >= box.y1 - m && p.y <= box.y2 + m)
                this.press = { id, kind: 'move', from: p, dx: 0, dy: 0 };
            else {
                this.clear();
                this.press = { id, kind: 'loop', pts: [p], seen: [at] };
            }
        }
        else
            this.press = { id, kind: 'draw', pen: tool, pts: [p], seen: [at] };
        this.paint();
        return true;
    }
    move(e) {
        if (e.pointerType === 'touch' && this.fingers.has(e.pointerId) && !this.press) {
            this.pan(e);
            return true;
        }
        const d = this.press;
        if (!d) {
            const tool = this.tool();
            if (!tool && this.cursorSet) {
                this.cursorSet = false;
                this.host.el.style.cursor = '';
            }
            if (!tool || e.buttons)
                return false;
            this.cursorSet = true;
            this.host.el.style.cursor = this.cursor(tool, e);
            return true;
        }
        if (e.pointerId !== d.id)
            return true;
        const all = e.getCoalescedEvents?.() ?? [];
        for (const q of all.length ? all : [e]) {
            const at = { x: q.clientX, y: q.clientY }, p = this.host.toPage(q.clientX, q.clientY);
            if (d.kind === 'erase') {
                // (from one pane into another there is nothing between: the sheet jumps by what is scrolled out of sight)
                const pane = this.host.pane?.(q.clientX, q.clientY);
                if (pane !== d.pane) {
                    d.pane = pane;
                    d.last = p;
                }
                if (pane === null)
                    continue;
                const step = 6 / this.host.scale(), n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(p.x - d.last.x, p.y - d.last.y) / step)));
                for (let i = 1; i <= n; i++)
                    this.rub(d, { x: d.last.x + ((p.x - d.last.x) * i) / n, y: d.last.y + ((p.y - d.last.y) * i) / n });
                d.last = p;
            }
            else if (d.kind === 'move') {
                d.dx = p.x - d.from.x;
                d.dy = p.y - d.from.y;
            }
            else {
                const was = d.seen[d.seen.length - 1];
                if (Math.hypot(at.x - was.x, at.y - was.y) < 0.5)
                    continue;
                d.seen.push(at);
                d.pts.push(p);
            }
        }
        if (d.kind === 'move')
            this.host.preview({ ids: this.selected, dx: d.dx, dy: d.dy });
        this.paint();
        return true;
    }
    up(e, cancelled) {
        const finger = this.fingers.delete(e.pointerId);
        const d = this.press;
        if (!d)
            return finger;
        if (e.pointerId !== d.id)
            return true;
        // (where it was let go is part of the line; a press the system took away says no place)
        if (!cancelled)
            this.move(e);
        this.finish(d, cancelled);
        return true;
    }
    finish(d, cancelled) {
        this.press = null;
        this.host.preview(null);
        if (d.kind === 'draw') {
            const look = this.pens.look(d.pen);
            this.host.add([{ tool: d.pen, ...look, pts: thinLine(d.pts, 0.15 / this.host.scale()) }]);
        }
        else if (d.kind === 'erase') {
            if (d.ids.size)
                this.host.remove([...d.ids]);
        }
        else if (d.kind === 'move') {
            if (!cancelled && Math.hypot(d.dx, d.dy) * this.host.scale() >= 2)
                this.host.move([...this.selected], d.dx, d.dy);
        }
        else if (!cancelled)
            this.choose(d.pts);
        this.paint();
    }
    /** Lasso Select: the lines with more than half their points in the loop; a click takes the line under it. */
    choose(loop) {
        const near = 5 / this.host.scale();
        const small = loop.every((p) => Math.hypot(p.x - loop[0].x, p.y - loop[0].y) < near);
        for (const l of this.host.lines()) {
            const got = small ? lineNear(l.pts, l.width, loop[0], near) : l.pts.filter((p) => insidePolygon(p, loop)).length * 2 > l.pts.length;
            if (got)
                this.selected.add(l.id);
        }
        this.on = this.host.page();
        if (this.selected.size)
            this.pens.changed();
    }
    rub(d, p) {
        const near = 5 / this.host.scale();
        let some = false;
        for (const l of d.lines)
            if (!d.ids.has(l.id) && lineNear(l.pts, l.width, p, near)) {
                d.ids.add(l.id);
                some = true;
            }
        if (some)
            this.host.preview({ ids: d.ids, dx: 0, dy: 0, hide: true });
    }
    /** The press ends with nothing done. */
    drop() {
        this.press = null;
        this.host.preview(null);
        this.paint();
    }
    pan(e) {
        const was = this.fingers.get(e.pointerId), now = { x: e.clientX, y: e.clientY };
        const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
        this.fingers.set(e.pointerId, now);
        const n = this.fingers.size;
        this.host.el.scrollBy(-(now.x - was.x) / n, -(now.y - was.y) / n);
        if (!other || n !== 2)
            return;
        const a = Math.hypot(was.x - other.x, was.y - other.y), b = Math.hypot(now.x - other.x, now.y - other.y);
        if (a > 20 && b > 20 && Math.abs(b - a) > 0.01)
            this.host.zoom(b / a, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    key(e) {
        if (e.key === 'Escape') {
            if (this.press) {
                this.drop();
                return true;
            }
            if (this.selected.size) {
                this.clear();
                return true;
            }
            if (this.tool() === null)
                return false;
            this.pens.stop();
            return true;
        }
        this.update();
        if (!this.selected.size || !this.host.ready())
            return false;
        const ids = [...this.selected];
        if (e.key === 'Delete' || e.key === 'Backspace')
            return this.erase();
        const step = (e.shiftKey ? 7.5 : 0.75);
        const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (!by[e.key] || e.ctrlKey || e.metaKey || e.altKey)
            return false;
        this.host.move(ids, ...by[e.key]);
        this.paint();
        return true;
    }
    /** Delete (its key, a button or a menu): the ink selected goes; false when there is none, and it is the text or the cells to delete. */
    erase() {
        this.update();
        if (!this.selected.size || !this.host.ready())
            return false;
        const ids = [...this.selected];
        this.clear();
        this.host.remove(ids);
        return true;
    }
    /** Copy or Cut (from the keys' own event, or a menu with null): the ink selected; false when there is none, and it is the text's or the cells' copy. */
    copy(e, cut) {
        this.update();
        if (!this.selected.size || !this.host.ready())
            return false;
        const ids = [...this.selected];
        const strokes = this.host.lines().flatMap((l) => { const k = this.selected.has(l.id) ? this.host.lookOf(l.id) : null; return k ? [{ tool: k.pen, ...k.look, pts: l.pts }] : []; });
        const html = inkClipHtml(strokes);
        // (cut lines go back where they were; copied ones beside themselves)
        this.pens.clip = { html, times: cut ? 0 : 1 };
        const gone = () => { if (cut) {
            this.clear();
            this.host.remove(ids);
        } };
        if (e?.clipboardData) {
            e.clipboardData.setData('text/html', html);
            gone();
            return true;
        }
        const page = this.host.page();
        // (not taken off the page unless the clipboard has them)
        void this.pens.write(html).then(() => { if (this.host.page() === page)
            gone(); }, () => undefined);
        return true;
    }
    /** Paste: the ink on the clipboard; false when it holds none, and the paste is the text's or the cells'. */
    paste(e) {
        if (e)
            return this.putDown(inkFromClip(e.clipboardData?.getData('text/html')));
        if (!this.pens.clip)
            return false;
        const page = this.host.page();
        return this.pens.read().then((html) => { const got = inkFromClip(html); return got !== null && (this.host.page() !== page || this.putDown(got)); }, () => false);
    }
    putDown(strokes) {
        if (!strokes)
            return false;
        if (!this.host.ready())
            return true;
        const own = this.pens.clip && JSON.stringify(inkFromClip(this.pens.clip.html)) === JSON.stringify(strokes) ? this.pens.clip : null;
        const step = 12 * (own ? own.times++ : 1);
        const all = strokes.flatMap((s) => s.pts), r = this.host.el.getBoundingClientRect();
        const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
        for (const p of all) {
            box.x1 = Math.min(box.x1, p.x);
            box.y1 = Math.min(box.y1, p.y);
            box.x2 = Math.max(box.x2, p.x);
            box.y2 = Math.max(box.y2, p.y);
        }
        const a = this.host.toPage(r.left, r.top), b = this.host.toPage(r.left + this.host.el.clientWidth, r.top + this.host.el.clientHeight);
        let dx = step, dy = step;
        // (copied from somewhere not in view: to the middle of what is)
        if (box.x2 + dx < a.x || box.x1 + dx > b.x || box.y2 + dy < a.y || box.y1 + dy > b.y) {
            dx = (a.x + b.x - box.x1 - box.x2) / 2;
            dy = (a.y + b.y - box.y1 - box.y2) / 2;
        }
        const ids = this.host.add(strokes.map((s) => ({ ...s, pts: s.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) })), true);
        if (this.pens.tool() === 'lasso') {
            this.selected.clear();
            for (const id of ids)
                this.selected.add(id);
            this.on = this.host.page();
            this.pens.changed();
        }
        this.paint();
        return true;
    }
    cursor(tool, e) {
        if (tool === 'eraser')
            return inkCursor(null);
        if (tool !== 'lasso') {
            const l = this.pens.look(tool);
            return inkCursor({ color: l.color, size: l.width * this.host.scale() });
        }
        const b = this.box(), p = this.host.toPage(e.clientX, e.clientY);
        return b && p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2 ? 'move' : 'crosshair';
    }
    /** The box round the ink selected. */
    box() {
        if (!this.selected.size)
            return null;
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const l of this.host.lines()) {
            if (!this.selected.has(l.id))
                continue;
            for (const p of l.pts) {
                x1 = Math.min(x1, p.x - l.width / 2);
                y1 = Math.min(y1, p.y - l.width / 2);
                x2 = Math.max(x2, p.x + l.width / 2);
                y2 = Math.max(y2, p.y + l.width / 2);
            }
        }
        return x1 <= x2 ? { x1, y1, x2, y2 } : null;
    }
    /** What is being drawn, the loop, and the frame round the ink selected: over the page, once a frame. */
    paint() {
        if (this.asked)
            return;
        if (!this.canvas && !this.press && !this.selected.size)
            return;
        this.asked = requestAnimationFrame(() => { this.asked = 0; this.paintNow(); });
    }
    paintNow() {
        const d = this.press, el = this.host.el, box = this.box();
        if (!d && !box) {
            this.canvas?.remove();
            this.canvas = null;
            return;
        }
        const c = this.canvas ??= Object.assign(document.createElement('canvas'), { className: 'page-ink' });
        if (!c.isConnected)
            (el.parentElement ?? el).append(c);
        const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr);
        if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
        }
        c.style.width = `${el.clientWidth}px`;
        c.style.height = `${el.clientHeight}px`;
        const base = c.offsetParent?.getBoundingClientRect();
        c.style.left = `${r.left - (base?.left ?? 0)}px`;
        c.style.top = `${r.top - (base?.top ?? 0)}px`;
        const ctx = c.getContext('2d');
        if (!ctx)
            return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.setTransform(dpr, 0, 0, dpr, -r.left * dpr, -r.top * dpr);
        const accent = getComputedStyle(el).getPropertyValue('--accent').trim() || '#2f6fdf';
        if (d?.kind === 'draw') {
            const look = this.pens.look(d.pen);
            ctx.globalAlpha = 1 - look.transparency;
            ctx.strokeStyle = look.color;
            ctx.lineWidth = look.width * this.host.scale();
            ctx.lineCap = ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(d.seen[0].x, d.seen[0].y);
            // (a dot is the shortest of lines, which its round ends make a dot)
            if (d.seen.length === 1)
                ctx.lineTo(d.seen[0].x + 0.01, d.seen[0].y);
            for (const p of d.seen)
                ctx.lineTo(p.x, p.y);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        if (d?.kind === 'loop') {
            ctx.beginPath();
            d.seen.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
            ctx.stroke();
        }
        if (box) {
            const by = d?.kind === 'move' ? d : { dx: 0, dy: 0 };
            const a = this.host.toClient({ x: box.x1 + by.dx, y: box.y1 + by.dy }), b = this.host.toClient({ x: box.x2 + by.dx, y: box.y2 + by.dy });
            ctx.strokeRect(a.x - 3, a.y - 3, b.x - a.x + 6, b.y - a.y + 6);
        }
    }
    /** What the Draw tab's options are for here: the ink selected (null: the pen). */
    now() {
        this.update();
        const first = this.selected.values().next().value;
        return first === undefined ? null : this.host.lookOf(first);
    }
    /** The Draw tab's options changed: true when they were for the ink selected here. */
    set(patch) {
        this.update();
        if (!this.selected.size || !this.host.ready())
            return false;
        this.host.recolor([...this.selected], patch);
        this.paint();
        return true;
    }
}
