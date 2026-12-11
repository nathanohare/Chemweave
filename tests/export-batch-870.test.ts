// @vitest-environment jsdom
//
// PDF, EMF, SVG and picture export batch (4) (coordinators #870): a picture cropped to a flowchart
// shape or an action button keeps its shape (PowerPoint's preset names aren't the library's ids),
// and a stacked chart on a log axis draws its first series. The numbers are made-up data for the
// drawing, not chemistry.

import { describe, it, expect } from 'vitest';
import { shapeDef, knownShape } from '../src/render/picture-fx';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';

describe('pictures cropped to a PowerPoint preset shape', () => {
  it('knows flowchart shapes and action buttons by their preset names', () => {
    // (ECMA-376 part 1, 20.1.10.56 ST_ShapeType)
    for (const prst of ['flowChartTerminator', 'actionButtonForwardNext']) {
      expect(shapeDef(prst)?.prst).toBe(prst);
      expect(knownShape(prst)).toBe(true);
    }
    expect(shapeDef('notAShape')).toBeNull();
  });
});

describe('stacked charts on a log axis', () => {
  const paths = (items: Item[]) => items.filter((i): i is Extract<Item, { kind: 'path' }> => i.kind === 'path');
  for (const kind of ['column', 'bar'] as const) {
    it(`draws the first series of a stacked ${kind} chart`, () => {
      const wb = new Workbook();
      const rows = [['', 'A', 'B'], ['x', 5, 95]];
      wb.edit('fill', () => rows.forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 2 }, kind);
      c.stacked = true;
      c.legend = 'none';
      if (kind === 'bar') c.x = { ...(c.x ?? {}), log: true };
      else c.y = { ...(c.y ?? {}), log: true };
      const data = chartData(wb, wb.sheet, c);
      const v = new VectorContext();
      drawChart(v, c, data, 360, 240);
      expect(paths(v.items).some((p) => p.fill === data[0].color)).toBe(true);
      expect(paths(v.items).some((p) => p.fill === data[1].color)).toBe(true);
    });
  }
});

describe('charts and equations in exported pictures', () => {
  it('are drawn from their data at their size now, not their saved picture stretched', async () => {
    const { Doc } = await import('../src/model');
    const { recordPicture } = await import('../src/render/picture');
    const { newChartBox } = await import('../src/sheet/chart-box');
    const doc = new Doc();
    const stale = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    doc.edit('Insert', () => {
      doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 200, src: stale, px: { w: 10, h: 10 }, chart: newChartBox('column', 300, 200) } as never);
      doc.addShape({ kind: 'picture', x1: 0, y1: 220, x2: 72, y2: 256, src: stale, px: { w: 10, h: 10 }, math: { tex: 'E=mc^2', size: 12 } } as never);
    });
    const pic = recordPicture(doc)!;
    // no picture item for either: both are drawn as shapes and text
    expect(pic.items.some((i) => i.kind === 'image')).toBe(false);
    expect(pic.items.some((i) => i.kind === 'text')).toBe(true);
  });
});

describe('charts on a document page in PDF and print', () => {
  it('are drawn from their data, not their saved picture', async () => {
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const { DocLayouter } = await import('../src/document/doc-layout');
    const { recordPages } = await import('../src/document/doc-paint');
    const { documentMeasure } = await import('../src/text/font-measure');
    const { newChartBox } = await import('../src/sheet/chart-box');
    const rt = await import('../src/richtext');
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N = paraFromStyle(d.styles.Normal, {});
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const t = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }]), paras: [N, N, N], objects: { 1: { kind: 'picture' as const, src: png, w: 360, h: 216, chart: newChartBox('column', 360, 216) } } };
    const lay = new DocLayouter({ measure: documentMeasure((s: string, size: number) => s.length * size * 0.5), drawingSize: () => ({ w: 200, h: 100 }) }).layout(t as never);
    const items = recordPages(t as never, lay, () => null).flatMap((p) => p.items);
    expect(items.some((i) => i.kind === 'image')).toBe(false);
    expect(items.some((i) => i.kind === 'path')).toBe(true);
  });
});

describe('a picture cut to a shape, written to PowerPoint and Word', () => {
  it('writes only shape names this program knows', async () => {
    const { pictureGeomXml } = await import('../src/io/picture-xml');
    const RECT = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    expect(pictureGeomXml({ shape: 'flowChartTerminator' } as never, RECT)).toContain('prst="flowChartTerminator"');
    expect(pictureGeomXml({ shape: 'a"/><x:evil/><a x="' } as never, RECT)).toBe(RECT);
  });
});
