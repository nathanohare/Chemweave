// @vitest-environment jsdom
//
// A general procedure whose text file can't be read (a file kept online only, or locked) showed as
// an empty box that could be typed into, and typing in it saved over the file. It now stays locked,
// as the section texts and the front pages do.
import { beforeAll, describe, expect, it } from 'vitest';
import { makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(modalWindows);

const DATA = 's-972b3c47';

describe('a general procedure that cannot be read', () => {
  it('is shown locked, not as an empty box to type into', async () => {
    const { p } = await openProject();
    expect(p.generalProcedures(p.section(DATA)).length).toBeGreaterThan(0);
    let wrote = 0;
    p.readGpText = async () => { throw new Error('The file is kept online only.'); };
    const write = p.writeGpText.bind(p);
    p.writeGpText = async (...a: Parameters<typeof write>) => { wrote++; return write(...a); };
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'section', id: DATA } };
    show(mode, tab);
    await tick(60);
    document.querySelector<HTMLButtonElement>('.si-pagetab[data-tab="gps"]')!.click();
    await tick(60);
    const boxes = [...document.querySelectorAll<HTMLElement>('.si-gp .si-rich')];
    expect(boxes.length).toBeGreaterThan(0);
    const box = boxes[0];
    expect(box.contentEditable).toBe('false');
    expect(box.title).toContain('could not be read');
    box.textContent = 'TYPED OVER';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('blur'));
    await mode.saved();
    expect(wrote).toBe(0);
  });
});
