// @vitest-environment jsdom
//
// The SI project page after the maintainer's cover page review (2026-12-01): the cover page's
// spacing on a contextual Cover Page tab, Author Notes, the table of contents' kinds as a tree
// and the text block named by its heading.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SiFrontPage } from '../src/ui/si-front';
import type { Json } from '../src/si/project';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(modalWindows);
beforeEach(() => { flashes.length = 0; document.body.replaceChildren(); });

async function projectPage() {
  const proj = await openProject();
  const mode = makeMode();
  const tab = tabOf(proj.p);
  tab.sheetState = { pick: { kind: 'project' } };
  show(mode, tab);
  await tick(60);
  return { ...proj, mode };
}
const coverTab = (): HTMLElement => document.querySelector<HTMLElement>('#si-ribbon [data-si-tab="cover"]')!;
const coverPanel = (): HTMLElement => document.querySelector<HTMLElement>('#si-ribbon [data-si-panel="cover"]')!;

describe('the Cover Page tab', () => {
  it('shows while the cover page is edited, with its spacing, and goes when another card is', async () => {
    await projectPage();
    expect(coverTab().hidden).toBe(true);
    // (no spacing boxes left on the page itself)
    expect(document.querySelector('#si-pane .si-front-num')).toBeNull();
    const heading = document.querySelector<HTMLInputElement>('.si-front-cover input')!;
    heading.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(coverTab().hidden).toBe(false);
    // (shown, not brought forward: the tab the person was on stays, Home's formatting at hand)
    expect(coverTab().getAttribute('aria-selected')).toBe('false');
    coverTab().click();
    expect(coverPanel().hidden).toBe(false);
    expect(coverPanel().querySelectorAll('input.si-front-num')).toHaveLength(6);
    // (a click in the table of contents' card: the tab goes, and Home comes back)
    const tocTitle = [...document.querySelectorAll<HTMLElement>('.si-front .si-card')][1]!.querySelector('input')!;
    tocTitle.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(coverTab().hidden).toBe(true);
    expect(document.querySelector('#si-ribbon [data-si-tab="home"]')!.getAttribute('aria-selected')).toBe('true');
  });

  it('a spacing typed in the ribbon is kept in the project', async () => {
    const { p } = await projectPage();
    document.querySelector<HTMLInputElement>('.si-front-cover input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const above = coverPanel().querySelector<HTMLInputElement>('input.si-front-num')!;
    above.value = '36';
    above.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(30);
    expect(((p.settings.cover as Json).gaps as Json).above).toBe(36);
  });

  it('locks its spacing boxes when the project becomes read-only while open', async () => {
    const { p, mode } = await projectPage();
    document.querySelector<HTMLInputElement>('.si-front-cover input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const boxes = [...coverPanel().querySelectorAll<HTMLInputElement>('input.si-front-num')];
    expect(boxes.every((b) => !b.disabled)).toBe(true);
    (p as unknown as { readOnly: boolean }).readOnly = true;
    mode.readOnlyNow(p);
    expect([...coverPanel().querySelectorAll<HTMLInputElement>('input.si-front-num')].every((b) => b.disabled)).toBe(true);
  });

  it('leaves with the project page', async () => {
    const { mode } = await projectPage();
    document.querySelector<HTMLInputElement>('.si-front-cover input')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(coverTab().hidden).toBe(false);
    (mode as unknown as { go(p: unknown): void }).go({ kind: 'references' });
    await tick(60);
    expect(coverTab().hidden).toBe(true);
  });
});

describe('the project page', () => {
  it('says Author Notes, and its "i" for SI Project mode is on the ribbon, not by the title', async () => {
    await projectPage();
    const heads = [...document.querySelectorAll('.si-front-head')].map((h) => h.textContent);
    expect(heads).toContain('Author Notes');
    expect(heads).not.toContain('Affiliations');
    expect(document.querySelector('.si-title .info-icon')).toBeNull();
    expect(document.querySelector('#si-ribbon .rb-tabs > .si-mode-info')).not.toBeNull();
    expect(document.querySelector('#si-ribbon [data-si="add-affiliation"]')!.textContent).toBe('Author Note');
  });

  it('greys a kind of the contents while the kind it sits under is off, and lists neither', async () => {
    const { p } = await openProject();
    const page = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} });
    document.body.append(page.el);
    const tick1 = (name: string): HTMLInputElement => [...page.el.querySelectorAll<HTMLLabelElement>('.si-front-lists label')].find((l) => l.textContent === name)!.querySelector('input')!;
    const compounds = tick1('Compounds');
    expect(compounds.disabled).toBe(false);
    const sections = tick1('Sections');
    sections.checked = false;
    sections.dispatchEvent(new Event('change', { bubbles: true }));
    expect(compounds.disabled).toBe(true);
    expect(compounds.parentElement!.title).toBe('Listed only when Sections is listed');
    sections.checked = true;
    sections.dispatchEvent(new Event('change', { bubbles: true }));
    expect(compounds.disabled).toBe(false);
  });

  it('names the text block in the contents by its heading', async () => {
    const { p } = await openProject();
    p.settings.general_information = { heading: 'Instruments' };
    const page = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} });
    document.body.append(page.el);
    expect(page.el.querySelector('[data-si-toc-block]')!.textContent).toBe('Instruments');
    const box = [...page.el.querySelectorAll<HTMLInputElement>('input')].find((i) => i.getAttribute('aria-label') === 'Text block heading')!;
    box.value = 'Materials';
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(page.el.querySelector('[data-si-toc-block]')!.textContent).toBe('Materials');
  });
});
