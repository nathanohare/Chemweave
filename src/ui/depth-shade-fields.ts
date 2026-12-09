import { DEFAULT_DEPTH_SHADE, type DepthShade } from '../render/depth-shade';
import type { Field } from './ask';

/** Fields for the Depth Shading window; disabled fields retain their values. */
export function depthShadeFields(s: DepthShade): Field[] {
  const shadingOff = (v: Record<string, string>) => v.on !== 'true';
  return [
    { name: 'on', label: 'Shade structures drawn in 3-D by depth', type: 'checkbox', value: String(s.on),
      help: `Structures rotated with the Perspective tools, placed from the 3-D Model window, or drawn from conformer templates. Each is shaded over its own depth. Default: black in front fading evenly to ${DEFAULT_DEPTH_SHADE.far} gray behind, line widths unchanged. Copied and exported pictures keep the shading.` },
    { name: 'near', label: 'Nearest color', type: 'color', value: s.near, disabledWhen: shadingOff },
    { name: 'far', label: 'Farthest color', type: 'color', value: s.far, disabledWhen: shadingOff },
    { name: 'curve', label: 'Fade', value: s.curve, options: [{ value: 'linear', label: 'Even (linear)' }, { value: 'eased', label: 'Eased (slow at front and back)' }], disabledWhen: shadingOff },
    { name: 'thin', label: 'Thin the lines with depth too', type: 'checkbox', value: String(s.thin), disabledWhen: shadingOff },
    { name: 'thinTo', label: 'Line width at the back', type: 'number', unit: '% of the usual', value: String(Math.round(s.thinTo * 100)),
      disabledWhen: (v) => shadingOff(v) || v.thin !== 'true' },
  ];
}
