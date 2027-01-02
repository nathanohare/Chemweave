// @vitest-environment jsdom
//
// Decision (coordinators #3050, maintainer 2027-01-01): Label Alignment never changes the molecule. A label between two bonds, CONH of an amide, that an
// alignment would show the other way round between them stays as it is, and a message says so. It is reversed by typing it the other way round.
// no source needed: the drawing is compared with itself before the command.
import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../../src/cli/ops';
import { alignLabels } from '../../src/chem/label-align';

describe('decision: Label Alignment on a label between two bonds', () => {
  it('leaves the amide as it is, whichever alignment is chosen', async () => {
    for (const v of ['right', 'left', 'center', 'auto'] as const) {
      const { doc } = await drawingOfMany([{ text: 'CCCCC', kind: 'smiles' }]), id = [...doc.atoms.values()].sort((p, q) => p.x - q.x)[1].id;
      doc.edit('Label', () => doc.updateAtom(id, { label: 'CONH' }));
      const read = async () => (await structures(doc)).map((x) => x.inchi).join(), was = await read();
      const note = doc.edit('Label Alignment', () => alignLabels(doc, [doc.atoms.get(id)!], v));
      expect(await read(), v).toBe(was);
      expect(!!note, v).toBe(v === 'right');
    }
  });
});
