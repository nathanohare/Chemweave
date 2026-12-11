// @vitest-environment jsdom
//
// Numbers far too big to be numbers in a damaged or hostile file (hundreds of digits, read as
// Infinity) in a Word freeform's arc (ECMA-376 Part 1, 20.1.9.3 arcTo) and in a ChemDraw arc
// arrow's angle: read without never finishing. Kept apart from the tests of the same fixes because,
// before them, these never finish rather than fail.

import { describe, it, expect } from 'vitest';
import { wordShapePaths } from '../src/io/word-shape-path';
import { pathPoints } from '../src/arrow-path';
import { ellipseArcPoints } from '../src/objects';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const EMU = 12700;
const HUGE = '1' + '0'.repeat(310);

describe('numbers too big to be numbers in an arc', () => {
  it('leaves a Word freeform whose sweep has hundreds of digits unread', () => {
    const xml = `<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${A}"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${40 * EMU}" cy="${40 * EMU}"/></a:xfrm>`
      + `<a:custGeom><a:pathLst><a:path w="${40 * EMU}" h="${40 * EMU}"><a:moveTo><a:pt x="${40 * EMU}" y="${20 * EMU}"/></a:moveTo><a:arcTo wR="${20 * EMU}" hR="${20 * EMU}" stAng="0" swAng="${HUGE}"/></a:path></a:pathLst></a:custGeom></wps:spPr>`;
    const sp = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect(wordShapePaths(sp, 40, 40, { w: 40 * EMU, h: 40 * EMU })).toBeNull();
  });

  it('draws a ChemDraw arc arrow of an endless sweep straight, and one of an ellipse in no more than a turn', () => {
    expect(pathPoints({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: Number(HUGE) } as never)).toHaveLength(4);
    expect(pathPoints({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: 1e300 } as never).length).toBeLessThanOrEqual(13);
    expect(ellipseArcPoints({ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }, { x: 20, y: 0 }, { x: 0, y: 10 }, Number(HUGE))).toBeNull();
    expect(ellipseArcPoints({ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }, { x: 20, y: 0 }, { x: 0, y: 10 }, 1e300)!.length).toBeLessThanOrEqual(13);
  });
});
