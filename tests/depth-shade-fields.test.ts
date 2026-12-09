// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_DEPTH_SHADE } from '../src/render/depth-shade';
import { ask } from '../src/ui/ask';
import { depthShadeFields } from '../src/ui/depth-shade-fields';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('Depth Shading controls', () => {
  it('enables dependent controls with their options and preserves disabled values', async () => {
    const got = ask('Depth Shading', depthShadeFields({ ...DEFAULT_DEPTH_SHADE, thin: true }));
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const field = (name: string) => d.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${name}"] input, [data-field="${name}"] select`)!;
    const on = field('on') as HTMLInputElement;
    const thin = field('thin') as HTMLInputElement;
    const change = (input: HTMLInputElement, checked: boolean) => {
      input.checked = checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    for (const name of ['near', 'far', 'curve', 'thin', 'thinTo']) expect(field(name).disabled).toBe(true);
    change(on, true);
    for (const name of ['near', 'far', 'curve', 'thin', 'thinTo']) expect(field(name).disabled).toBe(false);
    change(thin, false);
    expect(field('thinTo').disabled).toBe(true);
    expect(field('near').disabled).toBe(false);
    change(thin, true);
    expect(field('thinTo').disabled).toBe(false);
    change(on, false);
    expect(field('thinTo').disabled).toBe(true);
    d.querySelector('form')!.requestSubmit();
    expect(await got).toMatchObject({
      on: 'false', near: DEFAULT_DEPTH_SHADE.near, far: DEFAULT_DEPTH_SHADE.far,
      curve: DEFAULT_DEPTH_SHADE.curve, thin: 'true', thinTo: '60',
    });
  });
});
