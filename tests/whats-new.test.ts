import { describe, it, expect } from 'vitest';
import { compareVersions, cleanNotes, withoutComments, shortNotes, noteLine } from '../src/updates';
import { CHANGE_TYPES, capitalized, groupChanges, listChanges, mergeVersions, plainText, readBundled, readChangelog, readNotes, versionsSince, type VersionNotes } from '../src/whats-new';
import { AREAS, NO_AREA, areaOf } from '../scripts/change-areas.mjs';
import { TYPES } from '../scripts/changelog.mjs';

describe("What's New", () => {
  it('orders versions by number, not as text', () => {
    expect(compareVersions('0.1.9', '0.1.10')).toBe(-1);
    expect(compareVersions('v0.1.131', '0.1.131')).toBe(0);
    expect(compareVersions('0.2.0', '0.1.300')).toBe(1);
  });

});

describe("What's New from change files", () => {
  const body = '### Added\n\n- Slides: a new tool. (#740)\n\n### Fixed\n\n- Undo works. Fixes [#12](https://github.com/nathanohare/Chemweave/issues/12). (#741)\n\nEvery version: [CHANGELOG.md](https://github.com/nathanohare/Chemweave/blob/main/CHANGELOG.md)';
  it('keeps the kinds of change and the changes, as plain text', () => {
    expect(cleanNotes(body)).toBe('### Added\n- Slides: a new tool. (#740)\n### Fixed\n- Undo works. Fixes #12. (#741)');
    expect(cleanNotes(body).split('\n').map(noteLine)).toEqual([
      { heading: 'Added' }, { text: 'Slides: a new tool. (#740)' }, { heading: 'Fixed' }, { text: 'Undo works. Fixes #12. (#741)' },
    ]);
  });
  it('the update notice shows the changes without the headings', () => {
    expect(shortNotes(body, 1)).toBe('Slides: a new tool. (#740)\n…');
  });
  it("an older release's own headings read as text, not as kinds of change", () => {
    expect(noteLine('## Summary')).toEqual({ text: 'Summary' });
    expect(noteLine('### under the hood')).toEqual({ heading: 'under the hood' });
  });
  it("leaves out an older release's empty pull request template", () => {
    const old = 'Staging (#716)\n\n## What this changes\n\n<!-- A few lines in plain words.\n-->\n\n## Checklist\n\n- **Real-program check**: queued';
    expect(cleanNotes(old)).toBe('Staging (#716)');
  });
});

describe('withoutComments (release notes)', () => {
  it('removes a comment that removing another one puts together', () => {
    expect(withoutComments('a<!<!-- x -->-- y -->b')).toBe('ab');
    expect(cleanNotes('### Fixed\n<!<!-- -->-- old template -->\n- Undo works.')).toBe('### Fixed\n- Undo works.');
  });
  it('drops an unclosed comment to the end', () => {
    expect(withoutComments('- One.\n<!-- left open')).toBe('- One.\n');
  });
});

describe('the area a change belongs to', () => {
  it('is the name the line starts with, with the feature or page inside it', () => {
    expect(areaOf('Canvas: undo works.')).toEqual({ area: 'Canvas', part: '', text: 'undo works.' });
    expect(areaOf('SI Project ▸ Review: Undo works.')).toEqual({ area: 'SI Project', part: 'Review', text: 'Undo works.' });
    expect(areaOf('Slides: Undo works.')).toEqual({ area: 'Presentation', part: 'Slides', text: 'Undo works.' });
    expect(areaOf('Settings ▸ Analysis: Undo works.')).toEqual({ area: 'App and Settings', part: 'Settings ▸ Analysis', text: 'Undo works.' });
    expect(areaOf('Desktop app (Windows): Undo works.').area).toBe('App and Settings');
    expect(areaOf('Canvas toolboxes: Undo works.')).toEqual({ area: 'Canvas', part: 'Canvas toolboxes', text: 'Undo works.' });
    expect(areaOf('Document, references: Undo works.').area).toBe('Document');
  });
  it('lists a change to several areas once, under the first', () => {
    expect(areaOf('Slides, Design and Canvas: Undo works.')).toEqual({ area: 'Presentation', part: 'Slides, Design and Canvas', text: 'Undo works.' });
  });
  it('is General, with the text whole, when the line names none: never a guess', () => {
    for (const t of ['A structure on the Canvas is drawn faster.', 'Gizmos: Undo works.', 'Canvas:', ': x', 'A very long sentence about something that goes on for a while and then has a colon: here.', ''])
      expect(areaOf(t), t).toEqual({ area: NO_AREA, part: '', text: t });
  });
  it('has no name under two areas', () => {
    const names = AREAS.flatMap((a) => [a.name.toLowerCase(), ...a.also]);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    expect(names.filter((n) => n !== n.toLowerCase())).toEqual([]);
  });
});

