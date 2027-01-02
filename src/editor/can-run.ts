// Why a drawing command cannot run with what is selected now (style guide S15, S85; retrospective
// audit G5-28 and its review, R03). One table holds each command's need and the reason it gives:
// the menus and ribbon grey the command with that reason in its tooltip, and running it anyway
// (a key, the command search) shows the same reason. The needs are only what the command cannot
// do without, cheap to ask on every change; a command that passes may still find something
// wrong with what is selected, and says so itself.

/** What is picked now, as the checks need it. main.ts gives getters, so only what is asked is worked out. */
export interface Picked {
  /** Anything selected at all. */
  readonly any: boolean;
  /** Selected things counted one by one (atoms, bonds, captions, arrows, shapes). */
  readonly count: number;
  readonly atoms: number;
  readonly bonds: number;
  readonly captions: number;
  readonly arrows: number;
  /** A structure to act on: one with a selected atom, or the one last drawn. */
  readonly structure: boolean;
  /** The same, counting a bond selected on its own as its atoms' structure (Find CAS RN, Look Up on PubChem, 3-D Model). */
  readonly bondStructure: boolean;
  /** Selected curved (mechanism) arrows. */
  readonly curved: boolean;
  /** Selected shapes from Insert ▸ Shapes (not diagrams). */
  readonly geo: boolean;
  /** Selected pictures (any kind), and those that are plain pictures (not charts, equations or videos). */
  readonly pictures: number;
  readonly plainPictures: number;
  readonly brackets: boolean;
  readonly orbitals: boolean;
  /** Nothing in the drawing at all. */
  readonly empty: boolean;
  /** Atoms in the drawing. */
  readonly drawnAtoms: number;
  /** Reaction (or other) arrows in the drawing. */
  readonly drawnArrows: number;
  /** A canvas slide is being edited (the keyframe commands work only there). */
  readonly canvasSlide: boolean;
}

/** Said by a whole-drawing command that finds every structure held by Lock Structures (not a
 * can-run reason: Lock Structures never turns a command off, it only leaves structures out). */
export const LOCKED_WHY = 'Structures are locked: click Lock Structures again to edit them.';

/** Said when Clean Up Reaction left steps as they are because a structure, arrow or text of theirs is in a locked figure. */
export const LOCKED_FIG_WHY = 'The steps with a structure, arrow or text in a locked figure were left as they are: unlock the figure to tidy them.';

/** Said when Clean Up or Clean Up Reaction left the scheme as it is because a structure would have landed inside repeat brackets. */
export const TURN_BRACKETS_WHY = 'A structure was not rotated: its repeat brackets would no longer go round the same atoms.';
export const SCHEME_BRACKETS_WHY = 'The scheme was left as drawn: tidying it would put a structure inside repeat brackets that are not its own.';

/**
 * What a pasted reaction says once it is on the page, in one message so neither part replaces the other: what was left
 * out or narrowed (`told`), and, under Lock Structures or where it would put a structure inside repeat brackets (`held`), that
 * Clean Up Reaction was not applied. Null: nothing to say.
 */
export function pastedReactionNote(told: readonly string[], locked: boolean, held = false): string | null {
  const lock = locked ? 'Lock Structures is on, so Clean Up Reaction was not applied.' : 'Clean Up Reaction was not applied: it would put a structure inside repeat brackets that are not its own.';
  locked ||= held;
  if (told.length) return `Pasted the reaction; ${told.join('; ')}.${locked ? ' ' + lock : ''}`;
  return locked ? `Pasted the reaction as it came: ${lock}` : null;
}

/** Said when a copy finds nothing to take although something was asked for (a selection of only pictures that
 * can't be copied). Not a can-run reason: Copy and every Copy As command say `WHY.copySelect` with nothing selected. */
export const NOTHING_TO_COPY = 'There is nothing to copy.';
/** Said by Copy As SMILES when the selection holds no structure (not a can-run reason: the menu asks only for a selection). */
export const NO_STRUCTURE_TO_COPY = 'There is no structure to copy.';
/** Said by Copy As SMILES and Copy As Molfile Text when something is selected but no structure (an arrow, a text box, a shape). */
export const SELECT_STRUCTURE_TO_COPY = 'Select a structure to copy.';

