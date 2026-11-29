/** The PowerPoint samplers, and the checks on them that fail today (see tests/office-sampler/harness.ts). */
import { type Sampler, type Finding } from './kit';
import { pptxText } from './pptx-text';
import { pptxMasters } from './pptx-masters';
import { pptxShapes } from './pptx-shapes';
import { pptxFormat } from './pptx-format';
import { pptxObjects } from './pptx-objects';
import { pptxShow } from './pptx-show';

export const PPTX_SAMPLERS: Sampler[] = [pptxMasters, pptxText, pptxShapes, pptxFormat, pptxObjects, pptxShow];

// (no check fails today: the second save's tags, the last that did (F-P-001, F-P-005, F-P-010 and
// F-P-015: the sid numbers and group numbers a read handed out afresh), save the same since a slide
// saved here reads back with the ids and group numbers it was saved with)
export const PPTX_FINDINGS: Record<string, Finding> = {};
