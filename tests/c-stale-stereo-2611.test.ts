// @vitest-environment jsdom
//
// Coordinators #2611: what a saved file keeps of an R or S label that could not be worked out again. In a file of its own,
// as it imports a module the code before the fix does not have.

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { LiveStereo } from '../src/chem/live-stereo';
import { readCdxml } from '../src/io/cdxml';
import { staleStereoLabels } from '../src/io/stale-stereo';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

/** A bromo compound with one stereocenter, as a file has it, with or without the label's text; its engine never answers. */
function fromFile(text: boolean): Doc {
  const tag = '<objecttag TagType="Unknown" Name="stereo"><t p="105 95"><s font="3" size="8" color="0">(S)</s></t></objecttag>';
  const { doc } = readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4"><page id="9"><fragment id="8">
<n id="1" p="100 100" AS="S"${text ? ' ShowAtomStereo="yes"' : ''}>${text ? tag : ''}</n>
<n id="2" p="87.5 92.8"/><n id="3" p="100 114.4" Element="7" NumHydrogens="2"><t p="100 114.4"><s font="3" size="10" face="96">NH2</s></t></n>
<n id="4" p="112.5 92.8"/><n id="5" p="125 100"/><n id="6" p="137.5 92.8" Element="35"><t p="137.5 92.8"><s font="3" size="10" face="96">Br</s></t></n>
<b id="11" B="1" E="2"/><b id="12" B="1" E="3" Display="WedgeBegin"/><b id="13" B="1" E="4"/><b id="14" B="4" E="5"/><b id="15" B="5" E="6"/>
</fragment></page></CDXML>`);
  doc.stereo = new LiveStereo(doc, () => new Promise(() => []));
  return doc;
}

describe('what a file keeps of a label that could not be worked out again', () => {
  const saved = (doc: Doc) => writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: true });
  const far = (doc: Doc) => { const br = [...doc.atoms.values()].find((a) => a.z === 35)!; doc.edit('F', () => doc.updateAtom(br.id, { z: 9 })); };
  it('stays while nothing in the structure has changed', () => {
    expect(saved(fromFile(true))).toMatch(/AS="S"[\s\S]*\(S\)/);
    expect(saved(fromFile(false))).toContain('AS="S"');
  });
  it('goes, with its descriptor, once an atom anywhere in the structure has', () => {
    for (const text of [true, false]) {
      const doc = fromFile(text);
      far(doc);
      const out = saved(doc);
      expect(out).not.toContain('(S)');
      expect(out).not.toContain('AS="S"');
      // (it is still asked to be shown, where it was)
      expect(out.includes('ShowAtomStereo="yes"')).toBe(text);
    }
  });
  it('is told before the drawing is moved to its first page', () => {
    const doc = fromFile(true), was = staleStereoLabels(doc);
    doc.edit('Move', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x + 500 }); });
    expect(writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: was })).toContain('(S)');
    expect(saved(doc)).not.toContain('(S)');
  });
});