/** The reasons, once each: the commands' own messages use these too. */
export const WHY = {
  cut: 'Select something to cut.',
  copySelect: 'Select something to copy.',
  noStep: 'No reaction step found: draw the starting materials, an arrow and the products.',
  goTo: 'Select something first, then Go to Selection brings it into view.',
  cropOne: 'Select one picture to crop.',
  picture: 'Select a picture first.',
  altText: 'Click a picture, shape, table, chart or structure first, then Alt Text.',
  align: 'Select two or more structures, captions, arrows or shapes to line them up.',
  distribute: 'Select three or more structures, captions, arrows or shapes to space them evenly.',
  distributeFocal: 'Select three or more structures, captions, arrows or shapes to space their focal points evenly.',
  row: 'Select two or more structures or objects to put in a row (or they already are, evenly spaced).',
  column: 'Select two or more structures or objects to put in a column (or they already are, evenly spaced).',
  grid: 'Select two or more structures or objects to put in a grid.',
  flip: 'Select something to flip.',
  rotate: 'Select something to rotate.',
  rotate3d: 'Select a structure to rotate in 3-D.',
  flatten: 'Select a structure to flatten.',
  front: 'Select the objects or bonds to bring to the front.',
  forward: 'Select the objects or bonds to bring forward.',
  backward: 'Select the objects or bonds to send backward.',
  back: 'Select the objects or bonds to send to the back.',
  scale: 'Select something to scale.',
  frame: 'Select what to frame: structures, text, arrows or shapes.',
  group: 'Select two or more things to group: structures, text, arrows or shapes.',
  ungroup: 'Select a group to take apart.',
  link: 'Select the text to link (and the structure to link it to; else it goes to the nearest).',
  unlink: 'Select linked text, or a structure with text linked to it.',
  charges: 'Select the text with the charges to raise, or click in it to type.',
  orient: 'Select two or more structures. Each is rotated to match the first one (top left), keeping its configuration.',
  join: 'Select two atoms, or two bonds, to join them into one.',
  highlight: 'Select the atoms and bonds to highlight.',
  unhighlight: 'Select the atoms and bonds to take the highlight off.',
  highlighted: 'Select highlighted atoms and bonds first.',
  fillRings: 'Select the rings to fill (or the whole structure) first.',
  expand: 'Select a label to expand: an abbreviation (OMe, Boc, CO₂Et), a ligand (BINAP, dppf), or a ligand on a metal (PPh₃, dppe, Cp*).',
  structure: 'Select a structure first.',
  name: 'Select a structure to name.',
  library: 'Select one or more structures in the drawing first.',
  stereoGroup: 'Select the stereocenters to group first.',
  repeat: 'Select the brackets first (draw them around the repeat unit with the bracket tool).',
  hapto: 'Select one metal and the atoms of the ring or π-bond it is bonded to (two or more).',
  splitHapto: 'Select a hapto (η) bond, or the metal it comes from.',
  smart: 'Select a reaction scheme (structures and the arrows between them) to make into a Smart Scheme.',
  ts: 'Select the transition state first (draw it with partial bonds: P over a bond).',
  pOrbitals: 'Select the atoms of the π system first (drag around them, or Shift-click each).',
  piOrbitals: 'Select a structure with double bonds first.',
  orbital: 'Select an orbital first.',
  curved: 'Select one or more curved (mechanism) arrows first.',
  curvedOne: 'Select one curved (mechanism) arrow first.',
  homolysis: 'Select the bond that breaks first (click it with the selection tool).',
  attach: 'Select curved arrows whose ends sit on atoms, bonds or lone pairs (or lone pairs and charges) first.',
  animate: 'Draw at least two structures (with a reaction arrow or an equivalency sign between them) to animate.',
  shape: 'Select a shape first (Insert ▸ Shapes).',
  autoAnimate: 'Select a scheme with reaction arrows first (or nothing, to build every scheme on the slide).',
  model3d: 'Select a structure to see in 3-D.',
  focalReset: 'Select the structures whose own focal point should go first.',
  focalMatch: 'Set a focal point on one structure, then select it with the others to give them the same one.',
  bend: 'Right-click a round join handle on a selected arrow first (or double-click it).',
  detach: 'Select the arrows, text or shapes that follow a structure first.',
  checkArrows: 'There are no curved (mechanism) arrows on a structure to check.',
  cleanUp: 'There is no structure to clean up.',
  aromatic: 'No aromatic rings here: select a ring with alternating double bonds, or one drawn with a circle.',
  stereo: 'No stereocenters or E/Z double bonds here.',
  favorite: 'Select something with the style you want to keep (a shape, arrow, structure, picture or text) first.',
  joinHandle: 'Right-click a round join handle on a selected arrow first.',
  selectHighlight: 'Right-click a highlight (or select part of one) first.',
  atomMap: 'Nothing here has an atom map.',
  pairs: 'No lone pairs to draw or hide. Draw a structure with an atom that has some, such as oxygen or nitrogen.',
  hydrogens: 'No H atoms to hide. Select atoms to draw their hydrogens as atoms.',
  canvasSlide: 'Go to a canvas slide first (Insert ▸ Slides ▸ New Canvas Slide adds one).',
} as const;
export type Why = keyof typeof WHY;

