// @vitest-environment jsdom
//
// A picture pasted in an SI project's Custom section while another file is opened. No chemistry values.
import { expect, it, vi } from 'vitest';
import { SiMode } from '../src/ui/si-mode';
import { SiPictures } from '../src/ui/si-picture';

it('a picture pasted as another file is opened is said not to be pasted', async () => {
  vi.spyOn(SiPictures.prototype, 'fromPasted').mockResolvedValue('figures/picture.png');
  const said: string[] = [], el = document.body.appendChild(document.createElement('div'));
  const mode = { project: { name: 'one' }, tableHost: () => ({}), host: { flash: (m: string) => said.push(m) }, clipboard: async () => { mode.project = { name: 'two' }; return { kind: 'picture' }; } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (SiMode.prototype as any).pasteFigure.call(mode, { data: {} }, {}, () => '', new Set(), { el, knew: [] });
  expect(said).toEqual(['Another file was opened while the clipboard was read, so nothing was pasted. Paste it again.']);
});
