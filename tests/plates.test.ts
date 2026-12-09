// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { bandPosition, mix, spotRows, spotSummary, spotText, newPlate, parseMarks, putPlate, plateFrameOf, plateFromBox, rfAtY, setMarkAt, tlcGeometry, tlcSpotAt } from '../src/design/plates';

describe('TLC plates and gels', () => {
  it('reads spots with their words', () => {
    expect(parseMarks('0.45, 0.2 faint streak; 0.1 big blue')).toEqual([
      { at: 0.45, strength: 0.85, size: 1, tail: 0 },
      { at: 0.2, strength: 0.4, size: 1, tail: 0.12 },
      { at: 0.1, strength: 0.85, size: 1.4, tail: 0, color: '#2b5bb5' },
    ]);
    expect(parseMarks('abc, , -1')).toEqual([]);
  });

  it('runs bands on a log scale, big ones at the top', () => {
    const top = bandPosition(10, 10, 0.5), bottom = bandPosition(0.5, 10, 0.5), mid = bandPosition(Math.sqrt(5), 10, 0.5);
    expect(top).toBeLessThan(0.1);
    expect(bottom).toBeGreaterThan(0.9);
    expect(mid).toBeCloseTo(0.5, 5);
  });

  it('mixes colours', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#ff0000', '#0000ff', 0)).toBe('#ff0000');
  });

  it('draws a plate in a frame that keeps its lanes, and draws it again in place', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('tlc', doc.style.bondLength);
    let id = 0;
    doc.edit('TLC', () => { id = putPlate(doc, POINTS, d, { x: 0, y: 0 }); });
    const frame = doc.shapes.get(id)!;
    expect(frame.plate?.lanes.length).toBe(3);
    // a plate, two lines, and the spots (1 + 2 + 2)
    const ovals = frame.frame!.shapes.filter((s) => doc.shapes.get(s)?.kind === 'oval');
    expect(ovals.length).toBe(5);
    const someCaption = frame.frame!.captions[0];
    expect(plateFrameOf(doc, 'caption', someCaption)).toBe(id);
    const before = doc.shapes.size;
    doc.edit('Edit', () => { putPlate(doc, POINTS, { ...frame.plate!, lanes: [{ label: 'A', marks: '0.5' }] }, { x: 0, y: 0 }, id); });
    expect(doc.shapes.get(id)!.plate!.lanes.length).toBe(1);
    expect(doc.shapes.size).toBeLessThan(before);
  });

  it('keeps the default TLC spot values above their spots and inside their lanes', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('tlc', doc.style.bondLength);
    let id = 0;
    doc.edit('TLC', () => { id = putPlate(doc, POINTS, d, { x: 0, y: 0 }); });
    const frame = doc.shapes.get(id)!.frame!;
    const spots = frame.shapes.map((s) => doc.shapes.get(s)!).filter((s) => s.kind === 'oval');
    const values = frame.captions.map((c) => doc.captions.get(c)!).filter((c) => c.runs.map((r) => r.text).join('').match(/^0\.\d\d$/));
    expect(values).toHaveLength(spots.length);
    values.forEach((value, i) => {
      const box = POINTS.captionBox(value), spot = spots[i];
      expect((box.x1 + box.x2) / 2).toBeCloseTo((spot.x1 + spot.x2) / 2);
      expect(box.y2).toBeLessThan(spot.y1);
    });
  });

  it('moves a spot value off a close spot and off the solvent front', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    // two close spots in one lane, and one spot right under the solvent front
    const d = { ...newPlate('tlc', doc.style.bondLength), lanes: [{ label: 'A', marks: '0.50, 0.55' }, { label: 'B', marks: '0.98' }] };
    let id = 0;
    doc.edit('TLC', () => { id = putPlate(doc, POINTS, d, { x: 0, y: 0 }); });
    const frame = doc.shapes.get(id)!.frame!;
    const spots = frame.shapes.map((s) => doc.shapes.get(s)!).filter((s) => s.kind === 'oval');
    const values = frame.captions.map((c) => doc.captions.get(c)!).filter((c) => c.runs.map((r) => r.text).join('').match(/^0\.\d\d$/));
    expect(values).toHaveLength(3);
    const boxes = values.map((v) => POINTS.captionBox(v));
    const overlaps = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) =>
      a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
    for (const box of boxes) for (const spot of spots) expect(overlaps(box, spot)).toBe(false);
    expect(overlaps(boxes[0], boxes[1])).toBe(false);
    const { front } = tlcGeometry(d, { x: 0, y: 0 }, doc.style.bondLength);
    for (const box of boxes) expect(box.y1 < front && box.y2 > front).toBe(false);
    for (const box of boxes) expect(box.y1).toBeGreaterThanOrEqual(0);
  });

  it('keeps spot values on a narrow many-lane plate off the plate edge, the next lane and the solvent front', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const L = doc.style.bondLength, M = plainMeasure(doc);
    // six narrow lanes, the same spots in each; the last lane's top spot sits just under the front with a spot under it
    const lanes = Array.from({ length: 6 }, (_, k) => ({ label: String(k + 1), marks: '0.50, 0.30' }));
    lanes[5] = { label: '6', marks: '0.98, 0.90' };
    const d = { ...newPlate('tlc', L), w: Math.round(4 * L), lanes };
    let id = 0;
    doc.edit('TLC', () => { id = putPlate(doc, M, d, { x: 0, y: 0 }); });
    const frame = doc.shapes.get(id)!.frame!;
    const spots = frame.shapes.map((s) => doc.shapes.get(s)!).filter((s) => s.kind === 'oval');
    const values = frame.captions.map((c) => doc.captions.get(c)!).filter((c) => c.runs.map((r) => r.text).join('').match(/^0\.\d\d$/));
    expect(values).toHaveLength(12);
    const boxes = values.map((v) => M.captionBox(v));
    const overlaps = (a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }) =>
      a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
    const { front } = tlcGeometry(d, { x: 0, y: 0 }, L);
    boxes.forEach((box, i) => {
      expect(box.x1).toBeGreaterThanOrEqual(0);
      expect(box.x2).toBeLessThanOrEqual(d.w);
      expect(box.y1 < front && box.y2 > front).toBe(false);
      for (const spot of spots) expect(overlaps(box, spot)).toBe(false);
      boxes.forEach((other, j) => { if (j !== i) expect(overlaps(box, other)).toBe(false); });
    });
  });

  it('places spot values for a lane with many spots without testing every pair', () => {
    // (Rf values from 0 to 1 in even steps: crowded spots whose values cannot all be clear; the time to place
    // four times as many should grow about four times, not sixteen times as testing every pair would)
    const time = (count: number) => {
      const doc = new Doc();
      doc.style = { ...ACS_1996 };
      const marks = Array.from({ length: count }, (_, i) => (i / count).toFixed(5)).join(', ');
      const d = { ...newPlate('tlc', doc.style.bondLength), lanes: [{ label: 'A', marks }] }, M = plainMeasure(doc);
      const t0 = performance.now();
      doc.edit('TLC', () => { putPlate(doc, M, d, { x: 0, y: 0 }); });
      return performance.now() - t0;
    };
    time(500);
    const few = time(2000), many = time(8000);
    expect(many).toBeLessThan(few * 10);
  });

  it('draws a gel with its marker sizes', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const d = newPlate('gel', doc.style.bondLength);
    let id = 0;
    doc.edit('Gel', () => { id = putPlate(doc, POINTS, d, { x: 0, y: 0 }); });
    const texts = doc.shapes.get(id)!.frame!.captions.map((c) => doc.captions.get(c)!.runs.map((r) => r.text).join(''));
    expect(texts).toContain('10');
    expect(texts).toContain('0.5');
    expect(texts).toContain('kb');
  });

  it('moves one spot to a new Rf and keeps its words', () => {
    expect(setMarkAt('0.55 streak, 0.30 faint', 0, 0.7)).toBe('0.70 streak, 0.30 faint');
    expect(setMarkAt('0.55 streak, 0.30 faint', 1, 0.12)).toBe('0.55 streak, 0.12 faint');
    // (what parseMarks skips isn't counted)
    expect(setMarkAt('abc, 0.4; 0.2 blue', 1, 0.25)).toBe('abc, 0.4; 0.25 blue');
    expect(setMarkAt('0.5', 3, 0.1)).toBe('0.5');
  });

  it('reads the Rf from a height on the plate, between the start line and the solvent front', () => {
    const d = newPlate('tlc', 30);
    const at = { x: 0, y: 0 };
    const g = tlcGeometry(d, at, 30);
    expect(rfAtY(d, at, 30, g.origin)).toBe(0);
    expect(rfAtY(d, at, 30, g.front)).toBe(1);
    expect(rfAtY(d, at, 30, (g.origin + g.front) / 2)).toBe(0.5);
    expect(rfAtY(d, at, 30, g.origin + 50)).toBe(0);
    expect(rfAtY(d, at, 30, g.front - 50)).toBe(1);
  });

  it('finds the spot under the pointer', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const L = doc.style.bondLength;
    const d = newPlate('tlc', L);
    let id = 0;
    doc.edit('TLC', () => { id = putPlate(doc, POINTS, d, { x: 10, y: 20 }); });
    const s = doc.shapes.get(id)!;
    const at = plateFromBox({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }, s.plate!, L).at;
    expect(at.x).toBeCloseTo(10, 5);
    expect(at.y).toBeCloseTo(20, 5);
    const g = tlcGeometry(d, at, L);
    // lane 2 ("co"): 0.55 and 0.30
    const cx = at.x + 1.5 * g.laneW;
    expect(tlcSpotAt(d, at, L, { x: cx, y: g.yOf(0.3) })).toEqual({ lane: 1, index: 1 });
    expect(tlcSpotAt(d, at, L, { x: cx, y: g.yOf(0.55) })).toEqual({ lane: 1, index: 0 });
    expect(tlcSpotAt(d, at, L, { x: cx, y: g.yOf(0.9) })).toBeNull();
    expect(tlcSpotAt(d, at, L, { x: at.x - 5, y: g.yOf(0.3) })).toBeNull();
  });

  it('keeps a locked plate locked through a saved file', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    doc.edit('TLC', () => { putPlate(doc, POINTS, { ...newPlate('tlc', doc.style.bondLength), locked: true }, { x: 0, y: 0 }); });
    const back = readCdxml(writeCdxml(doc)).doc;
    const plate = [...back.shapes.values()].find((s) => s.plate)?.plate;
    expect(plate?.locked).toBe(true);
    expect(plate?.lanes.map((l) => l.marks)).toEqual(['0.55', '0.55, 0.30', '0.55 faint, 0.30']);
  });

  it('shows a lane\'s spots as rows (Rf and Description) and writes them back', () => {
    const rows = spotRows('0.55 faint streak, 0.30; 0.1 big blue, 0.2 dark tiny grey');
    expect(rows).toEqual([
      { rf: '0.55', strength: 'faint', size: '', streak: true, color: '' },
      { rf: '0.30', strength: '', size: '', streak: false, color: '' },
      { rf: '0.1', strength: '', size: 'large', streak: false, color: 'blue' },
      { rf: '0.2', strength: 'strong', size: 'small', streak: false, color: 'gray' },
    ]);
    const text = spotText(rows);
    expect(text).toBe('0.55 faint streak, 0.30, 0.1 large blue, 0.2 strong small gray');
    // the plate draws the same spots from the rewritten text
    expect(parseMarks(text)).toEqual(parseMarks('0.55 faint streak, 0.30; 0.1 big blue, 0.2 dark tiny grey'));
    expect(spotText([...rows, { rf: ' ', strength: 'faint', size: '', streak: false, color: '' }])).toBe(text);
    expect(spotSummary(rows[0])).toBe('Faint, streak');
    expect(spotSummary(rows[1])).toBe('Normal');
    expect(spotSummary(rows[2])).toBe('Large, blue');
  });
});
