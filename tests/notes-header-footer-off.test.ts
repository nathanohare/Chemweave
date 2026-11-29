// @vitest-environment jsdom
//
// Insert ▸ Header & Footer ▸ Notes and Handouts: unticking the header or footer hides it but keeps
// what was typed, on notes pages, on handouts, in PowerPoint's notes and handout masters (hdr="0",
// ftr="0" on p:hf) and in the presentation saved and opened again.

import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck, type NotesHF } from '../src/deck/deck';
import { applyHeaderFooter, editHeaderFooter } from '../src/ui/header-footer-dialog';
import { pageTexts, readMasterHF } from '../src/deck/notes-pages';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

function notesBoxes() {
  const dlg = document.querySelector<HTMLDialogElement>('dialog.hf-dialog')!;
  const notes = dlg.querySelectorAll<HTMLElement>('.hf-page')[1];
  const row = (name: string) => {
    const label = [...notes.querySelectorAll<HTMLLabelElement>('label.hf-check')].find((l) => l.textContent!.trim() === name)!;
    return { tick: label.querySelector<HTMLInputElement>('input[type=checkbox]')!, text: label.parentElement!.querySelector<HTMLInputElement>('input[type=text]')! };
  };
  return { dlg, header: row('Header'), footer: row('Footer') };
}

const PPTX = (d: Deck) => writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);

describe('notes and handouts header and footer turned off', () => {
  it('keeps the text when unticked, and shows it again when ticked', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    // type a header and a footer, untick both, Apply to All
    document.body.replaceChildren();
    let got = editHeaderFooter(d.master, d.slides[0], 1, 'notes');
    let b = notesBoxes();
    for (const [box, text] of [[b.header, 'Group meeting'], [b.footer, 'Smith lab']] as const) {
      box.text.value = text;
      box.text.dispatchEvent(new Event('input', { bubbles: true }));
      expect(box.tick.checked).toBe(true);
      box.tick.checked = false;
      box.tick.dispatchEvent(new Event('change', { bubbles: true }));
    }
    b.dlg.querySelector<HTMLButtonElement>('button.primary')!.click();
    applyHeaderFooter(d, (await got)!, [0]);
    expect(d.master.notesHF).toMatchObject({ header: 'Group meeting', footer: 'Smith lab', headerOff: true, footerOff: true });
    // not shown on notes pages and handouts
    expect(pageTexts(d.master.notesHF, 1)).toMatchObject({ header: '', footer: '' });

    // open it again: the boxes are unticked and still hold the text; tick the header only
    document.body.replaceChildren();
    got = editHeaderFooter(d.master, d.slides[0], 1, 'notes');
    b = notesBoxes();
    expect(b.header.tick.checked).toBe(false);
    expect(b.header.text.value).toBe('Group meeting');
    expect(b.footer.text.value).toBe('Smith lab');
    b.header.tick.checked = true;
    b.header.tick.dispatchEvent(new Event('change', { bubbles: true }));
    b.dlg.querySelector<HTMLButtonElement>('button.primary')!.click();
    applyHeaderFooter(d, (await got)!, [0]);
    expect(d.master.notesHF?.headerOff).toBeUndefined();
    expect(d.master.notesHF?.footerOff).toBe(true);
    expect(pageTexts(d.master.notesHF, 1)).toMatchObject({ header: 'Group meeting', footer: '' });
    // one Undo takes back the one change
    d.undo();
    expect(d.master.notesHF).toMatchObject({ header: 'Group meeting', headerOff: true, footerOff: true });
  });

  it('writes the hidden text with PowerPoint\'s hdr="0" and ftr="0", and reads both back', async () => {
    const d = Deck.blank(new Doc());
    const notesHF: NotesHF = { header: 'Group meeting', footer: 'Smith lab', date: false, pageNumbers: true, headerOff: true };
    d.load(d.slides, d.size, { ...d.master, notesHF });
    const bytes = await PPTX(d);
    const files = unzipSync(bytes);
    for (const part of ['ppt/notesMasters/notesMaster1.xml', 'ppt/handoutMasters/handoutMaster1.xml']) {
      const xml = strFromU8(files[part]);
      expect(xml).toContain('<p:hf hdr="0" dt="0"/>');
      expect(xml).toContain('<a:t>Group meeting</a:t>');
      expect(xml).toContain('<a:t>Smith lab</a:t>');
      // (PowerPoint's masters always hold a date field, so its way of writing the date comes back too)
      const back = readMasterHF(new DOMParser().parseFromString(xml, 'application/xml').documentElement)!;
      expect(back).toMatchObject(notesHF);
      expect(back.footerOff).toBeUndefined();
    }
    // opened again in Chemweave (our own settings)
    expect(readPptx(bytes).master.notesHF).toEqual(notesHF);
  });

  it('reads a notes master that has its header turned off but keeps its text', () => {
    const xml = '<p:notesMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Header Placeholder 3"/><p:cNvSpPr/><p:nvPr><p:ph type="hdr" sz="quarter"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>Lab talk</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="5" name="Footer Placeholder 4"/><p:cNvSpPr/><p:nvPr><p:ph type="ftr" sz="quarter" idx="2"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>Draft</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld><p:hf hdr="0" dt="0"/></p:notesMaster>';
    const hf = readMasterHF(new DOMParser().parseFromString(xml, 'application/xml').documentElement)!;
    expect(hf).toMatchObject({ header: 'Lab talk', headerOff: true, footer: 'Draft' });
    expect(hf.footerOff).toBeUndefined();
    expect(pageTexts(hf, 2)).toMatchObject({ header: '', footer: 'Draft', number: '2' });
  });
});
