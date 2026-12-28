// One person makes a file of JSON and deletes it again while another puts text in its place: nothing anyone had is lost,
// so the two copies go together (they were refused: "would lose something").
import { describe, expect, it } from 'vitest';
import { apart, enc } from './si-merge-helpers';

const P = 'data/x.json';

describe('a .json file its writer deleted while another wrote text under its name', () => {
  it('merges, both ways round', () => {
    const t = apart(
      (p) => { p.files.set(P, enc('not json at all')); },
      (p) => { p.files.set(P, enc('{\n  "k": "one"\n}\n')); p.save(); p.files.delete(P); },
    );
    expect(() => { t.a.get(t.b); t.b.get(t.a); }).not.toThrow();
  });
});
