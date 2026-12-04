// @vitest-environment jsdom
//
// Whole-drawing clipboard validation (`soundContents` in `src/io/clip-check.ts`) for EnergyData
// extensions (`barrierX`, `overallX`, `yLabel`, `xLabel`).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { soundContents } from '../src/io/clip-check';

describe('soundContents energySpec clipboard validation', () => {
  it('preserves barrierX, overallX, yLabel, and xLabel on pasted energy diagram frames and rejects invalid types', () => {
    // Thermal conrotatory ring-opening of cyclobutene → 1,3-butadiene:
    // Ea = 32.5 kcal/mol, ΔH° = −11.0 kcal/mol (Anslyn and Dougherty, Modern Physical Organic
    // Chemistry, University Science Books, 2006, Ch. 15; Carr and Walters, J. Phys. Chem. 1965, 69, 1073).
    const data: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 240,
      h: 160,
      axis: true,
      yLabel: true,
      xLabel: false,
      barrier: true,
      barrierX: 0.42,
      overall: true,
      overallX: 0.95,
      paths: [{
        name: 'Conrotatory',
        color: '#000000',
        points: [
          { label: 'cyclobutene', g: 0.0 },
          { label: 'TS‡', g: 32.5 },
          { label: '1,3-butadiene', g: -11.0 },
        ],
      }],
    };
    const doc = new Doc();
    const frameId = doc.edit('Energy', () => putEnergy(doc, plainMeasure(doc), data, { x: 80, y: 80 }));
    const raw = JSON.parse(JSON.stringify(doc.contents()));
    const checked = soundContents(raw);
    expect(checked).not.toBeNull();
    const frame = checked!.shapes.find((s) => s.id === frameId)!;
    expect(frame.energy).toMatchObject({
      barrierX: 0.42,
      overallX: 0.95,
      yLabel: true,
      xLabel: false,
    });

    // Reject non-number barrierX or non-boolean yLabel
    const badBarrierX = JSON.parse(JSON.stringify(raw));
    badBarrierX.shapes.find((s: { id: number }) => s.id === frameId).energy.barrierX = 'middle';
    expect(soundContents(badBarrierX)).toBeNull();

    const badYLabel = JSON.parse(JSON.stringify(raw));
    badYLabel.shapes.find((s: { id: number }) => s.id === frameId).energy.yLabel = 'no';
    expect(soundContents(badYLabel)).toBeNull();
  });
});
