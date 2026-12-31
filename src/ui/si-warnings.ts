// An SI project's warnings as the shared lists have them (warnings-view.ts, review-warnings.ts): each
// compound's (si/checks.ts) and the project's own (si/project-warnings.ts), with the same choices as a
// drawing's. What is ignored and which types are off are kept in the project (si/warning-types.ts).

import { isDismissed, type SiWarning } from '../si/checks';
import type { ProjectWarning } from '../si/project-warnings';
import type { SiCompound, SiProject } from '../si/project';
import { projectIgnores, siShown, siTypesOff, siWarningType } from '../si/warning-types';
import { withoutArea, withTypeOff } from '../warnings/control';
import type { WarningItem, WarningsHost } from './warnings-view';

/** One of a compound's warnings, or (no compound) the project's own. */
export type AnyWarning = { c: SiCompound; w: SiWarning } | { c: null; w: ProjectWarning };

/** Whether one is ignored, and what it was about is the same. */
export const siIgnored = (p: SiProject, x: AnyWarning): boolean => (x.c ? isDismissed(x.c, x.w) : projectIgnores(p.settings, x.w));

/** What the choices do outside the project. */
export type WarningsApp = Pick<WarningsHost, 'setOffEverywhere' | 'settings' | 'review'>;

export interface SiWarnedProject {
  project(): SiProject | null;
  /** Every warning, as last worked out: ignored, off or not, the project's own first. */
  all(): AnyWarning[];
  /** Where one is ("2a 1-Phenylethan-1-ol"), its words, and what opens its place. */
  where(x: AnyWarning): string;
  text(x: AnyWarning): string;
  goTo(x: AnyWarning): void;
  /** Make a change of the project as one step for Undo, and show it. */
  change(label: string, f: (p: SiProject) => Promise<void>): void;
  /** Ask why a warning is ignored; undefined when that was called off. */
  reason(text: string): Promise<string | undefined>;
}

interface Item extends WarningItem { x: AnyWarning }

export function siWarnings(si: SiWarnedProject, app: WarningsApp): WarningsHost {
  const off = () => { const p = si.project(); return p ? siTypesOff(p.settings) : undefined; };
  const item = (x: AnyWarning): Item => ({ key: `${x.c?.id ?? ''}|${x.w.key}`, type: siWarningType(x.w) ?? '', text: si.text(x), where: si.where(x), x, goTo: () => si.goTo(x) });
  const those = (keep: (p: SiProject, x: AnyWarning) => boolean): Item[] => { const p = si.project(); return p ? si.all().filter((x) => keep(p, x)).map(item) : []; };
  const ignored = () => those(siIgnored);
  const ignore = (list: readonly WarningItem[], reason = '') => {
    if (list.length) si.change(list.length > 1 ? 'Ignore Warnings' : 'Ignore Warning', (p) => p.dismissWarnings((list as Item[]).map(({ x }) => ({ c: x.c, warning: x.w })), reason));
  };
  const keysOf = (list: readonly WarningItem[]) => (list as Item[]).map(({ x }) => ({ c: x.c, key: x.w.key }));
  return {
    area: 'si',
    ...app,
    readOnly: () => !!si.project()?.readOnly,
    items: (place) => { const o = off(); return those((p, x) => siShown(x.w, place, o) && !siIgnored(p, x)); },
    ignored,
    fileOff: off,
    ignore: (list) => ignore(list),
    ignoreBecause: async (x) => { const why = await si.reason(x.text); if (why !== undefined) ignore([x], why); },
    restore: (list) => si.change(list.length > 1 ? 'Restore Warnings' : 'Restore Warning', (p) => p.restoreWarnings(keysOf(list))),
    setOffHere: (type, isOff) => si.change(isOff ? 'Turn Off Warning' : 'Turn On Warning', (p) => p.setWarningsOff(withTypeOff(siTypesOff(p.settings), type, isOff))),
    restoreAll: () => { const list = keysOf(ignored()); si.change('Restore All Warnings', (p) => p.restoreWarnings(list, withoutArea(off(), 'si'))); },
  };
}
