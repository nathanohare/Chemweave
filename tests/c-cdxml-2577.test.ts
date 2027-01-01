// @vitest-environment jsdom
//
// ChemDraw files read and written (coordinators issue 2577). Conventions: the CDX and CDXML
// documentation (Revvity/CambridgeSoft SDK: bracketedgroup, bracketattachment, objecttag). All files are made here.

import { describe, it, expect } from 'vitest';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

const file = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 540 720">${body}</page></CDXML>`;
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const els = (xml: string, name: string) => Array.from(parse(xml).getElementsByTagName(name));

describe('polymer groups of a ChemDraw file', () => {
  const chain = '<fragment id="2" BoundingBox="100 100 130 110"><n id="3" p="100 100"/><n id="4" p="112 107"/><n id="5" p="124 100"/><b id="6" B="3" E="4"/><b id="7" B="4" E="5"/></fragment>';
  const group = (inside: string) => `<bracketedgroup id="8" BracketedObjectIDs="4" BracketUsage="SRU" SRULabel="n">${inside}</bracketedgroup>`;
  it('are kept where their brackets are missing from the file', () => {
    for (const inside of ['', '<bracketattachment id="9" GraphicID="77"><crossingbond id="10" BondID="6" InnerAtomID="4"/></bracketattachment>']) {
      const { doc } = readCdxml(file(chain + group(inside)));
      doc.edit('x', () => doc.updateAtom([...doc.atoms.values()][0].id, { z: 8 }));
      const out = els(writeCdxml(doc), 'bracketedgroup');
      expect(out.map((g) => [g.getAttribute('BracketUsage'), g.getAttribute('SRULabel')])).toEqual([['SRU', 'n']]);
      // (and in a new file, naming the atom it names here)
      const fresh = writeCdxml(readCdxml(writeCdxml(doc)).doc);
      expect(els(fresh, 'bracketedgroup')).toHaveLength(1);
    }
  });
  const bracket = (id: number, x: number, dir: string, text = '') => `<graphic id="${id}" BoundingBox="${dir === 'l' ? `${x} 118 ${x} 90` : `${x} 90 ${x} 118`}" GraphicType="Bracket" BracketType="Square" BracketUsage="SRU"${text ? `><objecttag Name="bracketusage" TagType="Unknown"><t p="${x + 2} 118"><s font="3" size="8">${text}</s></t></objecttag></graphic>` : '/>'}`;
  it('are written once where the file has their brackets but does not say so', () => {
    const { doc } = readCdxml(file(chain + bracket(20, 106, 'l') + bracket(21, 118, 'r', 'n') + group('')));
    doc.edit('x', () => doc.updateAtom([...doc.atoms.values()][0].id, { z: 8 }));
    expect(els(writeCdxml(doc), 'bracketedgroup')).toHaveLength(1);
  });
  it('go with their brackets, deleted here', () => {
    const { doc } = readCdxml(file(chain + bracket(20, 106, 'l') + bracket(21, 118, 'r')
      + group('<bracketattachment id="9" GraphicID="20"><crossingbond id="10" BondID="6" InnerAtomID="4"/></bracketattachment><bracketattachment id="11" GraphicID="21"><crossingbond id="12" BondID="7" InnerAtomID="4"/></bracketattachment>')));
    expect(els(writeCdxml(doc), 'bracketedgroup')).toHaveLength(1);
    doc.edit('x', () => { for (const s of [...doc.shapes.values()]) doc.removeShape(s.id); });
    expect(els(writeCdxml(doc), 'bracketedgroup')).toHaveLength(0);
  });
});

describe('atoms of a ChemDraw file', () => {
  it('with no id keep a bond drawn to them here', () => {
    const { doc } = readCdxml(file('<fragment id="2" BoundingBox="100 100 130 110"><n p="100 100"/></fragment>'));
    const a = [...doc.atoms.values()][0];
    doc.edit('x', () => { doc.addBond(a.id, doc.addAtom(a.x + 14.4, a.y, 8).id, 1); });
    expect(readCdxml(writeCdxml(doc)).doc.bonds.size).toBe(1);
  });
});


describe('tables', () => {
  it('keep a highlight on a cell with a ℃ sign, and cells set to their own alignment', () => {
    const d = new Doc();
    const cell = (text: string, more = {}) => ({ runs: [{ text, ...more }] });
    d.bulk(() => d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 220, y2: 150, table: { cols: [60, 60], head: 0, lines: 'acs',
      rows: [[cell('at 25 ℃ or so', { highlight: '#ffff00' }), cell('b')], [{ ...cell('c'), align: 'right' }, cell('d')]] } } as never));
    const back = [...readCdxml(writeCdxml(d)).doc.shapes.values()].find((s) => s.table)!.table!;
    expect(back.rows[0][0].runs.map((r) => [r.text, (r as { highlight?: string }).highlight])).toEqual([['at 25 °C or so', '#ffff00']]);
    expect(back.rows.map((row) => row.map((c) => c.align))).toEqual([[undefined, undefined], ['right', undefined]]);
  });
});

