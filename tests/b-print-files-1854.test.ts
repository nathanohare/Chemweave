// @vitest-environment jsdom
//
// Small fixes: pictures given in a style inside a printed SVG picture, the names of clips, a Word document
// named .doc in an SI project, and the series names of a chart with a lot of data.
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { graySvgUrl } from '../src/ui/print-pictures';
import { clipName } from '../src/render/svg';
import { readFile } from '../src/si/ms-read';
import { readSiFile } from '../src/si/si-import-read';
import { boxSeriesNames } from '../src/sheet/chart-box';
import type { ChartBox } from '../src/sheet/chart-box';

const enc = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const gray = async (inside: string) => decodeURIComponent((await graySvgUrl(enc(`<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`), async (s) => `${s}GRAY`)).split(',').slice(1).join(','));

describe('Grayscale: pictures inside an SVG picture', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  it('given in a style are made gray, in any quotes', async () => {
    expect(await gray(`<g style="background-image:url(${png})"/>`)).toContain(`url(${png}GRAY)`);
    expect(await gray(`<g style="background-image:url('${png}')"/>`)).toContain(`url('${png}GRAY')`);
    expect(await gray(`<g style="background-image:url(&quot;${png}&quot;)"/>`)).toContain(`url(&quot;${png}GRAY&quot;)`);
    expect(await gray(`<style>.a{background:url( "${png}" )}</style>`)).toContain(`url("${png}GRAY")`);
    expect(await gray(`<g style="background-image:url(&#x22;${png}&#x22;)"/>`)).toContain(`url(&quot;${png}GRAY&quot;)`);
  });
  it('in quotes that never end are left, at once', async () => {
    const t0 = performance.now();
    expect(await gray(`<style>${"url('data:image/".repeat(20000)}</style>`)).not.toContain('GRAY');
    // (took minutes when each was read to the end of the picture)
    expect(performance.now() - t0).toBeLessThan(5000);
  });
  it('with a space before the address are made gray', async () => {
    expect(await gray(`<image href=" ${png}"/>`)).toContain(`href="${png}GRAY"`);
  });
  it('that are SVGs themselves stay one address in their quotes', async () => {
    const got = await gray(`<g style="background-image:url('${enc('<svg xmlns="http://www.w3.org/2000/svg"><g transform="scale(2)"/></svg>').replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}')"/>`);
    expect(got).toMatch(/url\('data:image\/svg\+xml,[^'()]*'\)/);
  });
  it('links to a gradient stay', async () => {
    expect(await gray('<rect fill="url(#g1)"/>')).toContain('url(#g1)');
  });
});

describe('the names of clips', () => {
  it('differ for outlines whose 32-bit hashes are the same, and stay the same for one outline', () => {
    // (two texts with one FNV-1a hash of 32 bits: https://softwareengineering.stackexchange.com/a/145633)
    expect(clipName('crop', 'costarring')).not.toBe(clipName('crop', 'liquid'));
    expect(clipName('crop', 'liquid')).toBe(clipName('crop', 'liquid'));
    expect(clipName('crop', 'liquid')).toMatch(/^crop[\da-z]+-[\da-z]+$/);
  });
});

describe('a Word document named .doc in an SI project', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const docx = zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Benzoic acid (1) was dissolved.</w:t></w:r></w:p></w:body></w:document>`),
  });
  it('is read by the manuscript check and Import SI', async () => {
    const got = await readFile('paper.doc', docx);
    expect(got.error).toBeFalsy();
    const si = await readSiFile('si.doc', docx);
    expect(si.error).toBeFalsy();
    expect(JSON.stringify(si)).toContain('Benzoic acid');
  });
  it('one that really is old, or could not be opened, says so', async () => {
    const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect((await readFile('paper.doc', old)).error).toMatch(/old-style Word file/);
    expect((await readFile('paper.doc', null)).transient).toBe(true);
    expect((await readSiFile('si.doc', old)).error).toMatch(/Older Word files/);
  });
});

describe('the names of a chart\'s series, listed as text', () => {
  const box = (cells: string[][], names: string[]): ChartBox => ({ cells, chart: { id: 1, kind: 'line', series: names.map((name) => ({ name, y: '=Sheet1!$B$2:$B$3' })) } }) as never;
  it('read only the cells named', () => {
    // (each cell of data tells when it is read)
    let read = 0;
    const row = (): string[] => new Proxy(['1', '2'], { get: (t, k, r) => { if (k === '0' || k === '1') read++; return Reflect.get(t, k, r) as unknown; } });
    const cells = [['Time', 'Yield'], ...Array.from({ length: 500 }, row)];
    expect(boxSeriesNames(box(cells, ['=Sheet1!$B$1', '=Sheet1!$A$1:$B$1', 'Typed ']))).toEqual(['Yield', 'Time Yield', 'Typed ']);
    expect(read).toBe(0);
  });
  it('have no space at the end for a formula left out', () => {
    expect(boxSeriesNames(box([['Yield', '=1+1'], ['=2+2', 'x']], ['=Sheet1!$A$1:$B$1', '=Sheet1!$A$2']))).toEqual(['Yield', 'Series 2']);
  });
});
