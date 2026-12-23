// A Word document of ChemDraw objects, built in code for the tests that read one ([MS-CFB]; ECMA-376 Part 1).

import { OLE_REL } from '../src/io/ole-object';
import { Package, NS, REL } from '../src/io/ooxml';
import { PNG } from './powerpoint-deck';

export const PROG = 'ChemDraw.Document.6.0';

/** A Word document of these ChemDraw objects, each in a paragraph (ECMA-376 Part 1, 17.3.3.19 object). */
export function docxOf(objects: Uint8Array[]): Uint8Array {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', main = 'word/document.xml';
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, main);
  pkg.add('word/media/image1.png', PNG);
  const pic = pkg.relate(main, REL.image, 'media/image1.png');
  const paras = objects.map((bytes, k) => {
    pkg.add(`word/embeddings/oleObject${k + 1}.bin`, bytes);
    const ole = pkg.relate(main, OLE_REL, `embeddings/oleObject${k + 1}.bin`);
    return `<w:p><w:r><w:object w:dxaOrig="2400" w:dyaOrig="1200"><v:shape id="s${k}" style="width:120pt;height:60pt" o:ole=""><v:imagedata r:id="${pic}"/></v:shape><o:OLEObject Type="Embed" ProgID="${PROG}" ShapeID="s${k}" DrawAspect="Content" ObjectID="_${k + 1}" r:id="${ole}"/></w:object></w:r></w:p>`;
  }).join('');
  pkg.add(main, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${NS.r}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><w:body>${paras}<w:sectPr/></w:body></w:document>`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml');
  return pkg.build();
}