describe('the versions and their changes', () => {
  const v = (version: string, ...texts: string[]): VersionNotes => ({ version, date: '', highlights: [], changes: texts.map((text) => ({ type: 'Fixed', text })) });

  it("reads the app's own data, leaving out what is not a change", () => {
    const data = { versions: [{ version: '0.1.2', date: '2026-12-01', highlights: ['Canvas: a tool.', 3], changes: [[0, 'Canvas: a tool.'], [2, 'Undo works.'], [9, 'x'], 'y', [1]] }, { version: 5 }, null] };
    expect(readBundled(data)).toEqual([{ version: '0.1.2', date: '2026-12-01', highlights: ['Canvas: a tool.'], changes: [{ type: 'Added', text: 'Canvas: a tool.' }, { type: 'Fixed', text: 'Undo works.' }] }]);
    for (const bad of [null, [], {}, 'x', { versions: 3 }]) expect(readBundled(bad)).toEqual([]);
  });
  it('reads CHANGELOG.md, with its links as plain text, and its highlights', () => {
    const md = '# Changelog\n\nIntro\n\n## Milestones\n\n- one\n\n## 0.1.3 (2026-12-02)\n\n### Highlights\n\n- Canvas: a tool.\n\n### Fixed\n\n- Undo works. Fixes [#12](https://x/issues/12). ([#40](https://x/pull/40))\n\n## 0.1.2 (2026-12-01)\n\n### Under the hood\n\n- Checks.\n';
    expect(readChangelog(md)).toEqual([
      { version: '0.1.3', date: '2026-12-02', highlights: ['Canvas: a tool.'], changes: [{ type: 'Fixed', text: 'Undo works. Fixes #12.' }] },
      { version: '0.1.2', date: '2026-12-01', highlights: [], changes: [{ type: 'Under the hood', text: 'Checks.' }] },
    ]);
    expect(readChangelog('')).toEqual([]);
  });
  it("counts what a release's shortened notes leave out, and takes the whole version when it can be read", () => {
    const cut = readNotes('### Fixed\n\n- One. (#1)\n- …and 199 more (every one is in CHANGELOG.md)\n\nEvery version: [CHANGELOG.md](https://x)', 'v0.1.3');
    expect(cut).toMatchObject({ version: '0.1.3', missing: 199, changes: [{ type: 'Fixed', text: 'One.' }] });
    expect(mergeVersions([cut], [v('0.1.3', 'One.', 'Two.')])[0].changes).toHaveLength(2);
    expect(mergeVersions([cut], [])[0].missing).toBe(199);
  });
  it('gives the versions after one, up to another, newest first', () => {
    const list = mergeVersions([v('0.1.9'), v('0.1.10')], [v('0.1.8'), v('0.1.9', 'other'), v('0.1.11')]);
    expect(list.map((x) => x.version)).toEqual(['0.1.11', '0.1.10', '0.1.9', '0.1.8']);
    expect(list[2].changes).toEqual([]);
    expect(versionsSince(list, '0.1.8', '0.1.10').map((x) => x.version)).toEqual(['0.1.10', '0.1.9']);
    expect(versionsSince(list, '', '0.1.10').map((x) => x.version)).toEqual(['0.1.10']);
  });
  it("lists the web version's own changes once, not again under the version published from the same code", () => {
    expect(mergeVersions([v('', 'New.'), v('0.1.9')], [v('0.1.10', 'New.'), v('0.1.9'), v('0.1.8')]).map((x) => x.version)).toEqual(['', '0.1.9', '0.1.8']);
  });
  it('starts a sentence that lost its area with a capital, but not a name that is written small', () => {
    expect(capitalized('undo works')).toBe('Undo works');
    expect(capitalized('a tool')).toBe('A tool');
    for (const t of ['pKa values', 'tert-butyl labels', 'n is kept', 'xTB runs']) expect(capitalized(t)).toBe(t);
  });
  it('groups by area or by kind, in a fixed order, with Under the hood last and every change in exactly one place', () => {
    const changes = listChanges([{ version: '0.1.1', date: '', highlights: [], changes: [
      { type: 'Under the hood', text: 'Canvas: checks.' }, { type: 'Fixed', text: 'Undo works.' }, { type: 'Fixed', text: 'Slides: undo works.' }, { type: 'Added', text: 'Slides: a tool.' }, { type: 'Fixed', text: 'Canvas: undo works.' }] }]);
    const shape = (by: 'area' | 'type') => groupChanges(changes, by).map((g) => [g.name, g.count, g.parts.map((p) => p.name)]);
    expect(shape('area')).toEqual([['Canvas', 1, ['Fixed']], ['Presentation', 2, ['Added', 'Fixed']], ['General', 1, ['Fixed']], ['Under the hood', 1, ['Under the hood']]]);
    expect(shape('type')).toEqual([['Added', 1, ['Presentation']], ['Fixed', 3, ['Canvas', 'Presentation', 'General']], ['Under the hood', 1, ['Under the hood']]]);
  });
  it('takes only real links out of what GitHub has, never a SMILES or a formula in brackets', () => {
    const [v] = readChangelog('## 0.1.2 (2020-01-02)\n\n### Fixed\n\n- Canvas: `C[C@H](N)C(=O)O` and [NH4](+) work. Fixes [#1](https://example.com/1). ([#2](https://example.com/2))\n');
    expect(v.changes[0].text).toBe('Canvas: `C[C@H](N)C(=O)O` and [NH4](+) work. Fixes #1.');
  });
  it('reads the Markdown of change files as plain text, but no asterisk of a pattern or a name', () => {
    expect(plainText('**Draw Arrow** on a *tert*-butyl of `C*C`')).toBe('Draw Arrow on a tert-butyl of C*C');
    for (const t of ['a name that begins with ** in the pane', '***************x in COUNTIF', 'the center (1R*) and (2S*)', '*CC*', '*cc*', 'c*c*c']) expect(plainText(t)).toBe(t);
  });
  it('knows a kind of change only by its number', () => {
    expect(readBundled({ versions: [{ version: '1.0.0', changes: [['length', 'x'], ['map', 'x'], [-1, 'x'], [9, 'x'], [2, 'y']] }] })[0].changes).toEqual([{ type: 'Fixed', text: 'y' }]);
  });
  it('counts what notes left out only from the line that says so', () => {
    expect(readNotes('### Fixed\n\n- …and 3 more tools work.', '1.0.0')).toMatchObject({ changes: [{ text: '…and 3 more tools work.' }] });
  });
  it('keeps units and prefixes small', () => {
    for (const t of ['mbar values', 'dppf complexes', 'mg values', 'ppm values', 'cis and trans']) expect(capitalized(t)).toBe(t);
  });
  it('numbers the kinds of change as the script that writes the list does', () => {
    expect(CHANGE_TYPES).toEqual(TYPES);
  });
});
