// The reaction steps of a drawing, worked out once per change of the drawing (Doc.version), so
// (and per change of Settings > Schemes' role reach, which changes the roles too) the greyed-or-not state of Stoichiometry Table and Check Balance (S15, S85; retrospective audit
// G5-28) costs nothing when nothing has changed, however big the drawing is.

import type { Doc } from '../model';
import type { Measure } from '../editor/arrange';
import { reactionSteps, ROLE_LIMITS, schemeItems, type Item } from './reaction';

/** The role-reach settings (Settings > Schemes) the roles depend on, besides the drawing itself. */
const limitsKey = () => `${ROLE_LIMITS.reach} ${ROLE_LIMITS.lane}`;

export interface DocSteps {
  /** The Doc.version these were worked out for. */
  version: number;
  /** The role-reach settings they were worked out with: changing them changes the roles. */
  limits: string;
  m: Measure;
  items: Item[];
  steps: ReturnType<typeof reactionSteps>;
}

export class StepCache {
  private byDoc = new WeakMap<Doc, DocSteps>();
  /** How many times the steps were worked out (for the tests). */
  computed = 0;

  /** True when the steps of `doc` as it is now are already known. */
  fresh(doc: Doc): boolean {
    const had = this.byDoc.get(doc);
    return !!had && had.version === doc.version && had.limits === limitsKey();
  }

  /** The steps of `doc` as it is now: kept from last time unless the drawing changed since. */
  get(doc: Doc, measure: () => Measure): DocSteps {
    const had = this.byDoc.get(doc);
    const limits = limitsKey();
    if (had && had.version === doc.version && had.limits === limits) return had;
    const m = measure();
    const items = schemeItems(doc, m);
    const got: DocSteps = { version: doc.version, limits, m, items, steps: reactionSteps(doc, items) };
    this.computed++;
    this.byDoc.set(doc, got);
    return got;
  }
}
