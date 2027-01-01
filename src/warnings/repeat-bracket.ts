// Whether the warning of a repeat bracket with no partner is ignored. In a file of its own, so that the formula and
// R-group code can ask without loading facts.ts and all it reads a drawing with.

import type { Shape } from '../model';
import { hashOf } from '../text/hash';
import { isIgnored } from './control';

/** The code of what that warning was made from, as facts.ts has it: the bracket's label. */
export const bracketCode = (s: Pick<Shape, 'repeat'> | undefined, facts = ''): string => hashOf(`${facts}\n${(s?.repeat ?? '').trim()}`);

/** Whether it is ignored for the label the bracket has now (one changed since is another warning, and the list shows it again). */
export const ignoresBracket = (s: Shape): boolean => isIgnored(s, 'structure.repeat-bracket', () => bracketCode(s));
