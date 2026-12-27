// Shared SI projects: the lows the Claude reviews of the desktop sharing left (coordinators #2317).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { strToU8 } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { sharedWords, wordsOf, type Said } from '../src/ui/si-share';
import type { Problem } from '../src/si/share/session';

const readSrc = (p: string): string => readFileSync(p, 'utf8');
const got = (problems: Problem[], missing: string[] = []) => ({ isChanged: false, brought: [], missing, problems }) as never;
const NAME = 'My SI.chemsi';
const words = (problems: Problem[], was: Said[] = [], sawCopies = false, missing: string[] = []) => sharedWords(got(problems, missing), NAME, was, sawCopies);
const copy: Problem = { what: 'other', where: '-LAPTOP' };
const change: Problem = { what: 'newer', where: 'A 1 (LAPTOP).chemchanges' };
const itself: Problem = { what: 'damaged', where: '' };
const older: Problem = { what: 'older', where: '' };

describe('what the page says about sharing', () => {
  it('tells apart what every look reads from what only a save reads, and what is said once', () => {
    expect(wordsOf(got([copy, change, itself, older]), NAME).lasting.map((x) => x.kind)).toEqual(['copy', 'round', 'round', 'once']);
    expect(wordsOf(got([], ['A.pdf']), NAME).lasting.map((x) => x.kind)).toEqual(['once']);
  });

  it('takes off what a look could have said again, and keeps the rest until it can', () => {
    const first = words([copy, change, itself]);
    expect([first.news.length, first.gone]).toEqual([3, []]);
    // (a look reads the project file and the change files, so what it doesn't say again is over; the copies
    // beside the project are read only when the project file is written, so what they said stays)
    const look = words([], first.shown);
    expect([look.gone.length, look.shown.map((x) => x.kind)]).toEqual([2, ['copy']]);
    expect(look.news).toEqual([]);
    // (and it is still known at the save after that, so it is taken off then, and not said again meanwhile)
    const save = words([], look.shown, true);
    expect([save.gone.length, save.shown]).toEqual([1, []]);
  });

  it('keeps what is said as it happens, since nothing looks for it again', () => {
    const first = words([older], [], true, ['A.pdf']);
    expect(first.news).toHaveLength(2);
    const after = words([], first.shown, true);
    expect([after.gone, after.shown.length, after.news]).toEqual([[], 2, []]);
  });

  it('says a warning that stays once only, however many looks there are', () => {
    const first = words([copy], [], true);
    const look = words([], first.shown);
    const save = words([copy], look.shown, true);
    expect([first.news.length, look.news, save.news, save.gone]).toEqual([1, [], [], []]);
  });

  it('takes a warning off the project again, for the rest of the sitting', async () => {
    const folder = new MemoryFolder('Example SI');
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [] })));
    const p = await SiProject.open(folder);
    const [one, two] = wordsOf(got([itself, change]), NAME).lasting.map((x) => x.text);
    p.addOpenWarning(one); p.addOpenWarning(two);
    p.dropOpenWarning(one);
    expect(p.warnings).toEqual([two]);
    await p.reload();
    expect(p.warnings).toEqual([two]);
  });

  it('says what this look or save itself found, apart from what the page keeps from before', () => {
    const first = words([copy], [], true);
    // (the page still says it; a look that says something else has only its own to say aloud)
    const look = words([change], first.shown);
    expect([look.lasting.length, look.shown.length]).toEqual([1, 2]);
    expect(look.lasting[0]).toBe(wordsOf(got([change]), NAME).lasting[0].text);
    expect(words([], look.shown, true).lasting).toEqual([]);
  });

  it('keeps a clash made while the copies were read until the copies are read again', () => {
    const clash: Problem = { what: 'names', where: '', detail: 'A.pdf', ofCopy: true };
    const first = words([clash], [], true);
    expect(first.news).toHaveLength(1);
    // (a look reads neither the copies nor the working copy for them, so what they said stays)
    const look = words([], first.shown);
    expect([look.gone, look.shown]).toEqual([[], first.shown]);
    expect(words([], look.shown, true).gone).toEqual(first.news);
  });

  it('main.ts keeps what is on the page between looks, and draws it again when it changes', () => {
    const mainTs = readSrc('src/main.ts');
    expect(mainTs).toContain('const { came, shown, news, gone, lasting } = sharedWords(got, p.file ? baseName(p.file) : p.title, st.told ?? [], sawCopies);');
    expect(mainTs).toContain('for (const x of gone) p.dropOpenWarning(x);');
    expect(mainTs).toContain('if (news.length || gone.length) siMode?.warningsNow(p);');
    // (only a save reads the copies beside the project file: the session itself says whether this one did)
    expect(mainTs).toContain('const lasting = await tellSiShared(p, st, got, got.sawCopies);');
    expect(readSrc('src/si/share/live.ts')).toContain('return { ...got, saved: !got.isOff && this.isWhole, sawCopies: false };');
    // (Save As: what was said about the file it was shared as goes off the page with it)
    expect(mainTs).toContain('for (const x of st.told ?? []) p.dropOpenWarning(x.text);');
  });

  it('shows the project page’s warnings again without drawing the page, which may be being typed in', () => {
    const src = readSrc('src/ui/si-mode.ts');
    expect(src).toContain("const had = sheet.querySelector('.si-warnings');");
    expect(src).toContain('w.replaceChildren(...p.warnings.map((m) => el(\'p\', \'\', m)));');
    expect(src.slice(src.indexOf('warningsNow(p: SiProject)'), src.indexOf('warningsNow(p: SiProject)') + 600)).not.toContain('this.renderPage()');
  });
});
