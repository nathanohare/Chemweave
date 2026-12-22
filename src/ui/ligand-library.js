// The Ligand Library window (Chemistry > Metals > Ligand Library, and the first button on the
// Ligands palette): several hundred ligands by family, searched by abbreviation, name, PubChem
// number or bonding type (LX, L2X…). Each one's drawing on a metal M, its names, how it bonds,
// its PubChem record and, for common phosphines and phosphites, its cone angle and %Vbur. Use
// Template picks its drawing as the tool, to click on a metal (or anywhere) in the drawing. The window stays open beside the drawing while you work.
import { withInfo } from './info-tip';
import { addCloseX } from './window-x';
import { LIGAND_FAMILIES, bondingType, denticity, familyOf, searchLigands } from '../chem/ligands';
import { coneInfo, stericsOf, vburInfo } from '../chem/ligand-sterics';
import { templateById } from '../chem/templates';
import { templateIcon } from './template-icons';
import { svgNode } from './svg-node';
import { windowOpened } from './window-open';
const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
};
const button = (label, title, on, primary = false) => {
    const b = el('button', { type: 'button', textContent: label, title });
    if (primary)
        b.className = 'primary';
    b.addEventListener('click', on);
    return b;
};
const CARD = 72;
/** The usual abbreviation, with the enantiomer drawn in front for a chiral ligand: (R)-BINAP. */
const shownAs = (l) => (l.drawn ? `${l.drawn}-${l.abbr[0]}` : l.abbr[0]);
const BIG = 200;
export class LigandLibraryWindow {
    host;
    d = null;
    search;
    families;
    grid;
    details;
    count;
    useBtn;
    family = '';
    current = null;
    shown = [];
    constructor(host) {
        this.host = host;
    }
    get isOpen() { return !!this.d; }
    open(query = '') {
        if (this.d) {
            if (query) {
                this.search.value = query;
                this.fill();
            }
            this.search.focus();
            return;
        }
        const d = (this.d = el('dialog', { className: 'refs-dialog kb-window ligand-library' }));
        d.setAttribute('aria-label', 'Ligand Library');
        d.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                d.close();
                return;
            }
            // in the search box, only Down (into the cards) and Enter (use the first) are taken
            const typing = e.target instanceof HTMLInputElement;
            if (typing && e.key !== 'ArrowDown' && e.key !== 'Enter')
                return;
            if (e.target instanceof HTMLButtonElement && e.key === 'Enter')
                return;
            // a link (the PubChem record) or anything else in the details has its own Enter
            if (e.key === 'Enter' && e.target instanceof Element && e.target.closest('a, .lig-details'))
                return;
            // the family tabs are buttons: their arrow keys don't step the ligands
            if (e.key.startsWith('Arrow') && e.target instanceof Element && this.families.contains(e.target))
                return;
            if (e.key === 'Enter' && this.current) {
                e.preventDefault();
                this.use(true);
            }
            else if (e.key.startsWith('Arrow')) {
                e.preventDefault();
                this.step(typing ? 'ArrowNone' : e.key);
            }
        });
        this.search = el('input', { type: 'search', placeholder: 'Abbreviation, name, PubChem CID or LX', value: query });
        this.search.title = 'Find a ligand by its abbreviation (dppf, XPhos), part of its name (bipyridine, oxazoline), its PubChem number, or how it bonds (L₂, LX, L₂X)';
        this.search.setAttribute('aria-label', 'Find a ligand');
        this.search.addEventListener('input', () => this.fill());
        this.families = el('div', { className: 'kb-list', role: 'listbox' });
        this.families.setAttribute('aria-label', 'Families');
        this.grid = el('div', { className: 'lig-grid', role: 'listbox', tabIndex: 0 });
        this.grid.setAttribute('aria-label', 'Ligands');
        // (a double-click is told by the click's count: the cards are made again after the first click)
        this.grid.addEventListener('click', (e) => {
            const card = e.target.closest('.lig-card');
            if (!card?.dataset.id)
                return;
            const l = this.shown.find((x) => x.id === card.dataset.id);
            if (!l)
                return;
            this.pick(l);
            if (e.detail === 2)
                this.use(true);
        });
        this.details = el('div', { className: 'lig-details' });
        this.count = el('span', { className: 'muted' });
        this.useBtn = button('Use Template', 'Choose a ligand, then click a metal in the drawing to attach it (or click anywhere). Double-click a ligand or press Enter to insert it and close', () => this.use(false), true);
        d.append(el('div', { className: 'refs-head' }, withInfo(el('h2', { textContent: 'Ligand Library' }), 'Each abbreviation also works typed as a label: type dppf, XPhos or salen on a metal\'s bond.'), this.search), el('div', { className: 'kb-body lig-body' }, this.families, this.grid, this.details), el('div', { className: 'refs-buttons' }, el('span', { className: 'lig-hint' }), el('span', { className: 'refs-edit' }, this.count, this.useBtn)));
        d.addEventListener('close', () => { d.remove(); this.d = null; this.cards.clear(); });
        addCloseX(d, d.querySelector('.refs-head'));
        document.body.append(d);
        this.showFamilies();
        this.fill();
        d.show();
        windowOpened(d);
        this.search.focus();
    }
    close() { this.d?.close(); }
    showFamilies() {
        const tab = (id, name, title, n) => {
            const b = el('button', { type: 'button', className: 'kb-tab' + (id === this.family ? ' on' : ''), title }, el('span', { textContent: name }), el('span', { className: 'muted', textContent: String(n) }));
            b.setAttribute('role', 'option');
            b.setAttribute('aria-selected', String(id === this.family));
            b.addEventListener('click', () => { this.family = id; this.showFamilies(); this.fill(); });
            return b;
        };
        this.families.replaceChildren(tab('', 'All ligands', 'Every ligand in the library', searchLigands('').length), ...LIGAND_FAMILIES.map((f) => tab(f.id, f.name, f.note, searchLigands('', f.id).length)));
    }
    /** Each ligand's card, made the first time it is shown and kept while the window is open (a search then only picks cards). */
    cards = new Map();
    card(l) {
        const had = this.cards.get(l.id);
        if (had)
            return had;
        const t = templateById(l.tpl);
        const card = el('div', { className: 'lig-card', title: `${l.name}\n${bondingType(l)}${l.drawn ? `\nDrawn as ${shownAs(l)}` : ''}` });
        card.dataset.id = l.id;
        card.setAttribute('role', 'option');
        card.setAttribute('aria-label', `${shownAs(l)}: ${l.name}`);
        const pic = el('div', { className: 'lig-pic' });
        {
            const icon = t ? svgNode(templateIcon(t, CARD)) : null;
            if (icon)
                pic.append(icon);
        }
        card.append(pic, el('span', { className: 'lig-abbr', textContent: shownAs(l) }));
        this.cards.set(l.id, card);
        return card;
    }
    fill() {
        this.shown = searchLigands(this.search.value, this.family);
        const cards = this.shown.map((l) => {
            const card = this.card(l);
            card.classList.toggle('on', l === this.current);
            card.setAttribute('aria-selected', String(l === this.current));
            return card;
        });
        this.grid.replaceChildren(...(cards.length ? cards : [el('p', { className: 'muted kb-empty', textContent: this.search.value.trim() ? `No ligand matches “${this.search.value.trim()}”. Try part of its name, or another family.` : 'No ligands in this family.' })]));
        this.count.textContent = `${this.shown.length} ligand${this.shown.length === 1 ? '' : 's'}`;
        if (!this.current || !this.shown.includes(this.current))
            this.current = this.shown[0] ?? null;
        this.mark();
        this.showDetails();
    }
    pick(l) {
        this.current = l;
        this.mark();
        this.showDetails();
    }
    /** Shows which card is picked, and brings it into view. */
    mark() {
        for (const c of this.grid.querySelectorAll('.lig-card')) {
            const on = c.dataset.id === this.current?.id;
            c.classList.toggle('on', on);
            c.setAttribute('aria-selected', String(on));
            if (on)
                c.scrollIntoView?.({ block: 'nearest' });
        }
        this.useBtn.disabled = !this.current;
    }
    /** The arrow keys move through the cards: across a row, and down a column. */
    step(key) {
        if (!this.shown.length)
            return;
        const cards = [...this.grid.querySelectorAll('.lig-card')];
        const top = cards[0]?.offsetTop ?? 0;
        const perRow = Math.max(1, cards.filter((c) => c.offsetTop === top).length);
        const i = this.current ? this.shown.indexOf(this.current) : -1;
        // (from the search box: to the card picked, as it is)
        const by = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : key === 'ArrowDown' ? perRow : key === 'ArrowUp' ? -perRow : 0;
        const j = i < 0 ? 0 : Math.min(this.shown.length - 1, Math.max(0, i + by));
        this.pick(this.shown[j]);
        this.grid.focus();
    }
    showDetails() {
        const l = this.current;
        if (!l) {
            this.details.replaceChildren(el('p', { className: 'muted', textContent: 'Select a ligand to see it here.' }));
            return;
        }
        const t = templateById(l.tpl);
        const pic = el('div', { className: 'lig-big' });
        {
            const icon = t ? svgNode(templateIcon(t, BIG)) : null;
            if (icon)
                pic.append(icon);
        }
        const row = (k, v, info = '') => [withInfo(el('dt', { textContent: k }), info), el('dd', {}, v)];
        // cone angle and %Vbur, for the phosphines and phosphites that have them (src/chem/ligand-sterics.ts)
        const st = stericsOf(l.id);
        const smiles = el('code', { className: 'lig-smiles', textContent: l.smiles, title: 'Structure represented when typed as a label, starting at the coordinating atom. Click to copy.' });
        smiles.addEventListener('click', () => this.host.copyText(l.smiles, `Copied the SMILES for ${l.abbr[0]}.`));
        const cid = l.cid
            ? (() => { const a = el('a', { href: `https://pubchem.ncbi.nlm.nih.gov/compound/${l.cid}`, textContent: `CID ${l.cid}`, title: 'Open the ligand\'s record on PubChem, in the browser' }); a.addEventListener('click', (e) => { e.preventDefault(); this.host.openUrl(a.href); }); return a; })()
            : el('span', { className: 'muted', textContent: 'not in PubChem' });
        this.details.replaceChildren(pic, el('h3', { textContent: shownAs(l) }), el('p', { className: 'lig-name', textContent: l.name }), el('dl', {}, ...(l.abbr.length > 1 ? row('Also', l.abbr.slice(1).join(', ')) : []), ...row('Family', familyOf(l)?.name ?? ''), ...row('Bonds as', `${bondingType(l)}, ${denticity(l)}`), ...(l.drawn ? row('Drawn as', el('span', { textContent: `the ${l.drawn} enantiomer`, title: 'A chiral ligand is drawn as one enantiomer; its mirror image is the other. Flip the drawing to get it' })) : []), ...(st?.cone ? row('Cone angle', `${st.cone.value}°`, coneInfo(st)) : []), ...(st?.vbur ? row('Buried volume', `${st.vbur.value}%`, vburInfo(st)) : []), ...row('PubChem', cid), ...row('SMILES', smiles)), ...(l.note ? [el('p', { className: 'muted lig-note', textContent: l.note })] : []));
    }
    /** Picks the ligand's drawing as the tool; `close` closes the window too. */
    use(close) {
        if (!this.current)
            return;
        this.host.useTemplate(this.current.tpl);
        if (close)
            this.d?.close();
    }
}
