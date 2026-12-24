/**
 * A notice an edit gives (its repeat brackets may no longer go round the right atoms) and the message its command ends with
 * share one line at the foot of the window: said in the same moment, they are said together instead of the second taking the
 * place of the first.
 */
export function heldNotice(later: (f: () => void) => void = (f) => { setTimeout(f, 0); }): { hold(text: string): void; join(msg: string): string } {
  let held = '';
  return {
    /** Keep this notice with whatever else is said before the command is over. */
    hold(text) {
      held = text;
      later(() => { held = ''; });
    },
    join: (msg) => (held && !msg.includes(held) ? `${msg} ${held}` : msg),
  };
}
