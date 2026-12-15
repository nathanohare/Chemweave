// Temporary probe for review of HEAD (f26a2bb1). Deleted after use.
import { it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { parseHrms } from '../src/si/si-import';
import { sameDr, sameEe, eeValue } from '../src/si/ms-check';

it('probe: workbook preview retract and Redo', () => {
  const wb = new Workbook();
  wb.edit('Set A1', () => wb.sheet.setCell(0, 0, { input: '1' } as never));
  wb.edit('Set B1', () => wb.sheet.setCell(0, 1, { input: '2' } as never));
  wb.undo();
  const before = wb.canRedo();
  const p = wb.preview('Goal Seek', () => wb.sheet.setCell(0, 2, { input: '3' } as never));
  const made = p.made;
  const retracted = p.retract();
  console.log('PROBE workbook', JSON.stringify({ canRedoBefore: before, made, retracted, canRedoAfter: wb.canRedo(), redoLabel: wb.redoLabel }));
});

it('probe: adduct and dash readings', () => {
  const cases = [
    'HRMS (ESI) m/z: [M+H]+ − found 245.1172',
    'HRMS (ESI) m/z: [M+H]+ – found 245.1172',
    'HRMS (ESI) m/z: [M+H]+ — found 245.1172',
    'HRMS (ESI) m/z: [M+H]+− found 245.1172',
    'HRMS (ESI) m/z: [M+H] − found 245.1172',
    'HRMS (ESI) m/z: [M+H]+ - found 245.1172',
    'HRMS (ESI) m/z: [M+H]+ found 245.1172 − something',
  ];
  const out = cases.map((c) => { const [v] = parseHrms(c); return { c: c.slice(22), adduct: v.adduct ?? null, found: v.found ?? null }; });
  console.log('PROBE adduct', JSON.stringify(out));
});

it('probe: calcd formula followed by a dash', () => {
  const cases = [
    'HRMS (ESI): calcd for C10H12NO2 − found 178.0861',
    'HRMS (ESI): calcd for C10H12NO2+ − found 178.0861',
    'HRMS (ESI): calcd for C10H12NO2 (M+H)+ found 178.0861',
  ];
  console.log('PROBE calcd', JSON.stringify(cases.map((c) => { const [v, calcd, formula] = parseHrms(c); return { c: c.slice(14), formula, calcd, adduct: v.adduct ?? null }; })));
});

it('probe: dr and ee comparisons', () => {
  console.log('PROBE dr', JSON.stringify({
    '90:10 vs 18:2': sameDr('90:10', '18:2'),
    '9:1 vs 90:10': sameDr('9:1', '90:10'),
    '91:9 vs 90:10': sameDr('91:9', '90:10'),
    '1.5:1 vs 3:2': sameDr('1.5:1', '3:2'),
    '>90:10 vs 90:10': sameDr('>90:10', '90:10'),
    '20:1 vs 19.9:1.0': sameDr('20:1', '19.9:1.0'),
    '99:1 vs 98.5:1.5 (diff fmt)': sameDr('99:1', '98.5:1.5'),
    '0:1 vs 0:10': sameDr('0:1', '0:10'),
  }));
  console.log('PROBE ee', JSON.stringify({
    'er >97:3 vs 94% ee': sameEe(eeValue('>97:3')!, eeValue('94% ee')!),
    '>94% ee vs 94% ee': sameEe(eeValue('>94% ee')!, eeValue('94% ee')!),
    'er <97:3 vs 94% ee': sameEe(eeValue('<97:3')!, eeValue('94% ee')!),
    'ee >94 vs 94': sameEe(eeValue('>94% ee')!, eeValue('94')!),
  }));
});
