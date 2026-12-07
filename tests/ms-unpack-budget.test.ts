// An mzML or mzXML file's packed data arrays unpack out of one budget for the whole file, so a file
// of many arrays can't each unpack to the most one array may (coordinators #589).
import { describe, it, expect } from 'vitest';
import * as fflate from 'fflate';
import { inflate, MAX_UNPACKED_BYTES, ReportReadError, type UnpackBudget } from '../src/si/ms-reports';

describe('HRMS reports: one unpacking budget per file', () => {
  it('takes each array from the budget and stops when the file has used it up', () => {
    const packed = fflate.zlibSync(new Uint8Array(600_000));
    const budget: UnpackBudget = { left: 1_000_000 };
    expect(inflate(packed, 1024 * 1024, budget)).toHaveLength(600_000);
    expect(budget.left).toBe(400_000);
    expect(() => inflate(packed, 1024 * 1024, budget)).toThrow(/too large to read here together/);
    expect(() => inflate(packed, 1024 * 1024, { left: 0 })).toThrow(ReportReadError);
  });

  it('still says one array is too large when that is the limit reached', () => {
    const packed = fflate.zlibSync(new Uint8Array(2 * 1024 * 1024));
    expect(() => inflate(packed, 1024 * 1024, { left: MAX_UNPACKED_BYTES })).toThrow(/A data array in this file is too large/);
  });
});
