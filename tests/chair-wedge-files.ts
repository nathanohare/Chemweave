// Files with a chair's configuration as wedges, for the tests of reading them: as versions of the
// app before the change of coordinators #1629 saved them, and as another program would. The app
// itself saves a chair as it is drawn.

import type { Doc } from '../src/model';
import { drawnDepthWedges } from '../src/chem/ring-views';
import { writeCdxml } from '../src/io/cdxml-write';

const LOOK_TAG = 'Chem Illustrator bond look';

/** The CDXML of `doc` with each wedge its rings' shapes show on its bond, and the tag saying the bond is drawn plain (`tags` false: none of that tag). */
export function wedgedChairCdxml(doc: Doc, tags = true): string {
  const d = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
  const nodes = [...d.querySelectorAll('page > fragment > n')];
  const fileId = (id: number): string => {
    const a = doc.atoms.get(id)!;
    const off = (n: Element) => { const [x, y] = n.getAttribute('p')!.split(' ').map(Number); return Math.hypot(x - a.x, y - a.y); };
    return nodes.reduce((p, n) => (off(n) < off(p) ? n : p)).getAttribute('id')!;
  };
  for (const w of drawnDepthWedges(doc, new Set(doc.atoms.keys())).values()) {
    const [p, q] = [fileId(w.a1), fileId(w.a2)];
    const b = [...d.querySelectorAll('page > fragment > b')].find((x) => [p, q].includes(x.getAttribute('B')!) && [p, q].includes(x.getAttribute('E')!))!;
    const word = `${w.display === 'wedge' ? 'Wedge' : 'WedgedHash'}${b.getAttribute('B') === p ? 'Begin' : 'End'}`;
    b.setAttribute('Display', word);
    if (!tags) continue;
    const t = d.createElement('objecttag');
    for (const [k, v] of [['TagType', 'String'], ['Name', LOOK_TAG], ['Value', JSON.stringify({ display: 'solid', as: word })], ['Visible', 'no']]) t.setAttribute(k, v);
    b.appendChild(t);
  }
  return new XMLSerializer().serializeToString(d);
}
