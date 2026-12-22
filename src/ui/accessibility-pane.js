// Review > Check Accessibility: a box beside the work listing what makes it hard to use with a
// screen reader or to read, grouped by rule (errors, then warnings, then tips), as Office's
// Accessibility pane does. Clicking an item goes to it; items missing alt text have a button to
// add it there and then. Alt Text… itself asks for the description in a small window.
import { FloatBox } from './float-box';
import { ask } from './ask';
import { groupIssues, RULES } from '../accessibility';
const LEVEL_NAMES = { error: 'Errors', warning: 'Warnings', tip: 'Tips' };
/** Ask for alt text (what it shows, in a sentence or two). Null when cancelled; '' takes it off. */
export async function askAltText(what, now, note) {
    const got = await ask(`Alt Text: ${what}`, [
        { name: 'alt', label: 'Description', value: now ?? '', type: 'textarea', placeholder: 'Describe it in a sentence or two for people who can\'t see it' },
    ], { ok: 'Save', note: note ?? 'Screen readers read this out in place of it, and Word, PowerPoint and Excel keep it as its alt text. Leave it empty to take the alt text off.' });
    return got ? got.alt.trim() : null;
}
export class AccessibilityPane {
    host;
    box;
    summary;
    list;
    /** Rules folded shut by the person (kept while the app is open). */
    shut = new Set();
    constructor(host) {
        this.host = host;
        this.box = new FloatBox('Accessibility', () => { });
        this.box.el.classList.add('a11y-pane');
        this.box.el.querySelector('.fb-pin')?.setAttribute('hidden', '');
        const top = document.createElement('div');
        top.className = 'a11y-top';
        this.summary = document.createElement('p');
        this.summary.className = 'a11y-summary';
        this.summary.setAttribute('role', 'status');
        const again = document.createElement('button');
        again.type = 'button';
        again.textContent = 'Check Again';
        again.title = 'Look through the file again after changes';
        again.addEventListener('click', () => this.refresh());
        top.append(this.summary, again);
        this.list = document.createElement('div');
        this.list.className = 'a11y-list';
        this.box.body.append(top, this.list);
    }
    get open() {
        return this.box.open;
    }
    show(near) {
        this.refresh();
        this.box.show(near);
    }
    close() {
        this.box.close();
    }
    /** Check the file showing again (when the pane is open). */
    refresh() {
        let issues;
        try {
            issues = this.host.check();
        }
        catch (e) {
            this.summary.textContent = `Could not check this file: ${e instanceof Error ? e.message : String(e)}`;
            this.list.replaceChildren();
            return;
        }
        const count = (l) => issues.reduce((n, i) => (i.level === l ? n + 1 + (i.more ?? 0) : n), 0);
        const e = count('error'), w = count('warning'), t = count('tip');
        this.summary.textContent = issues.length
            ? [e && `${e} error${e > 1 ? 's' : ''}`, w && `${w} warning${w > 1 ? 's' : ''}`, t && `${t} tip${t > 1 ? 's' : ''}`].filter(Boolean).join(', ')
            : 'No accessibility issues found.';
        this.list.replaceChildren();
        let level = null;
        for (const g of groupIssues(issues)) {
            if (g.level !== level) {
                level = g.level;
                const h = document.createElement('h3');
                h.className = `a11y-level a11y-${g.level}`;
                h.textContent = LEVEL_NAMES[g.level];
                this.list.append(h);
            }
            const rule = RULES[g.rule];
            const d = document.createElement('details');
            d.className = 'a11y-rule';
            d.open = !this.shut.has(g.rule);
            d.addEventListener('toggle', () => { if (d.open)
                this.shut.delete(g.rule);
            else
                this.shut.add(g.rule); });
            const sum = document.createElement('summary');
            const more = g.items.reduce((n, i) => n + (i.more ?? 0), 0);
            sum.textContent = `${rule.name} (${g.items.length + more})`;
            const why = document.createElement('p');
            why.className = 'muted small a11y-why';
            why.textContent = `${rule.why} ${rule.fix}`;
            d.append(sum, why);
            for (const i of g.items)
                d.append(this.item(i));
            if (more) {
                const p = document.createElement('p');
                p.className = 'muted small a11y-why';
                p.textContent = `and ${more} more`;
                d.append(p);
            }
            this.list.append(d);
        }
    }
    item(i) {
        const row = document.createElement('div');
        row.className = 'a11y-item';
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'a11y-go';
        go.textContent = i.where;
        go.title = 'Go to it';
        go.addEventListener('click', () => this.host.goTo(i.place));
        row.append(go);
        if (i.detail) {
            const p = document.createElement('span');
            p.className = 'muted small a11y-detail';
            p.textContent = i.detail;
            row.append(p);
        }
        if (i.rule === 'alt-missing' || i.rule === 'alt-smiles') {
            const fix = document.createElement('button');
            fix.type = 'button';
            fix.className = 'a11y-fix';
            fix.textContent = 'Add Alt Text…';
            fix.addEventListener('click', async () => {
                this.host.goTo(i.place);
                if (await this.host.fixAlt(i.place))
                    this.refresh();
            });
            row.append(fix);
        }
        return row;
    }
}
