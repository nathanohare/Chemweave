import { PAPER } from '../model';
import type { Field } from './ask';

/** Page Setup displays paper dimensions in inches, including its half-inch margins. */
export function pageSizeFields(width: number, height: number): Field[] {
  const inches = (points: number) => String(Math.round((points + 72) / 72 * 100) / 100);
  const dimension = (name: 'w' | 'h', label: string, value: number): Field => ({
    name, label, value: inches(value), type: 'number', unit: 'in',
    disabledWhen: (v) => v.paper !== 'custom',
    follow: (v, changed) => {
      if (changed !== 'paper' && changed !== 'way') return undefined;
      if (v.paper === 'none') return '';
      const paper = PAPER.find((p) => p.name === v.paper);
      if (!paper) return undefined;
      const landscape = v.way === 'landscape';
      const w = landscape ? Math.max(paper.w, paper.h) : Math.min(paper.w, paper.h);
      const h = landscape ? Math.min(paper.w, paper.h) : Math.max(paper.w, paper.h);
      return inches(name === 'w' ? w : h);
    },
  });
  return [dimension('w', 'Width', width), dimension('h', 'Height', height)];
}
