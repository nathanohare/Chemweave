// @vitest-environment jsdom
// Part 2 of the Document undo sweep (tests/undo-document-sweep.ts).
import { beforeAll } from 'vitest';
import { addMissingDom, sweepPart } from './undo-document-sweep';

beforeAll(addMissingDom);
sweepPart(2);
