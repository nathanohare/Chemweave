import { STAGE, STAGE_NOTE } from '../updates';

/** The About message, with links opened by the host in the browser. */
export function aboutBody(version: string, open: (url: string) => void): HTMLElement {
  const body = document.createElement('div');
  body.className = 'about-body';

  const section = (title: string): HTMLElement => {
    const s = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = title;
    s.append(h);
    body.append(s);
    return s;
  };
  const paragraph = (s: HTMLElement, text: string): HTMLParagraphElement => {
    const p = document.createElement('p');
    p.textContent = text;
    s.append(p);
    return p;
  };
  const link = (p: HTMLElement, text: string, url: string): void => {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = text;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      open(url);
    });
    p.append(a);
  };

  const about = section('About');
  paragraph(about, STAGE_NOTE);
  paragraph(about, `Version ${version === 'web' ? 'for the browser' : version} (${STAGE.toLowerCase()}).`);

  const license = section('License and Source');
  const source = paragraph(license, 'Chemweave is free software under the GNU General Public License, version 3. See the ');
  link(source, 'license', 'https://github.com/nathanohare/Chemweave/blob/main/LICENSE');
  source.append(' and the ');
  link(source, 'source on GitHub', 'https://github.com/nathanohare/Chemweave');
  source.append('. Open-source software and data are credited with their licenses in ');
  link(source, 'THIRD-PARTY-NOTICES.md', 'https://github.com/nathanohare/Chemweave/blob/main/THIRD-PARTY-NOTICES.md');
  source.append('.');

  const data = section('Data');
  const notice = paragraph(data, 'Contains information from nmrshiftdb2 (www.nmrshiftdb.org), which is made available here under the nmrshiftdb2 Database License; contains data from NMRexp (CC BY 4.0), DOI ');
  link(notice, '10.5281/zenodo.17296666', 'https://doi.org/10.5281/zenodo.17296666');
  notice.append('.');

  const trademarks = section('Trademarks and History');
  paragraph(trademarks, 'ChemDraw is a trademark of Revvity Signals Software, Inc. Microsoft, Word, Excel, PowerPoint and Office are trademarks of the Microsoft group of companies. Chemweave was formerly called Chem Illustrator, and is not made by, connected with or endorsed by Revvity or Microsoft.');
  return body;
}
