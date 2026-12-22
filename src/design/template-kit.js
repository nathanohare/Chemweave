// The pieces the Design templates (design/templates.ts) are built from: the shape of a template,
// color themes, and small helpers for the boxes most templates have (a dashed spot where a
// structure or picture goes, text with no box, a filled band, a heading). Positions and sizes are
// in points on the template's page.
/** The categories in the New Design window's list, in order. */
export const TEMPLATE_CATEGORIES = [
    { id: 'poster', name: 'Posters' },
    { id: 'abstract', name: 'Graphical abstracts' },
    { id: 'toc', name: 'TOC graphics' },
    { id: 'figure', name: 'Figures' },
    { id: 'flyer', name: 'Flyers' },
    { id: 'flowchart', name: 'Flowcharts' },
    { id: 'workup', name: 'Workup schemes' },
    { id: 'timeline', name: 'Timelines' },
];
export const THEMES = {
    navy: { dark: '#1f3864', accent: '#c55a11', soft: '#eef2f8', ink: '#1a1a1a', onDark: '#ffffff' },
    blue: { dark: '#2f5597', accent: '#548235', soft: '#dae3f3', ink: '#1a1a1a', onDark: '#ffffff' },
    teal: { dark: '#0f6b6b', accent: '#e07a1f', soft: '#e6f2f1', ink: '#16302f', onDark: '#ffffff' },
    forest: { dark: '#2e5e3a', accent: '#b8860b', soft: '#edf4ee', ink: '#1b2a1e', onDark: '#ffffff' },
    crimson: { dark: '#8b1e2d', accent: '#2f5597', soft: '#f8eef0', ink: '#2a1418', onDark: '#ffffff' },
    plum: { dark: '#5b2a6e', accent: '#1f8a8a', soft: '#f3edf6', ink: '#24142b', onDark: '#ffffff' },
    slate: { dark: '#37474f', accent: '#00897b', soft: '#eceff1', ink: '#1c262b', onDark: '#ffffff' },
    orange: { dark: '#b5521b', accent: '#1f3864', soft: '#fbf0e8', ink: '#2b1a10', onDark: '#ffffff' },
    /** Light text on a dark page. */
    night: { dark: '#0d1b2a', accent: '#f2b134', soft: '#1b2d44', ink: '#e8eef5', onDark: '#ffffff' },
};
export const GREY = '#7f7f7f';
// ---------------------------------------------------------------- boxes
/** A dashed box marking where a structure or picture goes. */
export const spot = (x, y, w, h, text, size, more = {}) => ({ geo: 'rect', x, y, w, h, text, size, ink: GREY, fill: null, line: GREY, dashed: true, name: `Placeholder: ${text}`, ...more });
/** Text with no box around it. */
export const words = (x, y, w, h, text, size, more = {}) => ({ geo: 'rect', x, y, w, h, text, size, fill: null, line: null, ...more });
/** A filled box with no outline. */
export const band = (x, y, w, h, fill, more = {}) => ({ geo: 'rect', x, y, w, h, fill, line: null, ...more });
/** A circle centered on (cx, cy). */
export const dot = (cx, cy, r, fill, more = {}) => ({ geo: 'ellipse', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, fill, line: null, ...more });
/** An icon from the icon library (design/icons.ts), filled in one color. */
export const icon = (name, x, y, s, color) => ({ geo: `icon:${name}`, x, y, w: s, h: s, fill: color, line: null, name: `Icon: ${name}` });
/** A piece of lab glassware (design/geo.ts), drawn at line width lw. */
export const glass = (geo, x, y, w, h, lw, color = '#000000') => ({ geo, x, y, w, h, line: color, fill: null, lw });
