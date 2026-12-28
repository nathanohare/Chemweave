// @vitest-environment jsdom
//
// A chart file with thousands of chart groups and value axes took seconds to open: each group's axis
// was looked for by going through all of them.
import { describe, expect, it } from 'vitest';
import { readChartXml } from '../src/io/xlsx-chart';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

describe('a chart with thousands of groups and axes', () => {
  it('opens quickly', () => {
    const n = 6000;
    const groups = Array.from({ length: n }, (_, i) => `<c:lineChart><c:ser><c:val><c:numRef><c:f>Sheet1!$A$1</c:f><c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>1</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser><c:axId val="${i}"/></c:lineChart>`).join('');
    const axes = Array.from({ length: n }, (_, i) => `<c:valAx><c:axId val="${i}"/><c:axPos val="l"/></c:valAx>`).join('');
    const doc = new DOMParser().parseFromString(`<c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea>${groups}${axes}</c:plotArea></c:chart></c:chartSpace>`, 'application/xml');
    const t = performance.now();
    const got = readChartXml(doc, {} as never, 400, 300, 1);
    expect(got).not.toBeNull();
    expect(performance.now() - t).toBeLessThan(6000);
  }, 120_000);
});