type Need = (p: Picked) => boolean;
const any: Need = (p) => p.any;
const two: Need = (p) => p.count >= 2;
const three: Need = (p) => p.count >= 3;
const atoms: Need = (p) => p.atoms > 0;
const atomsOrBonds: Need = (p) => p.atoms + p.bonds > 0;
const structure: Need = (p) => p.structure;
const bondStructure: Need = (p) => p.bondStructure;
const curved: Need = (p) => p.curved;
const geo: Need = (p) => p.geo;
// Arrange in a Row/Column/Grid works on everything when nothing is selected
const setOut: Need = (p) => (p.any ? p.count >= 2 : !p.empty);

/** Each command's need and its reason. */
export const NEEDS: Record<string, [Need, Why]> = {
  cut: [any, 'cut'],
  // (Copy and every Copy As command copy only what is selected: with nothing selected they copy nothing and
  // leave the clipboard as it was, as the maintainer decided; Copy As SMILES, Molfile Text and the two Copy
  // Reaction commands too, the maintainer's decision of 2026-12-16)
  copy: [any, 'copySelect'],
  'copy-cdxml': [any, 'copySelect'],
  'copy-svg': [any, 'copySelect'],
  'copy-smiles': [any, 'copySelect'],
  'copy-mol': [any, 'copySelect'],
  'copy-reaction-smiles': [any, 'copySelect'],
  'copy-rxn': [any, 'copySelect'],
  'zoom-selection': [any, 'goTo'],
  crop: [(p) => p.pictures === 1, 'cropOne'],
  'picture-format': [(p) => p.plainPictures > 0, 'picture'],
  'alt-text': [any, 'altText'],
  'align-left': [two, 'align'], 'align-hcenter': [two, 'align'], 'align-right': [two, 'align'],
  'align-top': [two, 'align'], 'align-vcenter': [two, 'align'], 'align-bottom': [two, 'align'],
  'align-hcenter-box': [two, 'align'], 'align-hcenter-focal': [two, 'align'], 'align-vcenter-box': [two, 'align'], 'align-vcenter-focal': [two, 'align'],
  'distribute-h': [three, 'distribute'], 'distribute-v': [three, 'distribute'],
  'distribute-h-gaps': [three, 'distribute'], 'distribute-v-gaps': [three, 'distribute'],
  'distribute-h-focal': [three, 'distributeFocal'], 'distribute-v-focal': [three, 'distributeFocal'],
  'arrange-row': [setOut, 'row'], 'arrange-column': [setOut, 'column'], 'arrange-grid': [setOut, 'grid'],
  'flip-h': [any, 'flip'], 'flip-v': [any, 'flip'], 'flip-h-keep': [any, 'flip'], 'flip-v-keep': [any, 'flip'],
  'rotate-cw': [any, 'rotate'], 'rotate-ccw': [any, 'rotate'], 'rotate-180': [any, 'rotate'], 'rotate-dialog': [any, 'rotate'],
  'turn-3d': [atoms, 'rotate3d'],
  'flatten-3d': [atoms, 'flatten'],
  'shape-front': [any, 'front'], 'shape-forward': [any, 'forward'], 'shape-backward': [any, 'backward'], 'shape-back': [any, 'back'],
  scale: [any, 'scale'],
  'add-frame': [any, 'frame'],
  group: [two, 'group'],
  ungroup: [any, 'ungroup'],
  'link-text': [(p) => p.captions > 0, 'link'],
  'unlink-text': [(p) => p.captions + p.atoms > 0, 'unlink'],
  'raise-charge-digits': [(p) => p.captions > 0, 'charges'],
  'orient-like': [(p) => p.atoms >= 2, 'orient'],
  join: [(p) => p.atoms >= 2 || p.bonds >= 2, 'join'],
  highlight: [atomsOrBonds, 'highlight'],
  'remove-highlight': [atomsOrBonds, 'unhighlight'],
  'smooth-highlight': [atomsOrBonds, 'highlighted'], 'centre-highlight': [atomsOrBonds, 'highlighted'],
  'soft-highlight': [atomsOrBonds, 'highlighted'], 'outline-highlight': [atomsOrBonds, 'highlighted'],
  'shadow-highlight': [atomsOrBonds, 'highlighted'], 'glow-highlight': [atomsOrBonds, 'highlighted'],
  'fill-rings': [any, 'fillRings'],
  'expand-label': [any, 'expand'], 'expand-label-full': [any, 'expand'],
  'add-id-label': [structure, 'structure'], 'add-caption': [structure, 'structure'],
  'attach-descriptors': [structure, 'structure'], 'pubchem-lookup': [bondStructure, 'structure'],
  'chiral-flag': [structure, 'structure'],
  'structure-to-name': [structure, 'name'],
  'add-to-compound-library': [structure, 'library'],
  'enhanced-stereo': [atoms, 'stereoGroup'],
  'repeat-group': [(p) => p.brackets, 'repeat'],
  'hapto-bond': [(p) => p.atoms >= 3, 'hapto'],
  'split-hapto': [atomsOrBonds, 'splitHapto'],
  'convert-smart-scheme': [any, 'smart'],
  'ts-brackets': [any, 'ts'],
  'p-orbitals': [atoms, 'pOrbitals'],
  'pi-orbitals': [atomsOrBonds, 'piOrbitals'],
  'edit-orbital': [(p) => p.orbitals, 'orbital'],
  'clean-up-arrow': [curved, 'curved'], 'arrow-s-shape': [curved, 'curved'], 'arrow-single-curve': [curved, 'curved'],
  'arrow-shape-u': [curved, 'curved'], 'arrow-shape-loop': [curved, 'curved'], 'flip-arrow-bend': [curved, 'curved'],
  'arrow-reverse': [curved, 'curved'], 'arrow-smooth-path': [curved, 'curved'], 'arrow-simplify-path': [curved, 'curved'],
  'arrow-add-bend': [curved, 'curvedOne'],
  'homolysis-arrows': [(p) => p.bonds > 0, 'homolysis'],
  'attach-arrow': [any, 'attach'],
  'animate-reaction': [(p) => p.drawnAtoms >= 2, 'animate'],
  'shape-styles': [geo, 'shape'], 'shape-effects': [geo, 'shape'], 'shape-picture-fill': [geo, 'shape'],
  'auto-animate-steps': [(p) => p.drawnArrows > 0, 'autoAnimate'],
  // the twelve the re-check found still answering with a toast on an empty canvas (F5b-R03)
  'find-cas': [bondStructure, 'structure'],
  'model-3d': [(p) => p.structure || p.bonds > 0, 'model3d'],
  'reset-focal-point': [atoms, 'focalReset'],
  'match-focal-points': [(p) => p.atoms >= 2, 'focalMatch'],
  'arrow-remove-bend': [(p) => p.arrows > 0, 'bend'],
  'detach-arrow': [any, 'detach'],
  'check-arrows': [(p) => p.drawnArrows > 0 && p.drawnAtoms > 0, 'checkArrows'],
  'clean-up': [(p) => p.drawnAtoms > 0, 'cleanUp'],
  'clean-up-reaction': [(p) => p.drawnArrows > 0, 'noStep'],
  'resonance-structures': [(p) => p.drawnAtoms > 0, 'structure'], 'draw-resonance': [(p) => p.drawnAtoms > 0, 'structure'], 'practice-resonance': [(p) => p.drawnAtoms > 0, 'structure'],
  'aromatic-circles': [(p) => p.drawnAtoms > 0, 'aromatic'],
  'stereo-labels': [(p) => p.drawnAtoms > 0, 'stereo'],
  'save-format-favorite': [any, 'favorite'],
  // and others of the same kind the sweep after it found
  'smart-clean': [(p) => p.drawnAtoms > 0, 'cleanUp'],
  'clean-up-reaction-orient': [(p) => p.drawnArrows > 0, 'noStep'],
  'arrow-smooth-join': [(p) => p.arrows > 0, 'joinHandle'], 'arrow-symmetric-join': [(p) => p.arrows > 0, 'joinHandle'],
  'select-highlight': [(p) => p.drawnAtoms > 0, 'selectHighlight'],
  'clear-atom-map': [(p) => p.drawnAtoms > 0, 'atomMap'],
  'explicit-h': [(p) => p.drawnAtoms > 0, 'hydrogens'],
  'lone-pairs': [(p) => p.drawnAtoms > 0, 'pairs'],
  // Insert ▸ Keyframes and Canvas Background: one reason for the menu, the ribbon and running them (F5b-R06)
  ...Object.fromEntries(['add-keyframe', 'keyframe-here', 'fit-keyframe', 'delete-keyframe', 'keyframe-title', 'keyframe-zone', 'canvas-heading',
    'keyframe-spotlight', 'keyframe-detour', 'canvas-show-options', 'canvas-background'].map((c): [string, [Need, Why]] => [c, [(p) => p.canvasSlide, 'canvasSlide']])),
};

/** Why `cmd` cannot run with `p` picked: its reason, null when it can, undefined when it has no check here. */
export function whyNot(cmd: string, p: Picked): string | null | undefined {
  const need = NEEDS[cmd];
  if (!need) return undefined;
  return need[0](p) ? null : WHY[need[1]];
}
