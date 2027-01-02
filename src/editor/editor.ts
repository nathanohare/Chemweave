// Mouse and keyboard handling: drawing tools, ChemDraw hotkeys, selection, undo, zoom and
// pan. The editor changes the document and asks for a repaint; hover and drawing previews
// only repaint the overlay layer.

import { commandRun } from '../last-commands';
import { labelLetters } from '../chem/label-ink';
import { guideAt, guideLines, movedGuide, snapToGuides, ticksBetween, type GuideLine as CanvasGuideLine, type CanvasGuides } from './guides';
import { DEFAULT_CURSOR_AIDS, drawCursorAids, hintLines, modifierHints, readoutText, type CursorAidPrefs, type HintState, type Mods } from './cursor-aids';
import { installPenAndTouch } from './touch';
import { labelAtoms, labelLookOf, setLabelFont, setLabelSize, toggleLabelBold } from './label-font';
import { Doc, isDataFrame, sameData, Atom, Bond, BondDisplay, PARTIAL, ELEMENT_WITH_H, Arrow, Shape, Caption, flipsFreely, isMetalAtom, isWedge, otherIsMetal, outsideValence, applyBase, captionBase, isChartFrame, stripBase, type Contents, type StepRoles, type MorphStep, type ArrowKind, type Justify, type TextRun, type HighlightStyle, type Entity, putInBox, type ParaStyle, type Frame } from '../model';
import { fitParas, paraCount, paraShared } from '../text/paragraphs';
import type { RichText } from '../text/editing';
import { newArrowSizes, doubleBondGap, scaleOwnLabels, scaleOwnWidths } from '../style';
import { CaptionEditor } from '../ui/caption-editor';
import { dragPress } from '../ui/drag-press';
import { fixedText } from '../ui/minus-text';
import { followLink, linkTip } from '../ui/links-ui';
import { keepInSlide, stopAtEdge, SlideFlip, type ScrollContent } from '../ui/scrollbars';
import { floatingWindowInUse, keyNotForPage } from '../ui/window-drop';

/** Screen pixels of grey left showing past a fixed page edge when panned as far as it goes. */
export const WALL_BAND = 14;
import { linkAtPoint } from '../links';
import { typingPrefs } from '../text/typing';
import { GEO_BY_ID, ORBITAL_LOBE, geoDef, geoShapeStyle, moveSteps, shapeOutline, traceSteps, turnSteps } from '../design/geo';
import { distinctChoices } from '../chem/template-choices';
import { untinted } from '../chem/pi-orbitals';
import { coefLeader } from '../chem/pi-labels';
import { angleOfDir, labelGap, lobeLine, openDirection, orbitalParts, orbitalShapes, putOrbital, shapeCentre as partCentre, takenDirections, type OrbitalLook, type OrbitalStyle } from '../chem/orbitals';
import { bondsBrought, OLD_TEMPLATE_IDS, TEMPLATES, Template, Placement, templateById, templatePoints, placePoint, fusePlacements, atomPlacements, freePlacement, crowdingOf, placeTemplate, snap15, templateBondEndsLeftOut, templateOrders } from '../chem/templates';
import { fusions3d } from '../chem/fuse3d';
import { alignLabels, type LabelAlign } from '../chem/label-align';
import { bondHapto, haptoEnd, joinHapto, haptoLook, haptoTarget, haptoText, ringAround, splitHapto } from '../chem/hapto';
import { drawOut, drawsOut } from '../chem/draw-out';
import { styleFromFace, plainText } from '../richtext';
import * as rt from '../richtext';
import { applyFormat, formatWhole, type TextFormat } from '../text/format';
import { axesDiffer, axisTurns, drawnAxes, type DrawnAxis } from '../chem/axis-keep';
import { cleanUpOptions, groupCleanUpOptions, type CleanUpOption } from '../chem/cleanup';
import { mirrorFileLabels, mirrorRule, turnedHDot, possibleStereocentres, stereoAnchor } from '../chem/stereo';
import { haworthGroupAtoms, haworthOwnBonds, haworthRings, turnHaworthRings } from '../chem/haworth';
import { Renderer, measureText } from '../render/renderer';
import { captionReading, readSpecies } from '../chem/species';
import { tidyStyle } from '../render/highlight';
import { ASCENT, blankRoomAt } from '../text/layout';
import { cellAlign, insertRow, nextCell, partAt, partRuns, setColumnWidth, scaleTableByHand, setPart, spanOf, NOTE_SCALE, type TablePart } from '../table';
import { slideCellLook, styledRuns, unstyledRuns } from '../deck/table-styles';
import { Vec, Rect, add, sub, mul, norm, dist, len, dot, distToSegment, rectContains, angleOf, fromAngle, snapAngle, normAngle, perp, DEG, exitParam, lockAxis, turnAbout, turnedCorners, normDegrees, TINY_BOND, typicalLength } from '../geom';
import { ctrlIsHeld, trackCtrl, wheelZooms, type WheelDoes } from './input-prefs';
import { PASTE_MARGIN, clampMove, insetWalls, inWalls, ontoOnePage, pageCell } from '../page-grid';

/** Does this text have a box of a height of its own (a placeholder, or a text box that doesn't grow with its text)? */
const hasBoxHeight = (c: Caption): boolean => c.boxH !== undefined && (!!c.ph || !!c.fit);
/** The atoms a step's shifts and slides name that it has no saved pair for (Animate Reaction pairs them by itself). */
export function unpairedMoves(m: MorphStep | undefined): number[] {
  if (!m?.shifts?.length && !m?.slides?.length) return [];
  const paired = new Set((m.pairs ?? []).map(([a]) => a));
  return [...new Set([...(m.shifts ?? []).flat(), ...(m.slides ?? []).flat(2)])].filter((id) => !paired.has(id));
}
/**
 * A reaction step's animation settings for the step run backward: each atom pair, shift and slide the other way, in the
 * atoms of what is the starting material now. `auto`: the pairs Animate Reaction makes by itself, for atoms a shift or
 * slide names that have none saved (those are saved with it, so it means the same step). `lost`: how many had no pair.
 */
function reverseMorph(doc: Doc, m: MorphStep, auto?: ReadonlyMap<number, number>): { morph: MorphStep; lost: number } {
  const to = new Map(m.pairs), added = new Map<number, number>();
  for (const id of unpairedMoves(m)) { const b = auto?.get(id); if (b !== undefined) { to.set(id, b); added.set(id, b); } }
  const has = (ids: number[]) => ids.every((id) => to.has(id)), of = (id: number) => to.get(id)!;
  // (either end of a shift's bond can be the one that walks: the one bonded to where it goes)
  const shifts = (m.shifts ?? []).filter(has).map(([u, v, w]): [number, number, number] => (doc.bondBetween(u, w) && !doc.bondBetween(v, w) ? [of(v), of(w), of(u)] : [of(u), of(w), of(v)]));
  const slides = (m.slides ?? []).filter((s) => has(s.flat())).map(([s, t]): [[number, number], [number, number]] => [[of(t[0]), of(t[1])], [of(s[0]), of(s[1])]]);
  const used = new Set([...shifts.flat(), ...slides.flat(2)]);
  const pairs = [...(m.pairs ?? []), ...[...added].filter(([, b]) => used.has(b))].map(([a, b]): [number, number] => [b, a]);
  const { pairs: was, shifts: _shifts, slides: _slides, exact, ...rest } = m;
  return {
    // ("only these pairs" was said of pairs chosen: not of those added here to a step with none)
    morph: { ...rest, ...(was || pairs.length ? { pairs } : {}), ...(exact && was?.length ? { exact } : {}), ...(shifts.length ? { shifts } : {}), ...(slides.length ? { slides } : {}) },
    lost: (m.shifts?.length ?? 0) + (m.slides?.length ?? 0) - shifts.length - slides.length,
  };
}
/** Can text be typed in this shape? */
const takesText = (s: Shape): boolean => s.kind === 'geo' && !isInk(s);

/** A change to a text box's settings from the ribbon (see Editor.setTextBox). */
export type TextBoxChange =
  | { kind: 'dir'; dir: 'vert' | 'vert270' | undefined }
  | { kind: 'cols'; cols: number; gap?: number }
  | { kind: 'fit'; fit: 'grow' | 'shrink' | 'fixed' }
  | { kind: 'align'; at: 'top' | 'middle' | 'bottom' };
import {
  sproutDir, sprout, bondTo, bondLength, straightenAt, linearDir, atomAt, freeRing, fusedRing, fuseSide, ringOnAtom, ringDir,
  placeRing, ringAtomsAt, ringDoubles, chainPoints, chainFrom, MERGE_FRACTION,
} from '../chem/chemgeom';
import { carryFlag, isChiralFlag, looseFlagMoves } from '../chem/chiral-flag';
import { displayForOrder, dropSecondLine } from './bond-styles';
import { keymap, chordOf, parseAction, KeyContext } from './keymap';
import { boxKeepsKey } from './field-keys';
import { sproutGroup, roomForRing, fuseChair, SPROUT_KINDS, SproutKind, nextNumber } from '../chem/sprouts';
import { numberByHand } from '../render/atom-marks';
import { joinAtoms, joinBonds, mergeAtom } from '../chem/join';
import { NO_TEXT_IN_DRAWING, copiedDrawing, copyWasRefused, insertDrawing, nativeText, pasteLacksText } from '../io/clipboard';
import { arrowKind, chartArrow, drawnKind, interpretArrow, isReactionArrow, isSequenceArrow, isStepArrow, itemFinder, neighborsOf, reactionSteps, ROLE_LIMITS, rolesOf, ROLES, schemeItems, type Item, type Role, isShownStep } from '../chem/reaction';
import { applySchemePlan, cleanUpMovesStructures, planCleanUp, stepsNotHeld, type PlanExtra, type SchemeParts } from '../chem/scheme-layout';
import { clearFocal, focalAtoms, focalPoint, focalTarget, setFocal, tidyFocal, type AlignBy } from '../chem/focal';
import { tidyTurnMorph } from '../morph/turn-pairing';
import { drawFocalMark, drawLayoutPreview, type FocalLook, type LayoutPreview } from './focal-marks';
import { adoptSideCaption, ARROW_SIDES, arrowTexts, boxesRoundText, helperBox, lineUpText, setSideText, sideAlign, sideSlot, splitStepRuns, takesHelpers, textFont, textJustify, textSize, type ArrowSide } from '../chem/arrow-text';
import { prefsOf, schemePrefs, spacing } from '../chem/scheme-layout';
import { arrowEnd, boxOf, productDrawing, pushArrowsOf, pushedAtoms, readPushes, type PushIssue, type PushReading } from '../chem/push-electrons';
import { freeSpace } from './free-space';
import { fillRings, refitRingFills, ringFillsOn } from '../chem/ring-fill';
import { labelHydrogens, labelWithoutCharge } from '../chem/hydrogen-count';
import { moveBelow, placeNumber } from './number-place';
import type { TextsUnder } from '../chem/scheme-layout';
import { ionCharge, netCharge } from '../chem/species';
import { chargeBeside, labelCharge } from '../label-charge';
import { canMarkH, dropStaleHMarks, removableHydrogens, setMethylStyle, toggleChainEndLabels, toggleExplicitHydrogens, type MethylStyle } from '../chem/hydrogens';
import { groupStereoLoss, selectedGroup } from '../chem/group-smiles';
import { addInk, restack as restackObjects, stackItems, usesStacking, type StackMove } from './stacking';
import { groupHandles, groupPull, groupSizing, placeGroupText, stretchGroup, type GroupSizing, type GroupText } from './group-scale';
import { bracketPartner, groupMembers, groupSelection, keepGroupsWhole, newBracketPair, selectedGroups, ungroupSelection, withBracketPartners, withGroups } from './groups';
import { aromaticBondInRing, circleIn, circleRing, circleRings, ellipseAxes, kekulize } from '../chem/aromatic';
import { bondLayer, crossingBonds, layerByDepth } from '../chem/crossing';
import { hydrogensHeldBy } from '../chem/held-ligand';
import { RING_VIEW_NAMES, depthCentres, depthShowsStereo, hydrogensReadBy, looseH, viewNow, viewRingOf, type RingStep, type RingView } from '../chem/ring-views';
import { redrawRing } from '../chem/ring-step';
import { nextNumber as nextCompound, numberConflicts, planNumbers, ROMAN_MOST, type NumberConflict, type NumberOptions } from '../chem/compound-numbers';
import { endAt, startAt } from '../chem/arrow-ends';
import { acrossWay, drawUndrawnH, givesProton, offUndrawn, onlyBondsToGive, originOf, restsOn, undrawnAt, undrawnCount, undrawnWays, type UndrawnH } from '../chem/undrawn-hydrogens';
import { arrowClash, arrowPath, bendSide, halfHead, isSBez, cleanUpArrow, drawnEnd, endCentre, endPointToward, handStart, headEnd, isAtomSymbol, PAIR_HALF, PAIR_SIZE, DOT_SIZE, unpairedOn, pairsOn, isLonePair, pairBox, pairOwner, pairWay, pushArrow, pushEndAt, pushPins, sameEnd, symbolAt, symbolDir, symbolPin, symbolSpot, tailEnd, signReach, symbolShown, smallHead, type PushArrow, type PushEnd } from '../chem/mechanism';
import { electronsOf } from '../chem/atom-electrons';
import { arrowFromPair, drawPairs, loosePairs, makeRoomForPair, morePairs, pairCount, pairDirs, pairLook, pairMoves, pairsClearOf, pairsMissing } from '../chem/lone-pairs';
import { chargesBack, chargesByAtoms, chargeSpot, signSize } from '../chem/charge-signs';
import { CHARGE_SIGNS, RADICAL_IONS, chargeShown, marksOf, followPins, hasPins, makePin, mapArrowPins, mapCurve, shapeAxis, mapPin, mirrorBend, shiftArrowPins, shiftPin, symbolOwner } from '../chem/pins';
import { applyArrange, planArrange, readScheme, readingOrder, type ArrangeOptions } from '../chem/scheme-arrange';
import { buildCycle, type CycleLook, type CycleSpec } from '../chem/cycles';
import { markLoose, settleLoose, type Over } from './loose';
import { cellExtras, overCells, putInCells, refitTableFigures, tableCells, tableContents } from './table-figs';
import { energyFrameOf, energyLevelAt, energyPlotGeometry, energySpanAt, insertEnergySpeciesAt, plotFromBox, putEnergy, refitEnergy, withEnergyPoint, xFracAtX, type EnergyData } from '../design/energy';
import { SMART_LAYOUTS, layoutFits, addBranch, addLoop, arrangeSmart, branchSpots, fanSteps, removeBranch, resizeSmart, reverseStep, readSmart, smartIsFree, smartLayoutOf, cleanUpCycle, formatSmart, removeLoop, setLoopMiddle, setStepNames, setStepReagentArrows, type LoopJoin, stepToHolder, stepHolderToText, fillHolder, fillHoldersDrawn, holderFrameOf, holderToSlotText, insertSlot, makeSmart, moveSlot, refitSmart, removeSlot, setSlotRuns, setSlotStructure, setSlotText, setStepRuns, setStepStructure, setStepText, smartFrameOf, smartHoldsStructures, smartMarks, slotToHolder, ungroupSmart, type SmartData, type StepPart, type TextPart } from '../chem/smart-scheme';
import type { SmartFormat } from '../chem/smart-format';
import { plateFrameOf, plateFromBox, putPlate, refitPlates, rfAtY, setMarkAt, tlcSpotAt, type PlateData } from '../design/plates';
import { drawMo, electronsFree, hund, moCaptionRoles, moColumnAt, moColumns, moY, moEnergyAt, moLevelAt, newLevel, nextElectrons, toRelative, withLevel, type MoColumn, type MoSpec } from '../design/mo';
import { followDrawn } from '../design/dsplit';
import { drawEyeMark, newmanCentre, newmanFrameOf, putMark, putNewman, refitNewman, remarked, type NewmanData } from '../design/newman';
import { putTorsion, refitTorsion, torsionFrameOf, type TorsionData } from '../design/torsion';
import {
  applyDiagramStructures, diagramContents, diagramFrameOf, overItems, heldLane, heldLines, putDiagram, refitDiagramStructures, refitDiagrams, ungroupDiagram, type DiagramData,
} from '../design/diagrams';
import { attachWhereItIs, flagsGoing, looseFlags, placeAttached, refitAttached, withTiedText } from './attached';
import { fullLook, lookCaption, USUAL } from './tied-look';
import { shownFragments, isHidden } from '../live/visible';
import { atomDrawn, atomPickable, figureHeld, frameAround, frameBox, frameMembers, refitFrames, refitChangedFrames, defaultPad, holdsNothing, thingsInside } from './frames';
import { pinnedTo, withCompoundParts } from './compound-parts';
import { groupsAmong, heldGroups, hydrogensOfHeld, repeatBracketsOf, structureRemover, layoutWithGroups } from '../chem/move-structure';
import { refitHybridBrackets } from './hybrid-brackets';
import { keptRepeatGroups, repeatLoss } from '../chem/polymer';
import { BRACKETS_UNSETTLED, bracketedCopy, bracketsUnsettled, heldWith, keepRepeats, readRepeats, relaidWithBrackets, repeatReadings, sameRepeats, type Relaid } from '../chem/bracket-refit';
import { copiedIds, hydrogensOfLigand, ligandBrackets, withFrameMembers } from '../io/extract-drawing';
export { withCompoundParts };
import { atomsBox, Align, Measure, POINTS, Snapshot, type TurnText, units, joinGroups, joinTied, focusOf as focusOfUnit, type Room, clearOffset, roomBox, spotBeside, alignOffsets, distributeOffsets, distributeBy, moveUnit, selectionBox, snapshot, transform, withFrameContents, heldBy, clearOfCopies, rotation, mirrorX, mirrorY, carriesContents } from './arrange';
import { FIXED_CATIONS } from '../chem/metal-charges';
import { elementNumber, GROUP_LIKE, hasImplicitH, implicitHydrogens, isMetal, leadingMetal, statedH, SYMBOLS } from '../chem/elements';
import { anyMarks, isMarkToggle, readMark, styleOfMark, toggleMarks, toggledMark, withMark, writeMark, type Mark, type MarkToggle } from '../chem/label-marks';
import { isotopeOk } from '../chem/warnings';
import { labelIsotopeAtom, massOwner } from '../chem/label-own-marks';
import { tokenize, addNicknames, isBuiltInNickname, isElementName, sameNicknameSmiles, labelGraph, NICKNAMES, labelKeepsNH, labelLessOneH, labelOverValent, labelPieces, labelLook, styleLabel, CAP, SUB_SCALE, isReservedNickname } from '../chem/labels';
import {
  Handle, type HandleId, arcSpan, arrowEllipse, arcShoulder, arcRatio, arrowHit, shapeHit, arrowHandles, shapeHandles, textBoxHandles, dragArrowHandle, dragShapeHandle, dragCropHandle, shapeBox, shapeMid, shapeTurn,
  arrowPoints, bracketHalves, bracketPoints, type BracketForm, bracketLip, paintedBox, unionRect,
  shapeOrder, portNear, shapePorts, isCurved, headBend, swapHalf, bezPoints,
  isElbow, turnsIn,
  shapeCorners,
} from '../objects';
import { drawThings, type InkThing } from '../ai/ink-draw';
import type { InkLine } from '../ai/ink-read';
import { alongStroke, onText, structureUnder, textsUnder, type InkPlace, type InkText } from '../design/ink-snap';
import { defaultInkLooks, inkLine, inkShape, inkWidthPatch, isHandwriting, isHighlighterInk, isInk, isPenInk, lineNear, thinLine, type InkLook, type InkLooks, type InkPen } from '../design/ink';
import { freeformShape, smoothThrough, straightThrough } from '../design/freeform';
import { bezFrom, fitPath, dragCurveAt, throughPoints, dragPathPoint, firstBend, reversePath, shapeBez, shapeOf, simplifyPath, smoothPath, type ArrowShape, insertJoin, joinIndexes, nearestOnPath, pathPoints, removeJoin, setJoin } from '../arrow-path';
import { isEmptyText, placeholderRect, runTextIn, scaleShapeData } from '../deck/deck';
import { brokenBonds, brokenLine, crossedBonds, lineAcross } from '../chem/fragments';
import { imageFor } from '../render/images';
import { cropFraction } from '../render/crop';
import { gridOffsets, inferGrid, sharedAnchors, usualGap, withLabels, type GridHow } from './grid-arrange';
import { BEND, BRUSH, ROTATE, inkCursor, handleCursor, turnedHandleCursor, arcHandleCursor, pointerFor } from './cursors';
import { flatten, flattenSafely, prepareTurn, stillMeans, structuresOf, type PerspectiveHost, type Prepared } from './perspective';
import { anglesTurn, dragTurn, DEG_PER_PX, IDENT as IDENT_TURN, type M3 } from '../chem/perspective';
import type { TextEditing } from '../text/editing';
import { WHY, LOCKED_WHY } from './can-run';
import { typedAsShown, typeOverShown } from '../io/label-turn';
import { minOf, maxOf } from '../io/min-max';
import { nudgeOver, spaceOf } from '../chem/atom-place';

export type Tool =
  /** `lasso`: drag round what to select, freehand, instead of a box. */
  | { kind: 'select'; lasso?: boolean }
  | { kind: 'eraser' }
  /** `hapto`: bonds a metal to the middle of a ring or π-bond (η⁵, η²), or splits one into a line to each atom. */
  | { kind: 'bond'; order: number; display: BondDisplay; hapto?: boolean; variable?: boolean; line2?: Bond['line2'] }
  | { kind: 'chain' }
  | { kind: 'ring'; size: number; aromatic: boolean }
  | { kind: 'text' }
  | { kind: 'arrow'; style: ArrowStyle }
  | { kind: 'shape'; shape: ShapeStyle; from: 'corner' | 'center' }
  | { kind: 'bracket'; bracket: NonNullable<Shape['bracket']>; /** One half only, or a transition state's pair with ‡. */ form?: BracketForm }
  | { kind: 'template'; id: string }
  | { kind: 'symbol'; symbol: SymbolKind }
  /** A sign set as a caption where clicked (‡ for a transition state). */
  | { kind: 'mark'; text: string }
  /** Makes the atom clicked a point of attachment, or gives it one on a new bond. */
  | { kind: 'attach'; attach: AttachKind }
  /** Shows the clicked carbon's hydrogen as a mark on it: a dot (toward the viewer) or a dash (away). */
  | { kind: 'hdot'; mark: 'dot' | 'dash' }
  /** Puts the element picked in the periodic table on atoms (or new atoms in empty space). */
  | { kind: 'element' }
  /** Mass fragmentation: a line dragged across bonds (or a click on one) breaks them, and each piece gets its formula and mass. */
  | { kind: 'fragment' }
  /** Drag a structure to turn it in perspective: as a flat sheet, or (`real`) its true 3-D shape (perspective.ts). */
  | { kind: 'perspective'; real: boolean }
  /** Click a single bond for its Newman projection: the end clicked nearer is in front (newman.ts). */
  | { kind: 'newman' }
  /** Frames ▸ Freeform: a line through points clicked one after another (drag a point out to curve through it). */
  | { kind: 'pen' }
  /** Ink: the Pen and the Highlighter draw freehand, the ink eraser takes lines of ink only. */
  | { kind: 'ink'; ink: InkPen | 'eraser' };

/** Marks put on atoms for mechanisms: a lone pair, a radical's dot, a circled charge, δ+ / δ−, or an orbital's single lobe. */
/** Is this symbol a lone pair, as two dots or a bar? */
const isPairKind = (kind: SymbolKind): kind is 'LonePair' | 'LonePairBar' => kind === 'LonePair' || kind === 'LonePairBar';

export type SymbolKind = 'LonePair' | 'LonePairBar' | 'Electron' | 'CirclePlus' | 'CircleMinus' | 'DeltaPlus' | 'DeltaMinus' | 'RadicalCation' | 'RadicalAnion' | 'Plus' | 'Minus' | 'Lobe';

/** The points of attachment there are commands for: a wavy bond, a star, a numbered diamond and a polymer bead. */
export type AttachKind = 'Wavy' | 'Star' | 'Numbered' | 'PolymerBead';

/** How a new arrow looks (everything else is the document's default). */
export type ArrowStyle = Partial<Pick<Arrow, 'headStyle' | 'tailStyle' | 'headType' | 'line' | 'noGo' | 'noGoKind' | 'dipole' | 'equilibrium' | 'sweep' | 'elbow' | 'from' | 'to' | 'bez' | 'ellipse' | 'pin'>> & {
  /** An S-shaped curved arrow (two bends). */
  s?: boolean;
  /** Two shafts and an open head (⇒). */
  retro?: boolean;
  /** A connector: its ends stick to shapes' connection points, and it isn't snapped to 15° steps. */
  connector?: boolean;
};

/** New arrows' line width and head length and width, in points (null: from the drawing style). */
export interface ArrowLook { width: number | null; headLength: number | null; headWidth: number | null }

/** How a new shape looks. */
export type ShapeStyle = Partial<Omit<Shape, 'id' | 'kind' | 'x1' | 'y1' | 'x2' | 'y2'>> & { kind: 'line' | 'rect' | 'oval' | 'geo' };

export const TOOLS: Record<string, Tool> = {
  select: { kind: 'select' },
  lasso: { kind: 'select', lasso: true },
  eraser: { kind: 'eraser' },
  element: { kind: 'element' },
  fragment: { kind: 'fragment' },
  perspective: { kind: 'perspective', real: false },
  'perspective-3d': { kind: 'perspective', real: true },
  newman: { kind: 'newman' },
  'bond-single': { kind: 'bond', order: 1, display: 'solid' },
  'bond-double': { kind: 'bond', order: 2, display: 'solid' },
  'bond-double-dash': { kind: 'bond', order: 2, display: 'solid', line2: 'dash' },
  'bond-triple-dash': { kind: 'bond', order: 3, display: 'solid', line2: 'dash' },
  'bond-double-bold': { kind: 'bond', order: 2, display: 'solid', line2: 'bold' },
  'bond-double-hash': { kind: 'bond', order: 2, display: 'solid', line2: 'hash' },
  'bond-either': { kind: 'bond', order: 2, display: 'wavy' },
  'bond-aromatic': { kind: 'bond', order: 1.5, display: 'solid' },
  'bond-triple': { kind: 'bond', order: 3, display: 'solid' },
  'bond-quadruple': { kind: 'bond', order: 4, display: 'solid' },
  'bond-dative': { kind: 'bond', order: 1, display: 'dative' },
  'bond-hapto': { kind: 'bond', order: 1, display: 'solid', hapto: true },
  'bond-wedge': { kind: 'bond', order: 1, display: 'wedge' },
  'bond-hashWedge': { kind: 'bond', order: 1, display: 'hashWedge' },
  'bond-hollowWedge': { kind: 'bond', order: 1, display: 'hollowWedge' },
  'bond-wavyWedge': { kind: 'bond', order: 1, display: 'wavyWedge' },
  'bond-hydrogen': { kind: 'bond', order: 1, display: 'hydrogen' },
  'bond-ionic': { kind: 'bond', order: 1, display: 'ionic' },
  'bond-variable': { kind: 'bond', order: 1, display: 'solid', variable: true },
  'bond-hash': { kind: 'bond', order: 1, display: 'hash' },
  'bond-bold': { kind: 'bond', order: 1, display: 'bold' },
  'bond-dash': { kind: 'bond', order: 1, display: 'dash' },
  'bond-partial': { kind: 'bond', order: PARTIAL, display: 'dash' },
  'bond-wavy': { kind: 'bond', order: 1, display: 'wavy' },
  chain: { kind: 'chain' },
  'ring-3': { kind: 'ring', size: 3, aromatic: false },
  'ring-4': { kind: 'ring', size: 4, aromatic: false },
  'ring-5': { kind: 'ring', size: 5, aromatic: false },
  'ring-6': { kind: 'ring', size: 6, aromatic: false },
  'ring-7': { kind: 'ring', size: 7, aromatic: false },
  'ring-8': { kind: 'ring', size: 8, aromatic: false },
  'ring-benzene': { kind: 'ring', size: 6, aromatic: true },
  'ring-cp': { kind: 'ring', size: 5, aromatic: true },
  text: { kind: 'text' },
  arrow: { kind: 'arrow', style: {} },
  'arrow-dashed': { kind: 'arrow', style: { line: 'dashed' } },
  'arrow-hollow': { kind: 'arrow', style: { headType: 'hollow' } },
  'arrow-bold': { kind: 'arrow', style: { line: 'bold' } },
  'arrow-open': { kind: 'arrow', style: { headType: 'angle' } },
  'arrow-double': { kind: 'arrow', style: { tailStyle: 'full' } },
  'arrow-equilibrium': { kind: 'arrow', style: { headStyle: 'halfLeft', tailStyle: 'halfLeft', equilibrium: true } },
  'arrow-retro': { kind: 'arrow', style: { headType: 'angle', retro: true } },
  'arrow-nogo': { kind: 'arrow', style: { noGo: true } },
  'arrow-nogo-hash': { kind: 'arrow', style: { noGo: true, noGoKind: 'hash' } },
  'arrow-dipole': { kind: 'arrow', style: { dipole: true } },
  'arrow-curved': { kind: 'arrow', style: { sweep: 120 * DEG } },
  'arrow-fishhook': { kind: 'arrow', style: { sweep: 120 * DEG, headStyle: 'halfLeft' } },
  'arrow-s': { kind: 'arrow', style: { sweep: 120 * DEG, s: true } },
  'arrow-s-fishhook': { kind: 'arrow', style: { sweep: 120 * DEG, s: true, headStyle: 'halfLeft' } },
  connector: { kind: 'arrow', style: { connector: true } },
  'connector-elbow': { kind: 'arrow', style: { connector: true, elbow: true } },
  'shape-rect': { kind: 'shape', shape: { kind: 'rect' }, from: 'corner' },
  'shape-rect-rounded': { kind: 'shape', shape: { kind: 'rect', rounded: true }, from: 'corner' },
  'shape-rect-shadow': { kind: 'shape', shape: { kind: 'rect', shadow: true }, from: 'corner' },
  'shape-rect-rounded-shadow': { kind: 'shape', shape: { kind: 'rect', rounded: true, shadow: true }, from: 'corner' },
  'shape-rect-dashed': { kind: 'shape', shape: { kind: 'rect', dashed: true }, from: 'corner' },
  'shape-circle': { kind: 'shape', shape: { kind: 'oval' }, from: 'center' },
  'shape-circle-filled': { kind: 'shape', shape: { kind: 'oval', filled: true }, from: 'center' },
  'shape-oval': { kind: 'shape', shape: { kind: 'oval' }, from: 'corner' },
  'shape-oval-shadow': { kind: 'shape', shape: { kind: 'oval', shadow: true }, from: 'corner' },
  'shape-line': { kind: 'shape', shape: { kind: 'line' }, from: 'corner' },
  'shape-line-dashed': { kind: 'shape', shape: { kind: 'line', dashed: true }, from: 'corner' },
  'shape-line-bold': { kind: 'shape', shape: { kind: 'line', bold: true }, from: 'corner' },
  'shape-line-dotted': { kind: 'shape', shape: { kind: 'line', dashed: true, dotted: true }, from: 'corner' },
  'shape-freeform': { kind: 'pen' },
  'ink-pen': { kind: 'ink', ink: 'pen' },
  'ink-highlighter': { kind: 'ink', ink: 'highlighter' },
  'ink-eraser': { kind: 'ink', ink: 'eraser' },
  'bracket-square': { kind: 'bracket', bracket: 'square' },
  'bracket-round': { kind: 'bracket', bracket: 'round' },
  'bracket-curly': { kind: 'bracket', bracket: 'curly' },
  'bracket-ts': { kind: 'bracket', bracket: 'square', form: 'ts' },
  'bracket-left': { kind: 'bracket', bracket: 'square', form: 'left' },
  'bracket-right': { kind: 'bracket', bracket: 'square', form: 'right' },
  'bracket-round-left': { kind: 'bracket', bracket: 'round', form: 'left' },
  'bracket-round-right': { kind: 'bracket', bracket: 'round', form: 'right' },
  'bracket-curly-left': { kind: 'bracket', bracket: 'curly', form: 'left' },
  'bracket-curly-right': { kind: 'bracket', bracket: 'curly', form: 'right' },
  'sym-plain-plus': { kind: 'symbol', symbol: 'Plus' },
  'sym-plain-minus': { kind: 'symbol', symbol: 'Minus' },
  'sym-hdot': { kind: 'hdot', mark: 'dot' },
  'sym-hdash': { kind: 'hdot', mark: 'dash' },
  'attach-point-numbered': { kind: 'attach', attach: 'Numbered' },
  'attach-point-star': { kind: 'attach', attach: 'Star' },
  'attach-point-bead': { kind: 'attach', attach: 'PolymerBead' },
  'attach-point-wavy': { kind: 'attach', attach: 'Wavy' },
  'sym-lonepair': { kind: 'symbol', symbol: 'LonePair' },
  'sym-lonepairbar': { kind: 'symbol', symbol: 'LonePairBar' },
  'sym-radical': { kind: 'symbol', symbol: 'Electron' },
  'sym-plus': { kind: 'symbol', symbol: 'CirclePlus' },
  'sym-minus': { kind: 'symbol', symbol: 'CircleMinus' },
  'sym-delta-plus': { kind: 'symbol', symbol: 'DeltaPlus' },
  'sym-delta-minus': { kind: 'symbol', symbol: 'DeltaMinus' },
  'sym-radical-cation': { kind: 'symbol', symbol: 'RadicalCation' },
  'sym-radical-anion': { kind: 'symbol', symbol: 'RadicalAnion' },
  'sym-dagger': { kind: 'mark', text: '†' },
  'sym-ddagger': { kind: 'mark', text: '‡' },
  'sym-lobe': { kind: 'symbol', symbol: 'Lobe' },
};
for (const t of TEMPLATES) TOOLS[`tpl-${t.id}`] = { kind: 'template', id: t.id };
for (const [id, now] of OLD_TEMPLATE_IDS) TOOLS[`tpl-${id}`] = { kind: 'template', id: now };

export type Hit =
  | { kind: 'atom'; id: number }
  | { kind: 'bond'; id: number }
  | { kind: 'caption'; id: number }
  | { kind: 'arrow'; id: number }
  | { kind: 'shape'; id: number }
  | null;

/** Colour and name for each role of a reaction step, when the arrow is selected. */
const ROLE_LOOK: Record<Role, [string, string]> = {
  reactants: ['#2f6fde', 'starting material'], products: ['#16955a', 'product'], above: ['#c47a00', 'above'], below: ['#c47a00', 'below'],
};
/** The step number on each arrow while every role shows: Canvas mode's accent (its teal unless changed). */
let ROLE_BADGE = '#0e7c93';

/**
 * Each step's number within its own scheme: steps that share a starting material or product are
 * one scheme, numbered from 1 in the order given (reading order), so separate schemes on one page
 * each start at 1.
 */
/**
 * The steps a sequence clicked in reading order makes: each arrow takes the things clicked since
 * the arrow before it (or the start) as its starting materials, and those up to the next arrow
 * (or the end) as its products, so a structure between two arrows is the product of the first
 * and the starting material of the second.
 */
export function linkedSteps(seq: ({ arrow: number } | { item: Item })[]): { arrow: number; before: Item[]; after: Item[] }[] {
  const runs: Item[][] = [[]];
  const arrows: number[] = [];
  for (const t of seq) {
    if ('arrow' in t) { arrows.push(t.arrow); runs.push([]); } else runs[runs.length - 1].push(t.item);
  }
  return arrows.map((arrow, i) => ({ arrow, before: runs[i], after: runs[i + 1] }));
}

/**
 * Each step's number within its scheme (steps joined through a structure count as one scheme, so
 * separate schemes on a page each start at 1), counting on along the chemistry.
 */
export function stepNumbers(steps: { roles: StepRoles }[], find: (ref: string) => Item | undefined): number[] {
  // schemes: steps joined through a structure one makes or starts from
  const root = steps.map((_, i) => i);
  const top = (i: number): number => (root[i] === i ? i : (root[i] = top(root[i])));
  const owner = new Map<Item, number>();
  const makers = new Map<Item, number[]>();
  steps.forEach(({ roles }, i) => {
    for (const ref of [...roles.reactants, ...roles.products]) {
      const it = find(ref);
      if (!it) continue;
      const j = owner.get(it);
      if (j === undefined) owner.set(it, i);
      else root[top(i)] = top(j);
    }
    for (const ref of roles.products) { const it = find(ref); if (it) makers.set(it, [...(makers.get(it) ?? []), i]); }
  });
  // within a scheme, a step comes after the steps that make its starting materials (so a scheme
  // that snakes back right to left, or turns down a column, counts on along the chemistry), and
  // steps at the same depth (branches) in the order given
  const depth = steps.map(() => -1);
  const open = new Set<number>();
  const depthOf = (i: number): number => {
    if (depth[i] >= 0) return depth[i];
    if (open.has(i)) return 0; // (a cycle)
    open.add(i);
    let d = 0;
    for (const ref of steps[i].roles.reactants) {
      const it = find(ref);
      for (const j of (it && makers.get(it)) || []) if (j !== i) d = Math.max(d, depthOf(j) + 1);
    }
    open.delete(i);
    return (depth[i] = d);
  };
  const order = steps.map((_, i) => i).sort((a, b) => depthOf(a) - depthOf(b) || a - b);
  const count = new Map<number, number>();
  const out = steps.map(() => 0);
  for (const i of order) { const r = top(i), n = (count.get(r) ?? 0) + 1; count.set(r, n); out[i] = n; }
  return out;
}

export interface Selection {
  atoms: Set<number>;
  bonds: Set<number>;
  captions: Set<number>;
  arrows: Set<number>;
  shapes: Set<number>;
  /**
   * Bonds taken out of the selection by Shift+click though both their atoms are still selected:
   * a copy leaves them out, as Delete leaves them in the drawing (copiedIds). Only on a selection
   * made for a copy (Editor.copySelection); the editor's own selection keeps them in its notes.
   */
  leftOut?: Set<number>;
  /** What Cut takes away, and nothing else: a plain frame without what it is drawn round, which stays (cutTargets, copiedIds). */
  exact?: true;
}

/** The selection an undo step keeps on each side of it (Doc.markStep), for Undo and Redo to put back. */
interface SelMark { kind: 'sel'; sel: Selection }

const copySel = (s: Selection): Selection => ({ atoms: new Set(s.atoms), bonds: new Set(s.bonds), captions: new Set(s.captions), arrows: new Set(s.arrows), shapes: new Set(s.shapes) });

/** How long Flatten chosen again flattens a structure it kept the depth of: a little longer than its notice shows. */
const FLATTEN_AGAIN_MS = 15000;

/** Text that is only an atom or a group label: Br, OMe, CO2Me, NHBoc (no spaces, not a number). */
function isAtomText(text: string): boolean {
  if (!text || text.length > 12 || /\s/.test(text) || /^[\d.,]+$/.test(text) || !/^[A-Z(]/.test(text)) return false;
  return (elementNumber(text) ?? 0) > 0 || labelGraph(text, 1) !== null;
}

/** Small Unicode digits and signs as they are on the line. */
const plainScripts = (t: string): string => t.replace(/[₀-₉⁰¹²³⁴-⁹⁺⁻]/g, (c) => '01234567890123456789+-'[SMALL.indexOf(c)]);
/**
 * An element with its mass number raised before it, its hydrogens or deuteriums and its charge (¹³CH₃, ¹³CD₃, ¹⁸O⁻, ⁵⁷Fe³⁺): that number and the rest; null
 * for any other text. `charge`: that of an ion whose text on the line would be a group's, for which a mass number says that it is the element: ²²⁵Ac³⁺ is
 * actinium's and no acetyl (Ac3+), ¹⁵N³⁻ a nitride and no azide (N3-).
 */
function massAndLabel(text: string): { mass: number; label: string; charge?: number } | null {
  const m = /^([⁰¹²³⁴-⁹]{1,3})((?:[A-Z][a-z]?)(?:H[₂-₉2-9]?(?:D[₂-₉2-9]?)?|D[₂-₉2-9]?(?:H[₂-₉2-9]?)?)?(?:[²³⁴-⁹]?[⁺⁻]|[+\-−]|[2-9]\+)?)$/.exec(text.trim());
  if (!m) return null;
  const mass = Number(plainScripts(m[1])), ion = /^([A-Z][a-z]?)(?:([²³⁴-⁹])([⁺⁻])|([2-9])\+)$/.exec(m[2]);
  // (with the number on the line only a metal's, ¹⁴¹Pr3+: ¹⁵N3- may be azide, and ¹⁸O2+ two atoms)
  if (ion && (ion[4] ? isMetal(elementNumber(ion[1]) ?? 0) : plainFormula(m[2]) === m[2] || ion[1] === 'Ar')) return { mass, label: ion[1], charge: Number(plainScripts(ion[2] ?? ion[4])) * (ion[3] === '⁻' ? -1 : 1) };
  if (/[²³⁴-⁹][⁺⁻]$/.test(m[2]) && plainFormula(m[2]) === m[2] || ion?.[4] || /[2-9]{2}\+$/.test(m[2])) return null;
  return { mass, label: plainScripts(m[2]) };
}
const SMALL = '₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻';
/**
 * Whether the one lowered digit before a label's sign, a count (O₂- and O₂− are superoxide: IUPAC Red Book 2005, Table IX), is read as
 * the charge's once it is on the line, `plain` (O2-, oxide). Not the last of several lowered digits, SO₄₂-: no sulfate has 42 oxygens.
 * Nor the charge of a metal alone, lowered by mistake, Ca₂+ and Au₃+: no such ion has two or three of its atoms and one charge
 * (but mercury has pairs, Hg₂²⁺, so Hg₂+ is left as typed, and so is a charge that a metal of one charge hasn't, Al₂+).
 */
function countReadAsCharge(label: string, plain: string): boolean {
  const metal = /^([A-Z][a-z]?)\d\+$/.exec(plain);
  const only = metal && (FIXED_CATIONS[metal[1]] ?? (metal[1] === 'Al' ? 3 : undefined));
  if (metal && metal[1] !== 'Hg' && isMetal(elementNumber(metal[1]) ?? 0) && (only === undefined || only === Number(plain.at(-2)))) return false;
  const signs = /[^\d₀-₉][₀-₉]([+\-−–]{1,9})$/.exec(label)?.[1].length;
  return !!signs && Math.abs(labelCharge(plain)) > signs;
}
/**
 * A label typed with Subscript on some of its characters (`lowered`, by their places): the count before its sign as a lowered
 * character of its own where it would be read as the charge's on the line (O2- with its 2 lowered is O₂-); any other label as it is.
 */
function withLoweredCount(text: string, lowered: (at: number) => boolean): string {
  const at = /\d[+\-−–]{1,9}$/.exec(text)?.index;
  if (at === undefined || !lowered(at)) return text;
  const own = text.slice(0, at) + SMALL[Number(text[at])] + text.slice(at + 1);
  return countReadAsCharge(own, text) ? own : text;
}
/**
 * A label pasted with small Unicode digits and signs (BH₄⁻, SO₄²⁻), as it is typed (BH4-, SO42-), where it reads as a formula so; any
 * other as it is, and one with raised digits anywhere but in its charge (C²H₃, O¹³CH₃, PR¹₂, R¹), which are no counts. A metal
 * whose symbol is a group's name too (Pr³⁺, Ac³⁺) stays raised: ionOfOne reads it so, and Pr3+ is a propyl.
 */
function plainFormula(text: string): string {
  const t = text.trim();
  if (!/^[^⁰¹²³⁴-⁹⁺⁻₊₋]+(?:[⁰¹²³⁴-⁹]{0,2}[⁺⁻])?$/.test(t) || !/[₀-₉⁺⁻]/.test(t) || /^R\d?[⁰¹²³⁴-⁹⁺⁻]/.test(t)) return text;
  if (NICKNAMES[/^[A-Za-z]*/.exec(t)![0]] && /^[A-Za-z]+[⁰¹²³⁴-⁹]+[⁺⁻]$/.test(t)) return text;
  const plain = plainScripts(t), g = labelGraph(plain) || labelGraph(plain, 1);
  // (one read as a count or another charge once it is typed on the line isn't what it says: N³⁻ is no azide, O₂⁻ no oxide)
  const said = /([⁰¹²³⁴-⁹]*)([⁺⁻])$/.exec(t), charge = said ? (said[2] === '⁺' ? 1 : -1) * (said[1] ? Number(plainScripts(said[1])) : 1) : 0;
  if (countReadAsCharge(t, plain)) return text;
  return g && (!said || netCharge(g) === charge) ? plain : text;
}

/**
 * Whether the charge at a label's end (labelCharge) is all the charge it writes: as it is read joined or on its own (Pr3+ is a
 * propyl joined, praseodymium's ion alone), or for one read in neither way (SO4 2-, O₂⁻), with no sign before that charge.
 */
function saysWholeCharge(text: string, charge: number): boolean {
  const reads = [labelGraph(text, 1), labelGraph(text, 0)].filter((g) => !!g);
  if (reads.length) return reads.some((g) => netCharge(g) === charge);
  // (its text without that charge is a formula: not a word ending in a hyphen)
  const body = text.trim().replace(/(?:\s\d|[⁰¹²³⁴-⁹])?[+\-−–⁺⁻]{1,9}$/, '').trim();
  return !!body && !/[+\-−–⁺⁻]/.test(body) && !!labelGraph(plainScripts(body), 0);
}

/** Whether a name typed as a label is an element, alone or with its hydrogens, as applyLabel reads it: NH₂ and ¹³C too. */
export const typedElement = (name: string): boolean => isElementName(plainFormula(massAndLabel(name)?.label ?? name));

/** An S arrow drawn freely, its first bend to the side `side` (as addArrow counts it). */
const freeS = (side: number): Vec[] => [{ x: 0.25, y: -0.8 * side }, { x: 0.75, y: 0.8 * side }];

const emptySel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
/** Captions that can be picked (hidden ones are kept and saved, but not drawn or picked; nor the text of a hidden or locked figure, figureHeld). */
const visibleCaptions = (doc: Doc): number[] => { const held = figureHeld(doc).locked.captions; return [...doc.captions.values()].filter((c) => !c.hidden && !c.ole?.hidden && !held.has(c.id)).map((c) => c.id); };
/** Arrows that can be picked: not hidden in PowerPoint, nor part of a hidden or locked figure (figureHeld). */
const pickableArrows = (doc: Doc): number[] => { const held = figureHeld(doc).locked.arrows; return [...doc.arrows.values()].filter((r) => !r.ole?.hidden && !held.has(r.id)).map((r) => r.id); };
/** Shapes that can be picked or moved (not hidden or locked). */
const pickableShapes = (doc: Doc): number[] => [...doc.shapes.values()].filter((s) => !s.hidden && !s.ole?.hidden && !s.locked).map((s) => s.id);
/** Part of a ChemDraw object hidden in PowerPoint's Selection Pane (OleMark): not drawn, so not picked either. */
const oleHidden = (x: { ole?: { hidden?: boolean } }): boolean => !!x.ole?.hidden;
/** A bond of a hidden ChemDraw object (its atoms carry the mark). */
const bondOleHidden = (doc: Doc, b: Bond): boolean => !!doc.atoms.get(b.a1)?.ole?.hidden || !!doc.atoms.get(b.a2)?.ole?.hidden;
/** How quickly a second click must follow for a double-click (the usual system default). */
const DOUBLE_CLICK_MS = 500;

/** What the status bar's hints go by (Editor.statusState). */
export interface EditorStatus {
  /** The drag in hand, once it has moved ('none' when the button is up or it hasn't moved yet). */
  drag: HintState['drag'];
  /** The keys that change that drag: [key, what it does]. */
  dragKeys: [string, string][];
  /** The drag moves a copy (Ctrl was held at the press). */
  copying: boolean;
  /** An atom or bond has the keyboard highlight (hotkeys, Space, Tab and the arrow keys act on it). */
  highlight: 'atom' | 'bond' | null;
  /** How many atoms, bonds and other things (captions, arrows, shapes) are selected. */
  atoms: number;
  bonds: number;
  others: number;
  /** The selected atoms are whole structures (nothing bonded to them is left out). */
  whole: boolean;
  /** Two atoms or two bonds of two different structures are selected: Join (Ctrl+J) makes them one. */
  joinable: boolean;
  /** Part of one structure is selected: Space selects it whole. */
  partOfOne: boolean;
}

/** A copy of the drawing with some undrawn hydrogens drawn: how to measure it, and each hydrogen with its bond. */
interface HydrogenCopy { doc: Doc; m: Measure; made: ({ h: number; bond: number } | null)[] }

interface Drag {
  /** The way the lone pair points that a curved arrow is being drawn from, picked before it is drawn (pairGhosts), on the atom in `hit`. */
  ghost?: Vec;
  /** The undrawn hydrogen whose bond a curved arrow is being drawn from (hydrogenGhosts), on the atom in `hit`. */
  fromH?: UndrawnH;
  /** Pressed on that atom itself, not on one of its hydrogens: whichever of these lets the arrow leave across its bond is used. */
  fromAny?: Vec[];
  /** The lone pair to draw, once let go, for the arrow whose tail is being dragged onto an atom with none drawn. */
  pairFor?: PushArrow;
  /** The pointer that drags: no other one's moves or release count. */
  pointerId?: number;
  /** Something was selected when the button went down (a marquee rewrites the selection as it goes). */
  hadSel?: boolean;
  start: Vec; // doc coords
  startScreen: Vec;
  hit: Hit;
  button: number;
  moved: boolean;
  shift: boolean;
  /** Shift was held when the button went down (an arrow pressed so branches, however the keys are later); `shift` follows the keys in some drags. */
  pressShift?: boolean;
  alt: boolean;
  ctrl: boolean;
  /** Ctrl+drag: the atoms there were before the copy was made, which stay put (a table or diagram copied over them doesn't take them along). */
  stay?: ReadonlySet<number>;
  /** A drag that moves the selection: the repeat brackets that go with its structures, as they were round them when it began. */
  brackets?: readonly number[];
  /** A drag that moves the selection: the atoms its tables and diagrams held when it began. */
  contents?: ReadonlySet<number>;
  mode: 'none' | 'pan' | 'move' | 'marquee' | 'draw' | 'handle' | 'rotate' | 'text' | 'route' | 'pen' | 'reshape' | 'turn3d' | 'guide' | 'spot' | 'ink' | 'ink-erase';
  last: Vec;
  /** Drawing ink: the pen it is drawn with (its points are in `path`). */
  inkPen?: InkPen;
  /** A TLC plate's spot pressed (the plate not locked): dragging moves it up or down its lane, changing its Rf. */
  spot?: { frame: number; lane: number; index: number; at: Vec; /** An MO diagram's level instead (its place in the diagram's levels): dragging moves it up or down, a click adds an electron. */ mo?: number; /** A selected Energy Diagram's level: dragging moves its energy up or down on the page. */ energy?: { path: number; col: number; label: string; gAtY: (py: number, step?: number) => number }; /** A selected Energy Diagram's Max ΔG‡ or Overall ΔG double-arrow: dragging moves it along the X-axis. */ energySpan?: { kind: 'barrier' | 'overall' } };
  /** A press on a level's name in a selected MO diagram: let go without moving, it picks that level for the Side Panel. */
  moName?: { frame: number; level: number };
  panOrigin?: { ox: number; oy: number };
  /** The arrow or shape handle being dragged. */
  handle?: Handle;
  /** The arrow as it was when its bend, width or height handle was pressed: the whole drag is worked out from it. */
  arrow0?: Arrow;
  /** A text box being resized by a handle (Slides, Design): its frame and place when the drag began. */
  capFrom?: { frame: Rect; x: number; y: number; inBox?: Caption['inBox'] };
  /** A whole group being resized by a handle on its box: its members, its box and its text as they were when the drag began. */
  groupFrom?: { sel: Selection; box: Rect; sizing: GroupSizing; texts: GroupText[] };
  /** Pressed on a text box's border (Slides, Design): a drag moves it, a click selects it without typing. */
  border?: boolean;
  /** Where the pointer has been (which way a curved arrow is drawn bending). */
  path?: Vec[];
  /** Rotating the selection: what it looked like before, the centre, and the angle so far. */
  rot?: { snap: Snapshot; center: Vec; from: number; angle: number };
  /** Moving with smart guides: the selection's box when the move began, and what it lines up with. */
  guide?: { box: Rect; targets: GuideTarget[]; stops?: { xs: number[]; ys: number[] } };
  /** The selection's box where the move started (for snapping to the grid and drawing guides). */
  snapBox?: Rect;
  /** The selection's box where a move started, kept inside the page grid's fixed edges. */
  wallBox?: Rect;
  /** How far the selection has been moved so far. */
  applied?: Vec;
  /** Drawing a template: the ways it can go here, and which one is picked (Tab, or the pointer). */
  tpl?: { key: string; choices: TemplateChoice[]; index: number; manual: Vec | null };
  /** Format Painter: the click or box paints what it lands on. */
  paint?: boolean;
  /** Reshaping a curved arrow by its line: the arrow, its path when the drag began, and where along it it was grabbed. */
  reshape?: { id: number; pts: Vec[]; t: number };
  /** Pressed with a pen (stylus) rather than a mouse or finger. */
  pen?: boolean;
  /** Pressed on the charge sign an atom shows: dragging takes it off the atom's label as a sign of its own (freeCharge). */
  charge?: number;
  /** Moving an atom: the atom it has been dropped on, which it becomes one with at the lift (closing a ring). */
  joinTo?: number;
  /** Moving the end atom of a bond on its own: it swings round the atom at the other end, keeping the bond's length (Alt: any length). */
  pivot?: { id: number; about: Vec; r: number } | null;
  /** Turning structures in perspective (the Perspective tools). */
  persp?: PerspDrag;
  /** A guide being dragged: which, and by its middle or one of its lines. */
  guideGrab?: { index: number; part: 'middle' | 'x' | 'y' };
  /** The guides as they were when the drag of one began (it is one step of Undo when let go). */
  guideFrom?: CanvasGuides | null;
  /** Moving with guides: the grabbed atom's (or bond end's) place where the move began. */
  grabbed?: Vec;
}

/** A drag with a Perspective tool: the structures, once ready (a 3-D shape may be building), and the drag so far in screen pixels. */
/** A 3-D Rotation being tried out (Editor.previewTurn). */
export interface TurnPreview {
  /** Why a structure turns flat when its 3-D shape was asked for. */
  notes: string[];
  /** Turn by these angles (degrees) from where the structures were; returns how many stereocenters can't be drawn so they read right. */
  set(x: number, y: number, z: number): number;
  keep(): void;
  cancel(): void;
}

interface PerspDrag {
  real: boolean;
  /** A tilt handle of the selection box: only the drag down (about X) or across (about Y) counts. */
  axis?: 'x' | 'y';
  ready: Prepared | null;
  begun: boolean;
  dx: number;
  dy: number;
  shift: boolean;
  /** Stereocentres that can't be drawn so they read right at the angle reached. */
  unshown: number;
  /** "Building…" has been said. */
  told: boolean;
}

/** One way a template can go: where its atoms land, and which are shared with the drawing. */
interface TemplateChoice {
  pl: Placement;
  existing: Map<number, number>;
  bondFrom?: number;
  scale?: number;
  noMerge?: boolean;
  /** Drawn bond ends the template moves (see PlaceOptions.move). */
  move?: Set<number>;
  /** Depths for a 3-D fusion (see PlaceOptions.depth, atomDepth). */
  depth?: number[];
  atomDepth?: Map<number, number>;
  /** Shown while choosing (trans-fused, cis-fused). */
  note?: string;
}

let PREVIEW = '#2f6fdf';
/** How far (screen pixels) the selection box's tilt handles sit either side of its rotate handle. */
const TILT_GAP = 20;

/**
 * Colours of the marks drawn over the page. With View > Reading Mode on, the marks go through the
 * page's colour filter too (so text being typed shows in the ink colour), which turns lightness
 * round: these are picked to come out bright and clear on the dark page.
 */
const marksIn = (light: [number, number, number], dark: [number, number, number]) => {
  const a = (c: [number, number, number], o: number) => `rgba(${c.join(', ')}, ${o})`;
  return {
    light: { selFill: a(light, 0.18), selLine: a(light, 0.35), hot: a(light, 0.28), box: a(light, 0.55), hover: a(light, 0.7), marquee: '#333', next: '#19a34a' },
    dark: { selFill: a(dark, 0.34), selLine: a(dark, 0.6), hot: a(dark, 0.5), box: a(dark, 0.9), hover: a(dark, 0.95), marquee: '#000', next: '#0b6b2f' },
  };
};
const BLUE_MARKS = marksIn([40, 120, 255], [0, 70, 190]);
let MARKS = BLUE_MARKS;

/**
 * Draw the selection, hover and drawing previews in `hex` (Canvas mode's teal, so the marks
 * match the mode's accent), or in the usual blue (null).
 */
export function setMarkTint(hex: string | null): void {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) {
    MARKS = BLUE_MARKS;
    PREVIEW = '#2f6fdf';
    ROLE_BADGE = '#0e7c93';
    return;
  }
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  // the Reading Mode page turns lightness round, so its marks are a darker shade that comes out bright
  const dark = c.map((v) => Math.round(v * 0.55)) as [number, number, number];
  MARKS = marksIn(c, dark);
  PREVIEW = hex;
  ROLE_BADGE = hex;
}

const placesBox = (doc: Doc, ids: Iterable<number>): Rect | null => {
  let box: Rect | null = null;
  for (const id of ids) { const a = doc.atoms.get(id); if (a) box = box ? { x1: Math.min(box.x1, a.x), y1: Math.min(box.y1, a.y), x2: Math.max(box.x2, a.x), y2: Math.max(box.y2, a.y) } : { x1: a.x, y1: a.y, x2: a.x, y2: a.y }; }
  return box;
};

/** A structure shown in place of one that is drawn (Editor.showInPlace). */
export interface InPlace {
  doc: Doc;
  /** What it is shown instead of. */
  atoms: ReadonlySet<number>;
  shapes: ReadonlySet<number>;
  /** Places to light up behind it, and atoms of it to ring. */
  glow: readonly Rect[];
  ring: readonly number[];
  label: string;
  /** What the label goes under. */
  box: Rect;
  paint: (ctx: CanvasRenderingContext2D, doc: Doc) => void;
}

/** A highlight setting the Chemistry menu and Highlight toolbox turn on and off. */
export type HighlightToggle = 'smooth' | 'centre' | 'soft' | 'shadow' | 'glow' | 'outline';

/** The figures drawn from data that a frame holds together, by what their frame has. */
type FigureSort = 'smart' | 'energy' | 'plate' | 'newman' | 'torsion' | 'diagram';
/** Each thing in a figure of one sort, to the figure's frame. */
type FigureOwners = Record<'caption' | 'arrow' | 'shape' | 'atom', Map<number, number>>;

export class Editor {
  tool: Tool = TOOLS['bond-single'];
  toolName = 'bond-single';
  sel: Selection = emptySel();
  /** How many Haworth rings the last flip turned round (flip, Preserve Stereochemistry; haworth.ts). */
  lastFlipHaworths = 0;
  /** Whether the last Flip, Preserve Stereochemistry left a chiral axis reversed that no wedge could show as it was (part of a structure flipped). */
  lastFlipAxisLost = false;
  hover: Hit = null;
  /** Where the pointer is, in document coordinates. */
  pointer: Vec = { x: 0, y: 0 };
  /**
   * A highlight set by the keyboard or by drawing (a new atom, or one reached with the arrow
   * keys). It holds while the mouse stays still, and gives way to the mouse once it moves
   * (or, with `stickyHotspot`, stays when the mouse moves into empty space, as in ChemDraw,
   * and gives way when the mouse rests on something else).
   */
  private get keyHot(): Hit { return this.keyHotNow; }
  private set keyHot(h: Hit) {
    const was = this.keyHotNow;
    this.keyHotNow = h;
    // the status bar's hints follow the highlight (Space or Tab selects its molecule)
    if (was?.kind !== h?.kind) this.onStatus();
  }
  private keyHotNow: Hit = null;
  /** What the mouse pointed at when the keyboard highlight was set. */
  private keyHotHover: Hit = null;
  /** Where the mouse was on screen when the keyboard highlight was set. */
  private keyHotAt: Vec | null = null;
  /** Where the mouse last was on screen (null before it has moved over the drawing). */
  private lastClient: Vec | null = null;
  /** How far, in screen pixels, the mouse moves before it takes over from the keyboard highlight (a nudge of the hand doesn't). */
  static readonly FOLLOW_PX = 4;
  /**
   * Waiting for the mouse to rest on something new before that takes over from the keyboard
   * highlight (passing over a bond on the way out doesn't take it).
   */
  private takeover: ReturnType<typeof setTimeout> | null = null;
  /** Preferences from the settings file. */
  /** With one reaction arrow selected, outline what its starting materials, products and conditions are. */
  showRoles = true;
  /** Every reaction step's roles shown at once, each arrow numbered (Show Reaction Roles, as Word's Show/Hide ¶). */
  showAllRoles = false;
  /**
   * Enter finishes typing and Alt+Enter starts a new line (Settings ▸ Preferences; main.ts knows
   * the mode): for text from the Text tool ('text'), or text in a shape, a table cell or a
   * slide's title and text placeholders ('other').
   */
  enterFinishesText: (what: 'text' | 'other') => boolean = () => false;

  options = {
    /** After 1 or 0 on the atom under the mouse, the highlight stays there (ChemDraw). */
    keepHotspotOnBond: true,
    /** A highlight set by a key stays when the mouse moves into empty space, as in ChemDraw; off, it follows the mouse once it moves. */
    stickyHotspot: false,
    /** New bonds are one bond length long, unless Alt is held (Ctrl+L). */
    fixedLength: true,
    /** New bonds point in fixed degree steps, unless Alt is held (Ctrl+E). */
    fixedAngles: true,
    /** Degree increment when fixedAngles is on or Shift is held (10°, 15° default, or 30°). */
    snapAngleStep: 15 as 10 | 15 | 30,
    /** Show Terminal Methyls writes them as CH3 or as Me (Chemistry > Terminal Methyls as …). */
    methylStyle: 'Me' as MethylStyle,
    /** + and − on an atom give a charge in a circle (⊕, ⊖) rather than a plain sign in the label (Edit ▸ Settings). */
    circledCharges: false,
    /** A click on something in a group selects the whole group, or just that thing (Edit ▸ Settings). */
    groupClick: 'group' as 'group' | 'item',
    /** Selecting part of a group outlines the whole group (Edit ▸ Settings). */
    groupOutline: true,
    /** Mechanism arrows left running into something by a change find their own way round (Edit ▸ Settings). */
    rerouteArrows: true,
    /** Draw Next Intermediate and Check Arrows are offered (Edit ▸ Settings). */
    arrowProducts: true,
    /** A stylus always draws ink, whatever tool is picked (Draw ▸ Pen Always Draws Ink); mouse and finger keep the tool. */
    penInk: false,
  };
  /** The Highlighter colors the text, atoms and bonds it is drawn over (Snap to Text). */
  inkSnap = false;
  /** How the Pen and the Highlighter draw (Draw tab), each with its own color, thickness and transparency. */
  inkLooks: InkLooks = defaultInkLooks();
  /** The one of the two picked last: what a stylus draws with while it always draws ink. */
  private inkPen: InkPen = 'pen';
  /**
   * New arrows' line width and head size, in points, apart from the bonds' line width (the
   * drawing style's, Drawing Style ▸ Reaction arrows); null for the usual: the style's line
   * width, and a head ten line widths long and 2.5 wide.
   */
  get arrowLook(): ArrowLook {
    const s = this.doc.style;
    return { width: s.arrowWidth ?? null, headLength: s.arrowHeadLength ?? null, headWidth: s.arrowHeadWidth ?? null };
  }
  /** The line width new arrows get. */
  arrowWidth(): number { return this.arrowLook.width ?? this.doc.style.lineWidth; }
  /** Tell the person something in the status bar. */
  say: (msg: string) => void = () => {};
  /** The angle and length beside the pointer while drawing, and the modifier keys' hints (Settings ▸ Preferences). */
  aids: CursorAidPrefs = { ...DEFAULT_CURSOR_AIDS };
  /** The modifier keys held now (for the hints beside the pointer). */
  private mods: Mods = { shift: false, alt: false, ctrl: false };
  /** Run a menu command by name; false when it doesn't apply, so the key does nothing. */
  runCommand: (name: string) => boolean = () => false;
  /** The Choose Nickname list, for =. */
  onNickname: (atomId: number) => void = () => {};
  /** Show the Style panel for what was just selected, for /. */
  onProperties: () => void = () => {};
  /** A double-click on an energy diagram: open its numbers (the frame's id). */
  onEnergy: (id: number) => void = () => {};
  /** A double-click on a TLC plate or gel: open its lanes (the frame's id). */
  onPlate: (id: number) => void = () => {};
  /** A double-click on an orbital (its parts selected): the Edit Orbital window. */
  onOrbital: () => void = () => {};
  /** The single-lobe button's phases and length (in bond lengths): those last picked in the Orbital window. */
  lobeLook: () => { look: OrbitalLook; style?: OrbitalStyle; size: number; flip: boolean; colours?: [string, string] } = () => ({ look: 'shaded', size: 1.1, flip: false });
  /** A double-click on a diagram away from its words: open its text and look (the frame's id). */
  onDiagram: (id: number) => void = () => {};
  /** A chart (on a slide or drawing) was double-clicked: open its data and settings. */
  onChart: (id: number) => void = () => {};
  /** Double-click on a video or sound: its Playback settings. */
  onMedia: (id: number) => void = () => {};
  /** An equation (on a slide or design) was double-clicked: open the equation window. */
  onEquation: (id: number) => void = () => {};
  private drag: Drag | null = null;
  /** Something is being dragged (moved, rotated or resized) right now. */
  get dragging(): boolean { return !!this.drag?.moved; }
  /** Text is being typed into a caption or label. */
  captionOpen(): boolean { return !!this.captionEd?.isOpen; }
  /**
   * Esc has something to let go of here first: a selection, a drag, text being typed, the
   * keyboard highlight left on the atom last drawn, a path being drawn through points, or a crop.
   */
  escapeHasWork(): boolean {
    const s = this.sel;
    return !!(s.atoms.size || s.bonds.size || s.captions.size || s.arrows.size || s.shapes.size) || this.dragging || this.captionOpen()
      || this.hotNow() || this.route !== null || this.pen !== null || this.cropping !== null;
  }

  /** The keyboard highlight is on an atom or bond of this drawing. */
  private hotNow(): boolean {
    const k = this.keyHot;
    return !!k && this.pickableHit(k);
  }
  private needScene = true;
  /** The next scene is painted whole in one frame (a slide just shown), not tile by tile over several. */
  private wholeScene = false;
  private needOverlay = true;
  private frameQueued = false;
  private inputTs = 0;
  /** Input-to-paint times for the speed readout (ms). */
  latencies: number[] = [];
  /** The pen's moves lately while pressed, for the speed readout: when, how many points each
   * brought (-1: the browser doesn't give them), and how long the editor took over it (ms). */
  penMoves: { t: number; n: number; ms: number }[] = [];
  /** How long each paint took while a press was dragging (ms), and when it was. */
  dragFrames: { t: number; ms: number }[] = [];
  onChange: () => void = () => {};
  /** The wheel went on past a slide's bottom (1) or top (-1) edge: go to the next or previous slide; true when it did (null: the wheel stops at the edge). */
  onScrollPast: ((dir: 1 | -1) => boolean) | null = null;
  private slideFlip = new SlideFlip();
  /** A right click on the drawing (not a right-button drag, which pans). */
  onContextMenu: (e: MouseEvent) => void = () => {};
  private pendingContext: MouseEvent | null = null;
  private rightDragged = false;
  onFrame: () => void = () => {};
  /** Drawn on the overlay before the marks, in points (the tint outside the drawing). */
  underlay: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  /** Draws on the overlay above the selection and every other mark (e.g. predicted NMR labels). */
  overlayTop: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  onToolChange: (name: string) => void = () => {};
  /** Show a hint for the step in hand in the status bar (empty: the tool's own hint again). */
  onHint: (text: string) => void = () => {};
  /** The status bar's hints may have changed: a drag began or ended, or the keyboard highlight came or went (see statusState). */
  onStatus: () => void = () => {};
  /** A message for the person, shown for a few seconds (ms). */
  onNotice: (text: string, ms?: number) => void = () => {};
  /** The 3-D builder and compound check behind the 3-D Perspective tool (none: it turns structures flat). */
  perspectiveHost: PerspectiveHost | null = null;
  /** The fragmentation tool drew a line from p to q across these bonds (the app works out the masses). */
  onFragment: (p: Vec, q: Vec, bonds: number[]) => void = () => {};
  /** The Newman tool clicked a bond (`front`: the end clicked nearer). */
  onNewman: (bond: number, front: number) => void = () => {};
  /** A Newman projection double-clicked (its frame), to open its window again. */
  onNewmanEdit: (frame: number) => void = () => {};
  /** A torsional energy chart double-clicked (its frame): change its look. */
  onTorsionEdit: (frame: number) => void = () => {};
  /** Linked Newman projections whose structure just changed (their frames), to be worked out again. */
  onNewmanStale: (frames: number[]) => void = () => {};
  /** The atom most recently drawn or changed (its structure is analysed when nothing is selected). */
  lastEdited: number | null = null;
  /** The last label typed in an atom's label box (with its raised and lowered marks), for Repeat Label. */
  lastLabel: { text: string; marks?: string } | null = null;
  private labelInput: HTMLElement | null = null;
  /** The ribbon's Font buttons on the atom label being typed (null when none is). */
  private labelTyping: { format(f: TextFormat): boolean; look(): rt.RunStyle } | null = null;
  /** The mouse is over the drawing, so keys are for the drawing even if a button has the focus. */
  private pointerInside = false;
  /** The mouse has moved over the drawing since it was last over something else, so `pointer` is where it is. */
  private pointerCame = false;
  /** Keys don't reach the drawing (while presenting slides). */
  paused = false;
  /** Slides are showing: the keys for slides come before the ones for anywhere. */
  slideKeys = false;
  /** The picture being cropped: its handles cut the picture instead of resizing it. */
  cropping: number | null = null;
  /** The handle or join of a curved arrow last pressed: the arrow keys move it, Delete takes a join out. */
  activeHandle: { id: number; which: HandleId } | null = null;
  /**
   * A curved arrow being drawn through clicked points: what it starts on, the points so far (the
   * first where it starts), and the direction dragged out at each (null: the usual smooth turn).
   */
  route: { from: PushEnd; at: Vec[]; dirs: (Vec | null)[]; /** The undrawn hydrogen whose bond it starts from, drawn with the arrow once it is ended (`from` is that bond in routeOn). */ fromH?: UndrawnH } | null = null;
  /** A freeform being drawn with the pen: its points so far, and the way it runs through each one dragged out. */
  pen: { at: Vec[]; dirs: (Vec | null)[] } | null = null;
  /** The join or place on a curved arrow that was right-clicked. */
  contextSpot: { id: number; join?: number; t?: number } | null = null;
  /**
   * Format Painter: while set, a click paints the thing clicked and a drag paints what the box
   * takes in, instead of selecting, moving or drawing; a drag in the text being typed paints the
   * words dragged over.
   */
  painter: { things: (sel: Selection) => void; text: (ed: TextEditing) => void } | null = null;

  constructor(public doc: Doc, public r: Renderer, public host: HTMLElement) {
    const el = r.overlay;
    // tablets: fingers pan and pinch, a long press opens the menu (before the editor's own listeners)
    // (the renderer's view is read each time: zooming, fitting and the Settings shortcut sandbox put a new view object in its place)
    installPenAndTouch({ overlay: el, get view() { return r.view; }, requestScene: (ts) => this.requestScene(ts), abandonPress: () => this.abandonPress() });
    el.addEventListener('pointerdown', (e) => {
      const was = this.drag;
      this.onDown(e);
      if (this.drag !== was) this.lastPointer = e;
    });
    // pressing on the text being typed keeps the keys going to it
    el.addEventListener('mousedown', (e) => { if (this.captionEd?.hit(this.docPoint(e))) e.preventDefault(); });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'pen' || !e.buttons) { this.onMove(e); return; }
      const t0 = performance.now();
      this.onMove(e);
      this.penMoves.push({ t: e.timeStamp, n: e.getCoalescedEvents?.().length ?? -1, ms: performance.now() - t0 });
      if (this.penMoves.length > 240) this.penMoves.shift();
    });
    el.addEventListener('pointerup', (e) => this.onUp(e));
    // a drag the system takes away (a pen gesture, the window losing the pointer) ends where it
    // got to, as if let go; one that hadn't moved is forgotten
    const cancel = (e: PointerEvent) => {
      if (!this.drag) { this.relock(); return; }
      // (another pointer's, such as a palm's beside a stylus)
      if (this.drag.pointerId !== undefined && e.pointerId !== this.drag.pointerId) return;
      this.takePress(e);
    };
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);
    // (a card or window closing puts the mouse over the drawing without its having moved there: a paste then
    // goes in the middle of the window, not to where the mouse was last seen, or to the corner)
    el.addEventListener('pointerenter', () => { this.pointerInside = true; this.pointerCame = false; });
    el.addEventListener('pointerleave', () => { this.pointerInside = false; this.setSmartHover(null); if (!this.drag) { this.hover = null; this.helperHover = null; this.requestOverlay(); } });
    el.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // a right-click on the text being typed already showed its spelling and chemistry menu
      if (this.captionEd?.hit(this.docPoint(e)) === 'text') return;
      // a right-button drag pans; the menu only shows for a right click that stayed put.
      // (Windows sends this after the button comes up, macOS while it is still down.)
      if (this.drag?.button === 2) this.pendingContext = e;
      else {
        // (the flag says only whether the right-button press just ended was a drag: used once)
        const panned = this.rightDragged;
        this.rightDragged = false;
        if (!panned) this.onContextMenu(e);
      }
    });
    window.addEventListener('keydown', (e) => {
      // (a menu asked for from the keyboard, Shift+F10 or the Menu key, opens whatever pan came before)
      this.rightDragged = false;
      if (!this.freeAngleKey(e)) this.onKey(e);
    });
    window.addEventListener('keyup', (e) => this.freeAngleKey(e));
    window.addEventListener('blur', () => { this.spaceHeld = false; });
    trackCtrl();
    // holding Ctrl over the selection shows that a drag will copy it
    const ctrlKey = (e: KeyboardEvent) => { if (e.key === 'Control' || e.key === 'Meta') this.showPointer(e.type === 'keydown'); };
    window.addEventListener('keydown', ctrlKey);
    window.addEventListener('keyup', ctrlKey);
    // the hints beside the pointer follow Shift, Alt and Ctrl as they go down and up
    const modKeys = (e: KeyboardEvent) => {
      if (!/^(Shift|Alt|Control|Meta)$/.test(e.key)) return;
      this.setMods(e);
    };
    window.addEventListener('keydown', modKeys);
    window.addEventListener('keyup', modKeys);
    window.addEventListener('blur', () => this.setMods({ shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }));
    // frames that follow what they surround are refitted as each change finishes
    doc.beforeCommit = (before, label) => {
      dropStaleHMarks(this.doc, before);
      refitHybridBrackets(this.doc, before);
      let frames = false, rings = false, tied = false, energy = false, tables = false, diagrams = false, plates = false, smart = false, newman = false, torsion = false;
      for (const s of this.doc.shapes.values()) { if (carriesContents(s)) frames = true; if (s.kind === 'ring') rings = true; if (s.energy) energy = true; if (s.plate) plates = true; if (s.kind === 'table') tables = true; if (s.diagram) diagrams = true; if (s.smart) smart = true; if (s.newman?.link) newman = true; if (s.torsion) torsion = true; }
      // a linked Newman projection's viewing mark follows its bond; a changed structure is worked out again after
      if (newman) { const stale = refitNewman(this.doc, before); if (stale.length) queueMicrotask(() => this.onNewmanStale(stale)); }
      // a torsion chart's barrier arrow or number dragged to the side: the pair moves together
      if (torsion) refitTorsion(this.doc, this.fullMeasure(), before);
      for (const c of this.doc.captions.values()) if (c.attach) { tied = true; break; }
      // ring fills first, then labels beside their structures: a frame round a structure takes in both
      if (rings) refitRingFills(this.doc, before);
      // a structure that a table or diagram only lies over isn't in its cells or items
      let marked = tables || diagrams;
      if (!marked) for (const a of this.doc.atoms.values()) if (a.loose) { marked = true; break; }
      const over: Over = (s, shapeOf) => (s.kind === 'table' ? overCells(s, (t) => this.r.tableLayout(t)) : overItems(s, shapeOf));
      const was = marked ? settleLoose(this.doc, before, over, { sized: /^(?:Scale|Resize|Rotate|Flip|3-D Rotation|Tilt)/.test(label), chosen: this.sel.shapes, atoms: this.sel.atoms }) : null, none: ReadonlySet<number> = new Set();
      // structures in table cells: room kept for them, and centred there
      const inCells = !tables ? none : refitTableFigures(this.doc, before, this.measure(), (t) => this.r.tableLayout(t));
      if (tied) refitAttached(this.doc, before, this.measure());
      // an energy diagram resized by hand is drawn again to fill its frame, before frames refit
      if (energy) refitEnergy(this.doc, before, this.measure());
      if (plates) refitPlates(this.doc, before, this.measure());
      // a diagram resized by hand is drawn again in its new box; words typed into its shapes go into its text
      if (diagrams) refitDiagrams(this.doc, before, this.measure());
      // then the structures its items hold: space kept for each (growing the diagram if needed), each centered in it
      const inItems = !diagrams ? none : refitDiagramStructures(this.doc, before, this.measure());
      if (was) markLoose(this.doc, was, { table: inCells, diagram: inItems }, over);
      // a Smart Scheme's species moved by hand: its arrows and their conditions follow
      if (smart) { fillHoldersDrawn(this.doc, before, this.measure()); refitSmart(this.doc, before, this.measure(), this.structuresLocked ? this.heldOrAny : null); }
      // (with the labels measured however many atoms are selected, or a frame just put round them would be cut back)
      if (frames) refitFrames(this.doc, before, this.fullMeasure());
      // mechanism arrows the change left running into something find their own way round again
      if (this.options.rerouteArrows) this.rerouteArrows(before);
      // a focal point broken up goes back to the middle; joined structures keep the drawn-from one's
      if (tidyFocal(this.doc, before, this.drawFrom) > 0) queueMicrotask(() => this.onFocalLost());
      // what was drawn on to a grouped structure is in its group too
      keepGroupsWhole(this.doc, before);
      // a turn step's hand pairing whose atom was taken away or split off moves to its structure's other atoms
      tidyTurnMorph(this.doc, before);
    };
    // what the change let go of changed some frames' contents (a piece of a Smart Scheme's structure kept in it): refitted again
    doc.afterForget = (changed) => refitChangedFrames(this.doc, changed, this.fullMeasure());
  }

  // ------------------------------------------------------------------ painting

  requestScene(ts = performance.now()): void {
    // (a slide that has just come up under Lock Structures: what is on it now is what is held)
    if (this.lockOn) this.lockMark();
    this.needScene = true;
    this.needOverlay = true;
    this.queue(ts);
  }

  /**
   * Paint everything at once on the next frame: after another slide is shown, its tiles are all
   * new, and painting them a few per frame shows the slide in pieces (a flicker of empty squares
   * as they fill in). One longer frame shows it whole.
   */
  requestWholeScene(ts = performance.now()): void {
    this.wholeScene = true;
    this.needScene = true;
    this.needOverlay = true;
    this.queue(ts);
  }

  requestOverlay(ts = performance.now()): void {
    this.needOverlay = true;
    this.queue(ts);
  }

  private queue(ts: number): void {
    if (!this.inputTs) this.inputTs = ts;
    if (this.frameQueued) return;
    this.frameQueued = true;
    requestAnimationFrame(() => this.frame());
  }

  /**
   * Paint now (used by the frame loop and by the benchmark). Interactive frames paint as many
   * new tiles as fit in a frame and finish on the next ones; `full` paints everything.
   */
  frame(full = false): void {
    this.frameQueued = false;
    const t0 = performance.now(), dragging = !!this.drag;
    if (this.needScene) {
      this.keepByWalls();
      // a slide: zooming or a smaller window never leaves it off center or past its edges
      if (this.scrollArea) keepInSlide(this.r, this.scrollArea());
      // (another tab or slide, or an edit: what was hidden behind the shown structure is drawn again)
      if (this.inPlace && !this.inPlaceCurrent()) this.showInPlace(null);
      this.r.renderScene(this.doc, full || this.wholeScene ? Infinity : 10);
      this.wholeScene = false;
      this.needScene = this.r.incomplete;
    }
    if (this.needOverlay) {
      this.drawOverlay();
      this.needOverlay = false;
    }
    if (dragging) {
      this.dragFrames.push({ t: t0, ms: performance.now() - t0 });
      if (this.dragFrames.length > 240) this.dragFrames.shift();
    }
    if (this.inputTs) {
      // Event timestamps share the performance.now() clock.
      this.latencies.push(performance.now() - this.inputTs);
      if (this.latencies.length > 200) this.latencies.shift();
      this.inputTs = 0;
    }
    this.onFrame();
    if (this.needScene) this.queue(performance.now());
  }

  changed(): void {
    this.onChange();
    this.requestScene();
    // (a 3-D turn, a chair or a straightened chain that left repeat brackets round other atoms says so)
    if (bracketsUnsettled(this.doc)) this.onNotice(BRACKETS_UNSETTLED, 6000);
  }

  setTool(name: string): void {
    const t = TOOLS[name] ?? (name.startsWith('geo:') ? geoTool(name.slice(4), this.geoLook) : undefined);
    if (!t) return;
    // (choosing a tool ends Link Steps in Order, setting nothing)
    if (this.linking) this.stopLinking(false);
    this.tool = t;
    this.toolName = name;
    if (t.kind === 'ink') {
      if (t.ink !== 'eraser') {
        this.inkPen = t.ink;
        // (the ink options are now the pen's, not those of ink still selected)
        if (this.hasSelection()) { this.sel = emptySel(); this.onChange(); }
      }
      this.hover = null; this.helperHover = null; this.overBorder = false;
    }
    // (a curved arrow half drawn through points is dropped)
    this.dropRoute();
    this.restOn(null);
    // (and so is a freeform half drawn: it ends where it got to)
    if (this.pen && t.kind !== 'pen') this.finishPen(false);
    this.onToolChange(name);
    this.showPointer(false);
    this.requestOverlay();
  }

  // ------------------------------------------------------------------ ink

  /** What this press draws or erases with, if it is ink: the ink tool picked, or a stylus that always draws ink. */
  private inkFor(e: PointerEvent): InkPen | 'eraser' | null {
    // (a click a command is waiting for is that command's, whatever the tool or the end of the stylus)
    if (this.focalPicking || this.linking || this.painter) return null;
    // (the eraser end of a stylus, or its eraser button: erases ink whatever tool is picked, as in Office)
    if (e.pointerType === 'pen' && (e.button === 5 || (e.button === 0 && (e.buttons & 32) !== 0))) return 'eraser';
    if (e.button !== 0) return null;
    if (this.tool.kind === 'ink') return this.tool.ink;
    // (the setting leaves the pen what it was picked for: erasing, or a loop round things)
    if (this.tool.kind === 'eraser' || this.toolName === 'lasso') return null;
    return this.options.penInk && e.pointerType === 'pen' ? this.inkPen : null;
  }

  /** When the last press that drew or erased ink was (so a double-click made of two such presses does nothing else). */
  private pressedInk = -Infinity;

  private inkDown(e: PointerEvent): boolean {
    const ink = this.inkFor(e);
    this.pressedInk = ink ? e.timeStamp : -Infinity;
    // (read by the long press: a pen held still before it writes doesn't open the menu)
    if (ink) this.r.overlay.setAttribute('data-ink-press', String(e.pointerId)); else this.r.overlay.removeAttribute('data-ink-press');
    if (!ink) return false;
    e.preventDefault();
    this.closeCaption();
    this.r.overlay.setPointerCapture(e.pointerId);
    const p = this.wallPoint(this.docPoint(e));
    this.keyHot = null;
    this.hover = null;
    if (this.hasSelection()) { this.sel = emptySel(); this.onChange(); }
    this.drag = {
      start: p, startScreen: { x: 0, y: 0 }, hit: null, button: 0, moved: false, shift: false, alt: false, ctrl: false, last: p, path: [p],
      mode: ink === 'eraser' ? 'ink-erase' : 'ink', ...(ink === 'eraser' ? {} : { inkPen: ink }), pointerId: e.pointerId, ...(e.pointerType === 'pen' ? { pen: true } : {}),
    };
    if (ink === 'eraser') { this.doc.begin('Erase Ink'); this.inkErase([p]); }
    this.requestOverlay(e.timeStamp);
    return true;
  }

  private inkMove(e: PointerEvent, d: Drag): void {
    // every point the pen gave since the last frame, not only the newest: a quick curve stays round
    const all = e.getCoalescedEvents?.() ?? [];
    const step = this.tol(0.5), swept: Vec[] = [];
    for (const q of all.length ? all : [e]) {
      const p = this.wallPoint(this.docPoint(q));
      if (dist(p, d.last) < step) continue;
      if (d.mode === 'ink-erase') {
        // (along the way between the points too, so a fast sweep misses nothing)
        const n = Math.min(200, Math.ceil(dist(p, d.last) / this.tol(6)));
        for (let i = 1; i <= n; i++) swept.push({ x: d.last.x + ((p.x - d.last.x) * i) / n, y: d.last.y + ((p.y - d.last.y) * i) / n });
      } else d.path!.push(p);
      d.last = p;
      d.moved = true;
    }
    if (swept.length) this.inkErase(swept);
    this.requestOverlay(e.timeStamp);
  }

  /** The press ended (or the system took the pointer away): what was drawn is kept, as one step. */
  private inkUp(d: Drag): void {
    if (d.mode === 'ink-erase') { this.doc.commit(); this.changed(); return; }
    const pen = d.inkPen ?? 'pen', look = this.inkLooks[pen];
    if (pen === 'highlighter' && this.inkSnap && this.snapInk(d.path!, look)) { this.changed(); return; }
    const s = inkShape({ tool: pen, color: look.color, width: look.width, transparency: look.transparency, pts: thinLine(d.path!, this.tol(0.15)) });
    if (s) this.doc.edit(pen === 'highlighter' ? 'Highlighter' : 'Pen', () => { addInk(this.doc, s); });
    this.changed();
  }

  /** Snap to Text: a Highlighter stroke over text (of a text box, a shape or a table) or over atoms and bonds colors those, in one step; false where it is over neither. */
  private snapInk(path: Vec[], look: InkLook): boolean {
    const doc = this.doc, held = figureHeld(doc).locked, stroke = alongStroke(path, this.tol(1));
    if (stroke.length < 2) return false;
    type Place = InkPlace & { color: (t: InkText) => void };
    const colored = (runs: TextRun[], t: InkText) => t.spans.reduce((r, [from, to]) => rt.applyStyle(r, from, to, { highlight: look.color }), runs);
    // each text the stroke may be on, back to front, and which of its places a point is on
    const texts: ((p: Vec) => Place | null | undefined)[] = [];
    // (a picture, or a shape filled in, hides what is behind it: a line on it is a mark on it, not on what can't be seen)
    const covers: { n: number; s: Shape }[] = [], layer = new Map<number, number>();
    const hides = (s: Shape) => !isHidden(s) && !isInk(s) && !s.transparency && (s.kind === 'picture' || !!s.picture || !!s.chart || (!!s.filled && (s.kind === 'geo' || s.kind === 'rect' || s.kind === 'oval')));
    const lines = (place: Place) => { const on = onText(place, stroke); texts.push((p) => (on(p) ? place : undefined)); };
    for (const [n, { kind, ids }] of stackItems(doc).entries()) {
      const [id] = ids;
      if (kind === 'structure') { for (const a of ids) layer.set(a, n); continue; }
      const c = kind === 'caption' ? doc.captions.get(id) : undefined, s = kind === 'shape' ? doc.shapes.get(id) : undefined;
      // (its own words are on it)
      if (s && hides(s)) { covers.push({ n, s }); texts.push((p) => (shapeHit(s, p, 0) ? null : undefined)); }
      if (c && !isHidden(c) && !held.captions.has(id) && c.runs.some((r) => r.text)) {
        lines({ lay: this.r.captionLayout(c), to: (p) => { const q = c.rot ? turnAbout(p, c, -c.rot) : p; return { x: q.x - c.x, y: q.y - c.y }; }, color: (t) => doc.updateCaption(id, { runs: colored(c.runs, t) }) });
      } else if (s?.text && this.shapePickable(id)) {
        // (a shape turned over top to bottom has its text a half turn round: render/renderer.ts)
        const g = this.r.geoText(s.flipV ? { ...s, flipH: !s.flipH, flipV: false } : s), text = s.text, turn = shapeTurn(s) + (s.flipV ? 180 : 0), mid = shapeMid(s);
        if (g) lines({ lay: g.lay, to: (p) => { const q = turn ? turnAbout(p, mid, -turn) : p; return { x: q.x - g.x, y: q.y - g.y }; }, color: (t) => doc.updateShape(id, { text: { ...text, runs: colored(text.runs, t) } }) });
      } else if (s?.table && this.shapePickable(id)) {
        const table = s.table, lay = this.r.tableLayout(table), cells = new Map<string, Place | null>();
        texts.push((p) => {
          const part = partAt(table, lay, { x: p.x - s.x1, y: p.y - s.y1 });
          if (!part) return undefined;
          const key = JSON.stringify(part);
          if (!cells.has(key)) {
            const text = part === 'title' ? lay.title : part === 'notes' ? lay.notes : lay.cells[part.r]?.[part.c];
            cells.set(key, text ? { lay: text.lay, cell: true, to: (q) => ({ x: q.x - s.x1 - text.x, y: q.y - s.y1 - text.y }), color: (t) => {
              const now = doc.shapes.get(id)!.table!, was = partRuns(now, part);
              this.updateTable(id, setPart(now, part, { runs: colored(was.runs, t), paras: was.paras }));
            } } : null);
          }
          return cells.get(key) ?? undefined;
        });
      }
    }
    texts.reverse();
    const got = textsUnder(stroke, (p) => { for (const at of texts) { const place = at(p); if (place !== undefined) return place; } return null; });
    if (got) { doc.edit('Highlight', () => { for (const { place, t } of got) place.color(t); }); return true; }
    const hit = structureUnder(doc, stroke, look.width, doc.style.bondLength, (id) => this.pickableAtom(id) && !covers.some(({ n, s }) => n > (layer.get(id) ?? 0) && shapeHit(s, doc.atoms.get(id)!, 0)), (a) => this.r.atomInfo(doc, a).boxes);
    if (!hit) return false;
    doc.edit('Highlight', () => {
      for (const id of hit.atoms) doc.updateAtom(id, { highlight: look.color });
      for (const id of hit.bonds) doc.updateBond(id, { highlight: look.color });
    });
    return true;
  }

  /** Take the lines of ink under any of these points (not hidden or locked ones), inside the step already begun. */
  private inkErase(at: Vec[]): void {
    const near = this.tol(5);
    let some = false, parts: Set<number> | undefined;
    for (const s of [...this.doc.shapes.values()]) {
      if (!isInk(s) || s.hidden || oleHidden(s) || s.locked) continue;
      const turn = shapeTurn(s), mid = shapeMid(s), line = inkLine(s)!;
      const x1 = Math.min(s.x1, s.x2) - near, y1 = Math.min(s.y1, s.y2) - near, x2 = Math.max(s.x1, s.x2) + near, y2 = Math.max(s.y1, s.y2) + near;
      const met = at.some((p) => {
        const q = turn ? turnAbout(p, mid, -turn) : p;
        return q.x >= x1 && q.x <= x2 && q.y >= y1 && q.y <= y2 && lineNear(line.pts, line.width, q, near);
      });
      if (!met || (parts ??= this.drawnParts()).has(s.id)) continue;
      this.doc.removeShape(s.id);
      some = true;
    }
    if (some) this.requestScene();
  }

  /** The shapes that make up a crystal structure, an energy diagram and so on (their lines are ink too, and no pen's). */
  private drawnParts(): Set<number> {
    const out = new Set<number>();
    for (const s of this.doc.shapes.values()) if (s.frame && isDataFrame(s)) for (const id of s.frame.shapes) if (!isPenInk(this.doc.shapes.get(id))) out.add(id);
    return out;
  }

  private showInkCursor(): void {
    if (this.tool.kind !== 'ink') return;
    const look = this.tool.ink === 'eraser' ? null : this.inkLooks[this.tool.ink];
    this.r.overlay.style.cursor = inkCursor(look ? { color: look.color, size: look.width * this.r.view.scale } : null);
  }

  /** The selected lines of ink. */
  selectedInk(): Shape[] {
    return [...this.sel.shapes].map((id) => this.doc.shapes.get(id)).filter((s): s is Shape => isInk(s));
  }

  /** The handwriting selected (not highlighter lines), each line where it is on the page: what Convert Ink with AI reads. */
  handwriting(): InkLine[] {
    const parts = this.drawnParts();
    return this.selectedInk().filter((s) => isHandwriting(s) && !parts.has(s.id)).map((s) => {
      const { width, pts } = inkLine(s)!, turn = shapeTurn(s), mid = shapeMid(s);
      return { id: s.id, width, pts: turn ? pts.map((p) => turnAbout(p, mid, turn)) : pts };
    });
  }

  /** Convert Ink with AI: what was read from ink, drawn in its place in one step and selected. */
  convertInk(things: InkThing[], ink: number[], within?: Partial<Rect>): void {
    const { doc } = this;
    doc.edit('Convert Ink', () => {
      for (const id of ink) doc.removeShape(id);
      this.sel = drawThings(doc, things, within);
    });
    this.changed();
  }

  /** The Pen or the Highlighter is the tool (ink still selected then, by Undo or Redo, is not what the options change). */
  private penPicked(): boolean { return this.tool.kind === 'ink' && this.tool.ink !== 'eraser'; }

  /** What the Draw tab's options are for: the selected ink, else the pen picked (or picked last). */
  inkNow(): { pen: InkPen; look: InkLook } {
    const s = this.penPicked() ? undefined : this.selectedInk()[0];
    if (s) {
      const pen: InkPen = isHighlighterInk(s) ? 'highlighter' : 'pen';
      return { pen, look: { color: ([s.fillColor, s.color].find((c) => typeof c === 'string') ?? '#000000').toLowerCase(), width: inkLine(s)!.width, transparency: s.transparency ?? 0 } };
    }
    return { pen: this.inkPen, look: this.inkLooks[this.inkPen] };
  }

  /** The Draw tab's options changed: for the ink selected (one step), or with none, how that pen draws from now on. */
  setInkLook(pen: InkPen, patch: Partial<InkLook>): void {
    const ink = this.penPicked() ? [] : this.selectedInk();
    if (!ink.length) this.inkLooks = { ...this.inkLooks, [pen]: { ...this.inkLooks[pen], ...patch } };
    else {
      this.doc.edit(patch.color ? 'Ink Color' : patch.width ? 'Ink Thickness' : 'Ink Transparency', () => {
        for (const s of ink) {
          this.doc.updateShape(s.id, {
            ...(patch.color ? { color: patch.color, fillColor: patch.color } : {}),
            ...(patch.width ? inkWidthPatch(s, patch.width) : {}),
            ...(patch.transparency !== undefined ? { transparency: patch.transparency || undefined } : {}),
          });
        }
      });
      this.changed();
    }
    this.showPointer(false);
  }

  // ------------------------------------------------------------------ hit testing

  private tol(px: number): number {
    return px / this.r.view.scale;
  }

  /** The last hit test, as a pointer move asks twice for the same place (the hover and the group tooltip). */
  private lastHit: { x: number; y: number; doc: Doc; version: string; scale: number; locked: boolean; hit: Hit } | null = null;

  /** The link under a point of a caption (not one being typed), if any. */
  captionLinkAt(p: Vec): string | null {
    // (with objects in an order of their own, a link under a shape or text put in front of it is covered: issue #406's rule)
    const rank = this.stackRank();
    let front: Hit | undefined, cover: number | undefined;
    const held = figureHeld(this.doc).locked.captions;
    for (const c of this.doc.captions.values()) {
      if (c.hidden || oleHidden(c) || held.has(c.id) || !c.runs.some((r) => r.link)) continue;
      if (rank) {
        // (the hit test a pointer move has just made, kept)
        if (front === undefined) front = this.hitTest(p);
        if (front && !(front.kind === 'caption' && front.id === c.id)) continue;
        // a locked filled shape or picture can't be picked (so the hit test passes over it), but it still covers the link
        cover ??= this.lockedCoverAt(p, rank);
        if ((rank.get('c' + c.id) ?? -1) < cover) continue;
      }
      const q = c.rot ? turnAbout(p, c, -c.rot) : p;
      const span = linkAtPoint(this.r.captionLayout(c), c.runs, q.x - c.x, q.y - c.y);
      if (span) return span.link;
    }
    return null;
  }

  /** The place in the drawing order of the frontmost locked filled shape or picture under a point (−1 when none is). */
  private lockedCoverAt(p: Vec, rank: Map<string, number>): number {
    let top = -1;
    for (const s of this.doc.shapes.values()) {
      if (!s.locked || s.hidden || oleHidden(s) || !(s.kind === 'picture' || s.filled || s.picture)) continue;
      const k = rank.get('s' + s.id) ?? -1;
      if (k > top && shapeHit(s, p, 0)) top = k;
    }
    return top;
  }

  /** Where the link under the pointer goes, as the drawing's tooltip. */
  private linkTitle(p: Vec): void {
    const link = this.captionEd?.isOpen ? this.captionEd.linkAt(p) : this.captionLinkAt(p);
    const tip = link ? linkTip(link, !!this.captionEd?.isOpen || typingPrefs.linkCtrlClick) : '';
    if (this.r.overlay.title !== tip) this.r.overlay.title = tip;
  }

  /**
   * Developer ▸ Inspect Element: the drawing object under a point of the screen (client pixels).
   * Null off the drawing or over nothing.
   */
  inspectAt(clientX: number, clientY: number): NonNullable<Hit> | null {
    const rect = this.r.overlay.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    return this.hitTest(this.r.toDoc(clientX - rect.left, clientY - rect.top)) ?? null;
  }

  /**
   * Where one thing in the drawing is on the screen now (Inspect Element), and a selection of just
   * it, or null when it is gone. A box is at least 4 px each way, centred on the thing.
   */
  inspectBox(kind: NonNullable<Hit>['kind'], id: number): { box: { left: number; top: number; width: number; height: number }; sel: Selection } | null {
    const rect = this.r.overlay.getBoundingClientRect();
    const sel = emptySel();
    ({ atom: sel.atoms, bond: sel.bonds, caption: sel.captions, arrow: sel.arrows, shape: sel.shapes })[kind].add(id);
    // a bond's box takes in its two atoms
    if (kind === 'bond') { const b = this.doc.bonds.get(id); if (!b) return null; sel.atoms.add(b.a1); sel.atoms.add(b.a2); }
    const b = selectionBox(this.doc, sel, this.measure());
    if (kind === 'bond') sel.atoms.clear();
    if (!b) return null;
    const p1 = this.r.toScreen({ x: b.x1, y: b.y1 }), p2 = this.r.toScreen({ x: b.x2, y: b.y2 });
    const w = Math.abs(p2.x - p1.x), h = Math.abs(p2.y - p1.y);
    const left = rect.left + Math.min(p1.x, p2.x) - Math.max(0, 4 - w) / 2, top = rect.top + Math.min(p1.y, p2.y) - Math.max(0, 4 - h) / 2;
    return { sel, box: { left, top, width: Math.max(4, w), height: Math.max(4, h) } };
  }

  hitTest(p: Vec): Hit {
    const lh = this.lastHit, scale = this.r.view.scale;
    if (lh && lh.x === p.x && lh.y === p.y && lh.doc === this.doc && lh.version === this.doc.stamp && lh.scale === scale && lh.locked === this.structuresLocked) return lh.hit;
    const hit = this.hitTestNow(p);
    this.lastHit = { x: p.x, y: p.y, doc: this.doc, version: this.doc.stamp, scale, locked: this.structuresLocked, hit };
    return hit;
  }

  private hitTestNow(p: Vec): Hit {
    if (this.stackRank()) return this.stackedHit(p);
    const sh = this.structureAt(p);
    if (sh) return sh;
    return this.restAt(p);
  }

  private stackRankCache: { doc: Doc; version: string; rank: Map<string, number> | null } | null = null;

  /**
   * Where each thing sits in the drawing order, once objects have been put in order with Format >
   * Order (keys 'a' + atom id, 'c', 'r', 's' + id; higher is in front). Null when they haven't.
   */
  private stackRank(): Map<string, number> | null {
    const doc = this.doc, c = this.stackRankCache;
    if (c && c.doc === doc && c.version === doc.stamp) return c.rank;
    let rank: Map<string, number> | null = null;
    if (usesStacking(doc)) {
      rank = new Map();
      const pre = { shape: 's', structure: 'a', arrow: 'r', caption: 'c' } as const;
      stackItems(doc).forEach((it, i) => { for (const id of it.ids) rank!.set(pre[it.kind] + id, i); });
    }
    this.stackRankCache = { doc, version: doc.stamp, rank };
    return rank;
  }

  /** With objects in an order of their own, the one in front under the point wins (issue #406). */
  private stackedHit(p: Vec): Hit {
    const rank = this.stackRank()!;
    const doc = this.doc;
    const found: Hit[] = [];
    const sh = this.structureAt(p);
    if (sh) found.push(sh);
    let room: Hit = null;
    // (the boxes of the text hit in its blank room, not on its words)
    const blank = new Map<number, Rect>();
    // (the text and arrows of a hidden or locked figure go with it: clicks pass through them)
    const held = figureHeld(doc).locked;
    for (const c of doc.captions.values()) {
      if (c.hidden || oleHidden(c) || held.captions.has(c.id)) continue;
      const r = c.rot ? this.r.captionFrame(c) : this.r.captionBox(c);
      const q = c.rot ? turnAbout(p, c, -c.rot) : p;
      if (q.x >= r.x1 - 1 && q.x <= r.x2 + 1 && q.y >= r.y1 - 1 && q.y <= r.y2 + 1) {
        if (c.ph && !this.overText(c, p)) { room ??= { kind: 'caption', id: c.id }; continue; }
        found.push({ kind: 'caption', id: c.id });
        if (!this.overText(c, p)) blank.set(c.id, r);
      }
    }
    const at = this.tol(5);
    for (const r of doc.arrows.values()) if (!oleHidden(r) && !held.arrows.has(r.id) && arrowHit(r, p, at, turnsIn(doc.shapes), doc.style.lineWidth)) found.push({ kind: 'arrow', id: r.id });
    for (const s of doc.shapes.values()) if (!s.hidden && !oleHidden(s) && !s.locked && shapeHit(s, p, at)) found.push({ kind: 'shape', id: s.id });
    const key = (h: NonNullable<Hit>): string => {
      if (h.kind === 'bond') { const b = doc.bonds.get(h.id); return 'a' + (b?.a1 ?? -1); }
      return ({ atom: 'a', caption: 'c', arrow: 'r', shape: 's' } as Record<string, string>)[h.kind] + h.id;
    };
    const front = (list: Hit[]): Hit => {
      let best: Hit = null, br = -Infinity;
      for (const h of list) {
        const k = rank.get(key(h!)) ?? -1;
        if (k > br) { br = k; best = h; }
      }
      return best;
    };
    const best = front(found);
    // a text box's blank room (left for an equation set in its line) gives way to a picture or
    // shape within the box, whichever is in front, as in restAt
    const box = best?.kind === 'caption' ? blank.get(best.id) : undefined;
    if (box) return front(found.filter((h) => h?.kind === 'shape' && this.withinBox(shapeBox(doc.shapes.get(h.id)!), box))) ?? best;
    return best ?? room;
  }

  /** The atom or bond under a point. */
  private structureAt(p: Vec): Hit {
    const doc = this.doc;
    const L = doc.style.bondLength;
    const atomR = Math.max(L * 0.28, this.tol(6));
    let best: Atom | null = null;
    let bd = Infinity;
    // (and the structures of a hidden or locked figure: clicks pass through them, figureHeld)
    const held = figureHeld(doc).locked.atoms;
    // structures locked (Slides): clicks go through them to the text and shapes, but for those drawn since
    const free = this.structuresLocked ? this.drawnSinceLock() : null;
    if (!free || free.size) for (const a of doc.atomsNear(p, Math.max(atomR, L * 2))) {
      if (free && !free.has(a.id)) continue;
      // a ring's middle (where a metal's hapto bond ends) is picked through its bond
      if (a.multi || oleHidden(a) || held.has(a.id)) continue;
      const d = dist(a, p);
      const k = a.s ?? 1;
      let hit = d <= atomR * k;
      if (!hit && (a.label || a.z !== 6)) {
        for (const b of this.r.atomInfo(doc, a).boxes) if (rectContains(b, p)) { hit = true; break; }
      }
      if (hit && d < bd) { bd = d; best = a; }
    }
    if (best) return { kind: 'atom', id: best.id };
    const bondTol = Math.max(L * 0.16, this.tol(5));
    let bb: Bond | null = null;
    let bbd = bondTol;
    if (!free || free.size) for (const b of doc.bondsNear(p, bondTol)) {
      if (free && !free.has(b.a1)) continue;
      if (bondOleHidden(doc, b) || held.has(b.a1) || held.has(b.a2)) continue;
      const a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
      const d = distToSegment(p, a1, a2);
      if (d < bbd) { bbd = d; bb = b; }
    }
    if (bb) return { kind: 'bond', id: bb.id };
    return null;
  }

  /** Text, arrows and shapes under a point, in the usual layers. */
  private restAt(p: Vec): Hit {
    const doc = this.doc;
    // a slide placeholder's empty room (all of it, while it shows only its prompt) gives way to a
    // picture or shape put over it
    let room: Hit = null;
    // (the text of a hidden or locked figure goes with it: clicks pass through it)
    const held = figureHeld(doc).locked.captions;
    for (const c of doc.captions.values()) {
      if (c.hidden || oleHidden(c) || held.has(c.id)) continue;
      // turned text: the point turned back, against the text's own box
      const r = c.rot ? this.r.captionFrame(c) : this.r.captionBox(c);
      const q = c.rot ? turnAbout(p, c, -c.rot) : p;
      if (q.x >= r.x1 - 1 && q.x <= r.x2 + 1 && q.y >= r.y1 - 1 && q.y <= r.y2 + 1) {
        if (c.ph && !this.overText(c, p)) { room ??= { kind: 'caption', id: c.id }; continue; }
        // a text box's blank room (the spaces left for an equation set in its line) gives way
        // to a picture or shape drawn there that sits within the box
        if (!this.overText(c, p)) {
          const under = this.arrowOrShapeAt(p);
          if (under?.kind === 'shape' && this.withinBox(shapeBox(this.doc.shapes.get(under.id)!), r)) return under;
        }
        return { kind: 'caption', id: c.id };
      }
    }
    return this.arrowOrShapeAt(p) ?? room;
  }

  /** The arrow or shape (the one drawn last, on top) under a point. */
  private arrowOrShapeAt(p: Vec): Hit {
    const at = this.tol(5);
    const held = figureHeld(this.doc).locked.arrows;
    for (const r of this.doc.arrows.values()) {
      if (!oleHidden(r) && !held.has(r.id) && arrowHit(r, p, at, turnsIn(this.doc.shapes), this.doc.style.lineWidth)) return { kind: 'arrow', id: r.id };
    }
    const order = shapeOrder([...this.doc.shapes.values()]);
    for (let i = order.length - 1; i >= 0; i--) {
      const s = order[i];
      if (!s.hidden && !oleHidden(s) && !s.locked && shapeHit(s, p, at)) return { kind: 'shape', id: s.id };
    }
    return null;
  }

  /**
   * Is the point on a text box's own words (a line of its text), not just inside its box? A run
   * of spaces wider than a couple of word spaces (the room an equation is set in) doesn't count.
   */
  private overText(c: Caption, p: Vec): boolean {
    const q = c.rot ? turnAbout(p, c, -c.rot) : p;
    const pad = this.tol(2);
    const lay = this.r.captionLayout(c);
    for (const l of lay.lines) {
      if (l.end <= l.start && !c.runs.some((r) => r.text)) continue;
      const x1 = c.x + l.x, y = c.y + l.y;
      if (q.x >= x1 - pad && q.x <= x1 + l.width + pad && q.y >= y - l.ascent - pad && q.y <= y + l.descent + pad) {
        return !blankRoomAt(lay, l, q.x - c.x, (l.ascent + l.descent) * 0.4);
      }
    }
    return false;
  }

  private withinBox(inner: Rect, outer: Rect): boolean {
    const e = this.tol(2);
    return inner.x1 >= outer.x1 - e && inner.x2 <= outer.x2 + e && inner.y1 >= outer.y1 - e && inner.y2 <= outer.y2 + e;
  }

  /**
   * What a double-click opens: the topmost thing with something drawn under the pointer. A text
   * box (a slide's title placeholder) is picked anywhere in its box, but where none of its text is
   * under the pointer an arrow or shape there (an equation half under the title's box) comes first.
   */
  contentHit(p: Vec): Hit {
    const h = this.hitTest(p);
    if (h?.kind !== 'caption' || this.overText(this.doc.captions.get(h.id)!, p)) return h;
    return this.arrowOrShapeAt(p) ?? h;
  }

  /**
   * Handles shown on selected arrows and shapes: ends and middle of an arrow, corners of a box.
   * Shown when only a few arrows or shapes (and no structures) are selected.
   */
  handles(): Handle[] {
    // text boxes in Slides and Design: round handles on the corners and edges, as in PowerPoint
    const boxes = this.textBoxes();
    if (boxes.length) return boxes.flatMap((id) => {
      const c = this.doc.captions.get(id)!;
      return textBoxHandles(id, this.textBoxFrame(id)!).map((h) => (c.rot ? { ...h, at: turnAbout(h.at, c, c.rot) } : h));
    });
    // a whole group: handles on its box, which resize it as one (as in PowerPoint), and none on its members
    const groups = this.wholeGroups();
    const s = groups.length ? this.lessGroups(groups) : this.sel;
    const n = s.arrows.size + s.shapes.size + groups.length;
    if (!n || n > 4 || s.atoms.size || s.bonds.size) return [];
    const out: Handle[] = [];
    for (const g of groups) {
      const sel = withFrameContents(this.doc, this.withGroupsPicked(groupMembers(this.doc, g, (k, id) => this.sel[`${k}s`].has(id))));
      const b = selectionBox(this.doc, sel, this.measure());
      if (b) out.push(...groupHandles(g, b, groupSizing(this.doc, sel)));
    }
    for (const id of s.arrows) { const r = this.doc.arrows.get(id); if (r) out.push(...arrowHandles(r).map((h) => (h.which === 'mid' ? this.clearOfText(r, h) : h))); }
    for (const id of s.shapes) { const sh = this.doc.shapes.get(id); if (sh) out.push(...shapeHandles(sh)); }
    return out;
  }

  /** The groups selected whole (every member that can be picked), up to four; none when the selection touches more. */
  private wholeGroups(): number[] {
    const s = this.sel, groups = selectedGroups(this.doc, s);
    if (!groups.size || groups.size > 4) return [];
    return [...groups].filter((g) => {
      const m = this.withGroupsPicked(groupMembers(this.doc, g, (k, id) => s[`${k}s`].has(id)));
      if (m.captions.size + m.arrows.size + m.shapes.size + (m.atoms.size ? 2 : 0) < 2) return false;
      return (['atoms', 'captions', 'arrows', 'shapes'] as const).every((k) => [...m[k]].every((id) => s[k].has(id)));
    });
  }

  /** The selection without the members of these groups. */
  private lessGroups(groups: number[]): Selection {
    const doc = this.doc, s = this.sel, out = (g: number | undefined) => g === undefined || !groups.includes(g);
    const held = new Set(groups.flatMap((g) => [...groupMembers(doc, g).atoms]));
    return {
      atoms: new Set([...s.atoms].filter((id) => !held.has(id))),
      bonds: new Set([...s.bonds].filter((id) => !held.has(doc.bonds.get(id)?.a1 ?? -1))),
      captions: new Set([...s.captions].filter((id) => out(doc.captions.get(id)?.grp))),
      arrows: new Set([...s.arrows].filter((id) => out(doc.arrows.get(id)?.grp))),
      shapes: new Set([...s.shapes].filter((id) => out(doc.shapes.get(id)?.grp))),
    };
  }

  /** A handle on a group's box pressed: the group as it is now, which the whole drag is worked out from. */
  private startGroupScale(d: Drag, grp: number): void {
    const doc = this.doc, sel = withFrameContents(doc, this.withGroupsPicked(groupMembers(doc, grp, (k, id) => this.sel[`${k}s`].has(id))));
    // (a structure is grouped whole: atoms of one drawn on in an earlier version, with no group of their own, go with it)
    const seen = new Set<number>();
    for (const id of [...sel.atoms]) if (!seen.has(id)) for (const x of doc.fragmentOf(id)) { seen.add(x); if (!sel.atoms.has(x) && this.pickableAtom(x)) sel.atoms.add(x); }
    const box = selectionBox(doc, sel, this.measure());
    if (!box) return;
    const texts = [...sel.captions].map((id) => doc.captions.get(id)).filter((c): c is Caption => !!c).map((c) => ({ c: { ...c }, frame: this.r.captionFrame(c) }));
    d.groupFrom = { sel, box, sizing: groupSizing(doc, sel), texts };
  }

  /** A handle of a group's box dragged: every member is sized and moved with it, from what the group was when the drag began. */
  private scaleGroup(d: Drag, p: Vec, keep: boolean, centre: boolean): void {
    const g = d.groupFrom, doc = this.doc;
    if (!g) return;
    const { fx, fy, about } = groupPull(g.box, d.handle!.which, sub(p, d.start), keep || g.sizing !== 'free', centre);
    doc.abandon();
    doc.begin('Resize');
    if (g.sizing === 'rigid') {
      // (structures, their bond lengths and their marks: as Scale sizes them)
      const was = this.sel;
      this.sel = g.sel;
      try { this.scaleSelection(fx, about); } finally { this.sel = was; }
    } else stretchGroup(doc, g.sel, fx, fy, about);
    placeGroupText(doc, g.texts, fx, fy, about, (c) => this.r.captionFrame(c));
  }

  /**
   * A straight arrow's bend handle, moved off the shaft to the side without text when its
   * conditions sit over the middle (so the handle doesn't cover them or get picked instead).
   */
  private clearOfText(r: Arrow, h: Handle): Handle {
    if (r.sweep || r.bez?.length || isElbow(r)) return h;
    const len = dist(r.tail, r.head);
    if (len < 1e-6) return h;
    const n = perp(mul(sub(r.head, r.tail), 1 / len));
    const reach = this.tol(14) + 0.3 * this.doc.style.bondLength;
    let left = false, right = false;
    for (const c of this.doc.captions.values()) {
      const b = this.r.captionBox(c);
      const near = { x: Math.max(b.x1, Math.min(b.x2, h.at.x)), y: Math.max(b.y1, Math.min(b.y2, h.at.y)) };
      if (dist(near, h.at) > reach) continue;
      if (dot(sub({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }, h.at), n) > 0) left = true; else right = true;
    }
    if (left === right) return h;
    const off = mul(n, (left ? -1 : 1) * this.tol(9));
    return { ...h, at: add(h.at, off), off };
  }

  /**
   * The text boxes that show PowerPoint's frame and handles (Slides and Design, with the selection
   * tool): the one being typed in, else the text boxes selected on their own (up to four), turned
   * ones too (their frame and handles turn with them).
   */
  textBoxes(): number[] {
    if (!this.textFirst || this.layoutPreview) return [];
    const held = figureHeld(this.doc).locked.captions;
    const ok = (id: number) => { const c = this.doc.captions.get(id); return !!c && !c.hidden && !oleHidden(c) && !held.has(id); };
    if (this.captionEd?.isOpen) return this.captionEdId !== null && ok(this.captionEdId) ? [this.captionEdId] : [];
    if (this.tool.kind !== 'select') return [];
    const s = this.sel;
    if (!s.captions.size || s.captions.size > 4 || s.atoms.size || s.bonds.size || s.arrows.size || s.shapes.size) return [];
    // (a group of text boxes shows the group's own box and handles)
    if (this.wholeGroups().length) return [];
    return [...s.captions].filter(ok);
  }

  /** A text box's frame as it shows now (the text being typed in included), in points. */
  textBoxFrame(id: number): Rect | null {
    const c = this.doc.captions.get(id);
    if (!c) return null;
    const f = this.r.captionFrame(c);
    if (!this.captionEd?.isOpen || this.captionEdId !== id) return f;
    // typing: the text as it is now, in the box the caption keeps (a placeholder's, or a fixed height)
    const t = this.captionEd.box();
    const r = { x1: Math.min(t.x1, c.ph ? f.x1 : t.x1), y1: Math.min(t.y1, c.ph ? f.y1 : t.y1), x2: Math.max(t.x2, c.ph || c.wrap !== undefined ? f.x2 : t.x2), y2: Math.max(t.y2, c.ph ? f.y2 : t.y2) };
    if (!c.ph && c.fit && c.boxH) {
      const top = c.inBox || c.pbox ? this.r.captionTop(c) : r.y1;
      r.y1 = Math.min(r.y1, top);
      r.y2 = Math.max(t.y2, top + c.boxH);
    }
    return r;
  }

  /** The text box whose border is under a point (Slides and Design: a drag there moves the box). */
  private textBorderAt(p: Vec): number | null {
    if (!this.textFirst || this.tool.kind !== 'select') return null;
    const out = this.tol(5), inside = this.tol(3);
    // (not the text of a hidden or locked figure, which a drag would move: figureHeld)
    const held = figureHeld(this.doc).locked.captions;
    for (const c of [...this.doc.captions.values()].reverse()) {
      if (c.hidden || oleHidden(c) || held.has(c.id)) continue;
      const f = this.textBoxFrame(c.id)!;
      // (turned text: the point turned back, against the box's own sides)
      const q = c.rot ? turnAbout(p, c, -c.rot) : p;
      const near = q.x >= f.x1 - out && q.x <= f.x2 + out && q.y >= f.y1 - out && q.y <= f.y2 + out;
      const deep = q.x > f.x1 + inside && q.x < f.x2 - inside && q.y > f.y1 + inside && q.y < f.y2 - inside;
      if (near && !deep) return c.id;
    }
    return null;
  }

  /** A text box's handle dragged: its edges follow the pointer (no smaller than a little box). */
  private resizeTextBox(d: Drag, p: Vec): void {
    const h = d.handle!, s = d.capFrom!, doc = this.doc;
    const c = doc.captions.get(h.id);
    if (!c) return;
    const f = { ...s.frame };
    // a turned box: the pull measured along its own sides
    const rot = c.rot ?? 0;
    const pull = turnAbout(sub(p, d.start), { x: 0, y: 0 }, -rot);
    const dx = pull.x, dy = pull.y, w = h.which;
    // (its text keeps a width of its own inside the box's margins)
    const minW = 12 + (s.inBox ? s.inBox.l + s.inBox.r : 0), minH = Math.min(12, s.frame.y2 - s.frame.y1);
    if (w.includes('w')) f.x1 = Math.min(s.frame.x1 + dx, s.frame.x2 - minW);
    if (w.includes('e')) f.x2 = Math.max(s.frame.x2 + dx, s.frame.x1 + minW);
    if (w.includes('n')) f.y1 = Math.min(s.frame.y1 + dy, s.frame.y2 - minH);
    if (w.includes('s')) f.y2 = Math.max(s.frame.y2 + dy, s.frame.y1 + minH);
    const across = w.includes('w') || w.includes('e'), down = w.includes('n') || w.includes('s');
    const patch: Partial<Caption> = { x: s.x + f.x1 - s.frame.x1, y: s.y + f.y1 - s.frame.y1 };
    if (across) patch.wrap = f.x2 - f.x1 - (s.inBox ? s.inBox.l + s.inBox.r : 0);
    // (from where its text was in it when the drag began: it is put in the middle, or at the bottom, of the new box)
    if (s.inBox) patch.inBox = s.inBox;
    // a box made taller or shorter keeps that height (a text box that grew with its text no longer does)
    if (down) { patch.boxH = f.y2 - f.y1; if (!c.ph && !c.fit) patch.fit = 'fixed'; }
    doc.dirtyRects.push(this.r.captionBox(c));
    doc.updateCaption(c.id, patch);
    // text that only just got a width (or set centred) can lay out from another edge: keep the frame where it was dragged
    const now = doc.captions.get(c.id)!;
    const got = this.r.captionFrame(now);
    // (where its start is before turning: as far down as the text went in its box)
    const at = { x: patch.x!, y: patch.y! + (now.inBox?.dy ?? 0) - (s.inBox?.dy ?? 0) };
    const fx = across ? f.x1 - (got.x1 - now.x + at.x) : 0, fy = down ? f.y1 - (got.y1 - now.y + at.y) : 0;
    const local = { x: at.x + fx, y: at.y + fy };
    // a turned box turns about its text's start, which has moved: put that start where the box,
    // turned about the old start, has it, so the edges not dragged stay where they were
    const to = rot ? turnAbout(local, { x: s.x, y: s.y }, rot) : local;
    if (Math.abs(to.x - now.x) > 1e-9 || Math.abs(to.y - now.y) > 1e-9) doc.updateCaption(c.id, to);
    doc.dirtyRects.push(this.r.captionBox(doc.captions.get(c.id)!));
  }

  private handleAt(p: Vec): Handle | null {
    const tol = this.tol(6);
    let best: Handle | null = null, bd = tol;
    for (const h of this.handles()) {
      const d = dist(h.at, p);
      if (d <= bd) { bd = d; best = h; }
    }
    return best;
  }

  /** Can this atom be picked: not through Lock Structures, nor in a hidden PowerPoint object or a hidden or locked figure (atomPickable). */
  readonly pickableAtom = (id: number): boolean => !this.lockHolds(id) && atomPickable(this.doc, id);

  /** Does Lock Structures hold this atom? (Not one of a structure drawn since it was turned on.) */
  lockHolds(id: number): boolean { return this.structuresLocked && !this.drawnSinceLock().has(id); }
  /** An atom that a scheme's layout may not move while Lock Structures is on: one the lock holds (with the lock off, any atom counts as a structure in the scheme). */
  private readonly heldOrAny = (id: number): boolean => !this.structuresLocked || this.lockHolds(id);
  /**
   * Those of these atoms whose whole structure can be picked, for a command that moves structures it was not given by a
   * selection of them: a structure with any atom that Lock Structures or a locked figure holds is left out whole.
   */
  notHeld(ids: readonly number[]): number[] {
    const held = new Map<number, boolean>();
    return ids.filter((id) => {
      if (!held.has(id)) { const all = this.doc.fragmentOf(id), any = [...all].some((a) => !this.pickableAtom(a)); for (const a of all) held.set(a, any); }
      return !held.get(id);
    });
  }

  /** Can this shape be picked: not hidden, not locked (as every ordinary pick has it). */
  private shapePickable(id: number): boolean {
    const s = this.doc.shapes.get(id);
    return !!s && !isHidden(s) && !s.locked;
  }

  /**
   * The selection grown to the whole of every group it touches, but for the members that can't be picked: a
   * hidden text box, arrow or shape, or a structure in a hidden or locked figure or a hidden PowerPoint object,
   * isn't picked (and so isn't moved or deleted) through a visible sibling.
   */
  private withGroupsPicked(sel: Selection): Selection {
    const doc = this.doc, held = figureHeld(doc).locked;
    return withGroups(doc, sel, (kind, id) => {
      if (kind === 'atom') return this.pickableAtom(id);
      if (kind === 'caption') { const c = doc.captions.get(id); return !!c && !isHidden(c) && !held.captions.has(id); }
      if (kind === 'arrow') { const r = doc.arrows.get(id); return !!r && !isHidden(r) && !held.arrows.has(id); }
      return this.shapePickable(id);
    });
  }

  /** The smallest ring round a point that can be picked (every atom pickableAtom), or null. */
  private ringAt(p: Vec): number[] | null {
    return this.structuresLocked && !this.drawnSinceLock().size ? null : ringAround(this.doc, p, this.pickableAtom);
  }

  /** The atom or bond hotkeys apply to: one set by the keyboard or by drawing, else the one under the pointer. */
  hotspot(): Hit {
    const k = this.keyHot;
    if (k && this.pickableHit(k)) return k;
    // (a hover on an atom or bond that has since been locked or hidden is no hotspot either)
    const h = this.liveHover();
    return h && (h.kind === 'atom' || h.kind === 'bond') && !this.pickableHit(h) ? null : h;
  }

  /** An atom or bond still in the drawing and one that can be picked (a figure hidden or locked since leaves nothing to point at). */
  private pickableHit(k: NonNullable<Hit>): boolean {
    if (k.kind === 'atom') return this.pickableAtom(k.id);
    if (k.kind !== 'bond') return false;
    const b = this.doc.bonds.get(k.id);
    return !!b && this.pickableAtom(b.a1) && this.pickableAtom(b.a2);
  }

  /**
   * What the pointer is over, if it is still there: the hover is set by the last pointer move, and
   * what it names may since have been deleted (by a key, Undo, or another window).
   */
  private liveHover(): Hit {
    const h = this.hover;
    if (!h) return null;
    const there = h.kind === 'atom' ? this.doc.atoms : h.kind === 'bond' ? this.doc.bonds : h.kind === 'caption' ? this.doc.captions
      : h.kind === 'arrow' ? this.doc.arrows : this.doc.shapes;
    return there.has(h.id) ? h : null;
  }

  /** Put the highlight on an atom or bond from the keyboard (it stays until the mouse points elsewhere). */
  setKeyHot(h: Hit): void {
    // (what the keys do is in the status bar's hints, not a message over the drawing)
    this.keyHot = h;
    this.keyHotHover = this.hover;
    this.keyHotAt = this.lastClient;
    this.cancelTakeover();
    this.requestOverlay();
  }

  /** How long the mouse rests on another atom or bond before it takes over from the keyboard highlight. */
  static readonly TAKEOVER_MS = 150;

  /**
   * The mouse is on something other than what it was on when the keyboard highlight was set:
   * once it rests there (no move for a moment), that takes over, as in ChemDraw. Moving on
   * starts the wait again, so a bond or atom passed over on the way somewhere doesn't.
   */
  private takeoverSoon(h: NonNullable<Hit>): void {
    this.cancelTakeover();
    this.takeover = setTimeout(() => {
      this.takeover = null;
      if (this.keyHot && sameHit(this.hover, h)) { this.keyHot = null; this.requestOverlay(); }
    }, Editor.TAKEOVER_MS);
  }

  /**
   * After a key changes the drawing: what is under the mouse now (the atom it was on may have
   * gone, or a new bond may be there), so the highlight and the next key go by the drawing as
   * it is.
   */
  private refreshHover(): void {
    const c = this.lastClient;
    if (!this.pointerInside || this.drag || !c) return;
    // from the screen point, as a key may have zoomed or scrolled the drawing under the mouse
    const rect = this.r.overlay.getBoundingClientRect();
    const p = (this.pointer = this.wallPoint(this.r.toDoc(c.x - rect.left, c.y - rect.top)));
    const h = this.hitTest(p);
    if (sameHit(h, this.hover)) return;
    if (this.keyHot && sameHit(this.keyHotHover, this.hover)) this.keyHotHover = h;
    this.hover = h;
    this.requestOverlay();
  }

  private cancelTakeover(): void {
    if (this.takeover !== null) { clearTimeout(this.takeover); this.takeover = null; }
  }

  // ------------------------------------------------------------------ pointer

  /** A drawing point as a position in the browser window. */
  private clientPoint(p: Vec): Vec {
    const rect = this.r.overlay.getBoundingClientRect();
    const s = this.r.toScreen(p);
    return { x: rect.left + s.x, y: rect.top + s.y };
  }

  private docPoint(e: PointerEvent | MouseEvent | WheelEvent): Vec {
    const rect = this.r.overlay.getBoundingClientRect();
    return this.r.toDoc(e.clientX - rect.left, e.clientY - rect.top);
  }

  /** Where the press's pointer was last seen (another one's, such as a second finger's, says nothing about it), for a press that ends without being let go (endPress). */
  private lastPointer: PointerEvent | null = null;

  private onDown(e: PointerEvent): void {
    // a mouse's Back and Forward buttons are no clicks on the drawing
    if (e.pointerType === 'mouse' && (e.button === 3 || e.button === 4)) return;
    // (a second pointer, a finger on the screen while the mouse drags, does nothing at all)
    const busy = this.drag;
    if (busy && busy.mode !== 'ink' && busy.mode !== 'ink-erase' && busy.pointerId !== undefined && busy.pointerId !== e.pointerId && this.r.overlay.hasPointerCapture?.(busy.pointerId)) return;
    // (a right-button drag before this press says nothing about the menu this press may open)
    this.rightDragged = false;
    // (a touch comes with no move before it)
    this.pointerCame = true;
    this.commitLabel();
    // Control-click on a Mac is that system's right-click (dragPress; Ctrl+click elsewhere is a
    // drawing modifier, as before): no click, drag or ink here, only the menu the contextmenu event
    // that follows opens; on the text being typed, its spelling and chemistry menu, as a right-click
    if (e.button === 0 && !dragPress(e)) {
      const cap = this.captionEd;
      if (cap && cap.hit(this.docPoint(e)) === 'text') cap.contextMenu(this.docPoint(e), e.clientX, e.clientY);
      return;
    }
    // (a line of ink still going: a palm or a mouse beside the pen does nothing, and any other press
    // means its end was never told, so it ends here)
    const inking = this.drag;
    if (inking?.mode === 'ink' || inking?.mode === 'ink-erase') {
      if (inking.pen && e.pointerType !== 'pen') return;
      this.drag = null;
      this.inkUp(inking);
    }
    // (a drag whose own pointer is gone was never told its end, and ends here, or its step would stay open and Undo do nothing)
    this.endPress();
    if (this.inkDown(e)) return;
    // picking a focal point: this click names the atom, bond or ring
    if (this.focalPicking && e.button === 0) { this.pickFocalAt(this.docPoint(e)); return; }
    // Link Steps in Order: this click is the next structure or arrow of the sequence
    if (this.linking && e.button === 0) { this.linkAt(this.docPoint(e)); return; }
    // a role's name over a structure (while roles show): its menu, to set the role by hand
    // (with the selection tool, and not where the name lies over another structure or text: a
    // click there goes to that, as without roles showing)
    if (e.button === 0 && this.tool.kind === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = this.roleTagAt(this.docPoint(e));
      if (tag) { e.preventDefault(); this.onRoleTag(tag.arrow, tag.item, e.clientX, e.clientY); return; }
    }
    // Alt+click on a locked structure (Slides) edits it this once: the lock lifts for this press
    // and comes back when the button is let go
    if (this.structuresLocked && e.altKey && e.button === 0) {
      const structure = () => { const h = this.hitTestNow(this.docPoint(e)); return h?.kind === 'atom' || h?.kind === 'bond'; };
      // (one drawn since is not held: Alt is only what it is elsewhere, and the others stay locked)
      if (!structure()) {
        this.relockAfter = true;
        if (!structure()) this.relockAfter = false;
      }
    }
    // a press on the handles or border of the text box being typed in (Slides, Design): typing
    // ends and the box stays selected, for the press to resize or move it, as in PowerPoint
    if (this.captionEd?.isOpen && e.button === 0 && this.textFirst && this.captionEdId !== null) {
      const id = this.captionEdId, q = this.docPoint(e);
      const onHandle = this.handleAt(q)?.kind === 'caption';
      if (onHandle || this.textBorderAt(q) === id) {
        this.closeCaption();
        if (this.doc.captions.has(id)) { this.sel = emptySel(); this.sel.captions.add(id); }
      }
    }
    // a press on the text being typed (or its width handle) goes to the text
    const cap = this.captionEd;
    if (cap && e.button === 2 && cap.hit(this.docPoint(e)) === 'text') {
      // right-click on the text: spelling suggestions and chemistry fixes
      cap.contextMenu(this.docPoint(e), e.clientX, e.clientY);
      return;
    }
    if (cap && e.button === 0 && cap.hit(this.docPoint(e))) {
      const p = this.docPoint(e);
      // Ctrl+click on a link in the text being typed follows it, as in Word
      if (cap.pointerDown(p, e.shiftKey, e.ctrlKey || e.metaKey)) return;
      const rect = this.r.overlay.getBoundingClientRect();
      this.r.overlay.setPointerCapture(e.pointerId);
      this.drag = { pointerId: e.pointerId, start: p, startScreen: { x: e.clientX - rect.left, y: e.clientY - rect.top }, hit: null, button: 0, moved: false, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, mode: 'text', last: p };
      return;
    }
    // a link in a caption: Ctrl+click follows it (or a plain click with the Select tool, when
    // Edit > Typing and Spelling says so)
    if (e.button === 0 && !e.shiftKey && !e.altKey) {
      const ctrl = e.ctrlKey || e.metaKey;
      const link = ctrl || (!typingPrefs.linkCtrlClick && this.tool.kind === 'select') ? this.captionLinkAt(this.docPoint(e)) : null;
      if (link) {
        e.preventDefault();
        this.closeCaption();
        void followLink(link);
        return;
      }
    }
    // a click on a selected Smart Scheme's + adds a species there
    if (e.button === 0 && !e.shiftKey && !e.altKey) {
      const add = this.smartAddAt(this.docPoint(e));
      if (add) {
        e.preventDefault();
        this.closeCaption();
        // beside a picked species: a branch leading away from it on that side; before a route's first species: a new start
        if (add.side !== undefined) this.smartAddBranch(add.frame, add.after, 'out', add.side);
        else if (add.lead) this.smartAddBranch(add.frame, add.after, 'in');
        else this.smartInsert(add.frame, add.after, add.link);
        return;
      }
      // a click on a selected Energy Diagram's dashed + circle inserts a new species there
      const eg = this.energyGapAt(this.docPoint(e));
      if (eg) {
        e.preventDefault();
        this.closeCaption();
        this.energyInsertAt(eg.frame, eg.path, eg.afterCol);
        return;
      }
    }
    // a click on a "+" box above or below a reaction arrow starts the text there
    // (Alt+click goes to what is under the box instead)
    const slot = e.button === 0 && !e.shiftKey && !e.altKey ? this.helperAt(this.docPoint(e), false) : null;
    const under = slot ? this.hitTest(this.docPoint(e)) : null;
    if (slot && (!under || under.kind === 'arrow' && under.id === slot.id)) {
      e.preventDefault();
      this.closeCaption();
      this.typeBesideArrow(slot.id, slot.side);
      return;
    }
    this.closeCaption();
    // the Freeform pen: each press puts the next point down (drag out from it to curve through it)
    if (e.button === 0 && !this.painter && this.tool.kind === 'pen') {
      this.r.overlay.setPointerCapture(e.pointerId);
      const p = this.wallPoint(this.docPoint(e)), rect = this.r.overlay.getBoundingClientRect();
      this.drag = { pointerId: e.pointerId, start: p, startScreen: { x: e.clientX - rect.left, y: e.clientY - rect.top }, hit: null, button: 0, moved: false, shift: e.shiftKey, alt: e.altKey, ctrl: false, mode: 'pen', last: p };
      return;
    }
    this.keyHot = null;
    this.r.overlay.setPointerCapture(e.pointerId);
    const p = this.wallPoint(this.docPoint(e));
    const rect = this.r.overlay.getBoundingClientRect();
    // drawing a curved arrow through points: each press puts the next point down (drag out from it to set the way the arrow runs through it)
    if (this.liveRoute() && e.button === 0) {
      if (!this.curvedTool()) this.dropRoute();
      else {
        this.drag = { pointerId: e.pointerId, start: p, startScreen: { x: e.clientX - rect.left, y: e.clientY - rect.top }, hit: null, button: 0, moved: false, shift: e.shiftKey, alt: e.altKey, ctrl: false, mode: 'route', last: p };
        return;
      }
    }
    const painting = !!this.painter && e.button === 0;
    const rh = e.button === 0 && !painting ? this.rotateHandle() : null;
    const rotating = !!rh && dist(rh, p) <= this.tol(7);
    // a tilt handle of the selection box: a drag tips or swings the structures in perspective
    const tilt = e.button === 0 && !painting && !rotating ? this.tiltAt(p) : null;
    // Shift+drag from an arrow with an arrow tool branches a new arrow off it (not its handles)
    // (a curved arrow tool's Shift bends in steps on the selected arrow's middle dot)
    const grip = e.button === 0 && !rotating && !tilt && !painting ? this.handleAt(p) : null;
    const reshapes = this.curvedTool() && grip?.kind === 'arrow' && grip.which === 'mid';
    const branching = e.shiftKey && this.tool.kind === 'arrow' && !reshapes;
    let handle = branching ? null : grip;
    // (the width and height handles follow the pointer from where they were pressed, not by their middles)
    if (handle?.kind === 'arrow' && (handle.which === 'ea' || handle.which === 'eb')) handle = { ...handle, off: sub(p, handle.off ? sub(handle.at, handle.off) : handle.at) };
    const hit = handle || rotating || tilt ? null : this.hitTest(p);
    this.drag = {
      pointerId: e.pointerId, start: p, startScreen: { x: e.clientX - rect.left, y: e.clientY - rect.top }, hit, button: e.button, moved: false,
      shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, mode: handle ? 'handle' : rotating ? 'rotate' : 'none', last: p, path: [p],
      ...(e.shiftKey ? { pressShift: true } : {}),
      ...(painting ? { paint: true } : {}),
      ...(e.pointerType === 'pen' ? { pen: true } : {}),
      ...(this.hasSelection() ? { hadSel: true } : {}),
    };
    if (handle) this.drag.handle = handle;
    // a lone pair offered in gray: the arrow starts from it, and with the Lone Pair tool the next pair goes on its atom
    const ghosts = e.button === 0 && !handle && !rotating && !tilt && !painting && !branching ? this.pairGhosts(p, e.altKey) : null;
    if (ghosts) {
      this.drag.hit = { kind: 'atom', id: ghosts.atom };
      if (ghosts.hot && this.curvedTool()) this.drag.ghost = ghosts.hot;
    }
    // or a bond to a hydrogen that isn't drawn
    const hs = e.button === 0 && !handle && !rotating && !tilt && !painting && !branching && !ghosts?.hot ? this.hydrogenGhosts(p, e.altKey) : null;
    if (hs?.hot) { this.drag.hit = { kind: 'atom', id: hs.atom }; this.drag.fromH = { atom: hs.atom, way: hs.hot }; if (hs.any) this.drag.fromAny = hs.ways; }
    this.restOn(null);
    if (handle?.kind === 'group') this.startGroupScale(this.drag, handle.id);
    if (handle?.kind === 'caption') {
      const c = this.doc.captions.get(handle.id)!;
      this.drag.capFrom = { frame: this.r.captionFrame(c), x: c.x, y: c.y, inBox: c.inBox };
    }
    // a text box's border (Slides, Design): a drag moves the box, a click picks it
    if (!handle && !rotating && !tilt && e.button === 0 && !painting) {
      const b = this.textBorderAt(p);
      if (b !== null && (!hit || hit.kind === 'caption')) { this.drag.hit = { kind: 'caption', id: b }; this.drag.border = true; }
    }
    if (tilt) this.startTilt(this.drag, tilt);
    // the selection tool on a guide (where nothing else is): the guide is dragged
    const gh = e.button === 0 && !handle && !rotating && !painting && !hit && this.tool.kind === 'select' ? this.guideUnder(p) : null;
    if (gh) { this.drag.mode = 'guide'; this.drag.guideGrab = gh; }
    // an unlocked TLC plate's spot (with the selection tool, or any tool once the plate is selected):
    // dragging it moves it up or down its lane
    if (e.button === 0 && !handle && !rotating && !painting && !e.shiftKey && !e.ctrlKey && !e.metaKey && this.tool.kind !== 'eraser') {
      const sp = this.tlcSpotUnder(p, hit);
      if (sp && (this.tool.kind === 'select' || this.sel.shapes.has(sp.frame))) this.drag.spot = sp;
      // a selected MO diagram's level: dragging moves it up or down, a click adds an electron
      const ml = sp ? null : this.moLevelUnder(p);
      if (ml) { this.drag.spot = ml; this.moActive = { frame: ml.frame, level: ml.mo! }; }
      const el = sp || ml ? null : this.energyLevelUnder(p);
      if (el) this.drag.spot = el;
      const es = sp || ml || el ? null : this.energySpanUnder(p);
      if (es) this.drag.spot = es;
      // a press on a level's name picks that level for the Side Panel and changes nothing
      const named = sp || ml || el || es ? null : this.moLevelOfName(hit);
      if (named && this.sel.shapes.has(named.frame)) this.drag.moName = named;
    }
    // a curved arrow tool on a selected S-shaped (or longer) arrow's line: dragging there reshapes it
    if (e.button === 0 && !handle && !rotating && !painting && !e.shiftKey && hit?.kind === 'arrow' && this.curvedTool() && this.isSelected(hit)) {
      const r = this.pathArrow(hit.id);
      const pts = r && bezPoints(r);
      if (pts) { this.drag.mode = 'reshape'; this.drag.reshape = { id: hit.id, pts, t: nearestOnPath(pts, p).t }; }
    }
    // a curved arrow's handle or join pressed: the arrow keys and Delete go to it from now on
    if (e.button === 0) { this.contextSpot = null; this.contextRing = null; }
    if (e.button === 0) this.activeHandle = handle?.kind === 'arrow' && handle.which[0] === 'b' ? { id: handle.id, which: handle.which } : null;
    // the selection tool on a charge sign: it can be dragged anywhere round its atom
    if (e.button === 0 && !handle && !rotating && !painting && this.tool.kind === 'select') {
      const c = this.chargeSignAt(p);
      if (c !== null) this.drag.charge = c;
    }
    // a Perspective tool on a structure: a drag turns it (and everything selected with it)
    if (e.button === 0 && !handle && !rotating && !painting && this.tool.kind === 'perspective' && (hit?.kind === 'atom' || hit?.kind === 'bond')) this.startTurn(this.drag, hit, this.tool.real);
    if (rotating) {
      const center = this.turnCentre(this.selBox()!);
      this.drag.rot = { snap: snapshot(this.doc, this.sel, this.measure()), center, from: angleOf(sub(p, center)), angle: 0 };
    }
    // a template's outline shows where it will go while the mouse is held
    if (e.button === 0 && this.tool.kind === 'template' && !handle && !rotating) this.requestOverlay();
    if (e.button === 1 || e.button === 2) {
      this.drag.mode = 'pan';
      this.drag.panOrigin = { ox: this.r.view.ox, oy: this.r.view.oy };
      e.preventDefault();
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.drag && this.lastPointer?.pointerId === e.pointerId) this.lastPointer = e;
    // (a mouse or another touch moving while a pen draws ink is no part of the line)
    if (this.drag?.pointerId !== undefined && e.pointerId !== this.drag.pointerId) return;
    const p = this.wallPoint(this.docPoint(e));
    this.pointer = p;
    this.setMods(e, false);
    this.lastClient = { x: e.clientX, y: e.clientY };
    // (a card or menu closing over the drawing leaves the mouse on it without a pointerenter)
    this.pointerInside = this.pointerCame = true;
    const d = this.drag;
    if (d?.mode === 'ink' || d?.mode === 'ink-erase') { this.inkMove(e, d); return; }
    // (with an ink tool nothing under the pointer lights up or takes the press: it all draws)
    if (!d && this.tool.kind === 'ink') { this.showInkCursor(); return; }
    this.setSmartHover(p, e.timeStamp);
    if (d?.mode === 'text') {
      this.captionEd?.pointerMove(p);
      return;
    }
    if (!d && this.focalPicking) { this.r.overlay.style.cursor = 'crosshair'; this.requestOverlay(); return; }
    if (!d && this.linking && this.linkingCurrent()) { this.r.overlay.style.cursor = this.linkTokenAt(p) ? 'pointer' : 'crosshair'; return; }
    if (!d && this.roleTags.length) {
      const tag = this.tool.kind === 'select' && !!this.roleTagAt(p);
      if (tag) { this.r.overlay.style.cursor = 'pointer'; this.roleTagHover = true; return; }
      if (this.roleTagHover) { this.roleTagHover = false; this.r.overlay.style.cursor = ''; }
    }
    if (!d) this.linkTitle(p);
    // (the handles and border of the text box being typed in come before its text, Slides and Design)
    const onFrame = !d && !!this.captionEd?.isOpen && this.textFirst && (this.handleAt(p)?.kind === 'caption' || (this.captionEdId !== null && this.textBorderAt(p) === this.captionEdId));
    if (!d && !onFrame && this.captionEd?.hit(p)) {
      this.r.overlay.style.cursor = this.captionEd.cursor(p);
      return;
    }
    if (!d) {
      const rh = this.rotateHandle();
      const onRotate = !!rh && dist(rh, p) <= this.tol(7);
      const tilt = onRotate ? null : this.tiltAt(p);
      const handle = onRotate || tilt ? null : this.handleAt(p);
      // (over a lone pair offered in gray, its atom is what the tool is on)
      const ghosts = handle || onRotate || tilt ? null : this.pairGhosts(p, e.altKey);
      const hs = handle || onRotate || tilt || ghosts?.hot ? null : this.hydrogenGhosts(p, e.altKey);
      const h: Hit = handle || onRotate || tilt ? null : ghosts ? { kind: 'atom', id: ghosts.atom } : hs?.hot ? { kind: 'atom', id: hs.atom } : this.hitTest(p);
      this.restOn(hs?.atom ?? (h?.kind === 'atom' ? h.id : null));
      // a text box's border (Slides, Design): the four-way arrow, as in PowerPoint
      this.overBorder = !handle && !onRotate && !tilt && (!h || h.kind === 'caption') && this.textBorderAt(p) !== null;
      if (!sameHit(h, this.hover)) { this.hover = h; }
      // the keyboard highlight gives way to the mouse once it moves (a finger doesn't hover, so
      // a touch leaves it); in ChemDraw's way, once the mouse rests on something new
      if (this.keyHot && !this.options.stickyHotspot) {
        const at = this.keyHotAt;
        if (!at) this.keyHotAt = this.lastClient;
        else if (e.pointerType !== 'touch' && Math.hypot(e.clientX - at.x, e.clientY - at.y) > Editor.FOLLOW_PX) this.keyHot = null;
      } else if (this.keyHot) {
        if (!h) { this.keyHotHover = null; this.cancelTakeover(); }
        else if (sameHit(h, this.keyHotHover)) this.cancelTakeover();
        else this.takeoverSoon(h);
      }
      this.lastHover = { onRotate, handle, h, tilt };
      // the "+" box shows only where nothing else is under the pointer (Alt hides it)
      const near = !handle && !onRotate && !e.altKey ? this.helperAt(p, true) : null;
      const slot = near && (!h || h.kind === 'arrow' && h.id === near.id) ? near : null;
      if (slot?.id !== this.helperHover?.id || slot?.side !== this.helperHover?.side) this.helperHover = slot;
      this.showPointer(e.ctrlKey || e.metaKey);
      const gh = !h && !handle && !onRotate && !slot && this.tool.kind === 'select' ? this.guideUnder(p) : null;
      if (gh) this.r.overlay.style.cursor = gh.part === 'middle' ? 'move' : gh.part === 'x' ? 'col-resize' : 'row-resize';
      if (slot) this.r.overlay.style.cursor = 'pointer';
      // over an unlocked TLC plate's spot: it can be dragged up or down
      if (!handle && !onRotate && !slot && this.tool.kind !== 'eraser' && !this.painter) {
        const sp = this.tlcSpotUnder(p, h);
        if (sp && (this.tool.kind === 'select' || this.sel.shapes.has(sp.frame))) this.r.overlay.style.cursor = 'ns-resize';
        else if (!sp && this.energyGapAt(p)) this.r.overlay.style.cursor = 'pointer';
        else if (!sp && (this.moLevelUnder(p) || this.energyLevelUnder(p))) this.r.overlay.style.cursor = 'ns-resize';
        else if (!sp && this.energySpanUnder(p)) this.r.overlay.style.cursor = 'ew-resize';
      }
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'pen') {
      const rect = this.r.overlay.getBoundingClientRect();
      if (Math.hypot(e.clientX - rect.left - d.startScreen.x, e.clientY - rect.top - d.startScreen.y) > 3) d.moved = true;
      d.last = this.wallPoint(this.docPoint(e));
      this.requestOverlay(e.timeStamp);
      return;
    }
    const rect = this.r.overlay.getBoundingClientRect();
    const sp = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    // (an MO or Energy diagram's level moves vertically; an Energy span moves horizontally)
    const far = d.mode === 'none' && d.spot?.energySpan !== undefined ? Math.abs(sp.x - d.startScreen.x) > 3
      : d.mode === 'none' && (d.spot?.mo !== undefined || d.spot?.energy !== undefined) ? Math.abs(sp.y - d.startScreen.y) > 3
      : Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) > 3;
    if (!d.moved && far) {
      d.moved = true;
      // the Eraser dragged takes the lines of ink it passes over (a click takes any one thing)
      if (d.mode === 'none' && d.button === 0 && !d.paint && this.tool.kind === 'eraser') {
        d.mode = 'ink-erase';
        d.pointerId = e.pointerId;
        if (e.pointerType === 'pen') d.pen = true;
        this.doc.begin('Erase Ink');
        this.inkErase([d.start]);
        this.inkMove(e, d);
        return;
      }
      if (d.mode === 'none') d.mode = d.spot ? 'spot' : this.dragModeFor(d);
      if (d.mode === 'spot') {
        this.r.overlay.style.cursor = d.spot!.energySpan ? 'ew-resize' : 'ns-resize';
        this.doc.begin(d.spot!.energySpan ? 'Move Energy Span' : d.spot!.mo !== undefined || d.spot!.energy !== undefined ? 'Move Level' : 'Move Spot');
        this.selectOnly({ kind: 'shape', id: d.spot!.frame });
      }
      if (d.mode === 'reshape') this.doc.begin('Bend Arrow');
      if (d.mode === 'handle') this.doc.begin(d.handle!.which === 'mid' || d.handle!.which[0] === 'b' ? 'Bend Arrow' : d.handle!.which === 'ea' || d.handle!.which === 'eb' ? 'Reshape Arc' : d.handle!.kind === 'shape' && this.cropping === d.handle!.id ? 'Crop Picture' : 'Resize');
      if (d.mode === 'rotate') this.doc.begin('Rotate');
      if (d.mode === 'move') {
        this.r.overlay.style.cursor = d.ctrl ? 'copy' : 'grabbing';
        this.doc.begin(d.charge !== undefined ? 'Move Charge' : d.ctrl ? 'Copy' : 'Move');
        if (d.charge !== undefined) {
          const id = freeCharge(this.doc, d.charge, this.r.chargeBox(this.doc, this.doc.atoms.get(d.charge)!)!);
          d.hit = { kind: 'shape', id };
          d.ctrl = false;
          this.sel = emptySel();
        }
        if (d.hit && !this.isSelected(d.hit)) {
          // dragging an unselected atom or object moves just that (a copy takes its whole structure)
          this.sel = emptySel();
          if (d.ctrl && (d.hit.kind === 'atom' || d.hit.kind === 'bond')) this.selectFragment(d.hit.kind === 'atom' ? d.hit.id : this.doc.bonds.get(d.hit.id)!.a1, false);
          else {
            this.addToSel(this.groupFirst(d.hit));
            if (this.options.groupClick === 'group') this.sel = this.withGroupsPicked(this.sel);
            this.sel = withBracketPartners(this.doc, this.sel, (id) => this.shapePickable(id));
          }
        }
        // Ctrl+drag: a copy goes with the pointer and the original stays where it was
        if (d.ctrl) {
          // (a table is copied with the structures in its cells, which go with it as it moves; the originals
          // stay in the table left behind, not pulled into the copy lying over them as it starts to move)
          const doc = this.doc;
          d.stay = new Set(doc.atoms.keys());
          // (with everything the copy takes, a frame's members too, and what is stuck to those atoms:
          // a circled charge sign, lone pair or pinned arrow, and the text tied to those structures,
          // a label or caption, as Cut takes it)
          // (a bond Shift+clicked out of the selection is left behind, as Copy leaves it)
          const ids = copiedIds(doc, this.withCellStructures(this.copySelection()));
          // (of structures that go whole: what is stuck to one copied in part stays with it, as Copy leaves it)
          const whole = new Set<number>(), seen = new Set<number>();
          for (const id of ids.atoms) {
            if (seen.has(id) || !doc.atoms.has(id)) continue;
            const all = [...doc.fragmentOf(id)];
            for (const x of all) seen.add(x);
            if (all.every((x) => ids.atoms.has(x))) for (const x of all) whole.add(x);
          }
          const pinned = pinnedTo(doc, whole);
          for (const id of pinned.shapes) ids.shapes.add(id);
          for (const id of pinned.arrows) ids.arrows.add(id);
          const tied = withTiedText(doc, { ...ids, leftOut: undefined });
          // (not the chiral flag of a ring copied open)
          const open = new Set<number>();
          for (const b of ids.leftOut ?? []) {
            const at = doc.bonds.get(b)?.a1;
            if (at !== undefined && !open.has(at)) for (const x of doc.fragmentOf(at)) open.add(x);
          }
          const loose = new Set(open.size ? looseFlags(doc, (first) => open.has(first)) : []);
          const shapes = new Set([...tied.shapes].filter((id) => { const s = doc.shapes.get(id); return !s || !isChiralFlag(s) || !(loose.has(id) || s.pin?.ref.some((x) => open.has(x))); }));
          const part = copiedDrawing(this.doc, { ...tied, shapes, leftOut: ids.leftOut });
          const pb = part.bounds();
          if (pb) this.sel = insertDrawing(this.doc, part, { x: (pb.x1 + pb.x2) / 2, y: (pb.y1 + pb.y2) / 2 }, 'Copy');
        }
      }
      if (d.mode === 'pan') this.r.overlay.style.cursor = 'grabbing';
      if (d.moved) this.onStatus();
    }
    if (!d.moved) return;
    if (d.mode === 'spot') {
      this.dragSpot(d.spot!, p, e.shiftKey);
      d.last = p;
      this.requestScene(e.timeStamp);
      return;
    }
    if (d.mode === 'guide') {
      const g = this.doc.guides, gg = d.guideGrab!;
      const x = g?.list[gg.index];
      if (g && x) {
        if (d.guideFrom === undefined) d.guideFrom = g;
        // a guide snaps to the drawing's major ticks (from its top left) unless Alt is held
        const at = e.altKey || g.snapOff ? p : { x: Math.round(p.x / g.minor) * g.minor, y: Math.round(p.y / g.minor) * g.minor };
        const list = g.list.slice();
        list[gg.index] = movedGuide(x, gg.part, at);
        this.doc.guides = { ...g, list };
        this.onGuides();
      }
      d.last = p;
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'pan') {
      this.r.view.ox = d.panOrigin!.ox + (sp.x - d.startScreen.x);
      this.r.view.oy = d.panOrigin!.oy + (sp.y - d.startScreen.y);
      this.requestScene(e.timeStamp);
      return;
    }
    if (d.mode === 'move') {
      // Shift keeps the move straight across or straight up and down from where it started
      const free = sub(p, d.start);
      let want = e.shiftKey ? lockAxis(free) : free;
      const done = d.applied ?? { x: 0, y: 0 };
      // the end of a bond dragged on its own keeps the bond's length, swinging round the other end (Alt: any length; Shift: straight across or down)
      if (d.pivot === undefined) d.pivot = this.bondEndPivot(d);
      const pv = !e.shiftKey && !e.altKey ? d.pivot : null;
      if (pv) {
        const from = sub(this.doc.atoms.get(pv.id)!, done);
        const aim = sub(add(from, free), pv.about);
        if (len(aim) > 1e-6) want = sub(add(pv.about, mul(norm(aim), pv.r)), from);
      }
      let to = want;
      this.guideLines = [];
      // smart guides: edges and middles snap into line with other shapes and the page (Alt: off)
      if (this.smartGuides && !e.altKey && !pv) {
        if (!d.guide) {
          // (measured where the drag started: Alt may have moved the selection already)
          const box = this.selBox();
          const st = this.guideStops();
          if (box) d.guide = { box: { x1: box.x1 - done.x, y1: box.y1 - done.y, x2: box.x2 - done.x, y2: box.y2 - done.y }, targets: this.guideTargets(), stops: st && { xs: st.xs.map((x) => x - done.x), ys: st.ys.map((y) => y - done.y) } };
        }
        if (d.guide) {
          const g = guideSnap(d.guide.box, want, d.guide.targets, this.tol(6), d.guide.stops);
          const across = want.y === 0 && e.shiftKey, upDown = want.x === 0 && e.shiftKey;
          to = { x: upDown ? 0 : g.offset.x, y: across ? 0 : g.offset.y };
          // (a straight move keeps only the guides along its way)
          this.guideLines = g.lines.filter((l) => !(across && l.y1 === l.y2 && l.x1 !== l.x2) && !(upDown && l.x1 === l.x2 && l.y1 !== l.y2));
        }
      }
      // the drawing's guides: the atom or bond end grabbed goes onto a guide and its ticks (Alt: off)
      this.guideSnapped = [];
      if (this.guidesSnap() && !e.altKey && !pv) {
        if (!d.grabbed) { const g0 = this.grabbedPoint(d); if (g0) d.grabbed = sub(g0, done); }
        if (d.grabbed) {
          const target = add(d.grabbed, to);
          const sn = snapToGuides(target, this.doc.guides!, guideLines(this.doc.guides!, this.viewArea()), this.tol(6));
          const across = want.y === 0 && e.shiftKey, upDown = want.x === 0 && e.shiftKey;
          to = { x: upDown ? to.x : to.x + sn.at.x - target.x, y: across ? to.y : to.y + sn.at.y - target.y };
          this.guideSnapped = sn.on;
        }
      }
      // the grid and drawing guides (Slides; Alt: off)
      if (this.moveSnap && !e.altKey && !pv) {
        if (!d.snapBox) { const b = this.selBox(); if (b) d.snapBox = { x1: b.x1 - done.x, y1: b.y1 - done.y, x2: b.x2 - done.x, y2: b.y2 - done.y }; }
        if (d.snapBox) {
          const snapped = this.moveSnap(d.snapBox, to, this.tol(6));
          to = { x: want.x === 0 && e.shiftKey ? 0 : snapped.x, y: want.y === 0 && e.shiftKey ? 0 : snapped.y };
        }
      }
      // an atom dragged onto another atom sticks to it, and the two become one at the lift (Alt: off)
      d.joinTo = undefined;
      // (only an atom picked itself: one moving with a picked frame round it, a diagram's, isn't joined)
      if (d.hit?.kind === 'atom' && this.sel.atoms.has(d.hit.id) && d.charge === undefined && !d.ctrl && !e.altKey) {
        // (a bond end keeping its length still joins an atom the pointer is on)
        const t = this.joinTarget(d.hit.id, add(this.doc.atoms.get(d.hit.id)!, sub(pv ? free : to, done)));
        if (t) { d.joinTo = t.id; to = add(done, sub(t, this.doc.atoms.get(d.hit.id)!)); this.guideLines = []; }
      }
      // nothing goes past a fixed edge of the page grid
      const walls = this.walls?.();
      if (walls) {
        if (!d.wallBox) { const b = this.movingBox(d.brackets); if (b) d.wallBox = { x1: b.x1 - done.x, y1: b.y1 - done.y, x2: b.x2 - done.x, y2: b.y2 - done.y }; }
        if (d.wallBox) {
          const kept = clampMove(d.wallBox, to, walls);
          // (held back by the edge, it is not on the atom it was to join)
          if (Math.hypot(kept.x - to.x, kept.y - to.y) > 1e-6) d.joinTo = undefined;
          to = kept;
        }
      }
      this.moveSelection(to.x - done.x, to.y - done.y, d.stay, d);
      // arrows and lone pairs stuck to what moves go along with it as it goes
      if (hasPins(this.doc)) followPins(this.doc);
      d.applied = to;
      d.last = p;
      this.requestScene(e.timeStamp);
      return;
    }
    if (d.mode === 'rotate') {
      const r = d.rot!;
      let ang = angleOf(sub(p, r.center)) - r.from;
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      // Shift or Alt turns in 15° steps
      ang = e.shiftKey || e.altKey ? snapAngle(ang) : Math.round(ang / DEG) * DEG;
      r.angle = ang;
      transform(this.doc, r.snap, rotation(r.center, ang), false, this.textTurn(ang / DEG));
      if (hasPins(this.doc)) followPins(this.doc);
      d.last = p;
      this.requestScene(e.timeStamp);
      return;
    }
    if (d.mode === 'turn3d') {
      const t = d.persp!;
      t.dx = sp.x - d.startScreen.x;
      t.dy = sp.y - d.startScreen.y;
      t.shift = e.shiftKey;
      d.last = p;
      this.turnTo(d);
      return;
    }
    if (d.mode === 'route') {
      d.last = p;
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'reshape') {
      const rs = d.reshape!;
      const r = this.doc.arrows.get(rs.id);
      if (r && d.moved) this.putPath(r, dragCurveAt(rs.pts, rs.t, p));
      d.last = p;
      this.requestScene(e.timeStamp);
      return;
    }
    if (d.mode === 'handle') {
      const h = d.handle!;
      if (h.kind === 'caption') {
        this.resizeTextBox(d, p);
        d.last = p;
        this.requestScene(e.timeStamp);
        this.requestOverlay(e.timeStamp);
        return;
      }
      if (h.kind === 'group') {
        this.scaleGroup(d, p, e.shiftKey, e.ctrlKey || e.metaKey);
        d.last = p;
        this.requestScene(e.timeStamp);
        return;
      }
      if (h.kind === 'arrow') {
        const r = this.doc.arrows.get(h.id);
        if (r) {
          // (a handle drawn off the shaft bends the arrow as if it were on it)
          const at = h.off ? sub(p, h.off) : p;
          d.arrow0 ??= structuredClone(r);
          // an S's handles and joins: smooth joins stay smooth (Alt: a sharp corner), Shift turns in 15° steps
          const pts = h.which[0] === 'b' ? bezPoints(r) : null;
          let patch = pts
            ? { bez: bezFrom(r.tail, r.head, dragPathPoint(pts, Number(h.which.slice(1)) + 1, at, { corner: e.altKey, step: e.shiftKey })) }
            : h.which === 'tail' || h.which === 'head' ? dragArrowHandle(r, h.which, at, e.altKey)
            : dragArrowHandle(d.arrow0!, h.which, at, e.altKey, e.shiftKey);
          // (turned over and back in one drag: the head it had when the drag began)
          if (h.which[0] !== 'b' && h.which !== 'tail' && h.which !== 'head' && !patch.headStyle && (r.headStyle !== d.arrow0!.headStyle || r.tailStyle !== d.arrow0!.tailStyle)) patch = { ...patch, headStyle: d.arrow0!.headStyle, tailStyle: d.arrow0!.tailStyle };
          // a half head keeps its barb on the outside of an S's last bend
          if (h.which[0] === 'b' && headBend(r) !== headBend({ ...r, ...patch })) Object.assign(patch, { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) });
          // bent by hand, it keeps that bend from now on (Clean Up Arrow lets it find its own way again)
          if ((h.which === 'mid' || h.which[0] === 'b' || h.which === 'ea' || h.which === 'eb') && r.pin) patch = { ...patch, bent: true };
          // a connector's end sticks to the connection point it is dropped on, and comes loose elsewhere
          if ((h.which === 'tail' || h.which === 'head') && (this.glueArrows || r.from || r.to || isElbow(r))) {
            const key = h.which === 'tail' ? 'from' : 'to';
            const port = this.portAt(p);
            patch = port ? { [h.which]: port.at, [key]: { shape: port.shape, port: port.port } } : { [h.which]: p, [key]: undefined };
          } else if ((h.which === 'tail' || h.which === 'head') && isCurved(r) && !r.equilibrium && !e.altKey) {
            // a curved arrow's end dropped on a lone pair, atom or bond snaps to it (Alt: anywhere)
            const snap = this.snapPushEnd(r, h.which, p);
            if (snap) patch = snap.patch;
            if (h.which === 'tail') d.pairFor = snap?.push.pair ? snap.push : undefined;
          } else d.pairFor = undefined;
          this.doc.updateArrow(h.id, patch);
        }
      } else {
        const sh = this.doc.shapes.get(h.id);
        if (sh) this.doc.updateShape(h.id, this.cropping === h.id ? dragCropHandle(sh, h.which, p) : dragShapeHandle(sh, h.which, p, e.altKey, { keep: e.shiftKey, centre: e.ctrlKey || e.metaKey }));
      }
      d.last = p;
      this.requestScene(e.timeStamp);
      return;
    }
    // Alt (any angle) and Shift (a square or circle) count while held, not only when pressed first
    if (d.mode === 'draw' && this.liveMods()) { d.alt = e.altKey; d.shift = e.shiftKey; }
    if (this.freeAngleTool(d)) d.alt = e.altKey || this.spaceHeld;
    d.last = p;
    d.path?.push(p);
    this.hover = this.hitTest(p);
    if (d.fromAny && d.fromH && this.doc.atoms.has(d.fromH.atom)) d.fromH = { atom: d.fromH.atom, way: acrossWay(d.fromAny, sub(p, d.start)) };
    if (d.mode === 'draw' && this.curvedTool()) { const over = this.hydrogenGhosts(p, d.alt, d)?.atom ?? (this.hover?.kind === 'atom' ? this.hover.id : null); this.restOn(over); }
    this.requestOverlay(e.timeStamp);
  }

  private dragModeFor(d: Drag): Drag['mode'] {
    if (d.paint) return 'marquee';
    if (d.charge !== undefined) return 'move';
    // a Perspective tool turns a structure, selected or not
    if (d.persp) return 'turn3d';
    // with any drawing tool, dragging what is already selected moves it (as in ChemDraw)
    // (but not what an undo selected, with a curved arrow tool: an arrow undone is drawn again from the same atom)
    if (d.hit && !d.ghost && !d.fromH && this.tool.kind !== 'eraser' && this.isSelected(d.hit) && !(this.curvedTool() && this.sel === this.undoSel)) return 'move';
    switch (this.tool.kind) {
      case 'select':
        return d.hit ? 'move' : 'marquee';
      case 'symbol':
        // press on an atom and drag: the lone pair (dot, circled charge) goes round it after the pointer
        return d.hit?.kind === 'atom' && this.symbolAims(this.tool.symbol) ? 'draw' : 'none';
      case 'eraser':
      case 'element':
      case 'mark':
      case 'attach':
      case 'hdot':
        return 'none';
      case 'bond':
      case 'chain':
      case 'ring':
      case 'arrow':
      case 'shape':
      case 'bracket':
      case 'template':
      case 'fragment':
        return 'draw';
      case 'pen':
      case 'ink':
      case 'newman':
        return 'none';
      case 'perspective':
        return 'marquee';
      case 'text':
        // dragging across empty space makes a text box that wide
        return d.hit && d.hit.kind === 'caption' ? 'move' : d.hit ? 'none' : 'draw';
    }
  }

  /**
   * Forget the press going on, as if it never happened (a finger that turned out to be the start
   * of a two-finger pinch): nothing is drawn or selected, and a move already under way goes back,
   * with nothing left to undo or redo.
   */
  abandonPress(): void {
    this.relock();
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.guideLines = [];
    if (d.mode === 'guide' && d.guideFrom !== undefined) { this.doc.guides = d.guideFrom; this.onGuides(); }
    if (d.mode === 'ink') this.requestOverlay();
    if (d.moved && (d.mode === 'move' || d.mode === 'spot' || d.mode === 'rotate' || d.mode === 'handle' || d.mode === 'reshape' || (d.mode === 'turn3d' && d.persp?.begun)) || d.mode === 'ink-erase') {
      this.doc.abandon();
      this.afterUndo();
    }
    this.requestScene();
  }

  /** The press is taken away: it ends where it got to, as if let go; one that hadn't moved is forgotten. */
  private takePress(e: PointerEvent): void {
    // (an eraser press has its step open already, moved or not)
    if (this.drag && (this.drag.moved || this.drag.mode === 'ink-erase')) this.onUp(e);
    else { this.drag = null; this.relock(); }
  }

  /**
   * End the press going on, as when the system takes the pointer away: what is drawn, moved or
   * erased so far stays in this drawing, as one step. Before another drawing comes into the editor,
   * which the rest of the press would otherwise go on in, and as a press begins with the last one's end never told.
   */
  private endPress(): void {
    const d = this.drag, e = this.lastPointer, typing = this.captionEd;
    if (!d) return;
    d.pointerId = undefined;
    if (e) this.takePress(new (e.constructor as typeof PointerEvent)('pointercancel', e));
    else this.abandonPress();
    this.relock();
    // (a text box drawn with the press isn't typed in once another drawing is here)
    if (this.captionEd !== typing) this.closeCaption();
  }

  /**
   * The structures were unlocked for one Alt+click: lock them again when it ends. Only the press
   * is unlocked: the lock itself (structuresLocked as set from outside) is kept as it is, so one
   * turned off, or changed by a change of mode, while the press is held stays as it was set.
   */
  private relockAfter = false;

  /** A press unlocked for Alt+click that ends without being let go (taken away, or a pinch): lock again now. */
  private relock(): void {
    if (!this.relockAfter) return;
    this.relockAfter = false;
    this.lastHit = null;
  }

  private onUp(e: PointerEvent): void {
    if (this.relockAfter) queueMicrotask(() => this.relock());
    if (this.drag?.pointerId !== undefined && e.pointerId !== this.drag.pointerId) return;
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.mode === 'ink' || d.mode === 'ink-erase') {
      // (where it was let go is part of the line; a press the system took away says no place)
      if (e.type === 'pointerup') this.inkMove(e, d);
      this.inkUp(d);
      return;
    }
    if (d.moved) this.showPointer(e.ctrlKey || e.metaKey);
    const p = this.wallPoint(this.docPoint(e));
    if (d.mode === 'pen') {
      if (e.type !== 'pointercancel') this.penPress(d.start, d.moved ? sub(d.last, d.start) : null);
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'text') {
      this.captionEd?.pointerUp();
      if (this.painter && this.captionEd) this.painter.text(this.captionEd.ed);
      return;
    }
    if (d.button === 2) {
      const ctx = this.pendingContext;
      // a pan whose menu event came while the button was down (macOS) has had it: nothing left to hold back
      this.rightDragged = d.moved && !ctx;
      this.pendingContext = null;
      if (ctx && !d.moved) this.onContextMenu(ctx);
    }
    if (d.mode === 'pan') { this.requestScene(e.timeStamp); return; }
    if (d.mode === 'guide') {
      // a guide dropped outside the drawing area goes, as in PowerPoint
      const rect = this.r.overlay.getBoundingClientRect();
      const out = e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
      const g = this.doc.guides;
      if (g && d.guideFrom !== undefined) {
        // the guide followed the pointer: the move (or its removal) is one step of Undo from where it began
        const to = out ? { ...g, list: g.list.filter((_, i) => i !== d.guideGrab!.index) } : g;
        this.doc.guides = d.guideFrom;
        this.setGuides(to, out ? 'Remove Guide' : 'Move Guide');
      } else if (out && g) this.setGuides({ ...g, list: g.list.filter((_, i) => i !== d.guideGrab!.index) }, 'Remove Guide');
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'route') {
      // a point dragged out: the arrow runs through it the way it was dragged
      if (d.moved) this.routePoint(d.start, sub(d.last, d.start));
      else this.routeClick(p, d.alt);
      this.requestOverlay(e.timeStamp);
      return;
    }
    if (d.mode === 'reshape' && d.moved) { this.doc.commit(); this.changed(); return; }
    if (d.mode === 'spot') { this.doc.commit(); this.changed(); return; }
    // a selected MO diagram's level pressed and let go: one more electron (none again after full)
    if (!d.moved && d.button === 0 && d.spot?.mo !== undefined && e.type !== 'pointercancel') { this.clickMoLevel(d.spot.frame, d.spot.mo); return; }
    if (!d.moved && d.button === 0 && d.moName && e.type !== 'pointercancel') { this.selectOnly({ kind: 'shape', id: d.moName.frame }); this.moActive = d.moName; this.changed(); return; }
    if (d.mode === 'turn3d') { this.finishTurn(d); return; }
    if (d.mode === 'handle' || d.mode === 'rotate') {
      if (d.moved) {
        if (d.pairFor) this.addPairOf(d.pairFor);
        // (an arrow's end now on another atom: a charge there makes way, as for a new arrow)
        // (only the charge: the arrow stays as it was drawn, and one put down free, with Alt, is on no atom)
        const h = d.handle, end = h?.kind === 'arrow' && (h.which === 'tail' || h.which === 'head') ? this.doc.arrows.get(h.id) : undefined;
        if (end?.pin?.[h!.which as 'tail' | 'head'] && isCurved(end) && arrowKind(end) === 'mechanism') this.chargesByArrows([end.id], false);
        this.doc.commit(); this.changed(); }
      return;
    }
    if (d.mode === 'move') {
      this.guideLines = [];
      if (d.joinTo !== undefined && d.hit?.kind === 'atom' && this.doc.atoms.has(d.joinTo) && this.doc.atoms.has(d.hit.id)) {
        mergeAtom(this.doc, d.joinTo, d.hit.id);
        this.sel.atoms.delete(d.hit.id);
        this.sel.bonds = new Set([...this.sel.bonds].filter((b) => this.doc.bonds.has(b)));
      }
      this.doc.commit();
      this.changed();
      return;
    }
    if (d.mode === 'marquee') {
      if (this.lassoing(d)) this.selectLasso(d.path!, d.shift);
      else this.selectRect(d.start, p, d.shift);
      if (d.paint) this.painter?.things(this.sel);
      this.requestScene(e.timeStamp);
      this.onChange();
      return;
    }
    if (!d.moved && d.paint) {
      // the thing clicked, on its own (a bond, not its atoms too)
      this.sel = emptySel();
      if (d.hit) this.selSet(d.hit.kind).add(d.hit.id);
      this.painter?.things(this.sel);
      this.requestScene(e.timeStamp);
      this.onChange();
      return;
    }
    if (!d.moved) this.click(d, p);
    else if (d.mode === 'draw') {
      if (this.liveMods(d)) { d.alt = e.altKey; d.shift = e.shiftKey; }
      if (this.freeAngleTool(d)) d.alt = e.altKey || this.spaceHeld;
      this.drawFrom = d.hit?.kind === 'atom' ? d.hit.id : undefined;
      try { this.finishDraw(d, p); } finally { this.drawFrom = undefined; }
    }
    this.hover = this.hitTest(p);
    this.requestScene(e.timeStamp);
  }

  /** The point on the page under the pointer, and whether something there (or the selection's box) would take a click. */
  pointAt(e: MouseEvent): { p: Vec; taken: boolean } {
    const p = this.docPoint(e);
    const b = this.hasSelection() ? this.selBox() : null;
    const pad = this.tol(8);
    const onSel = !!b && p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad;
    return { p, taken: onSel || !!this.hitTest(p) || !!this.captionEd?.hit(p) };
  }

  /**
   * Right-click: what is under the pointer. Something not already selected becomes the
   * selection first: just that atom or bond, not its whole structure (issue #327), so the menu
   * is for what was clicked (commands for whole structures still reach the structure from it).
   * Empty space away from the selection clears it. Null on empty space.
   */
  contextPick(e: MouseEvent): Hit {
    const p = this.docPoint(e);
    if (this.captionEd?.hit(p)) return null;
    const h = this.hitTest(p);
    // inside a ring: the ring is picked (for Set as Focal Point and the ring's commands), or with
    // its structure already picked, the menu's focal point commands are for the ring
    this.contextRing = null;
    // (an MO diagram's own commands only for a click on it: one inside a ring returns before it is looked for)
    this.contextMo = null;
    // (not through a lock: structures locked on a slide can't be picked, a ring's inside included)
    if (!h) {
      // (nor a ring of a hidden or locked figure, whose atoms can't be picked: a larger ring round it is)
      const ring = this.ringAt(p);
      if (ring) {
        this.contextRing = ring;
        const atoms = new Set(ring), bonds = new Set<number>();
        for (const b of this.doc.bonds.values()) if (atoms.has(b.a1) && atoms.has(b.a2)) bonds.add(b.id);
        const already = [...bonds].every((id) => this.sel.bonds.has(id)) || ring.every((id) => this.sel.atoms.has(id));
        if (!already) { this.clearSelection(); for (const id of ring) this.sel.atoms.add(id); for (const id of bonds) this.sel.bonds.add(id); this.changed(); }
        this.contextSpot = null;
        return null;
      }
    }
    // empty space (outside the selection's box): the menu for the page, not the selection
    if (!h && this.hasSelection()) {
      const b = this.selBox();
      if (!b || p.x < b.x1 || p.x > b.x2 || p.y < b.y1 || p.y > b.y2) this.clearSelection();
    }
    // a part of an MO diagram (a level's line, its electrons, a name): the menu is for the diagram, which stays or becomes the selection
    const moFrame = h && (h.kind === 'caption' || h.kind === 'arrow' || h.kind === 'shape') ? plateFrameOf(this.doc, h.kind, h.id) : null;
    const onMo = moFrame !== null && this.doc.shapes.get(moFrame)?.plate?.kind === 'mo';
    if (onMo) { if (!this.sel.shapes.has(moFrame!)) this.selectOnly({ kind: 'shape', id: moFrame! }); }
    else if (h && !this.isSelected(h)) this.selectOnly(h);
    // a join or a place on a curved arrow's line: what Add Bend Here and the join commands work on
    this.contextSpot = this.pathSpotAt(p);
    this.contextMo = this.moPlaceAt(p);
    const named = this.contextMo && this.contextMo.level === null ? this.moLevelOfName(h) : null;
    if (named && this.contextMo && named.frame === this.contextMo.frame) this.contextMo = { ...this.contextMo, level: named.level };
    if (this.contextMo?.level !== null && this.contextMo) { this.moActive = { frame: this.contextMo.frame, level: this.contextMo.level! }; this.changed(); }
    return onMo ? { kind: 'shape', id: moFrame! } : h;
  }

  private onDoubleClick(e: MouseEvent): void {
    // (two quick dots of ink are two dots, not a double-click on what lies under them)
    if (e.timeStamp - this.pressedInk < 1000) return;
    const p = this.docPoint(e);
    // (in the text being typed, a double-click selects a word: the text sees the clicks itself)
    if (this.captionEd?.hit(p)) return;
    // drawing through points: a double-click ends the arrow there
    if (this.route) { this.finishRoute(); return; }
    if (this.pen) { this.finishPen(false); return; }
    // on a selected curved arrow: a join comes out, anywhere else on its line a join goes in
    const spot = e.button === 0 ? this.pathSpotAt(p) : null;
    if (spot && energyFrameOf(this.doc, 'arrow', spot.id) === null && diagramFrameOf(this.doc, 'arrow', spot.id) === null) {
      if (spot.join !== undefined ? this.removeBend(spot.id, spot.join) : this.addBend(spot.id, spot.t!)) return;
    }
    const h = this.contentHit(p);
    // any part of an energy diagram (but a structure put on it) opens its numbers
    const diagram = h && h.kind !== 'atom' && h.kind !== 'bond' && (h.kind === 'caption' || h.kind === 'arrow' || h.kind === 'shape') ? energyFrameOf(this.doc, h.kind, h.id) : null;
    if (diagram !== null) { this.selectOnly({ kind: 'shape', id: diagram }); this.onEnergy(diagram); return; }
    const newman = h && h.kind !== 'atom' && h.kind !== 'bond' && (h.kind === 'caption' || h.kind === 'arrow' || h.kind === 'shape') ? newmanFrameOf(this.doc, h.kind, h.id) : null;
    if (newman !== null) { this.selectOnly({ kind: 'shape', id: newman }); this.onNewmanEdit(newman); return; }
    const chart = h && (h.kind === 'caption' || h.kind === 'arrow' || h.kind === 'shape') ? torsionFrameOf(this.doc, h.kind, h.id) : null;
    if (chart !== null) { this.selectOnly({ kind: 'shape', id: chart }); this.onTorsionEdit(chart); return; }
    const plate = (h && h.kind !== 'atom' && h.kind !== 'bond' && (h.kind === 'caption' || h.kind === 'arrow' || h.kind === 'shape') ? plateFrameOf(this.doc, h.kind, h.id) : null)
      ?? this.moPlaceAt(p)?.frame ?? null;
    if (plate !== null && this.doc.shapes.get(plate)?.plate?.kind === 'mo') {
      // an MO diagram's names and titles are typed over in place, and its interactive levels take electron clicks; anywhere else opens its setup window
      const f = this.doc.shapes.get(plate)!;
      if (!this.sel.shapes.has(plate)) this.selectOnly({ kind: 'shape', id: plate });
      const role = h?.kind === 'caption' ? moCaptionRoles(f.plate!.mo!)[f.frame!.captions.indexOf(h.id)] : undefined;
      if (role && !('axis' in role)) { this.onMoText(plate, role, h!.id); return; }
      const spot = this.moLevelUnder(p);
      if (spot && spot.mo !== undefined && electronsFree(f.plate!.mo!.levels[spot.mo])) return;
      this.onPlate(plate);
      return;
    }
    if (plate !== null) { this.selectOnly({ kind: 'shape', id: plate }); this.onPlate(plate); return; }
    // a SmartArt-style diagram: its words are typed into in place, as in PowerPoint; anywhere else opens its text and look
    const smart = h && (h.kind === 'arrow' || h.kind === 'shape') ? diagramFrameOf(this.doc, h.kind, h.id) : null;
    if (smart !== null) {
      const part = h!.kind === 'shape' && h!.id !== smart ? this.doc.shapes.get(h!.id) : undefined;
      if (part?.kind === 'geo' && (heldLines(part) || heldLane(part))) { this.sel = emptySel(); this.sel.shapes.add(part.id); this.editGeoText(part.id, p); return; }
      this.selectOnly({ kind: 'shape', id: smart });
      this.onDiagram(smart);
      return;
    }
    if (this.tool.kind === 'select' && h && (h.kind === 'atom' || h.kind === 'bond')) {
      const atom = h.kind === 'atom' ? h.id : this.doc.bonds.get(h.id)!.a1;
      this.selectFragment(atom, e.shiftKey);
    } else if (h && h.kind === 'atom' && this.tool.kind !== 'text') {
      if (this.labelInput?.dataset.atom !== String(h.id)) this.editLabel(h.id);
    } else if (h && h.kind === 'caption') {
      this.editCaption(h.id, { x: e.clientX, y: e.clientY });
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.orb && orbitalParts(this.doc, h.id).length) {
      // an orbital drawn here: its settings, to change it
      this.sel = emptySel();
      for (const x of orbitalParts(this.doc, h.id)) this.sel.shapes.add(x.id);
      this.requestOverlay();
      this.onChange();
      this.onOrbital();
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.kind === 'table') {
      this.editTableAt(h.id, p);
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.chart) {
      this.selectOnly({ kind: 'shape', id: h.id });
      this.onChart(h.id);
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.video) {
      this.selectOnly({ kind: 'shape', id: h.id });
      this.onMedia(h.id);
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.math) {
      this.selectOnly({ kind: 'shape', id: h.id });
      this.onEquation(h.id);
    } else if (h && h.kind === 'shape' && this.doc.shapes.get(h.id)?.kind === 'geo') {
      this.editGeoText(h.id, p);
    }
  }

  /** What the wheel does with no key held (Settings ▸ Canvas Page and Navigation); null: it scrolls. */
  wheelDoes: (() => WheelDoes) | null = null;
  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = this.r.overlay.getBoundingClientRect();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    if (wheelZooms(this.wheelDoes?.() ?? 'scroll', e, ctrlIsHeld())) {
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0025));
      this.zoomAt(sx, sy, f);
    } else {
      // (in lines, or in pages: a window's width across and its height down)
      const kx = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(1, this.r.width) : 1;
      const ky = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(1, this.r.height) : 1;
      const from = { ox: this.r.view.ox, oy: this.r.view.oy };
      // Shift+wheel pans sideways: with the wheel's own amount, or the sideways amount on systems
      // that already report it so (once, not both: whichever is the larger)
      const across = e.shiftKey ? (Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY) : e.deltaX;
      const dy = (e.shiftKey ? 0 : e.deltaY) * ky;
      this.r.view.ox -= across * kx;
      this.r.view.oy -= dy;
      const area = this.scrollArea?.() ?? null;
      if (area) stopAtEdge(this.r, area, from);
      // a slide's top or bottom edge reached: on further, to the slide after or before (when set)
      if (area?.tight !== undefined && this.onScrollPast && dy) {
        if (Math.abs(this.r.view.oy - from.oy) < 0.5) {
          const dir = this.slideFlip.push(dy, e.timeStamp);
          if (dir && this.onScrollPast(dir)) return;
        } else this.slideFlip.reset();
      }
    }
    this.requestScene(e.timeStamp);
  }

  zoomAt(sx: number, sy: number, f: number): void {
    const v = this.r.view;
    const ns = Math.min(64, Math.max(0.05, v.scale * f));
    const k = ns / v.scale;
    v.ox = sx - (sx - v.ox) * k;
    v.oy = sy - (sy - v.oy) * k;
    v.scale = ns;
  }

  /** Zoom about the middle of the window by a factor, or to a scale (screen pixels per point). */
  zoomBy(f: number): void {
    this.zoomAt(this.r.width / 2, this.r.height / 2, f);
    this.requestScene();
  }

  zoomTo(scale: number): void {
    this.zoomBy(scale / this.r.view.scale);
  }

  /** What the wheel scrolls over: it stops at this (with half a screen of room) as the scroll bars do. */
  scrollArea: (() => ScrollContent | null) | null = null;
  /**
   * Panning and zooming stop with a thin band of grey past a fixed page edge (`WALL_BAND` screen
   * pixels), rather than half a window of it. Where the pages are narrower or shorter than the
   * window, they keep to the left and top fixed edges and the spare room opens to the right and down.
   */
  private keepByWalls(): void {
    const w = this.walls?.();
    if (!w) return;
    const v = this.r.view, s = v.scale, band = WALL_BAND;
    const keep = (o: number, lo1: number, hi2: number, size: number) => {
      const hi = isFinite(lo1) ? band - lo1 * s : Infinity;
      const lo = isFinite(hi2) ? size - band - hi2 * s : -Infinity;
      return lo > hi ? hi : Math.min(Math.max(o, lo), hi);
    };
    v.ox = keep(v.ox, w.x1, w.x2, this.r.width);
    v.oy = keep(v.oy, w.y1, w.y2, this.r.height);
  }

  /** The fixed edges of the drawing's page grid (page-grid.ts): nothing is put or moved past them. Null: none. */
  walls: (() => Rect | null) | null = null;

  /** A point on the drawing kept inside the page grid's fixed edges. */
  private wallPoint(p: Vec): Vec {
    const w = this.walls?.();
    return w ? inWalls(p, w) : p;
  }

  /** What Fit shows instead of the whole drawing (the slide, in Slides mode). */
  fitArea: (() => { x1: number; y1: number; x2: number; y2: number }) | null = null;
  /** What Fit shows when the drawing is empty (the first page), or null to leave the view alone. */
  emptyArea: (() => Rect | null) | null = null;

  /** Zoom and scroll so the whole drawing (or the slide) fits the window. */
  fit(): void {
    const raw = this.fitArea ? this.fitArea() : this.doc.bounds();
    if (!raw) {
      // an empty drawing: its first page at 100% with the top of the page in view, as ChemDraw
      // opens, so what is drawn or pasted first is readable (maintainer, UX audit M1, 2026-11-05)
      const page = this.emptyArea?.();
      if (page) this.showPageTop(page);
      return;
    }
    // room for atom labels, which reach past the atoms themselves (H3N, Re)
    this.fitTo(raw, this.fitArea ? 0 : this.doc.style.labelSize * 1.5);
  }

  /**
   * View > Zoom > Go to Selection: bring what is selected into the middle of the window, at the zoom
   * it is at; zoomed out to fit when it is too big to see whole. False with nothing selected.
   */
  goToSelection(): boolean {
    const raw = this.hasSelection() ? this.selBox() : null;
    if (!raw) return false;
    const m = this.doc.style.labelSize * 1.5;
    const s = this.r.view.scale;
    if ((raw.x2 - raw.x1 + 2 * m) * s > 0.92 * this.r.width || (raw.y2 - raw.y1 + 2 * m) * s > 0.92 * this.r.height) { this.fitTo(raw, m); return true; }
    this.r.view.ox = this.r.width / 2 - ((raw.x1 + raw.x2) / 2) * s;
    this.r.view.oy = this.r.height / 2 - ((raw.y1 + raw.y2) / 2) * s;
    this.requestScene();
    return true;
  }

  /** 100% (96/72 px a point), the page centered across the window (or its left edge in view) and its top edge just below the top. */
  showPageTop(page: Rect): void {
    const s = 96 / 72, v = this.r.view, gap = 16;
    v.scale = s;
    const w = (page.x2 - page.x1) * s;
    v.ox = w + 2 * gap <= this.r.width ? (this.r.width - w) / 2 - page.x1 * s : gap - page.x1 * s;
    v.oy = gap - page.y1 * s;
    this.fitted = { ...v };
    this.requestScene();
  }

  /** Zoom and scroll so a box (in points, with a margin round it) fits the window. */
  fitTo(raw: Rect, m: number): void {
    const b = { x1: raw.x1 - m, y1: raw.y1 - m, x2: raw.x2 + m, y2: raw.y2 + m };
    const w = this.r.width, h = this.r.height;
    const bw = Math.max(20, b.x2 - b.x1), bh = Math.max(20, b.y2 - b.y1);
    // (never past 400%, so one small structure isn't blown up to fill the window)
    const s = Math.min(4 * (96 / 72), 0.92 * Math.min(w / bw, h / bh));
    this.r.view.scale = s;
    this.r.view.ox = w / 2 - ((b.x1 + b.x2) / 2) * s;
    this.r.view.oy = h / 2 - ((b.y1 + b.y2) / 2) * s;
    this.fitted = { ...this.r.view };
    this.requestScene();
  }

  /** The view as the last fit left it (unzoomed and unscrolled since). */
  private fitted: { scale: number; ox: number; oy: number } | null = null;

  /** Is a slide or page view still where the last fit put it: then a change of window size fits it again. */
  get stillFitted(): boolean {
    const f = this.fitted, v = this.r.view;
    return !!f && !!this.fitArea && Math.abs(f.scale - v.scale) < 1e-9 && Math.abs(f.ox - v.ox) < 0.5 && Math.abs(f.oy - v.oy) < 0.5;
  }

  // ------------------------------------------------------------------ clicks


  /** The last bond-tool click that grew a bond from an atom (a quick second click there is a double-click). */
  private lastSprout: { atom: number; at: number; p: Vec; step?: object } | null = null;

  private click(d: Drag, p: Vec): void {
    const doc = this.doc;
    const h = d.hit;
    const t = this.tool;
    switch (t.kind) {
      case 'select': {
        // an empty title or text placeholder takes typing straight away, as in PowerPoint
        const c = h?.kind === 'caption' ? doc.captions.get(h.id) : undefined;
        const adding = d.shift || d.ctrl;
        // (a click on a text box's border picks the box instead, as in PowerPoint)
        if (c?.ph && isEmptyText(c) && !adding && !d.border) { this.sel = emptySel(); this.editCaption(c.id); return; }
        // in Slides and Design a click in a text box puts the caret there, as in PowerPoint
        if (c && this.textFirst && !adding && !d.border) { this.sel = emptySel(); this.editCaption(c.id, this.clientPoint(p)); return; }
        // Shift+click or Ctrl+click adds to the selection, or takes out what is already in it
        const pick = h && this.groupFirst(h);
        if (!adding) this.sel = emptySel();
        if (pick) this.toggleSel(pick);
        // a click on something grouped picks its whole group (unless set to pick the one thing)
        if (pick && this.options.groupClick === 'group' && this.isSelected(pick)) {
          const was = this.sel;
          this.sel = this.withGroupsPicked(this.sel);
          // (the same selection, grown: what the clicks said about it still holds)
          if (this.selNotes?.sel === was) this.selNotes.sel = this.sel;
        }
        // one half of a bracket pair brings the other with it (the Style panel's Deselect Partner leaves it)
        if (pick?.kind === 'shape' && this.isSelected(pick)) {
          const mate = bracketPartner(this.doc, pick.id);
          if (mate !== undefined && this.shapePickable(mate)) this.sel.shapes.add(mate);
        }
        if (h?.kind === 'shape') this.noteTablePart(h.id, p);
        if (this.cropping !== null && !this.sel.shapes.has(this.cropping)) this.cropping = null;
        this.onChange();
        return;
      }
      case 'eraser': {
        if (h) doc.edit('Erase', () => this.erase(h));
        this.changed();
        return;
      }
      case 'symbol': {
        const way = d.alt && isPairKind(t.symbol) ? this.pairGhosts(p, true) : null;
        this.placeSymbol(t.symbol, way ? { kind: 'atom', id: way.atom } : h, p, way?.hot ?? undefined);
        return;
      }
      case 'attach': {
        if (h?.kind !== 'atom') { this.onNotice('Click an atom to put the attachment point on it.'); return; }
        const a = doc.atoms.get(h.id)!;
        if (a.multi) { this.onNotice('The center of a ring or π-bond can\'t be an attachment point.'); return; }
        // (used on a point of its own kind, the tool takes it off again)
        // (a file's diamond with no number is given one first)
        this.setAttachPoint(h.id, attachKindOf(a) === t.attach && !(t.attach === 'Numbered' && a.attachNum === undefined) ? null : t.attach, true);
        return;
      }
      case 'hdot': {
        if (h?.kind !== 'atom') { this.onNotice('Click a carbon with three single bonds and one hydrogen, such as a ring-fusion carbon.'); return; }
        this.markH(h.id, t.mark);
        return;
      }
      case 'mark': {
        doc.edit('Add ' + t.text, () => {
          const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: t.text }], justify: 'left' });
          const cb = this.measure().captionBox(c);
          // centred on the click
          doc.updateCaption(c.id, { x: p.x - (cb.x1 + cb.x2) / 2, y: p.y - (cb.y1 + cb.y2) / 2 });
          this.selectOnly({ kind: 'caption', id: c.id });
        });
        this.changed();
        return;
      }
      case 'element': {
        const sym = SYMBOLS[this.element];
        if (h && h.kind === 'atom') doc.edit(`Make ${sym}`, () => this.applyLabel(h.id, sym, true));
        else if (!h) doc.edit(`Add ${sym}`, () => { this.lastEdited = doc.addAtom(p.x, p.y, this.element).id; });
        else return;
        this.changed();
        return;
      }
      case 'template': {
        doc.edit('Template', () => this.placeTemplateAt(t.id, h, d.start, null, d.alt, d));
        this.changed();
        return;
      }
      case 'perspective': {
        // a click on a structure picked it (startTurn); on empty space it lets go of everything
        if (!h) { this.sel = emptySel(); this.onChange(); }
        else if (h.kind !== 'atom' && h.kind !== 'bond') { this.selectOnly(h); this.onChange(); }
        return;
      }
      case 'newman': {
        // a bond's projection, looking from the end clicked nearer
        if (h?.kind !== 'bond') { this.onNotice('Click a single bond: its Newman projection is drawn looking from the end you click nearer.'); return; }
        const b = doc.bonds.get(h.id)!, a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
        const near1 = Math.hypot(d.start.x - a1.x, d.start.y - a1.y) <= Math.hypot(d.start.x - a2.x, d.start.y - a2.y);
        this.onNewman(h.id, near1 ? b.a1 : b.a2);
        return;
      }
      case 'fragment': {
        // clicking a bond breaks just that one
        const line = h?.kind === 'bond' ? lineAcross(doc, h.id) : null;
        // (not a hydrogen, ionic, dative or partial bond, as for a line dragged across it)
        if (line && crossedBonds(doc, line.p, line.q).includes(h!.id)) this.onFragment(line.p, line.q, [h!.id]);
        return;
      }
      case 'text': {
        // (a click on something else lets go of the selection, as one with the Selection tool does)
        if (h && this.hasSelection() && !this.isSelected(h)) this.clearSelection();
        if (h && h.kind === 'atom') this.editLabel(h.id);
        else if (h && h.kind === 'caption') this.editCaption(h.id, this.clientPoint(p));
        else if (h && h.kind === 'shape' && doc.shapes.get(h.id)?.kind === 'table') this.editTableAt(h.id, p);
        else if (h && h.kind === 'shape' && doc.shapes.get(h.id)?.kind === 'geo') this.editGeoText(h.id, p);
        else this.newCaption(p);
        return;
      }
      case 'arrow':
      case 'shape':
      case 'bracket': {
        // clicking an arrow or shape picks it up, so its handles can be dragged
        if (h && (h.kind === 'arrow' || h.kind === 'shape')) { this.selectOnly(h); return; }
        if (t.kind === 'shape' && t.shape.kind === 'geo') {
          // a click puts the shape down at its usual size, centred there
          const [w, hh] = geoDef(t.shape.geo).size;
          doc.edit('Shape', () => this.selectOnly({ kind: 'shape', id: doc.addShape({ ...t.shape, x1: p.x - w / 2, y1: p.y - hh / 2, x2: p.x + w / 2, y2: p.y + hh / 2 }).id }));
          this.afterGeo();
          this.changed();
          return;
        }
        if (t.kind === 'bracket') {
          // brackets round the structure that was clicked
          if (h && (h.kind === 'atom' || h.kind === 'bond')) {
            const atom = h.kind === 'atom' ? h.id : doc.bonds.get(h.id)!.a1;
            const L = doc.style.bondLength;
            const box = this.structureBox(doc.fragmentOf(atom));
            const r = { x1: box.x1 - L * 0.45, y1: box.y1 - L * 0.3, x2: box.x2 + L * 0.45, y2: box.y2 + L * 0.3 };
            this.addBrackets(r, t.bracket, t.form);
          }
          return;
        }
        // a curved arrow tool: a click starts an arrow drawn through the points clicked next
        if (t.kind === 'arrow' && t.style.sweep && !t.style.equilibrium) { this.startRoute(p, d.alt, d.ghost && h?.kind === 'atom' ? { kind: 'atom', id: h.id, way: d.ghost } : undefined, d.fromH); return; }
        if (t.kind === 'arrow') {
          const L = doc.style.bondLength;
          doc.edit('Arrow', () => this.selectOnly({ kind: 'arrow', id: this.addArrow(p, add(p, { x: L * (t.style.sweep ? 2 : 3), y: 0 }), t.style).id }));
          this.offerArrowText();
          this.changed();
        }
        return;
      }
      case 'bond': {
        if (t.hapto) { this.clickHapto(h, p); return; }
        if (t.variable) { this.clickVariable(h); return; }
        // the second click of a double-click on an atom takes back the first click's bond and edits the label
        const last = this.lastSprout;
        this.lastSprout = null;
        // (only while the bond is still the newest step: after an Undo, or another edit, Undo would take back something else)
        if (h?.kind === 'atom' && last?.atom === h.id && performance.now() - last.at < DOUBLE_CLICK_MS && dist(last.p, p) <= this.tol(4) && last.step !== undefined && last.step === doc.topStep) {
          this.undo();
          this.editLabel(h.id);
          return;
        }
        if (!this.sel.atoms.size) this.sel = emptySel();
        doc.edit('Bond', () => {
          if (h && h.kind === 'atom') {
            const n = sprout(doc, h.id, t.order, t.display, 6, undefined, this.pickableAtom);
            this.secondLine(t, h.id, n.id);
            this.lastSprout = { atom: h.id, at: performance.now(), p };
            this.lastEdited = n.id;
          } else if (h && h.kind === 'bond') {
            this.clickBond(h.id, t, p);
          } else {
            const L = doc.style.bondLength;
            const a = doc.addAtom(p.x, p.y);
            const b = bondTo(doc, a, add(p, fromAngle(-30 * DEG, L)), t.order, t.display, 6, false, this.pickableAtom);
            this.secondLine(t, a.id, b.id);
            this.lastEdited = b.id;
          }
        });
        // (the step that made it, to tell whether it is still the newest)
        const made = this.lastSprout as typeof last;
        if (made) made.step = doc.topStep;
        // as in ChemDraw, the far end of the new bond takes the next hotkey
        if (!h || h.kind === 'atom') this.setKeyHot({ kind: 'atom', id: this.lastEdited! });
        this.changed();
        return;
      }
      case 'chain': {
        // a click asks how long a chain to draw (Alt+click draws the same length again)
        const from = h && h.kind === 'atom' ? h.id : null;
        if (d.alt || !this.askChainLength) this.drawChain(from, p, this.chainLength);
        else void this.askChainLength(this.chainLength).then((n) => { if (n) this.drawChain(from, p, n); });
        return;
      }
      case 'ring': {
        if (!this.sel.atoms.size) this.sel = emptySel();
        doc.edit('Ring', () => this.ringClick(h, p, t.size, t.aromatic, d.alt, d.shift, undefined, d.ctrl));
        this.changed();
        return;
      }
    }
  }

  /**
   * A bond just drawn with a double bond tool gets that tool's second line: dashed or bold for one that has
   * its own, a plain one for the plain tool (as a click on the bond gives it), so a dashed double bond
   * drawn over again is plain.
   */
  private secondLine(t: Extract<Tool, { kind: 'bond' }>, a: number, b: number): void {
    if (t.order !== 2 && t.order !== 3) return;
    const bond = this.doc.bondBetween(a, b);
    if (bond && bond.order === t.order && bond.line2 !== t.line2) this.doc.updateBond(bond.id, { line2: t.line2 });
  }

  /** Whether a bold bond is the front edge of a ring in perspective: in a ring, with a wedge running into it at an end. */
  private isFrontEdge(b: Bond): boolean {
    return !!this.doc.ringThroughBond(b.id, this.doc.bonds.size + 1) && [b.a1, b.a2].some((end) => [...(this.doc.adj.get(end) ?? [])].some((o) => isWedge(this.doc.bonds.get(o)!.display)));
  }

  private clickBond(id: number, t: Extract<Tool, { kind: 'bond' }>, p: Vec): void {
    const doc = this.doc;
    const b = doc.bonds.get(id)!;
    this.lastEdited = b.a1;
    // (a resonance hybrid's partial bond becomes a bond of the tool's own kind)
    // (a click changes the bond that is seen, and this one isn't: a third line on it would be drawn as a second)
    if (b.sigma && t.display === 'solid' && t.order <= 3) {
      this.say(`This is a ${b.order === 3 ? 'triple' : b.order === 2 ? 'double' : 'partial double'} bond, drawn with Single Bonds under its orbitals. To change it, select the orbitals and set Bonds to All Bonds in the Style panel.`);
      return;
    }
    if (b.hybrid) { doc.updateBond(id, { order: t.order, display: t.display, line2: t.line2 }); return; }
    if (t.display === 'solid' && t.order === 1) {
      // single → double → triple → single
      if (b.display !== 'solid') doc.updateBond(id, { display: 'solid', order: 1 });
      else doc.updateBond(id, { order: b.order === 1 ? 2 : b.order === 2 ? 3 : 1, dpos: 'auto' });
    } else if (t.order === 2) {
      // (a double bond tool with its own second line, dashed or bold, gives the bond that line)
      // (a bond drawn as a double for a ChemDraw order this program has none for, 2.5, becomes a plain
      // double bond: the order chosen by hand replaces the file's; coordinators #1065, from #1002)
      // (nor is one crossed, bold or dashed as a whole the plain tool's kind; a wedged one, or a bold one between wedges, a ring's in perspective, keeps its look)
      const other = b.display !== t.display && !(t.display === 'solid' && (isWedge(b.display) || b.display === 'hash' || (b.display === 'bold' && this.isFrontEdge(b))));
      // (a crossed double bond has no side for its second line: used on one, its tool makes it plain again)
      if (b.order === 2 && !other && t.display === 'wavy') doc.updateBond(id, { display: 'solid' });
      else if (b.order !== 2 || other || b.line2 !== t.line2 || b.fileOrder) doc.updateBond(id, { order: 2, display: t.display, line2: t.line2, ...(b.order !== 2 ? { dpos: 'auto' as const } : {}), ...(b.fileOrder ? { fileOrder: undefined } : {}) });
      else {
        const next: Record<string, Bond['dpos']> = { auto: 'center', center: 'right', right: 'left', left: 'auto' };
        doc.updateBond(id, { dpos: next[b.dpos] });
      }
    } else if (t.order === 3) {
      // (used on a bond with a dashed third line, that tool moves the line to the other side)
      if (t.line2 && b.order === 3 && b.line2 === t.line2 && !b.fileOrder) doc.updateBond(id, { dpos: b.dpos === 'right' ? 'left' : 'right' });
      else doc.updateBond(id, { order: 3, display: 'solid', line2: t.line2, ...(b.order !== 3 ? { dpos: 'auto' as const } : {}), ...(b.fileOrder ? { fileOrder: undefined } : {}) });
    } else if (t.order === 4) {
      // (a 4.5 to 6 shown as quadruple: the first click makes it a plain quadruple bond)
      doc.updateBond(id, { order: b.order === 4 && !b.fileOrder ? 1 : 4, display: 'solid', ...(b.fileOrder ? { fileOrder: undefined } : {}) });
    } else if (t.display === 'dative') {
      // the arrow points away from the atom nearer the click; clicking a dative bond reverses it
      if (b.display === 'dative') doc.updateBond(id, { a1: b.a2, a2: b.a1 });
      else {
        const a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
        const flip = dist(p, a2) < dist(p, a1);
        doc.updateBond(id, { order: 1, display: 'dative', ...(flip ? { a1: b.a2, a2: b.a1 } : {}) });
      }
    } else if (isWedge(t.display)) {
      if (b.display === t.display) doc.updateBond(id, { a1: b.a2, a2: b.a1 });
      else {
        // narrow end at the atom nearer the click
        const a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
        const flip = dist(p, a2) < dist(p, a1);
        doc.updateBond(id, { order: 1, display: t.display, ...(flip ? { a1: b.a2, a2: b.a1 } : {}) });
      }
    } else if (t.display === 'hydrogen' || t.display === 'ionic') {
      // a hydrogen bond starts at its H, an ionic bond at its positive end
      if (b.display === t.display) doc.updateBond(id, { display: 'solid' });
      else {
        const a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
        const first = (a: Atom) => (t.display === 'hydrogen' ? a.z === 1 || a.label === 'H' : a.charge > 0);
        const flip = first(a2) && !first(a1);
        doc.updateBond(id, { order: 1, display: t.display, ...(flip ? { a1: b.a2, a2: b.a1 } : {}) });
      }
    } else {
      // (the tool's own order too: the Partial Bond tool makes a half bond, as dragging a new one does)
      // (an aromatic bond a file draws as one line gets its dashed line first)
      const same = b.display === t.display && b.order === t.order && !b.plain;
      doc.updateBond(id, { ...(b.plain ? { plain: undefined } : {}), ...(same ? { order: 1, display: 'solid' } : { order: t.order, display: t.display }), ...(b.fileOrder ? { fileOrder: undefined } : {}) });
    }
    // (a dashed or bold second line goes with the double bond: clicked round to double again, it is plain)
    dropSecondLine(doc, id);
    // (a file's plain look is an aromatic bond's only)
    dropPlain(doc, id);
    // a bond made triple (or a second double bond on an allene carbon) straightens its ends
    straightenAt(doc, id);
  }

  /**
   * The way the new bond goes that a ring dragged from an atom hangs on, as a click there makes one (ringClick):
   * with Alt, or where the atom has no room for two more bonds (roomForRing). The way it is dragged, or a free way when an
   * atom is there. Null: the ring shares the atom.
   */
  private ringBondDir(a: Atom, alt: boolean, dir: Vec): Vec | null {
    const doc = this.doc;
    if (!alt && roomForRing(doc, a.id)) return null;
    const L = bondLength(doc, a);
    return doc.atomsNear(add(a, mul(dir, L)), 0.5 * L).some((x) => x.id !== a.id && !x.multi) ? sproutDir(doc, a.id) : dir;
  }

  private ringClick(h: Hit, p: Vec, n: number, aromatic: boolean, alt: boolean, shift: boolean, towards?: Vec, circle = false): void {
    const doc = this.doc;
    let ids: number[];
    if (h && h.kind === 'bond') {
      const b = doc.bonds.get(h.id)!;
      const side = fuseSide(doc, b, n, p);
      const pts = fusedRing(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, n, side);
      ids = placeRing(doc, pts, { aromatic, shiftPhase: shift, existing: [b.a1, b.a2], scale: b.s, like: b, ok: this.pickableAtom });
    } else if (h && h.kind === 'atom') {
      let a = doc.atoms.get(h.id)!;
      const L = bondLength(doc, a);
      if (alt || !roomForRing(doc, a.id)) a = sprout(doc, a.id, 1, 'solid', 6, undefined, this.pickableAtom);
      const dir = ringDir(doc, a.id);
      ids = placeRing(doc, ringOnAtom(a, dir, n, L), { aromatic, shiftPhase: shift, existing: [a.id], scale: a.s, like: a, ok: this.pickableAtom });
    } else {
      const L = doc.style.bondLength;
      ids = placeRing(doc, freeRing(p, n, L, towards), { aromatic, shiftPhase: shift, ok: this.pickableAtom });
    }
    // Ctrl: an aromatic ring drawn with a circle
    if (circle && aromatic) circleRing(doc, ids.slice(0, n));
    this.lastEdited = ids[0];
  }

  /**
   * The ways a template can go, best first. On a bond: fused along it; a 3-D template on a
   * ring drawn in perspective joins the way real rings can (trans and cis for two chairs), and
   * a flat one either way round on either side. On an atom: sharing it (rings, sugars) or
   * joined to it by a new bond (amino acids; Alt swaps the two), lying away from the rest of the
   * structure, or towards the pointer when dragged, as drawn or mirrored. Elsewhere: centred
   * where clicked, turned towards the pointer when dragged (15° steps; Alt: any angle), as drawn
   * or mirrored either way.
   */
  private templateChoices(t: Template, h: Hit, start: Vec, cursor: Vec | null, alt: boolean): TemplateChoice[] {
    const doc = this.doc;
    const rank = (cands: Placement[], ignore: Set<number>, prefer?: (pl: Placement) => number) =>
      cands.map((pl) => ({ pl, sc: crowdingOf(doc, t, pl, ignore, this.pickableAtom) + (prefer?.(pl) ?? 0) + (pl.mirror ? 0.001 : 0) }))
        .sort((a, b) => a.sc - b.sc).map((c) => c.pl);
    const nearest = (pl: Placement, i: number, ids: number[]) => {
      const q = templatePoints(t, pl)[i];
      return ids.reduce((m, id) => (dist(doc.atoms.get(id)!, q) < dist(doc.atoms.get(m)!, q) ? id : m));
    };
    if (h && h.kind === 'bond' && (t.fuse || t.z)) {
      const b = doc.bonds.get(h.id)!;
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      const in3d = fusions3d(doc, t, h.id);
      if (in3d?.length) {
        return in3d.map((f) => ({ pl: { origin: { x: 0, y: 0 }, scale: f.len, angle: 0, mirror: false, pts: f.pts }, existing: f.existing, move: f.move, depth: f.depth, atomDepth: f.atomDepth, scale: b.s, noMerge: true, ...(f.join ? { note: `${f.join}-fused` } : {}) }));
      }
      if (!t.fuse) return [];
      const n = perp(sub(q, p)), mid = mul(add(p, q), 0.5);
      // on a tie, the side the click is on
      const side = (pl: Placement) => {
        const c = placePoint(pl, 0, 0);
        return Math.sign(dot(sub(c, mid), n)) === Math.sign(dot(sub(start, mid), n)) ? 0 : 0.01;
      };
      return distinctChoices(doc, t, rank(fusePlacements(t, p, q), new Set([p.id, q.id]), side).map((pl) => (
        { pl, existing: new Map([[t.fuse![0], nearest(pl, t.fuse![0], [p.id, q.id])], [t.fuse![1], nearest(pl, t.fuse![1], [p.id, q.id])]]), scale: b.s })), true, this.pickableAtom);
    }
    if (h && h.kind === 'atom') {
      const a = doc.atoms.get(h.id)!;
      const L = bondLength(doc, a);
      let byBond = (t.join === 'bond') !== alt;
      // a ligand goes on the metal however many bonds it has already
      if (t.onMetal) byBond = false;
      else if (!byBond && doc.degree(a.id) >= 3) byBond = true;
      // (a hydroxyl's O and an ether's have no room for a ring's two bonds, as with the ring tools; Alt asks for the atom itself)
      else if (!byBond && !alt && !roomForRing(doc, a.id, bondsBrought(t))) byBond = true;
      const dir = cursor && dist(cursor, a) > L * 0.3 ? norm(fromAngle(snapAngle(angleOf(sub(cursor, a))))) : byBond ? sproutDir(doc, a.id) : ringDir(doc, a.id);
      return distinctChoices(doc, t, rank(atomPlacements(t, a, dir, L, byBond), new Set([a.id])).map((pl): TemplateChoice => (
        byBond ? { pl, existing: new Map(), bondFrom: a.id, scale: a.s } : { pl, existing: new Map([[t.attach, a.id]]), scale: a.s })), true, this.pickableAtom);
    }
    const L = doc.style.bondLength;
    let angle = 0;
    if (cursor && dist(cursor, start) > L * 0.3) angle = alt ? angleOf(sub(cursor, start)) : snap15(angleOf(sub(cursor, start)));
    // as drawn, mirrored top to bottom, mirrored left to right, and turned round
    return distinctChoices(doc, t, [[false, 0], [true, 0], [true, Math.PI], [false, Math.PI]].map(([mirror, turn]): TemplateChoice => (
      { pl: { ...freePlacement(start, L, angle + (turn as number)), mirror: mirror as boolean }, existing: new Map() })), false, this.pickableAtom);
  }

  /**
   * The way a template goes for this press of the mouse: the one picked with Tab, or (once the
   * pointer has moved off the bond) the fusion lying nearest the pointer, or the best.
   */
  private templatePlacement(t: Template, h: Hit, start: Vec, cursor: Vec | null, alt: boolean, d?: Drag): TemplateChoice | null {
    const key = `${t.id}|${h?.kind}:${h?.id}|${alt}|${h?.kind === 'bond' ? '' : cursor ? `${Math.round(cursor.x)},${Math.round(cursor.y)}` : ''}|${this.doc.stamp}`;
    let pick = d?.tpl;
    const choices = pick?.key === key ? pick.choices : this.templateChoices(t, h, start, cursor, alt);
    if (!choices.length) return null;
    if (d) {
      if (!pick) pick = d.tpl = { key, choices, index: 0, manual: null };
      pick.key = key;
      pick.choices = choices;
      if (pick.index >= choices.length) pick.index = 0;
      const L = h?.kind === 'bond' ? dist(this.doc.atoms.get(this.doc.bonds.get(h.id)!.a1)!, this.doc.atoms.get(this.doc.bonds.get(h.id)!.a2)!) : this.doc.style.bondLength;
      // Tab's pick holds until the pointer moves on
      if (pick.manual && cursor && dist(cursor, pick.manual) > L * 0.6) pick.manual = null;
      if (!pick.manual && h?.kind === 'bond' && cursor && dist(cursor, start) > L * 0.35) {
        // the fusion whose new atoms lie nearest the pointer
        let best = 0, bestD = Infinity;
        choices.forEach((c, i) => {
          const pts = templatePoints(t, c.pl).filter((_, k) => !c.existing.has(k));
          if (!pts.length) return;
          const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length, cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
          const dd = Math.hypot(cx - cursor.x, cy - cursor.y);
          if (dd < bestD) { bestD = dd; best = i; }
        });
        pick.index = best;
      }
      return choices[pick.index];
    }
    return choices[0];
  }

  /** Tab and Shift+Tab while the mouse is held with a template: the next (or last) way it can go. */
  private cycleTemplate(step: 1 | -1): boolean {
    const d = this.drag;
    if (!d || d.button !== 0 || this.tool.kind !== 'template' || (d.mode !== 'none' && d.mode !== 'draw')) return false;
    const t = templateById(this.tool.id);
    if (!t) return false;
    const place = this.templatePlacement(t, d.hit, d.start, d.moved ? d.last : null, d.alt, d);
    const pick = d.tpl;
    if (!place || !pick || pick.choices.length < 2) return true;
    pick.index = (pick.index + step + pick.choices.length) % pick.choices.length;
    pick.manual = d.last;
    this.requestOverlay();
    return true;
  }

  /**
   * The rings that can be fused onto a bond of a ring drawn in 3-D (right-click > Fuse a Ring
   * Here): each template and the ways it can join, trans and cis. Empty unless the bond's ring
   * reads as a conformer.
   */
  ringFusions(bondId: number, ids: string[]): { id: string; name: string; index: number; note: string }[] {
    const out: { id: string; name: string; index: number; note: string }[] = [];
    if (!this.doc.bonds.has(bondId)) return out;
    for (const id of ids) {
      const t = templateById(id);
      const fs = t && fusions3d(this.doc, t, bondId);
      const notes = fs?.map((f, index) => (f.join ? `${f.join}-fused` : `way ${index + 1}`)) ?? [];
      // two cis fusions (either ring bond axial): number them
      notes.forEach((note, index) => {
        const same = notes.filter((n) => n === note).length;
        out.push({ id, name: t!.name, index, note: same > 1 ? `${note} ${notes.slice(0, index + 1).filter((n) => n === note).length}` : note });
      });
    }
    return out;
  }

  /** Fuse a template onto a bond the way ringFusions() listed it. */
  fuseRing(bondId: number, id: string, index: number): boolean {
    const t = templateById(id);
    const b = this.doc.bonds.get(bondId);
    const f = t && b && fusions3d(this.doc, t, bondId)?.[index];
    if (!t || !b || !f) return false;
    this.doc.edit('Fuse Ring', () => {
      const ids = placeTemplate(this.doc, t, { origin: { x: 0, y: 0 }, scale: f.len, angle: 0, mirror: false, pts: f.pts }, { existing: f.existing, move: f.move, depth: f.depth, atomDepth: f.atomDepth, scale: b.s, noMerge: true, ok: this.pickableAtom });
      this.lastEdited = ids[t.attach];
    });
    this.changed();
    return true;
  }

  private placeTemplateAt(id: string, h: Hit, start: Vec, cursor: Vec | null, alt: boolean, d?: Drag): void {
    const t = templateById(id);
    const place = t && this.templatePlacement(t, h, start, cursor, alt, d);
    if (!t || !place) return;
    const ids = placeTemplate(this.doc, t, place.pl, { existing: place.existing, bondFrom: place.bondFrom, scale: place.scale, noMerge: place.noMerge, move: place.move, depth: place.depth, atomDepth: place.atomDepth, ok: this.pickableAtom });
    this.lastEdited = ids[t.attach];
  }

  // ------------------------------------------------------------------ hapto bonds

  /**
   * Chemistry > Metals > Bond Metal to Ring (η): the selected metal bonded to the middle of the other
   * selected atoms (a ring, an allyl, a C=C) by one hapto bond, in place of any bonds it had to
   * each of them. Says what it did, or what to select.
   */
  bondMetalToRing(): string {
    const doc = this.doc;
    const sel = [...this.sel.atoms].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a && !a.multi && !a.attach);
    const metals = sel.filter((a) => isMetalAtom(a));
    const rest = sel.filter((a) => !isMetalAtom(a));
    if (metals.length !== 1 || rest.length < 2) return WHY.hapto;
    const m = metals[0];
    doc.edit('Add Hapto Bond', () => {
      joinHapto(doc, m.id, rest.map((a) => a.id));
    });
    this.changed();
    return `Bonded ${haptoText(rest.length)} to the middle of the ${rest.length} atoms.`;
  }

  /** The selected metal (right-click a metal > Add Ligand), when exactly one is selected. */
  selectedMetal(): number | null {
    const ids = [...this.sel.atoms].filter((id) => isMetalAtom(this.doc.atoms.get(id)));
    return ids.length === 1 ? ids[0] : null;
  }

  /** Put a ligand (a template from the Ligands palette) on the selected metal, on its most open side. */
  addLigand(templateId: string): boolean {
    const m = this.selectedMetal();
    const t = templateById(templateId);
    if (m === null || !t) return false;
    const at = this.doc.atoms.get(m)!;
    this.doc.edit('Add Ligand', () => this.placeTemplateAt(t.id, { kind: 'atom', id: m }, { x: at.x, y: at.y }, null, false));
    this.r.invalidate(this.doc);
    this.changed();
    return true;
  }

  /** The metals at the end of a picked hapto bond (picked along with it, as a click on the bond picks both its ends). */
  private haptoMetalsPicked(): Set<number> {
    const doc = this.doc, out = new Set<number>();
    for (const bid of this.sel.bonds) {
      const b = doc.bonds.get(bid), c = b && haptoEnd(doc, b);
      if (b && c) out.add(b.a1 === c.id ? b.a2 : b.a1);
    }
    return out;
  }

  /** Chemistry > Metals > Split Hapto Bond: the selected hapto bonds (or those of selected metals) drawn as a bond to each atom. */
  splitHaptoBonds(): string {
    const doc = this.doc;
    const ids = new Set<number>();
    const metals = this.haptoMetalsPicked();
    for (const bid of this.sel.bonds) { const b = doc.bonds.get(bid); if (b && haptoEnd(doc, b)) ids.add(bid); }
    // (a hapto bond picked on its own has its metal picked with it, and gives that bond only: a metal picked with none of its bonds gives all of them)
    for (const aid of this.sel.atoms) if (!metals.has(aid)) for (const bid of doc.adj.get(aid) ?? []) { const b = doc.bonds.get(bid)!; if (haptoEnd(doc, b)) ids.add(bid); }
    if (!ids.size) return WHY.splitHapto;
    let n = 0;
    doc.edit('Split Hapto Bond', () => { for (const id of ids) n += splitHapto(doc, id).length; });
    this.sel = emptySel();
    this.changed();
    return `Split into ${n} bonds.`;
  }

  /**
   * The multicentre points (η³ and up) of what is picked: hapto bonds, metals with them, and
   * atoms of a bonded ring or allyl (or the right-clicked bond).
   */
  haptoCentresPicked(contextBond: number | null = null): number[] {
    const doc = this.doc;
    const out = new Set<number>();
    const big = (c: Atom | undefined | null) => !!c?.multi && !c.variable && c.multi.length >= 3;
    const fromBond = (bid: number) => { const b = doc.bonds.get(bid); const c = b && haptoEnd(doc, b); if (big(c)) out.add(c!.id); };
    // (a hapto bond picked on its own has its metal picked with it, and gives that ligand only: a metal picked with none of its bonds gives all of them)
    const metals = this.haptoMetalsPicked();
    for (const bid of this.sel.bonds) {
      fromBond(bid);
      const b = doc.bonds.get(bid);
      if (b) for (const cid of doc.centresOf.get(b.a1) ?? []) if (doc.atoms.get(cid)?.multi?.includes(b.a2) && big(doc.atoms.get(cid))) out.add(cid);
    }
    for (const aid of this.sel.atoms) {
      if (!metals.has(aid)) for (const bid of doc.adj.get(aid) ?? []) fromBond(bid);
      for (const cid of doc.centresOf.get(aid) ?? []) if (big(doc.atoms.get(cid)) && doc.adj.get(cid)?.length) out.add(cid);
    }
    if (contextBond !== null) fromBond(contextBond);
    return [...out];
  }

  /** Right-click > Structure > Kekulé Form for η Ligand: the picked η³–η⁸ ligands drawn with their double bonds, or delocalized again. */
  toggleHaptoKekule(contextBond: number | null = null): string {
    const ids = this.haptoCentresPicked(contextBond);
    if (!ids.length) return 'Select an η ligand\'s ring or allyl, its hapto bond, or the metal.';
    const doc = this.doc;
    const kekule = !ids.every((id) => doc.atoms.get(id)?.kekule);
    doc.edit(kekule ? 'Kekulé Form' : 'Delocalized Form', () => { for (const id of ids) doc.updateAtom(id, { kekule: kekule || undefined }); });
    this.changed();
    return kekule ? 'Drawn with its double bonds (Kekulé form).' : (haptoLook.delocalized ? 'Drawn delocalized again.' : 'Drawn delocalized when that is on in Edit ▸ Settings ▸ Structure Drawing.');
  }

  /**
   * Redraw the selected six-membered ring flat, as a chair, the other chair or a boat, or walk
   * it round one place: the molecule and its stereochemistry stay the same (ring-views.ts).
   * Returns what to say.
   */
  ringStep(step: RingStep): string {
    const doc = this.doc;
    const hov = this.liveHover();
    const got = viewRingOf(doc, this.sel.atoms.size ? this.sel.atoms : hov?.kind === 'atom' ? [hov.id] : []);
    if (!('ring' in got)) return got.why;
    const vr = got.ring;
    const walking = step === 'cw' || step === 'ccw';
    let view: RingView | null = null;
    doc.edit(walking ? 'Walk Ring' : step === 'flip' ? 'Ring Flip' : 'Ring Shape', () => {
      view = redrawRing(doc, vr, step);
    });
    if (!view) return 'Drawn that way, a stereocenter or a double bond would read differently, so the ring was left as it was. Draw another ring beside it flat, or rotate the structure, and try again.';
    this.changed();
    const subs = vr.subs.length > 0;
    // (a ring still picked with Tab: Tab and Shift+Tab go on to the next structure, so they are not offered for the ring)
    if (this.tabPickedNow()) {
      if (walking) return `Walked one place ${step === 'cw' ? 'clockwise' : 'counterclockwise'}. ] goes on, [ goes back.`;
      if (view === 'flat') return 'Drawn flat. \\: chair.';
      return `${RING_VIEW_NAMES[view]}. ${subs ? '] walks the ring round, [ goes back, ' : ''}\\ draws it flat.`;
    }
    if (walking) return `Walked one place ${step === 'cw' ? 'clockwise' : 'counterclockwise'}. Tab goes on, [ goes back, Shift+Tab flips the chair.`;
    if (view === 'flat') return 'Drawn flat. Tab or \\: chair.';
    const name = RING_VIEW_NAMES[view];
    return view === 'boat'
      ? `${name}. ${subs ? 'Tab walks it round; ' : 'Tab: flat; '}Shift+Tab: chair; \\: flat.`
      : `${name}. ${subs ? 'Tab walks the ring round, [ goes back, ' : 'Tab: the next shape, '}Shift+Tab flips it, \\ draws it flat.`;
  }

  /** What Tab, Shift+Tab, [, ] and \\ do to the selected ring now, or null when they don't act on a ring. */
  private ringKey(chord: string): RingStep | null {
    if (!['Tab', 'Shift+Tab', '[', ']', '\\'].includes(chord) || !this.sel.atoms.size) return null;
    // a structure picked with Tab: Tab and Shift+Tab go on to the next or previous structure
    // (Select the Previous Structure); [, ] and \ still act on its ring
    if ((chord === 'Tab' || chord === 'Shift+Tab') && this.tabPickedNow()) return null;
    const got = viewRingOf(this.doc, this.sel.atoms);
    if (!('ring' in got)) return null;
    const view = viewNow(this.doc, got.ring).view;
    const shaped = view !== 'flat';
    const walks = shaped && got.ring.subs.length > 0;
    // \ goes straight between the flat drawing and the chair, whatever shape it is in
    if (chord === '\\') return shaped ? 'flat' : 'chair';
    if (chord === '[') return walks ? 'ccw' : null;
    if (chord === ']') return walks ? 'cw' : null;
    if (chord === 'Shift+Tab') return view === 'chair' || view === 'chair-flip' ? 'flip' : 'chair';
    return walks ? 'cw' : 'next';
  }
  /** The structure Tab last picked (its atoms, sorted), so Tab again goes on to the next. */
  private tabPicked: string | null = null;
  /** Is the selection still the structure Tab last picked? */
  private tabPickedNow(): boolean { return this.tabPicked !== null && this.tabPicked === [...this.sel.atoms].sort((a, b) => a - b).join(','); }

  /** The selected labels Expand Label can draw out: ligands on a metal and labels with a bond at each end (without the engine: `template`), and other labels (by SMILES). */
  expandableLabels(): { id: number; template: boolean; smiles: string | null }[] {
    return [...this.sel.atoms].flatMap((id) => drawsOut(this.doc, this.doc.atoms.get(id)) ?? []);
  }

  /** How many wedges the last expandLabels made plain bonds, from labels that don't say which side their groups are on (unsaidWedges). */
  wedgesMadePlain = 0;

  /**
   * Chemistry > Expand Label: draw out labels as their atoms, given the molfiles the chemistry
   * engine laid out for those without a template (by atom id). Returns how many were expanded.
   */
  expandLabels(list: { id: number; template: boolean }[], molblocks: Map<number, string>, join = false, full = false): number {
    const doc = this.doc;
    const added: number[] = [];
    let n = 0;
    this.wedgesMadePlain = 0;
    // (full: ligands drawn in full; join: a further round of Expand Label Fully, taken back by the same undo)
    const step = (fn: () => void) => (join ? doc.amend('Expand Label', fn) : doc.edit('Expand Label', fn));
    step(() => {
      const out = drawOut(doc, list, molblocks, full);
      for (const ids of out.made.values()) added.push(...ids);
      n = out.made.size;
      this.wedgesMadePlain = out.plain;
    });
    if (!n) return 0;
    this.r.invalidate(doc);
    this.sel = emptySel();
    for (const id of added) if (doc.atoms.has(id)) this.sel.atoms.add(id);
    this.changed();
    return n;
  }


  /**
   * What one end of a hapto bond drag is on: an atom (the metal, or the donor of an η¹ bond),
   * or the π-system there (the ring round the point, the bond under it, or a ring's middle
   * already bonded to another metal).
   */
  private haptoEnd(p: Vec, skip?: number): { atom?: Atom; pi?: { atoms: number[]; at: Vec } } {
    const h = this.hitTest(p);
    const target = haptoTarget(this.doc, p, skip, this.pickableAtom);
    // a bond under the pointer is a π-bond to hold; an atom is itself
    if (h?.kind === 'atom' && h.id !== skip) return { atom: this.doc.atoms.get(h.id)! };
    return target ? { pi: target } : {};
  }

  /** A new metal for a hapto bond, labelled M (type over it: Fe, Pd…). */
  private newMetal(at: Vec, scale?: number): Atom {
    return this.doc.addAtom(at.x, at.y, 6, { label: 'M', ...(scale && scale !== 1 ? { s: scale } : {}) });
  }

  /**
   * Where a metal drawn from a π-system's middle `at` toward `p` goes: below it for a short drag, else at
   * the pointer, turned to the angle increment while angles snap (Fixed Angles, or Shift; not with Alt).
   */
  private haptoMetalAt(at: Vec, p: Vec, mods: Pick<Drag, 'alt' | 'shift'>): Vec {
    const L = this.doc.style.bondLength, r = dist(p, at);
    if (r < L * 0.5) return add(at, { x: 0, y: L });
    if (!(this.options.fixedAngles || mods.shift) || mods.alt) return p;
    return add(at, fromAngle(snapAngle(angleOf(sub(p, at)), this.options.snapAngleStep * DEG), r));
  }

  /**
   * The hapto tool's drag: from a metal to a ring, bond or allyl (or the other way), bonding the
   * metal to its middle. Either end may be empty space, which makes a new metal there.
   */
  private dragHapto(d: Drag, p: Vec): void {
    const doc = this.doc;
    const from = this.haptoEnd(d.start);
    const to = this.haptoEnd(p, from.atom?.id);
    let metal: Atom | undefined, pi: { atoms: number[]; at: Vec } | undefined;
    if (from.atom && to.pi) { metal = from.atom; pi = to.pi; }
    else if (from.pi && to.atom) { metal = to.atom; pi = from.pi; }
    else if (from.atom && !to.atom && !to.pi) {
      // from a metal into empty space: an ordinary bond (to a ring drawn later)
      const end = this.snapEnd(from.atom, p, bondLength(doc, from.atom), from.atom.id, d);
      this.lastEdited = bondTo(doc, from.atom, end.pt, 1, 'solid', 6, false, this.pickableAtom).id;
      return;
    } else if (from.pi && !to.atom && !to.pi) { pi = from.pi; metal = this.newMetal(this.haptoMetalAt(pi.at, p, d)); }
    else if (!from.atom && !from.pi && to.pi) { pi = to.pi; metal = this.newMetal(d.start); }
    else if (from.atom && to.atom) {
      if (!doc.bondBetween(from.atom.id, to.atom.id)) doc.addBond(from.atom.id, to.atom.id);
      this.lastEdited = to.atom.id;
      return;
    }
    if (!metal || !pi) return;
    joinHapto(doc, metal.id, pi.atoms);
    this.lastEdited = metal.id;
    this.setKeyHot({ kind: 'atom', id: metal.id });
  }

  /**
   * The variable attachment tool's drag: from a group (or empty space, for a new carbon) into a
   * ring, bonding it to a variable attachment point in the ring's middle that stands for any of
   * the ring's atoms. Clicking ring atoms afterwards narrows down which ones (clickVariable).
   */
  private dragVariable(d: Drag, p: Vec): void {
    const doc = this.doc;
    // (not through a lock: a locked structure's ring takes no attachment, nor a held figure's)
    const ring = this.ringAt(p);
    if (!ring) return;
    const h = this.hitTest(d.start);
    let from = h?.kind === 'atom' ? doc.atoms.get(h.id) : undefined;
    if (from && (from.multi || ring.includes(from.id))) return;
    const made = !from;
    from ??= doc.addAtom(d.start.x, d.start.y);
    const at = doc.centreOf({ multi: ring })!;
    const pt = doc.addAtom(at.x, at.y, 0, { multi: ring.slice(), ringOf: ring.slice(), variable: true, ...(from.s && from.s !== 1 ? { s: from.s } : {}) });
    doc.addBond(from.id, pt.id, 1, 'solid', from.s && from.s !== 1 ? { s: from.s } : {});
    this.lastEdited = from.id;
    this.sel = emptySel();
    // (a new bond is picked with its two ends, as a clicked bond is: a drag straight after moves
    // it. From an atom that was there before, just the new point is picked, which Delete takes away
    // with its bond: never that atom, with its other bonds or on its own; coordinators #1131, from #1089)
    if (made) this.addToSel({ kind: 'bond', id: doc.adj.get(pt.id)![0] });
    else this.sel.atoms.add(pt.id);
  }

  /**
   * The variable attachment tool's click on a ring atom: add it to the atoms a variable attachment
   * on its ring stands for, or take it out (at least two stay).
   */
  private clickVariable(h: Hit): void {
    const doc = this.doc;
    if (h?.kind !== 'atom') return;
    for (const c of doc.centresOf.get(h.id) ?? []) {
      const pt = doc.atoms.get(c);
      if (!pt?.variable) continue;
      const has = pt.multi!.includes(h.id);
      if (has && pt.multi!.length <= 2) return;
      doc.edit(has ? 'Remove Attachment Atom' : 'Add Attachment Atom', () => doc.updateAtom(c, { multi: has ? pt.multi!.filter((m) => m !== h.id) : [...pt.multi!, h.id] }));
      this.changed();
      return;
    }
  }

  /**
   * The hapto tool's click. On a ring (inside it) or a bond: a new metal bonded to its middle,
   * on the side away from the rest of the structure. On a hapto bond: draw it to each atom
   * instead of to the middle, or back. On a metal with atoms selected: bond it to their middle
   * (an allyl, a diene).
   */
  private clickHapto(h: Hit, p: Vec): void {
    const doc = this.doc;
    if (h?.kind === 'bond') {
      const b = doc.bonds.get(h.id)!;
      if (haptoEnd(doc, b)) {
        doc.edit(b.spokes ? 'Hapto Bond to the Middle' : 'Hapto Bond to Each Atom', () => doc.updateBond(b.id, { spokes: b.spokes ? undefined : true }));
        this.changed();
        return;
      }
    }
    if (h?.kind === 'atom') {
      const picked = [...this.sel.atoms].filter((id) => id !== h.id && !doc.atoms.get(id)?.multi);
      if (picked.length >= 2 && isMetalAtom(doc.atoms.get(h.id))) {
        doc.edit('Add Hapto Bond', () => joinHapto(doc, h.id, picked));
        this.sel = emptySel();
        this.changed();
      }
      return;
    }
    const target = haptoTarget(doc, p, undefined, this.pickableAtom);
    if (!target) return;
    const L = doc.style.bondLength;
    // away from the rest of the structure (straight down for a ring on its own)
    const frag = doc.fragmentOf(target.atoms[0]);
    let cx = 0, cy = 0, n = 0;
    for (const id of frag) { const a = doc.atoms.get(id)!; if (a.multi) continue; cx += a.x; cy += a.y; n++; }
    let dir = sub(target.at, { x: cx / n, y: cy / n });
    if (target.atoms.length === 2) {
      // a π-bond: square to it, on its outer side
      const q = doc.atoms.get(target.atoms[0])!, r = doc.atoms.get(target.atoms[1])!;
      const across = perp(norm(sub(r, q)));
      dir = dot(across, dir) < 0 ? mul(across, -1) : across;
      if (dist({ x: cx / n, y: cy / n }, target.at) < 1e-6) dir = across;
    }
    if (Math.hypot(dir.x, dir.y) < L * 0.2 || target.atoms.length > 2 && dist({ x: cx / n, y: cy / n }, target.at) < L * 0.2) dir = { x: 0, y: 1 };
    const at = add(target.at, mul(norm(dir), L));
    doc.edit('Add Hapto Bond', () => {
      const m = this.newMetal(at);
      bondHapto(doc, m.id, target.atoms);
      this.lastEdited = m.id;
    });
    this.setKeyHot({ kind: 'atom', id: this.lastEdited! });
    this.changed();
  }

  // ------------------------------------------------------------------ drags that draw

  /**
   * Where a dragged bond ends: on an atom under the pointer, else one bond length away in a
   * 15° step. Alt, or turning off fixed lengths (Ctrl+L) or angles (Ctrl+E), lets it go free.
   */
  /**
   * The atom that an atom being moved to `at` would land on: one that is not moving with it and
   * not already bonded to it, close enough to grab it. Null when there is none.
   */
  /**
   * The bond end a move drags, when it keeps its bond's length: one atom moved on its own (nothing
   * else picked) with one bond, to an atom that stays where it is. Null otherwise.
   */
  private bondEndPivot(d: Drag): { id: number; about: Vec; r: number } | null {
    const doc = this.doc, s = this.sel;
    if (d.hit?.kind !== 'atom' || d.charge !== undefined || d.ctrl) return null;
    const id = d.hit.id;
    if (s.atoms.size !== 1 || !s.atoms.has(id) || s.bonds.size || s.captions.size || s.arrows.size || s.shapes.size) return null;
    const nbrs = doc.neighbors(id);
    if (nbrs.length !== 1) return null;
    const a = doc.atoms.get(id)!, about = { x: nbrs[0].x, y: nbrs[0].y };
    const r = dist(a, about);
    return r > 1e-6 ? { id, about, r } : null;
  }

  private joinTarget(id: number, at: Vec): Atom | null {
    const doc = this.doc;
    const r = Math.max(this.tol(10), doc.style.bondLength * 0.2);
    let best: Atom | null = null, bestD = r;
    // (a multicentre point or a point of attachment is not an atom to become one with, nor joined to
    // one; nor is an atom of a hidden ChemDraw object, not shown)
    const self = doc.atoms.get(id);
    if (!self || self.multi || self.attach) return null;
    // (nor an atom of a hidden or locked figure: not shown, or not to be changed)
    const held = figureHeld(doc);
    for (const a of doc.atoms.values()) {
      if (a.id === id || a.multi || a.attach || oleHidden(a) || held.hidden.atoms.has(a.id) || held.locked.atoms.has(a.id) || this.lockHolds(a.id) || this.sel.atoms.has(a.id) || doc.bondBetween(id, a.id)) continue;
      const k = dist(a, at);
      if (k < bestD) { best = a; bestD = k; }
    }
    return best;
  }

  private snapEnd(from: Vec, p: Vec, L: number, fromId?: number, mods: Pick<Drag, 'alt' | 'shift'> = { alt: false, shift: false }, order = 1): { pt: Vec; atom?: Atom } {
    const h = this.hitTest(p);
    if (h && h.kind === 'atom' && h.id !== fromId) {
      const a = this.doc.atoms.get(h.id)!;
      return { pt: a, atom: a };
    }
    const raw = angleOf(sub(p, from));
    const snapAngles = (this.options.fixedAngles || mods.shift) && !mods.alt;
    let ang = snapAngles ? snapAngle(raw, this.options.snapAngleStep * DEG) : raw;
    // a triple bond (or an allene's second double bond) dragged roughly straight on goes straight on
    const straight = snapAngles && fromId !== undefined ? linearDir(this.doc, fromId, order) : null;
    if (straight) {
      let diff = Math.abs(normAngle(raw - angleOf(straight)));
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      if (diff < 35 * DEG) ang = angleOf(straight);
    }
    const len = this.options.fixedLength && !mods.alt ? L : Math.max(L * 0.2, dist(p, from));
    return { pt: add(from, fromAngle(ang, len)) };
  }

  private finishDraw(d: Drag, p: Vec): void {
    const doc = this.doc;
    const t = this.tool;
    const h = d.hit;
    const startAtom = h && h.kind === 'atom' ? doc.atoms.get(h.id)! : null;
    const start = startAtom ?? d.start;
    if (t.kind === 'symbol') {
      this.placeSymbol(t.symbol, h, p, this.symbolAim(d, p) ?? undefined);
      return;
    }
    if (t.kind === 'text') {
      // a text box as wide as the drag, its first line at the top
      const x1 = Math.min(d.start.x, p.x), x2 = Math.max(d.start.x, p.x), y1 = Math.min(d.start.y, p.y);
      this.openCaption(null, { x: x1, y: y1 + ASCENT * doc.style.captionSize }, undefined, Math.max(8, x2 - x1));
      return;
    }
    if (t.kind === 'bond' && t.hapto) {
      doc.edit('Add Hapto Bond', () => this.dragHapto(d, p));
    } else if (t.kind === 'bond' && t.variable) {
      doc.edit('Add Variable Attachment', () => this.dragVariable(d, p));
    } else if (t.kind === 'bond') {
      doc.edit('Bond', () => {
        const a = startAtom ?? doc.addAtom(start.x, start.y);
        const L = bondLength(doc, a);
        const end = this.snapEnd(a, p, L, a.id, d, t.order);
        const to = end.atom ?? bondTo(doc, a, end.pt, t.order, t.display, 6, false, this.pickableAtom);
        if (end.atom) {
          const ex = doc.bondBetween(a.id, end.atom.id);
          // (a ring's bond drawn again bold, hashed or dashed says what the chair's wavy bond left open, as one given that look does)
          if (!ex) doc.setsWavy(doc.addBond(a.id, end.atom.id, t.order, t.display));
          // (drawn from one end to the other of a bond it would change, a double, triple or aromatic bond tool changes it as
          // a click on it does: clickBond. One that is already as the tool makes it is left as it is: a click
          // would turn its second line to another side)
          else if ((t.order === 2 || t.order === 3 || t.order === 1.5) && (ex.fileOrder || ex.order !== t.order || ex.display !== t.display || (t.order === 1.5 && ex.plain) || ((t.order === 2 || t.order === 3) && ex.line2 !== t.line2))) this.clickBond(ex.id, t, p);
        }
        this.secondLine(t, a.id, to.id);
        this.lastEdited = to.id;
      });
      this.setKeyHot({ kind: 'atom', id: this.lastEdited! });
    } else if (t.kind === 'chain') {
      doc.edit('Chain', () => {
        const a = startAtom ?? doc.addAtom(start.x, start.y);
        const pts = chainPoints(a, p, bondLength(doc, a), doc.style.chainAngle, this.chainFirstUp(a, p, this.chainStep(d)), this.chainStep(d));
        let cur = a;
        // (a chain drawn along a bond leaves it as it is: a double bond stays double)
        for (let i = 1; i < pts.length; i++) cur = bondTo(doc, cur, pts[i], 1, 'solid', 6, true, this.pickableAtom);
        this.lastEdited = cur.id;
      });
    } else if (t.kind === 'ring') {
      doc.edit('Ring', () => {
        if (h && h.kind === 'bond') this.ringClick(h, p, t.size, t.aromatic, d.alt, d.shift, undefined, d.ctrl);
        else if (h && h.kind === 'atom') {
          let a = doc.atoms.get(h.id)!;
          let dir = norm(fromAngle(snapAngle(angleOf(sub(p, a)))));
          const grow = this.ringBondDir(a, d.alt, dir);
          if (grow) { a = sprout(doc, a.id, 1, 'solid', 6, grow, this.pickableAtom); dir = grow; }
          const ids = placeRing(doc, ringOnAtom(a, dir, t.size, bondLength(doc, a)), { aromatic: t.aromatic, shiftPhase: d.shift, existing: [a.id], scale: a.s, like: a, ok: this.pickableAtom });
          if (d.ctrl && t.aromatic) circleRing(doc, ids.slice(0, t.size));
          this.lastEdited = ids[0];
        } else this.ringClick(null, d.start, t.size, t.aromatic, false, d.shift, p, d.ctrl);
      });
    } else if (t.kind === 'arrow') {
      // drawn freehand (Ctrl, or the pen): the stroke as drawn, made smooth, its ends on what they are on
      if (this.freehand(d)) { this.finishFreehand(d, p); return; }
      const push = this.pushFor(d, p);
      if (push) {
        doc.edit('Arrow', () => this.selectOnly({ kind: 'arrow', id: this.addPushArrow(this.pushFor(d, p, true) ?? push, t.style).id }));
        if (!d.alt && !d.ghost && !d.fromH) this.tellNoElectrons(d.start, p);
        return;
      }
      const c = this.connectorEnds(t.style, d.start, p);
      if (c) {
        if (dist(c.tail, c.head) < 2) return;
        doc.edit('Connector', () => this.selectOnly({ kind: 'arrow', id: this.addArrow(c.tail, c.head, { ...t.style, ...c.glue }).id }));
        return;
      }
      const start = this.branchStart(d);
      const end = this.arrowEnd(start, p, d.alt);
      doc.edit('Arrow', () => this.selectOnly({ kind: 'arrow', id: this.addArrow(start, end, t.style, this.bendSide(d, start, end, p)).id }));
      this.offerArrowText();
      if (this.curvedTool() && !d.alt && !d.ghost && !d.fromH) this.tellNoElectrons(d.start, p);
    } else if (t.kind === 'shape') {
      const g = this.shapeGeometry(t, d.start, p, d.shift, d.alt);
      if (g) doc.edit('Shape', () => this.selectOnly({ kind: 'shape', id: doc.addShape({ ...t.shape, ...g }).id }));
      if (g && t.shape.kind === 'geo') this.afterGeo();
    } else if (t.kind === 'bracket') {
      const r = { x1: Math.min(d.start.x, p.x), y1: Math.min(d.start.y, p.y), x2: Math.max(d.start.x, p.x), y2: Math.max(d.start.y, p.y) };
      if (r.y2 - r.y1 >= 4) this.addBrackets(r, t.bracket, t.form);
    } else if (t.kind === 'template') {
      doc.edit('Template', () => this.placeTemplateAt(t.id, h, d.start, p, d.alt, d));
    } else if (t.kind === 'fragment') {
      const line = brokenLine(doc, d.start, p);
      // (the bonds of the line as it was drawn, as the preview has them: cut short it can pass an atom it goes right through on the other side)
      this.onFragment(line.p, line.q, crossedBonds(doc, d.start, p));
      this.requestScene();
      return;
    }
    this.changed();
  }

  /** Where a dragged arrow ends: snapped to 15° steps (Alt: anywhere), and at least a bond long. */
  private arrowEnd(start: Vec, p: Vec, free: boolean): Vec {
    const L = this.doc.style.bondLength;
    const l = Math.max(L, dist(p, start));
    return add(start, fromAngle(free ? angleOf(sub(p, start)) : snapAngle(angleOf(sub(p, start))), l));
  }

  /**
   * A new arrow Shift+dragged from an existing one branches from it: it starts exactly at that arrow's
   * head, tail or middle, whichever is nearest (to split a scheme into two paths).
   */
  private branchStart(d: Drag): Vec {
    // (Shift held when the button went down: pressed or let go later, the branch is the same)
    if (d.hit?.kind !== 'arrow' || !d.pressShift) return d.start;
    const r = this.doc.arrows.get(d.hit.id);
    if (!r) return d.start;
    const mid = isCurved(r) ? arrowPoints(r)[12] : { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 };
    const spots = [r.tail, r.head, mid];
    return spots.reduce((a, b) => (dist(b, d.start) < dist(a, d.start) ? b : a));
  }

  /**
   * Which way a curved arrow from `start` to `end` bends: towards the side the pointer (now at `p`)
   * swung out to, else to the left.
   */
  private bendSide(d: Drag, start: Vec, end: Vec, p: Vec): number {
    // (whether it swung, and to which side, is measured against the pointer's own line, from where it
    // was pressed: a Shift-drag from an arrow branches from that arrow's nearest end or middle, which
    // can be far from the press, so a straight drag would count as a swing against the branch's
    // line. The side is then the same side of the arrow's own line, which runs the same way, or the
    // other where it runs back; coordinators #1174)
    const s = this.swing(d, d.start, p);
    if (s === undefined) return 1;
    return dot(sub(p, d.start), sub(end, start)) < 0 ? -s : s;
  }

  /**
   * The side the pointer swung out to on its way from a to b, if it clearly did, as the sign of
   * the sweep of an arc that bulges out that way (arcCenter): −1 for the side perp(b − a) points to.
   */
  private swing(d: Pick<Drag, 'path'>, a: Vec, b: Vec): number | undefined {
    const n = perp(norm(sub(b, a)));
    let most = 0;
    for (const q of d.path ?? []) { const o = dot(sub(q, a), n); if (Math.abs(o) > Math.abs(most)) most = o; }
    return Math.abs(most) > this.tol(4) ? (most > 0 ? -1 : 1) : undefined;
  }

  /**
   * A curved arrow dragged from an atom or bond, or onto one, is an electron-pushing arrow: it
   * snaps from the lone pair or bond to the atom or bond it points at (Alt: draw it freely). From
   * or to a hydrogen that isn't drawn, it is worked out on a copy of the drawing that has it, or with
   * `draw` (inside an edit) the hydrogen is drawn; null then where none is needed.
   */
  private pushFor(d: Drag, p: Vec, draw = false): PushArrow | null {
    const t = this.tool;
    if (t.kind !== 'arrow' || !t.style.sweep || (d.alt && !d.ghost)) return null;
    const doc = this.doc, m = this.measure();
    // (what it starts from is gone: undone while the arrow was being drawn)
    if (d.ghost && d.hit?.kind === 'atom' && !doc.atoms.has(d.hit.id)) return null;
    const endOf = (h: Hit, at: Vec): PushEnd => {
      if (h && (h.kind === 'atom' || h.kind === 'bond')) return { kind: h.kind, id: h.id };
      // a drawn lone pair, radical dot or charge: the arrow starts from it (and one ending on it points at its atom)
      if (h?.kind === 'shape' && isAtomSymbol(doc.shapes.get(h.id))) return { kind: 'pair', id: h.id };
      // a plain + or − moved off its atom's label: that atom
      const signed = h?.kind === 'shape' ? this.signedAtom(h.id) : null;
      if (signed !== null) return { kind: 'atom', id: signed };
      // on empty paper: perhaps the gap between two atoms where a new bond will form
      return h ? { kind: 'point', p: at } : pushEndAt(doc, m, at).kind === 'gap' ? pushEndAt(doc, m, at) : { kind: 'point', p: at };
    };
    const toH = this.hydrogenGhosts(p, d.alt, d), hs = [d.fromH, toH?.hot ? { atom: toH.atom, way: toH.hot } : undefined];
    const grow = hs.filter((x) => !!x);
    if (draw && !grow.length) return null;
    let from: PushEnd = d.ghost && d.hit?.kind === 'atom' ? { kind: 'atom', id: d.hit.id, way: d.ghost } : tailEnd(doc, endOf(d.hit, d.start), d.start);
    let to = headEnd(doc, endOf(this.hitTest(p), p), p);
    if (from.kind === 'point' && to.kind === 'point' && !grow.length) return null;
    // only where electrons are, and where they can go (elsewhere the end is left where it is on the page)
    const fishhook = halfHead(t.style);
    from = (d.ghost ? from : startAt(doc, from, fishhook ? 1 : 2)) ?? { kind: 'point', p: d.start };
    // (the drawing the arrow is worked out in: with these hydrogens drawn)
    const on = !grow.length ? { doc, m, made: [] } : draw ? { doc, m, made: grow.map((x) => drawUndrawnH(doc, m, x)) } : this.withHydrogens(grow);
    const madeOf = (x: UndrawnH | undefined) => (x ? on.made[grow.indexOf(x)] ?? null : null), fromH = madeOf(hs[0]), h2 = madeOf(hs[1]);
    if (fromH) from = { kind: 'bond', id: fromH.bond };
    to = h2 ? { kind: 'atom', id: h2.h } : endAt(on.doc, from, to, p) ?? { kind: 'point', p };
    if (from.kind === 'point' && to.kind === 'point') return null;
    if (to.kind === 'point' && dist(p, d.start) < this.tol(6)) return null;
    // a swing of the pointer chooses the bend; otherwise it bends away from the structure
    const a = from.kind === 'point' ? from.p : d.start;
    // (swing gives the sign of the sweep that bulges towards the pointer; pushArrow's side is the
    // side the arrow bulges to, +1 being perp of the line from start to end: the other way round)
    // (whether it swung is measured against the pointer's own line, so a straight drag never counts;
    // which side, against the line the arrow will take, from its snapped tail to its snapped head, since
    // the pointer stops anywhere on the target; coordinators #797, from #606, and its review)
    // (pushArrow takes the side from the path, its point farthest from the pointer's own line, a to
    // p, as the path's ends here, on the side of the line it bends from, its tail to what it points
    // at, in its one search; coordinators #1174)
    // (nor does going round by the carbon to rest there for its hydrogens)
    // (only as far as the carbon then: what it swung out to on its way there still counts)
    const there = h2 && toH && this.rested === toH.atom ? originOf(doc, m, toH.atom) : p, path = there === p ? d.path : d.path?.slice(0, this.restedAt);
    const swung = this.swing({ path }, a, there);
    return pushArrow(on.doc, on.m, from, to, { ...(swung === undefined || !path?.length ? {} : there === p ? { swungPath: [a, ...path, p] } : { side: -swung }), s: !!t.style.s, addPair: true, fishhook, lineWidth: this.arrowWidth() });
  }

  /** Says why a curved arrow just drawn from `start` to `end` isn't stuck to the atom or bond there. */
  private tellNoElectrons(start: Vec, end: Vec): void {
    const t = this.tool;
    if (t.kind !== 'arrow') return;
    const doc = this.doc;
    const at = tailEnd(doc, this.pushSpot(start), start);
    const from = startAt(doc, at, halfHead(t.style) ? 1 : 2);
    // (BH4−, whose electrons to give are in a bond that isn't drawn)
    const held = !from && at.kind === 'atom' && !halfHead(t.style) ? electronsOf(doc, at.id) : null;
    if (held?.h) { this.onNotice('This arrow isn\'t attached: this atom has no lone pair. To start from its bond to a hydrogen, rest the pointer on the atom until the bond appears.'); return; }
    if (!from) { this.onNotice('This arrow isn\'t attached: there are no electrons to move where it starts. Start at a lone pair, a bond or, for a fishhook, an unpaired electron.'); return; }
    if (from.kind !== 'point' && !sameEnd(from, headEnd(doc, this.pushSpot(end), end)) && !endAt(doc, from, headEnd(doc, this.pushSpot(end), end), end)) this.onNotice('This arrow\'s head isn\'t attached: its electrons can\'t go there. End at an atom with room for them, a bond next to them or the gap where a bond forms.');
  }

  /** What an arrow drawn by hand starts or ends on at `p`: as pushEndAt, and a plain sign moved off its label stands for its atom. */
  private pushSpot(p: Vec): PushEnd {
    const e = pushEndAt(this.doc, this.measure(), p);
    if (e.kind !== 'point') return e;
    const h = this.hitTest(p), signed = h?.kind === 'shape' ? this.signedAtom(h.id) : null;
    return signed === null ? e : { kind: 'atom', id: signed };
  }

  /** The atom a plain + or − sign drawn beside it (moved off its label) stands for, or null. */
  private signedAtom(id: number): number | null {
    const s = this.doc.shapes.get(id);
    return s?.kind === 'symbol' && ['Plus', 'Minus', 'RadicalCation', 'RadicalAnion'].includes(s.symbol ?? '') && s.pin?.on === 'atom' && this.doc.atoms.has(s.pin.ref[0]) ? s.pin.ref[0] : null;
  }

  /** Add an electron-pushing arrow as pushArrow worked it out, in the tool's style, its ends pinned to what they are on, with the lone pair it starts from if that is still to be drawn. */
  private addPushArrow(push: PushArrow, style: ArrowStyle): Arrow {
    const lw = this.arrowWidth();
    const { s: _, ...rest } = style;
    const look: ArrowStyle = {
      ...rest, ...(push.bez ? { sweep: 0, bez: push.bez, ...(push.ellipse ? { ellipse: push.ellipse } : {}) } : { sweep: Math.abs(push.sweep) }),
      ...(push.small ? smallHead(lw, this.arrowLook) : {}),
    };
    const m = this.measure(), loose = new Set([...this.doc.shapes.values()].filter((s) => isLonePair(s) && Math.min(dist({ x: s.x1, y: s.y1 }, push.tail), dist({ x: s.x1, y: s.y1 }, push.head)) < 3 * this.doc.style.bondLength && pairMoves(this.doc, m, s)).map((s) => s.id));
    this.addPairOf(push);
    const pin = pushPins(this.doc, push);
    const made = this.addArrow(push.tail, push.head, { ...look, ...(pin ? { pin } : {}) }, push.bez ? 1 : Math.sign(push.sweep));
    if (loose.size) pairsClearOf(this.doc, m, made, loose);
    this.chargesByArrows([made.id]);
    return made;
  }

  /** The charges of the structures these arrows join go by their own atoms (the + of R–OH2+ by the O), clear of the arrows; an arrow still close by one is drawn round it (not with `reroute` false). */
  private chargesByArrows(ids: number[], reroute = true): void {
    const doc = this.doc, joined = new Set<number>();
    for (const r of ids.map((id) => doc.arrows.get(id))) for (const at of [r?.pin?.tail, r?.pin?.head]) for (const id of at?.ref ?? []) if (doc.atoms.has(id) && !joined.has(id)) for (const x of doc.fragmentOf(id)) joined.add(x);
    const m = this.measure(), room = 0.25 * doc.style.bondLength;
    chargesByAtoms(doc, m, joined);
    if (!reroute) return;
    const signs = [...doc.shapes.values()].filter((s) => signReach(doc, s) > 0 && symbolShown(doc, s)).map((s) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2, r: signReach(doc, s) }));
    const gap = (r: Arrow) => { const pts = arrowPath(r, 28); return Math.min(room, ...signs.map((s) => Math.min(...pts.map((p) => dist(p, s))) - s.r)); };
    for (const id of ids) {
      const r = doc.arrows.get(id), was = r && signs.length ? gap(r) : room;
      if (!r || was >= room) continue;
      const push = cleanUpArrow(doc, m, r), next = push && { ...r, ...this.pushPatch(r, push) };
      // (bent the way it was drawn, and only where that does leave more room)
      if (!push || !next || headBend(next) !== headBend(r) || gap(next) < was + 0.04 * doc.style.bondLength || arrowClash(doc, m, next) > arrowClash(doc, m, r) + 0.1) continue;
      doc.updateArrow(id, { ...this.pushPatch(r, push), pin: pushPins(doc, push) });
    }
  }

  /** Draws the lone pair an arrow starts from, stuck to its atom, where none was drawn (PushArrow.pair). */
  private addPairOf(push: PushArrow): void {
    if (!push.pair) return;
    const pair = this.doc.addShape({ kind: 'symbol', symbol: push.pair.dot ? 'Electron' : this.pairSymbol(push.start), ...(push.pair.dot ? { x1: push.pair.at.x, y1: push.pair.at.y, x2: push.pair.at.x, y2: push.pair.at.y } : pairBox(push.pair.at, push.pair.dir)) });
    // (to the atom it was drawn for, however far out a very large label puts it)
    const on = push.start?.kind === 'atom' ? makePin(this.doc, 'atom', [push.start.id], push.pair.at, shapeAxis(pair)) : symbolPin(this.doc, pair);
    if (on) this.doc.updateShape(pair.id, { pin: on });
  }

  /**
   * What lights up under a curved arrow tool: only what an arrow can start at (or, while one is
   * drawn, what it can point at); with Alt held while drawing, or with another tool, whatever is there.
   */
  private arrowSpot(h: Hit): Hit {
    const t = this.tool, d = this.drag;
    if (!h || this.keyHot || t.kind !== 'arrow' || !this.curvedTool()) return h;
    if (d && (d.mode !== 'draw' || (d.alt && !d.ghost))) return h;
    const doc = this.doc, k = halfHead(t.style) ? 1 : 2;
    // (a drawn plus is no start: only what an arrow can take from lights up)
    if (h.kind === 'shape' && !d && !this.liveRoute() && isAtomSymbol(doc.shapes.get(h.id))) return startAt(doc, { kind: 'pair', id: h.id }, k) ? h : null;
    const signOn = h.kind === 'shape' && !d && !this.liveRoute() ? this.signedAtom(h.id) : null;
    if (signOn !== null) return startAt(doc, { kind: 'atom', id: signOn }, k) ? h : null;
    if (h.kind !== 'atom' && h.kind !== 'bond') return h;
    const here: PushEnd = { kind: h.kind, id: h.id };
    const at = d?.hit ?? null;
    const route = d ? null : this.liveRoute();
    // (lit where it will end: a bond its electrons aren't next to stands for its nearer atom)
    const lit = (from: PushEnd, p: Vec | undefined): Hit => { const to = endAt(route ? this.routeOn(route).doc : doc, from, here, p); return to && (to.kind === 'atom' || to.kind === 'bond') ? { kind: to.kind, id: to.id } : null; };
    if (!d) return route ? lit(route.from, this.pointer) : startAt(doc, here, k) ? h : null;
    const from: PushEnd | null = at && (at.kind === 'atom' || at.kind === 'bond') ? startAt(doc, { kind: at.kind, id: at.id }, k)
      : at?.kind !== 'shape' ? null : isAtomSymbol(doc.shapes.get(at.id)) ? startAt(doc, { kind: 'pair', id: at.id }, k)
      : ((o) => (o === null ? null : startAt(doc, { kind: 'atom', id: o }, k)))(this.signedAtom(at.id));
    if (sameHit(h, at)) return from ? h : null;
    if (!from) return h;
    return lit(from, d.last);
  }

  /** The lone pair symbol for an arrow to start from: a bar where the pairs of its structure are all drawn as bars, else two dots. */
  private pairSymbol(start: PushEnd | undefined): 'LonePair' | 'LonePairBar' {
    return start?.kind === 'atom' ? pairLook(this.doc, start.id) : 'LonePair';
  }

  /** How long the pointer rests on an atom with a curved arrow tool before its bonds to undrawn hydrogens are offered (those of a carbon, or of an atom with lone pairs). */
  static readonly REST_MS = 900;
  /** The atom it has rested on, and the one it is waiting on. */
  private rested: number | null = null;
  /** How much of the way the pointer was dragged (Drag.path) led to where it rested. */
  private restedAt = 0;
  private resting: { id: number; timer: ReturnType<typeof setTimeout> } | null = null;

  /** The pointer is on this atom (or its hydrogens) with a curved arrow tool, or on none: once it has stayed there a moment, its hydrogens are offered. */
  private restOn(id: number | null): void {
    if (id !== null && (id === this.rested || id === this.resting?.id)) return;
    if (this.resting) { clearTimeout(this.resting.timer); this.resting = null; }
    this.rested = null;
    if (id === null || !this.curvedTool() || !undrawnCount(this.doc, id)) return;
    const came = this.drag?.path?.length ?? 0;
    this.resting = { id, timer: setTimeout(() => { this.resting = null; this.rested = id; this.restedAt = came; this.requestOverlay(); }, Editor.REST_MS) };
  }

  private hydrogenAtom: number | null = null;
  private hydrogenKept: { key: string; ways: Vec[] } | null = null;

  /**
   * The hydrogens written in a label or left off a carbon that a curved arrow can start or end on, offered in gray
   * with their bonds, `hot` the one under the pointer. Starting: at once on an atom with no lone pair (BH4−), else once
   * the pointer has rested on it. Ending (`d`, the arrow being drawn): at once on an atom whose shell is full (H2O, NH4+), or
   * close by it, else once rested on. Null when there are none to offer.
   */
  private hydrogenGhosts(p: Vec, alt: boolean, d?: Drag): { atom: number; ways: Vec[]; hot: Vec | null; any?: boolean } | null {
    const doc = this.doc, was = this.hydrogenAtom;
    this.hydrogenAtom = null;
    if (alt || !this.curvedTool() || this.liveRoute() || this.keyHot || (this.structuresLocked && !this.drawnSinceLock().size)) return null;
    const m = this.measure(), h = this.hitTest(p), over = restsOn(doc, h);
    const b = d?.hit?.kind === 'bond' ? doc.bonds.get(d.hit.id) : null, src = !d ? [] : b ? [b.a1, b.a2] : [restsOn(doc, d.hit)];
    const k = this.tool.kind === 'arrow' && halfHead(this.tool.style) ? 1 : 2;
    // (an arrow from blank paper or a cation has no electrons to take one)
    if (d && !d.ghost && !d.fromH && (startAt(doc, tailEnd(doc, this.pushSpot(d.start), d.start), k)?.kind ?? 'point') === 'point') return null;
    const shown = (id: number) => !src.includes(id) && this.pickableAtom(id) && undrawnCount(doc, id) > 0 && (this.rested === id || (d ? givesProton(doc, id) : onlyBondsToGive(doc, id)));
    const close = d && !h ? doc.atomsNear(p, 1.35 * doc.style.bondLength).sort((x, y) => dist(x, p) - dist(y, p)).map((a) => a.id) : [];
    // (the last one offered keeps its hydrogens while the pointer is by them, unless it is at another's)
    let offered: { atom: number; ways: Vec[]; hot: null } | null = null;
    for (const id of new Set([over, was, ...close])) {
      if (id === null || !doc.atoms.has(id) || !shown(id)) continue;
      const a = doc.atoms.get(id)!, L = bondLength(doc, a), from = originOf(doc, m, id), toward = d ? sub(d.start, from) : undefined;
      const key = `${doc.stamp}|${id}|${doc.style.labelSize}|${toward ? `${toward.x},${toward.y}` : ''}`;
      if (this.hydrogenKept?.key !== key) this.hydrogenKept = { key, ways: undrawnWays(doc, m, id, toward, d ? [] : pairDirs(doc, m, id, pairsMissing(doc, id), pairsOn(doc, id).filter(isLonePair).map((s) => pairWay(doc, m, id, s)))) };
      const ways = this.hydrogenKept.ways, near = ways.map((way) => ({ way, off: offUndrawn(doc, m, { atom: id, way }, p) })).sort((x, y) => x.off - y.off)[0];
      // (on another atom, bond or object, that is what the pointer is on)
      const free = !h || over === id || (h.kind === 'bond' && !!doc.adj.get(id)?.includes(h.id));
      let hot = near && free && near.off < Math.max(0.3, this.tol(5) / L) && dist(p, from) > 0.35 * L ? near.way : null;
      // (an arrow from an atom with only bonds to give is from one of them)
      const any = !hot && !d && over === id && ways.length > 0 && (onlyBondsToGive(doc, id) || !startAt(doc, { kind: 'atom', id }, k));
      if (any) hot = acrossWay(ways, { x: 1, y: 0 });
      if (over !== id && !hot) {
        if (free && (near.off < 0.5 || close.includes(id))) offered ??= { atom: id, ways, hot: null };
        continue;
      }
      this.hydrogenAtom = id;
      return { atom: id, ways, hot, ...(any ? { any } : {}) };
    }
    if (offered) this.hydrogenAtom = offered.atom;
    return offered;
  }

  /** The copies made for the drawing as it is now, by the hydrogens drawn in them (those offered, and the one an arrow goes to). */
  private hydrogenCopies = new Map<string, HydrogenCopy>();
  private copiesOf = '';

  /** A copy of the drawing with these undrawn hydrogens drawn, to work out an arrow in before it is let go. */
  private withHydrogens(hs: readonly UndrawnH[]): HydrogenCopy {
    if (this.copiesOf !== this.doc.stamp || this.hydrogenCopies.size > 12) { this.hydrogenCopies.clear(); this.copiesOf = this.doc.stamp; }
    const key = hs.map((x) => `${x.atom},${x.way.x},${x.way.y}`).join('|'), known = this.hydrogenCopies.get(key);
    if (known) return known;
    const doc = new Doc();
    doc.loadFrom(this.doc);
    doc.textStyles = this.doc.textStyles;
    // (double bonds as this drawing has them, so the arrow let go is the one shown)
    const side = this.measure().bondSide, m = { ...this.pageMeasure(doc), ...(side ? { bondSide: (b: Bond) => { const was = this.doc.bonds.get(b.id); return was ? side(was) : 0; } } : {}) };
    const copy = { doc, m, made: doc.edit('Arrow', () => hs.map((x) => drawUndrawnH(doc, m, x))) };
    this.hydrogenCopies.set(key, copy);
    return copy;
  }

  /** Undrawn hydrogens offered in gray, their label with them taken out in place of the one drawn. */
  private drawHydrogenGhosts(ctx: CanvasRenderingContext2D, g: { atom: number; ways: Vec[]; hot: Vec | null }): void {
    const doc = this.doc, m = this.measure(), a = doc.atoms.get(g.atom)!, k = a.s ?? 1, size = doc.style.labelSize * k;
    const all = this.withHydrogens(g.ways.map((way) => ({ atom: g.atom, way }))), b = all.doc.atoms.get(g.atom)!, info = this.r.atomLayout(all.doc, b);
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = doc.style.lineWidth * k;
    if (info.layout && m.atomBoxes(a).length) {
      ctx.fillStyle = doc.background;
      for (const x of m.atomBoxes(a)) ctx.fillRect(x.x1, x.y1, x.x2 - x.x1, x.y2 - x.y1);
      ctx.fillStyle = a.color ?? '#000';
      for (const run of info.layout.runs) {
        ctx.font = `${run.italic ? 'italic ' : ''}${info.layout.bold || run.bold ? 'bold ' : ''}${run.size}px ${info.stack}`;
        ctx.fillText(run.text, b.x + run.dx, b.y + run.dy);
      }
    }
    ctx.fillStyle = ctx.strokeStyle = PREVIEW;
    ctx.font = `${size}px ${info.stack}`;
    const wide = ctx.measureText('H').width, clear = 0.36 * size + doc.style.marginWidth;
    for (const way of g.ways) {
      const at = undrawnAt(doc, m, { atom: g.atom, way }), p = add(b, mul(way, info.layout ? clear : 0)), q = sub(at, mul(way, clear));
      ctx.globalAlpha = way === g.hot ? 1 : 0.45;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.fillText('H', at.x - wide / 2, at.y + 0.358 * size);
    }
    ctx.restore();
  }

  /** The atom whose lone pairs were last offered (pairGhosts), which stay while the pointer is over one of them. */
  private ghostAtom: number | null = null;
  private ghostKept: { key: string; dirs: Vec[] } | null = null;

  /**
   * The lone pairs of the atom under the pointer that aren't drawn, offered in gray: with a curved arrow
   * tool each where standard orientation has it, `hot` the one under the pointer, for an arrow to start from; with
   * Alt held one that goes round the atom after the pointer. With the Lone Pair tool, the next one, or with Alt one
   * that goes round. Null when there are none to offer.
   */
  private pairGhosts(p: Vec, alt: boolean): { atom: number; ways: Vec[]; hot: Vec | null; dot: boolean } | null {
    const doc = this.doc, t = this.tool, smart = t.kind === 'symbol' && isPairKind(t.symbol);
    const curved = this.curvedTool() && !this.liveRoute();
    if ((!smart && !curved) || this.keyHot || (this.structuresLocked && !this.drawnSinceLock().size)) { this.ghostAtom = null; return null; }
    const m = this.measure(), L = doc.style.bondLength, one = t.kind === 'arrow' && halfHead(t.style);
    const offer = (id: number) => {
      const a = doc.atoms.get(id);
      if (!a || a.multi || a.attach || !this.pickableAtom(id)) return null;
      const radical = one && unpairedOn(doc, id) > 0;
      if (radical) return alt && !pairsOn(doc, id).some((s) => s.symbol === 'Electron') ? { a, dot: true, n: 0 } : null;
      const n = pairsMissing(doc, id);
      if (smart) return { a, dot: false, n: 1 };
      // (a label that can't be read, Nu or a metal's, may have one: it is offered only to be put somewhere)
      const unread = !n && !pairCount(doc, id) && !!a.label && !pairsOn(doc, id).some(isLonePair) && !!startAt(doc, { kind: 'atom', id }, 2);
      return n || (unread && alt) ? { a, dot: false, n } : null;
    };
    const ghosts = (id: number): Vec[] => {
      const key = `${doc.version}|${id}|${smart}|${doc.style.labelSize}`;
      if (this.ghostKept?.key !== key) this.ghostKept = { key, dirs: smart ? morePairs(doc, m, id, 1).dirs : pairDirs(doc, m, id, pairsMissing(doc, id), pairsOn(doc, id).filter(isLonePair).map((s) => pairWay(doc, m, id, s))) };
      return this.ghostKept.dirs;
    };
    const place = (id: number, way: Vec, dot = false) => symbolAt(doc, m, id, way, dot ? DOT_SIZE : PAIR_SIZE);
    // (nearer a pair already drawn, that is what the pointer is on)
    const h = this.hitTest(p);
    if (h?.kind === 'shape' && isAtomSymbol(doc.shapes.get(h.id)) && !alt && !smart) { this.ghostAtom = null; return null; }
    const over = h?.kind === 'atom' ? h.id : h?.kind === 'shape' && isAtomSymbol(doc.shapes.get(h.id)) ? pairOwner(doc, doc.shapes.get(h.id)!) : null, last = this.ghostAtom;
    for (const id of new Set([last, over])) {
      if (id === null) continue;
      const o = offer(id);
      if (!o) continue;
      const way = dist(p, o.a) < 0.5 ? { x: 0, y: -1 } : norm(sub(p, o.a)), dir = alt ? symbolDir(doc, m, id, way) : way;
      if (alt) {
        // (as far out as the pair goes and a little past it)
        if (over !== id && (over !== null || dist(p, o.a) > dist(place(id, dir, o.dot), o.a) + 0.35 * L)) continue;
        this.ghostAtom = id;
        return { atom: id, ways: [dir], hot: dir, dot: o.dot };
      }
      if (!o.n) continue;
      const ways = ghosts(id), near = ways.map((d) => ({ d, off: dist(p, place(id, d)) })).sort((x, y) => x.off - y.off)[0];
      const hot = near && near.off < Math.max(0.17 * L, this.tol(4)) ? near.d : null;
      if (over !== id && !hot) continue;
      this.ghostAtom = id;
      return { atom: id, ways, hot, dot: false };
    }
    this.ghostAtom = null;
    return null;
  }

  /** A curved arrow with one end dragged to `p`: snapped to the lone pair, atom or bond there, keeping its bend; null when there is nothing there. */
  private snapPushEnd(r: Arrow, which: 'tail' | 'head', p: Vec): { patch: Partial<Arrow>; push: PushArrow } | null {
    const doc = this.doc;
    const m = this.measure();
    let here = pushEndAt(doc, m, p);
    if (here.kind === 'point') return null;
    here = which === 'head' ? headEnd(doc, here, p) : tailEnd(doc, here, p);
    if (here.kind === 'point') return null;
    // (the end that stays is already drawn: read as a drawn head or tail is, a gap first for a head, so it is not moved to a pair near it)
    const other = drawnEnd(doc, m, r, which === 'tail' ? 'head' : 'tail');
    const fishhook = halfHead(r);
    const start = which === 'tail' ? startAt(doc, here, fishhook ? 1 : 2) : other;
    if (!start) return null;
    const from = start;
    const to = which === 'head' ? endAt(doc, from, here, p) : other;
    if (!to || sameEnd(from, to)) return null;
    // keep the side it bends to, and its shape: an arc (a U too, unless shaped by hand) stays an arc, a drawn curve or S keeps its curve
    const keep = !!r.bez?.length && (!!r.bent || !arrowEllipse(r));
    const push = pushArrow(doc, m, from, to, { side: bendSide(r), ...(keep ? { keep: r.bez } : { arcOnly: true }), self: r.id, lineWidth: r.lineWidth ?? doc.style.lineWidth, fishhook, ...(which === 'tail' && arrowKind(r) === 'mechanism' ? { addPair: true } : {}) });
    if (!push) return null;
    return { patch: { ...this.pushPatch(r, push), ...(keep ? { ellipse: r.ellipse } : {}), pin: pushPins(doc, push) }, push };
  }

  /**
   * Curved arrows stuck to atoms that a change moved (or to the structure round them), which now
   * run into the structure, a label or another arrow: each redrawn between the same two things
   * on its clearest way round, unless it was bent by hand or the new way is no clearer.
   */
  private rerouteArrows(before: ReadonlyMap<string, Entity | null>): void {
    const doc = this.doc;
    let moved = false;
    for (const k of before.keys()) if (k[0] === 'a' || k[0] === 'b' || k[0] === 'r') { moved = true; break; }
    if (!moved) return;
    // (no curved arrow stuck to anything: nothing to measure, which on a big drawing takes seconds)
    const pinned = [...doc.arrows.values()].filter((r) => r.pin && !r.bent && !r.equilibrium && !r.elbow && isCurved(r));
    if (!pinned.length) return;
    const m = this.measure();
    const L = doc.style.bondLength;
    const touched = (r: Arrow) => before.has('r' + r.id) || [r.pin?.tail, r.pin?.head].some((p) => p?.ref.some((id) => before.has('a' + id)));
    // (the arrows that changed, found once: not again for each arrow, which made a big drawing's edit slower with every arrow in it;
    // read as they are when asked, since an arrow rerouted earlier in this loop is a new object)
    const changed = [...doc.arrows.keys()].filter((id) => before.has('r' + id));
    const nearChanged = (r: Arrow) => changed.some((id) => { const o = doc.arrows.get(id); return !!o && o.id !== r.id && dist(o.head, r.head) < 1.5 * L; });
    for (const r of pinned) {
      // (only near what changed: an arrow elsewhere stays as it is)
      if (!touched(r) && !nearChanged(r)) continue;
      const now = arrowClash(doc, m, r);
      if (now < 0.3) continue;
      const push = cleanUpArrow(doc, m, r);
      if (!push) continue;
      const next = { ...r, ...this.pushPatch(r, push) };
      if (arrowClash(doc, m, next) > now - 0.2) continue;
      doc.updateArrow(r.id, { ...this.pushPatch(r, push), pin: pushPins(doc, push) });
    }
  }

  /** What redrawing a curved arrow as `push` changes: its ends and bend, keeping a half head's barb outside the curve. */
  private pushPatch(r: Arrow, push: PushArrow): Partial<Arrow> {
    // (an arrow with no width of its own is drawn as wide as the bonds, whatever new arrows get)
    const lw = r.lineWidth ?? this.doc.style.lineWidth;
    const patch: Partial<Arrow> = { tail: push.tail, head: push.head, sweep: push.sweep, bez: push.bez, ellipse: push.ellipse };
    if (headBend(r) !== headBend({ ...r, ...patch })) {
      const swap = (h: Arrow['headStyle']) => (h === 'halfLeft' ? 'halfRight' : h === 'halfRight' ? 'halfLeft' : h);
      patch.headStyle = swap(r.headStyle);
      patch.tailStyle = swap(r.tailStyle);
    }
    // a tight loop's smaller head, or back to the usual one: only a head of either size, never one sized by hand
    const look = this.arrowLook, small = smallHead(lw, look), free = smallHead(lw, {});
    const usual = { headLength: look.headLength ?? lw * 10, headWidth: look.headWidth ?? lw * 2.5 };
    // (or the one arrows have where no size is set: one drawn before the style's head size was set is no head sized by hand)
    const plain = { headLength: lw * 10, headWidth: lw * 2.5 };
    const is = (h: typeof small) => Math.abs((r.headLength ?? usual.headLength) - h.headLength) < 0.01 && Math.abs((r.headWidth ?? usual.headWidth) - h.headWidth) < 0.01;
    if (push.small && (is(usual) || is(plain) || is(free))) Object.assign(patch, small);
    else if (!push.small && (is(small) || is(free))) Object.assign(patch, usual);
    return patch;
  }

  /**
   * Clean Up Arrow: each picked curved arrow redrawn from the lone pair, bond or atom its tail is
   * on to the atom or bond its head points at, on the side and at the curl that keep it clear of
   * the structure. Gives how many arrows changed.
   */
  cleanUpArrows(): number {
    const doc = this.doc;
    const m = this.measure();
    const arrows = [...this.sel.arrows].map((id) => doc.arrows.get(id)).filter((r): r is Arrow => !!r && isCurved(r) && !r.equilibrium && !r.elbow);
    const plans = arrows.map((r) => ({ r, push: cleanUpArrow(doc, m, r, arrowKind(r) === 'mechanism') })).filter((x): x is { r: Arrow; push: PushArrow } => !!x.push);
    const sameBez = (a?: Vec[], b?: Vec[]) => (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((p, i) => dist(p, b![i]) < 1e-4);
    const changed = plans.filter(({ r, push }) => push.pair || dist(r.tail, push.tail) > 0.01 || dist(r.head, push.head) > 0.01 || Math.abs(r.sweep - push.sweep) > 1e-4 || !sameBez(r.bez, push.bez));
    if (!changed.length) return 0;
    doc.edit('Clean Up Arrow', () => {
      for (const { r, push: planned } of changed) {
        // (a lone pair drawn for an arrow before it may be the one this one starts from)
        const push = planned.pair ? cleanUpArrow(doc, m, r, true) ?? planned : planned;
        this.addPairOf(push);
        doc.updateArrow(r.id, { ...this.pushPatch(r, push), pin: pushPins(doc, push), bent: undefined });
      }
      this.chargesByArrows(changed.filter(({ r }) => arrowKind(r) === 'mechanism').map(({ r }) => r.id));
    });
    this.changed();
    return changed.length;
  }

  /**
   * Turn each picked curved arrow into an S (two bends) or back into a single curve, from and to
   * the same places. Gives how many changed.
   */
  setArrowS(s: boolean): number {
    const doc = this.doc;
    const m = this.measure();
    const arrows = [...this.sel.arrows].map((id) => doc.arrows.get(id)).filter((r): r is Arrow => !!r && isCurved(r) && !r.equilibrium && !r.elbow && (s ? !isSBez(r.bez) : !!r.bez?.length && !arrowEllipse(r)));
    if (!arrows.length) return 0;
    doc.edit(s ? 'S-Shaped Arrow' : 'Single-Curve Arrow', () => {
      for (const r of arrows) {
        const from = drawnEnd(doc, m, r, 'tail');
        const to = drawnEnd(doc, m, r, 'head');
        const side = bendSide(r);
        // snapped where it is drawn between things; between free points the same two ends
        const push = !sameEnd(from, to) && (from.kind !== 'point' || to.kind !== 'point') ? pushArrow(doc, m, from, to, { side, s, arcOnly: !s, self: r.id, lineWidth: r.lineWidth ?? doc.style.lineWidth, fishhook: halfHead(r) }) : null;
        const patch: Partial<Arrow> = push
          ? { ...this.pushPatch(r, push), ...(r.pin ? { pin: pushPins(doc, push) } : {}) }
          : s ? { sweep: 0, bez: [{ x: 0.25, y: 0.8 * side }, { x: 0.75, y: -0.8 * side }] } : { bez: undefined, sweep: -side * 120 * DEG };
        if (!push && headBend(r) !== headBend({ ...r, ...patch })) Object.assign(patch, { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) });
        doc.updateArrow(r.id, patch);
      }
    });
    this.changed();
    return arrows.length;
  }

  /** Is this drag a curved arrow drawn freehand: with Ctrl (Cmd on a Mac) held, or with a pen? */
  private freehand(d: Drag): boolean {
    return this.curvedTool() && (d.ctrl || !!d.pen) && !d.alt && (d.path?.length ?? 0) > 2;
  }

  /** A curved arrow drawn freehand: the stroke fitted with as few smooth curves as follow it, its ends stuck to what they start and end on. */
  private finishFreehand(d: Drag, p: Vec): void {
    const t = this.tool;
    if (t.kind !== 'arrow') return;
    const doc = this.doc, m = this.measure();
    const stroke = [...(d.path ?? []), p];
    const fit = fitPath(stroke, this.tol(5));
    // (tidied once more, so a wobble at the start doesn't leave tiny curves)
    const pts = fit.length > 7 ? simplifyPath(fit, this.tol(5)) ?? fit : fit;
    if (pts.length < 4 || dist(pts[0], pts[pts.length - 1]) < this.tol(4)) return;
    const k = halfHead(t.style) ? 1 : 2, fromH = d.fromH, toH = this.hydrogenGhosts(p, false, d), last = pts.length - 1, end: Vec = pts[last];
    doc.edit('Arrow', () => {
      // (from or to a hydrogen offered in gray: drawn first, as with an arrow dragged)
      const h1 = fromH && drawUndrawnH(doc, m, fromH), h2 = toH?.hot ? drawUndrawnH(doc, m, { atom: toH.atom, way: toH.hot }) : null;
      const from: PushEnd = h1 ? { kind: 'bond', id: h1.bond } : startAt(doc, tailEnd(doc, this.pushSpot(pts[0]), pts[0]), k) ?? { kind: 'point', p: pts[0] };
      const to: PushEnd = h2 ? { kind: 'atom', id: h2.h } : endAt(doc, from, headEnd(doc, this.pushSpot(end), end), end) ?? { kind: 'point', p: end };
      // each end moved onto what it is on (its handle going with it), facing the way the stroke left or arrived
      const drawn = handStart(doc, m, from, pts[1], k === 1);
      const t0 = drawn?.tail ?? endPointToward(doc, m, from, pts[1], 'start'), t1 = endPointToward(doc, m, to, pts[last - 1], 'end');
      pts[1] = add(pts[1], sub(t0, pts[0])); pts[0] = t0;
      pts[last - 1] = add(pts[last - 1], sub(t1, pts[last])); pts[last] = t1;
      const tail = pts[0], head = pts[last];
      if (dist(tail, head) < 1e-3) return;
      const a = this.addPushArrow({ tail, head, sweep: 0, bez: bezFrom(tail, head, pts), start: drawn?.start ?? from, end: to, ...(drawn?.pair ? { pair: drawn.pair } : {}) }, t.style);
      if (a.pin) doc.updateArrow(a.id, { bent: true });
      this.selectOnly({ kind: 'arrow', id: a.id });
    });
    this.changed();
  }

  /** Is the tool a curved (mechanism) arrow? */
  private curvedTool(): boolean {
    const t = this.tool;
    return t.kind === 'arrow' && !!t.style.sweep && !t.style.equilibrium;
  }

  /** Start drawing a curved arrow through points: from what is at `p` (a lone pair, atom or bond), or from `p`. */
  private startRoute(p: Vec, free = false, ghost?: PushEnd & { kind: 'atom' }, fromH?: UndrawnH): void {
    const doc = this.doc;
    if ((ghost && !doc.atoms.has(ghost.id)) || (fromH && !doc.atoms.has(fromH.atom))) return;
    // (from a bond to an undrawn hydrogen: shown in gray, and drawn with the arrow once it is ended)
    const on = fromH && this.withHydrogens([fromH]), bond = on?.made[0]?.bond;
    const k = this.tool.kind === 'arrow' && halfHead(this.tool.style) ? 1 : 2;
    const found = ghost ?? (bond !== undefined ? { kind: 'bond' as const, id: bond } : free ? { kind: 'point' as const, p } : startAt(doc, tailEnd(doc, this.pushSpot(p), p), k));
    const here = found ?? { kind: 'point' as const, p };
    this.route = { from: here, at: [here.kind === 'point' ? p : ghost?.way ? symbolAt(doc, this.measure(), ghost.id, ghost.way, PAIR_SIZE) : endCentre(on?.doc ?? doc, here)], dirs: [null], ...(bond !== undefined ? { fromH } : {}) };
    this.onHint('Click each point the arrow passes through, then click the target atom or bond (or double-click or press Enter to end). Drag a point to set the arrow\'s direction there. Backspace removes a point; Esc cancels.');
    if (!found) this.tellNoElectrons(p, p);
    this.requestOverlay();
  }

  /** The arrow being drawn through points, given up where what it starts from is gone (undone, deleted or cut). */
  private liveRoute(): Editor['route'] {
    const from = this.route?.from, fromH = this.route?.fromH, doc = this.doc;
    if (!from || from.kind === 'point') return this.route;
    const there = fromH ? undrawnCount(doc, fromH.atom) > 0 : from.kind === 'gap' ? doc.atoms.has(from.a1) && doc.atoms.has(from.a2)
      : (from.kind === 'atom' ? doc.atoms : from.kind === 'bond' ? doc.bonds : doc.shapes).has(from.id);
    if (!there) { this.route = null; this.onHint(''); return null; }
    // (the drawing has changed since: the bond as the copy made of it now has it)
    if (fromH) {
      const r = this.route!, a = doc.atoms.get(fromH.atom)!, off = (w: Vec) => dot(norm(w), norm(fromH.way));
      // (and a bond drawn since where the hydrogen would go: it goes the nearest free way)
      if (doc.neighbors(a.id).some((n) => off(sub(n, a)) > Math.cos(40 * DEG))) r.fromH = { atom: a.id, way: undrawnWays(doc, this.measure(), a.id).reduce((x, y) => (off(y) > off(x) ? y : x), mul(fromH.way, -1)) };
      const on = this.withHydrogens([r.fromH!]), made = on.made[0];
      if (made) { r.from = { kind: 'bond', id: made.bond }; r.at[0] = endCentre(on.doc, r.from); }
    }
    return this.route;
  }

  /** The drawing the arrow being drawn through points starts in: this one, or a copy with the hydrogen drawn whose bond it starts from. */
  private routeOn(r: NonNullable<Editor['route']>): HydrogenCopy {
    return r.fromH ? this.withHydrogens([r.fromH]) : { doc: this.doc, m: this.measure(), made: [] };
  }

  /** The next point of the arrow being drawn through points, `dir` the way it runs through it. */
  private routePoint(p: Vec, dir: Vec | null): void {
    const r = this.route;
    if (!r) return;
    const last = r.at[r.at.length - 1];
    if (dist(last, p) < this.tol(3)) { if (dir) r.dirs[r.dirs.length - 1] = dir; return; }
    r.at.push(p);
    r.dirs.push(dir);
  }

  /** A click while drawing through points: on an atom, bond or new bond's place it ends there, elsewhere it is the next point. */
  private routeClick(p: Vec, free = false): void {
    const r = this.liveRoute();
    if (!r) return;
    // (its hydrogen, shown in gray, and the gap beside that can be pointed at too)
    const { doc: on, m } = this.routeOn(r), there = r.fromH ? pushEndAt(on, m, p) : null;
    const here = free ? null : endAt(on, r.from, headEnd(on, there && there.kind !== 'point' ? there : this.pushSpot(p), p), p);
    if (here && here.kind !== 'point') { this.finishRoute(here); return; }
    this.routePoint(p, null);
  }

  /**
   * End the arrow being drawn through points: at `to` (what it points at), or at its last point.
   * With only the point it started from, a curved arrow of the usual size goes there instead.
   */
  finishRoute(to?: PushEnd): boolean {
    const r = this.liveRoute();
    if (!r) return false;
    this.route = null;
    this.onHint('');
    const t = this.tool;
    if (t.kind !== 'arrow') return false;
    const doc = this.doc, { doc: on, m, made: shown } = this.routeOn(r);
    // (its hydrogen is drawn first, in the same step, and the arrow starts from the bond made)
    let from = r.from, end: PushEnd | undefined = to;
    const step = (fn: () => void) => doc.edit('Arrow', () => {
      const made = r.fromH && drawUndrawnH(doc, this.measure(), r.fromH);
      if (made) {
        const was = shown[0], real = (id: number) => (id === was?.h ? made.h : id);
        from = { kind: 'bond', id: made.bond };
        if (end?.kind === 'atom') end = { ...end, id: real(end.id) };
        else if (end?.kind === 'gap') end = { ...end, a1: real(end.a1), a2: real(end.a2) };
      }
      fn();
    });
    const at = r.at.slice(), dirs = r.dirs.slice();
    if (to) { at.push(endCentre(on, to)); dirs.push(null); }
    if (at.length < 2) {
      const L = doc.style.bondLength;
      step(() => {
        const m = this.measure(), go = { x: 2 * L, y: 0 }, toward = add(at[0], go);
        // (from an atom or bond, from its electrons, as with more points)
        const drawn = from.kind === 'point' ? null : handStart(doc, m, from, toward, halfHead(t.style));
        const tail = from.kind === 'point' ? at[0] : drawn?.tail ?? endPointToward(doc, m, from, toward, 'start'), head = add(tail, go);
        const made = from.kind === 'point' ? this.addArrow({ x: tail.x, y: tail.y }, head, t.style)
          : this.addPushArrow({ tail, head, sweep: t.style.sweep ?? 0, ...(t.style.s ? { bez: freeS(1) } : {}), start: drawn?.start ?? from, end: { kind: 'point', p: head }, ...(drawn?.pair ? { pair: drawn.pair } : {}) }, t.style);
        this.selectOnly({ kind: 'arrow', id: made.id });
      });
      this.changed();
      return true;
    }
    const last: PushEnd = { kind: 'point', p: at[at.length - 1] };
    // the ends sit just off what they are on, facing the next (or last) point
    const drawn = handStart(on, m, r.from, at[1], halfHead(t.style));
    at[0] = drawn?.tail ?? endPointToward(on, m, r.from, at[1], 'start');
    at[at.length - 1] = endPointToward(on, m, to ?? last, at[at.length - 2], 'end');
    const pts = throughPoints(at, dirs);
    const tail = pts[0], head = pts[pts.length - 1];
    if (dist(tail, head) < 1e-3) return false;
    step(() => {
      const a = this.addPushArrow({ tail, head, sweep: 0, bez: bezFrom(tail, head, pts), start: drawn?.start ?? from, end: end ?? last, ...(drawn?.pair ? { pair: drawn.pair } : {}) }, t.style);
      // drawn by hand: it keeps this way round the structure
      if (a.pin) doc.updateArrow(a.id, { bent: true });
      this.selectOnly({ kind: 'arrow', id: a.id });
    });
    this.changed();
    return true;
  }

  /**
   * A press of the Freeform pen at `p` (`dir` the way it was dragged out): the first point, the
   * next one, or, back on the first point, the end of a closed shape.
   */
  private penPress(p: Vec, dir: Vec | null): void {
    const pen = this.pen;
    if (!pen) {
      this.pen = { at: [p], dirs: [dir] };
      this.onHint('Click each next point (drag out from it to curve through it). Click the first point to close the shape; double-click or press Enter to end it open. Backspace removes the last point; Esc stops.');
      this.requestOverlay();
      return;
    }
    const last = pen.at[pen.at.length - 1];
    if (pen.at.length >= 3 && dist(p, pen.at[0]) < this.tol(5)) {
      if (dir) pen.dirs[0] = dir;
      this.finishPen(true);
      return;
    }
    if (dist(p, last) < this.tol(3)) { if (dir) pen.dirs[pen.dirs.length - 1] = dir; return; }
    pen.at.push(p);
    pen.dirs.push(dir);
  }

  /** End the freeform being drawn: closed back to its first point, or open at its last. Points only clicked make straight sides; any point dragged out makes it smooth. */
  finishPen(closed: boolean): boolean {
    const pen = this.pen;
    if (!pen) return false;
    this.pen = null;
    this.onHint('');
    this.requestOverlay();
    const at = pen.at;
    if (at.length < (closed ? 3 : 2)) return false;
    const smooth = pen.dirs.some((d) => !!d);
    const pts = smooth ? smoothThrough(at, closed, pen.dirs) : straightThrough(at, closed);
    const lw = this.doc.style.lineWidth;
    this.doc.edit('Freeform', () => {
      const s = this.doc.addShape(freeformShape(pts, closed, { lineWidth: lw }));
      this.selectOnly({ kind: 'shape', id: s.id });
    });
    this.changed();
    return true;
  }

  /**
   * Before the drawing is put away (another tab or slide comes to the front, and the editor's
   * drawing is filled with that one's): a freeform being drawn ends where it got to, in this
   * drawing, and a curved arrow half drawn through points, which points at this drawing's atoms, is
   * dropped, as choosing another tool does. A drag or stroke still held ends there too (endPress).
   */
  finishUnfinished(): void {
    this.endPress();
    this.finishPen(false);
    this.dropRoute();
  }

  /** The arrow being drawn through points is given up. */
  private dropRoute(): void {
    const r = this.route;
    if (!r) return;
    this.route = null;
    this.onHint('');
    this.requestOverlay();
  }

  /**
   * Drop a freeform or a curved arrow half drawn through points, with no shape and no step (as
   * Esc does): Undo or Redo is taking the drawing away to another slide, and a step made now
   * would come between it and what Redo can do again. A press still held is forgotten too.
   */
  dropUnfinished(): void {
    this.abandonPress();
    if (!this.pen && !this.route) return;
    this.pen = null;
    this.route = null;
    this.onHint('');
    this.requestOverlay();
  }

  /** Freeform keys: Enter ends it open, Backspace takes back a point, Esc stops without a shape. */
  private penKey(chord: string): boolean {
    const pen = this.pen;
    if (!pen) return false;
    if (chord === 'Escape') { this.pen = null; this.onHint(''); this.requestOverlay(); return true; }
    if (chord === 'Backspace' || chord === 'Delete') {
      pen.at.pop(); pen.dirs.pop();
      if (!pen.at.length) { this.pen = null; this.onHint(''); }
      this.requestOverlay();
      return true;
    }
    if (chord === 'Enter') { this.finishPen(false); return true; }
    return false;
  }

  /** Stop drawing through points without an arrow (Esc), or take back the last point (Backspace). */
  private routeKey(chord: string): boolean {
    const r = this.route;
    if (!r) return false;
    if (chord === 'Escape') { this.dropRoute(); return true; }
    if (chord === 'Backspace' || chord === 'Delete') {
      if (r.at.length > 1) { r.at.pop(); r.dirs.pop(); } else this.dropRoute();
      this.requestOverlay();
      return true;
    }
    if (chord === 'Enter') { this.finishRoute(); return true; }
    return false;
  }

  /** The picked curved arrows that can be edited as paths. */
  private pickedPaths(): Arrow[] {
    return [...this.sel.arrows].map((id) => this.pathArrow(id)).filter((r): r is Arrow => !!r);
  }

  /** Give each picked curved arrow a ready-made shape (S, single curve, U-turn, loop), from and to the same places. Gives how many changed. */
  setArrowShape(shape: ArrowShape): number {
    if (shape === 's' || shape === 'single') return this.setArrowS(shape === 's');
    const arrows = this.pickedPaths().filter((r) => shapeOf(r) !== shape);
    if (!arrows.length) return 0;
    this.doc.edit(shape === 'u' ? 'U-Turn Arrow' : 'Loop Arrow', () => {
      for (const r of arrows) {
        const patch: Partial<Arrow> = { sweep: 0, bez: shapeBez(shape, firstBend(r)) };
        if (headBend(r) !== headBend({ ...r, ...patch })) Object.assign(patch, { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) });
        if (r.pin) patch.bent = true;
        this.doc.updateArrow(r.id, patch);
      }
    });
    this.changed();
    return arrows.length;
  }

  /**
   * Turn each picked curved arrow round: the same line, pointing back the way it came. Gives how many.
   * `auto`: the atom pairs Animate Reaction makes by itself for an arrow's step (needed when `reverseNeedsPairs`).
   */
  reverseArrows(auto?: (arrow: number) => ReadonlyMap<number, number>): number {
    const arrows = this.pickedPaths();
    if (!arrows.length) return 0;
    let lost = 0;
    this.doc.edit('Reverse Arrow', () => {
      for (const r of arrows) {
        const tail = r.head, head = r.tail;
        const pin = r.pin ? { ...(r.pin.head ? { tail: r.pin.head } : {}), ...(r.pin.tail ? { head: r.pin.tail } : {}) } : undefined;
        const patch: Partial<Arrow> = bezPoints(r)
          // (the same curve and ellipse, measured from the other end)
          ? { tail, head, sweep: 0, bez: bezFrom(tail, head, reversePath(bezPoints(r)!)), ellipse: mapCurve(r, (q) => ({ x: 1 - q.x, y: -q.y })).ellipse }
          : { tail, head, sweep: -r.sweep };
        if (pin) patch.pin = pin;
        // the starting materials and products kept with it (chosen by hand, or from a file) change ends too
        if (r.step) patch.step = { ...r.step, reactants: r.step.products, products: r.step.reactants };
        if (r.morph) {
          const back = reverseMorph(this.doc, r.morph, unpairedMoves(r.morph).length ? auto?.(r.id) : undefined);
          patch.morph = back.morph;
          lost += back.lost;
        }
        // the shapes its ends are stuck to change ends with them
        if (r.from || r.to) Object.assign(patch, { from: r.to, to: r.from });
        // (one stuck to atoms keeps the line it was given, as one bent by hand does: rerouting leaves it be)
        if (r.pin) patch.bent = true;
        // a half head keeps its barb on the outside of the (new) last bend
        if (headBend(r) !== headBend({ ...r, ...patch })) Object.assign(patch, { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) });
        this.doc.updateArrow(r.id, patch);
      }
    });
    this.changed();
    if (lost) this.onNotice(`Animate Reaction: ${lost === 1 ? 'a shift or double bond move typed for this step was' : `${lost} shifts or double bond moves typed for the step were`} left out, as the atoms couldn\'t be paired with the other side.`);
    return arrows.length;
  }

  /** Does Reverse Direction need the pairs Animate Reaction makes (a shift or slide was typed for a picked arrow's step with no pairs saved)? */
  get reverseNeedsPairs(): boolean {
    return this.pickedPaths().some((r) => unpairedMoves(r.morph).length > 0);
  }

  /** Smooth every corner of the picked curved arrows (Smooth Path), or redraw them with as few curves as keep their shape (Simplify Path). Gives how many changed. */
  tidyPaths(how: 'smooth' | 'simplify'): number {
    let n = 0;
    const arrows = this.pickedPaths();
    this.doc.edit(how === 'smooth' ? 'Smooth Path' : 'Simplify Path', () => {
      for (const r of arrows) {
        const pts = bezPoints(r);
        if (!pts) continue;
        const next = how === 'smooth' ? smoothPath(pts) : simplifyPath(pts, Math.max(0.5, dist(r.tail, r.head) * 0.02));
        if (!next || next.every((q, i) => pts[i] && dist(q, pts[i]) < 1e-6) && next.length === pts.length) continue;
        this.putPath(r, next);
        n++;
      }
    });
    if (n) this.changed();
    return n;
  }

  /** A curved arrow that can be edited as a path (not an equilibrium pair or an elbow connector). */
  private pathArrow(id: number): Arrow | null {
    const r = this.doc.arrows.get(id);
    return r && isCurved(r) && !r.equilibrium && !r.elbow ? r : null;
  }

  /** Give arrow `id` the path `pts` (its tail and head stay put), keeping a half head on the outside of its last bend. */
  private putPath(r: Arrow, pts: Vec[]): void {
    const patch: Partial<Arrow> = { sweep: 0, bez: bezFrom(r.tail, r.head, pts) };
    if (headBend(r) !== headBend({ ...r, ...patch })) Object.assign(patch, { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) });
    // reshaped by hand, it keeps that shape (Clean Up Arrow lets it find its own way again)
    if (r.pin) patch.bent = true;
    this.doc.updateArrow(r.id, patch);
  }

  /**
   * What of a curved arrow is at `p`: one of its joins, or a place on its line. A single-curve
   * arrow counts as the path it would become.
   */
  pathSpotAt(p: Vec): { id: number; join?: number; t?: number } | null {
    const tol = this.tol(6);
    for (const id of this.sel.arrows) {
      const r = this.pathArrow(id);
      if (!r) continue;
      const bz = bezPoints(r);
      if (bz) { const j = joinIndexes(bz).find((k) => dist(bz[k], p) <= tol); if (j !== undefined) return { id, join: j }; }
      const near = nearestOnPath(pathPoints(r), p);
      if (near.d <= tol * 1.5) return { id, t: near.t };
    }
    return null;
  }

  /** Add a join to curved arrow `id` at `t` along it (its shape stays as it was). False where one cannot go. */
  addBend(id: number, t: number): boolean {
    const r = this.pathArrow(id);
    const pts = r && insertJoin(pathPoints(r), t);
    if (!r || !pts) return false;
    this.doc.edit('Add Bend', () => this.putPath(r, pts));
    // the new join: where the curve that was cut ends
    const n = (pathPoints(r).length - 1) / 3;
    this.activeHandle = { id, which: `b${3 * (Math.min(n - 1, Math.floor(t)) + 1) - 1}` };
    this.changed();
    return true;
  }

  /** Take join `j` (an index into the arrow's path points) out of arrow `id`, the curves either side becoming one. */
  removeBend(id: number, j: number): boolean {
    const r = this.pathArrow(id);
    const bz = r && bezPoints(r);
    const pts = bz && removeJoin(bz, j);
    if (!r || !pts) return false;
    this.doc.edit('Remove Bend', () => this.putPath(r, pts));
    this.activeHandle = null;
    this.changed();
    return true;
  }

  /** Make join `j` of arrow `id` smooth or symmetric. */
  setJoinKind(id: number, j: number, kind: 'smooth' | 'symmetric'): boolean {
    const r = this.pathArrow(id);
    const bz = r && bezPoints(r);
    if (!r || !bz || j % 3 || j <= 0 || j >= bz.length - 1) return false;
    this.doc.edit(kind === 'smooth' ? 'Smooth Join' : 'Symmetric Join', () => this.putPath(r, setJoin(bz, j, kind)));
    this.changed();
    return true;
  }

  /** The join the join commands work on: the one right-clicked, else the one last pressed. */
  pickedJoin(): { id: number; join: number } | null {
    const c = this.contextSpot;
    if (c?.join !== undefined && this.sel.arrows.has(c.id)) return { id: c.id, join: c.join };
    const a = this.activePoint();
    return a && a.i % 3 === 0 ? { id: a.r.id, join: a.i } : null;
  }

  /** Add Bend Here: at the place right-clicked, else half way along the one picked curved arrow. */
  addBendHere(): boolean {
    const c = this.contextSpot;
    if (c?.t !== undefined && this.sel.arrows.has(c.id)) return this.addBend(c.id, c.t);
    const ids = [...this.sel.arrows].filter((id) => this.pathArrow(id));
    if (ids.length !== 1) return false;
    const pts = pathPoints(this.pathArrow(ids[0])!);
    const n = (pts.length - 1) / 3;
    // the middle of the longest curve
    let best = 0, bl = -1;
    for (let k = 0; k < n; k++) { const l = dist(pts[3 * k], pts[3 * k + 3]); if (l > bl) { bl = l; best = k; } }
    return this.addBend(ids[0], best + 0.5);
  }

  /** The active handle's arrow and its index in the path, while that arrow is still selected. */
  private activePoint(): { r: Arrow; pts: Vec[]; i: number } | null {
    const a = this.activeHandle;
    if (!a || !this.sel.arrows.has(a.id) || a.which[0] !== 'b') return null;
    const r = this.pathArrow(a.id);
    const pts = r && bezPoints(r);
    const i = Number(a.which.slice(1)) + 1;
    return r && pts && i > 0 && i < pts.length - 1 ? { r, pts, i } : null;
  }

  /** Bend each picked curved arrow the other way (a mirror image about the line between its ends). */
  flipArrowBend(): number {
    const doc = this.doc;
    const arrows = [...this.sel.arrows].map((id) => doc.arrows.get(id)).filter((r): r is Arrow => !!r && isCurved(r) && !r.elbow);
    if (!arrows.length) return 0;
    // (one stuck to atoms keeps the bend it was given, as one bent by hand does: rerouting leaves it be)
    doc.edit('Flip Arrow Bend', () => { for (const r of arrows) doc.updateArrow(r.id, { ...mirrorBend(r), ...(r.pin ? { bent: true } : {}) }); });
    this.changed();
    return arrows.length;
  }

  /** Free each picked arrow (and lone pair or charge) from the structure it is stuck to. */
  detachSelection(): number {
    const doc = this.doc;
    const arrows = [...this.sel.arrows].filter((id) => doc.arrows.get(id)?.pin);
    const shapes = [...this.sel.shapes].filter((id) => doc.shapes.get(id)?.pin);
    if (!arrows.length && !shapes.length) return 0;
    doc.edit('Detach', () => {
      for (const id of arrows) doc.updateArrow(id, { pin: undefined });
      for (const id of shapes) doc.updateShape(id, { pin: undefined });
    });
    this.changed();
    return arrows.length + shapes.length;
  }

  /** Stick each picked curved arrow's ends to what they sit on, so they follow the structure. */
  attachArrows(): number {
    const doc = this.doc;
    const m = this.measure();
    let n = 0;
    doc.edit('Attach to Structure', () => {
      for (const id of this.sel.arrows) {
        const r = doc.arrows.get(id);
        if (!r || !isCurved(r) || r.elbow) continue;
        const pin = pushPins(doc, { tail: r.tail, head: r.head, start: tailEnd(doc, pushEndAt(doc, m, r.tail, 'tail'), r.tail), end: headEnd(doc, pushEndAt(doc, m, r.head, 'head'), r.head) });
        if (pin) { doc.updateArrow(id, { pin }); n++; }
      }
      for (const id of this.sel.shapes) {
        const sh = doc.shapes.get(id);
        const pin = sh && symbolPin(doc, sh);
        if (pin) { doc.updateShape(id, { pin }); n++; }
      }
    });
    this.changed();
    return n;
  }

  /**
   * Homolysis: two fishhook arrows from the middle of each picked bond, one to each of its atoms
   * (each takes one of the bond's electrons). Gives how many bonds got them.
   */
  addHomolysisArrows(): number {
    const doc = this.doc;
    const m = this.measure();
    const bonds = [...this.sel.bonds].filter((id) => doc.bonds.has(id));
    if (!bonds.length) return 0;
    const made: number[] = [];
    doc.edit('Homolysis Arrows', () => {
      for (const id of bonds) {
        const b = doc.bonds.get(id)!;
        const p1 = doc.atoms.get(b.a1)!, p2 = doc.atoms.get(b.a2)!;
        const u = norm(sub(p2, p1)), mid = mul(add(p1, p2), 0.5);
        // both fishhooks on the open side of the bond (away from the rest of what is drawn), curling out to each atom
        let n = perp(u);
        const others = [...doc.atomsNear(mid, 1.8 * doc.style.bondLength)].filter((a) => a.id !== b.a1 && a.id !== b.a2 && atomDrawn(doc, a.id));
        const pull = others.reduce((t, a) => t + dot(sub(a, mid), n), 0);
        if (others.length ? pull > 0 : n.y > 0) n = mul(n, -1);
        for (const atom of [b.a1, b.a2]) {
          const toward = norm(sub(doc.atoms.get(atom)!, mid));
          const push = pushArrow(doc, m, { kind: 'bond', id }, { kind: 'atom', id: atom }, { side: dot(perp(toward), n) >= 0 ? 1 : -1, fishhook: true, lineWidth: this.arrowWidth() });
          if (push) made.push(this.addPushArrow(push, { sweep: 120 * DEG, headStyle: 'halfLeft' }).id);
        }
      }
    });
    if (made.length) { this.sel = emptySel(); for (const id of made) this.sel.arrows.add(id); }
    this.changed();
    return bonds.length;
  }

  /**
   * The electron-pushing arrows a mechanism command works on: all those of the step (the arrows
   * drawn on structures that arrows join) with a picked arrow or structure in it, else all of
   * them when there is only one step. 'many' when nothing is picked and there are several.
   */
  private mechanismArrows(): Arrow[] | 'many' {
    const doc = this.doc;
    const m = this.measure();
    const all = pushArrowsOf(doc, doc.arrows.keys());
    const on = (r: Arrow) => [arrowEnd(doc, m, r, 'tail'), arrowEnd(doc, m, r, 'head')].flatMap((e) => e.kind === 'atom' ? [e.id] : e.kind === 'gap' ? [e.a1, e.a2] : e.kind === 'bond' ? [doc.bonds.get(e.id)!.a1] : []);
    // the steps: arrows, with the structures they are on, joined where they share one
    const steps: { atoms: Set<number>; arrows: Arrow[] }[] = [];
    for (const r of all) {
      const atoms = new Set<number>();
      for (const id of on(r)) if (!atoms.has(id)) for (const x of doc.fragmentOf(id)) atoms.add(x);
      const hit = atoms.size ? steps.filter((g) => [...atoms].some((id) => g.atoms.has(id))) : [];
      const merged = { atoms: new Set<number>([...atoms, ...hit.flatMap((g) => [...g.atoms])]), arrows: [r, ...hit.flatMap((g) => g.arrows)] };
      for (const g of hit) steps.splice(steps.indexOf(g), 1);
      steps.push(merged);
    }
    const pickedAtoms = [...this.sel.atoms, ...[...this.sel.bonds].map((id) => doc.bonds.get(id)?.a1).filter((x): x is number => x !== undefined)];
    if (this.sel.arrows.size || pickedAtoms.length) {
      const chosen = steps.filter((g) => g.arrows.some((r) => this.sel.arrows.has(r.id)) || pickedAtoms.some((id) => g.atoms.has(id)));
      return chosen.flatMap((g) => g.arrows).sort((a, b) => a.id - b.id);
    }
    return steps.length > 1 ? 'many' : all;
  }

  /**
   * Check Arrows: read the mechanism arrows as electrons moving and say what doesn't make sense
   * (an arrow from an atom with no lone pair, a five-bond carbon, a bond left with one electron).
   * 'many' and 'none' when there is nothing to check.
   */
  checkArrows(): PushIssue[] | 'many' | 'none' {
    const arrows = this.mechanismArrows();
    if (arrows === 'many') return 'many';
    if (!arrows.length) return 'none';
    return this.readArrows(arrows).issues;
  }

  /** The arrows read and checked, with the checks the drawn product adds (labels with too many bonds). */
  private readArrows(arrows: Arrow[]): PushReading {
    const m = this.measure();
    const reading = readPushes(this.doc, m, arrows);
    productDrawing(this.doc, reading);
    return reading;
  }

  /** Select what these problems are about, and bring the first into view. */
  pickIssues(issues: PushIssue[]): void {
    if (!issues.length) return;
    const first = issues[0].atoms[0];
    if (first !== undefined) this.reveal('atom', first);
    this.sel = emptySel();
    for (const i of issues) {
      for (const id of i.arrows) this.sel.arrows.add(id);
      for (const id of i.atoms) this.sel.atoms.add(id);
      for (const id of i.bonds) this.sel.bonds.add(id);
    }
    this.requestOverlay();
    this.onChange();
  }

  /**
   * Draw Next Intermediate: what the mechanism arrows make, drawn after the structures they are
   * on with a reaction arrow between, as one undo step (and selected). Nothing is drawn while
   * the arrows don't make sense: the problems are given back and selected instead.
   */
  drawFromArrows(): { drawn: boolean; issues: PushIssue[] } | 'many' | 'none' {
    const doc = this.doc;
    const m = this.measure();
    const arrows = this.mechanismArrows();
    if (arrows === 'many') return 'many';
    if (!arrows.length) return 'none';
    const reading = readPushes(doc, m, arrows);
    const out = productDrawing(doc, reading);
    const errors = reading.issues.filter((i) => i.level === 'error');
    if (!reading.steps.length && !errors.length) return 'none';
    if (errors.length || !out) { this.pickIssues(errors); return { drawn: false, issues: reading.issues }; }
    // after what the arrows are drawn on (and the arrows), with the reaction centre (the changed
    // atoms of the main structure) on the same level in both, and the reaction arrow there too
    const L = doc.style.bondLength;
    const sp = spacing(L, prefsOf(doc));
    const changed = pushedAtoms(reading);
    const atoms = new Set<number>();
    for (const id of changed) if (!atoms.has(id)) for (const x of doc.fragmentOf(id)) atoms.add(x);
    const from = boxOf(doc, atoms, arrows.map((r) => r.id))!;
    for (const id of repeatBracketsOf(doc)(heldWith(doc, atoms))) { const b = shapeBox(doc.shapes.get(id)!); from.x1 = Math.min(from.x1, b.x1); from.y1 = Math.min(from.y1, b.y1); from.x2 = Math.max(from.x2, b.x2); from.y2 = Math.max(from.y2, b.y2); }
    // (past the end of a label at its right, and clear of one at the product's left: OCOCH₃, HO)
    for (const id of atoms) for (const b of m.atomBoxes(doc.atoms.get(id)!)) from.x2 = Math.max(from.x2, b.x2 - 0.25 * doc.style.bondLength);
    const main = out.fragments().filter((f) => [...f].some((id) => changed.has(id))).sort((p, q) => q.size - p.size)[0] ?? new Set<number>();
    // (the changed atoms that stayed where they were drawn: a structure brought alongside doesn't count)
    const inMain = [...changed].filter((id) => main.has(id));
    const stayed = inMain.filter((id) => dist(out.atoms.get(id)!, doc.atoms.get(id)!) < 1e-6);
    const centre = stayed.length ? stayed : inMain;
    const meanY = (d: Doc) => centre.reduce((t, id) => t + d.atoms.get(id)!.y, 0) / Math.max(1, centre.length);
    const level = centre.length ? meanY(doc) : (from.y1 + from.y2) / 2;
    const pb = { ...(out.bounds() ?? { x1: 0, y1: 0, x2: 0, y2: 0 }) }, mo = this.pageMeasure(out);
    for (const a of out.atoms.values()) for (const b of mo.atomBoxes(a)) { pb.x1 = Math.min(pb.x1, b.x1 + 0.25 * L); pb.x2 = Math.max(pb.x2, b.x2 - 0.25 * L); }
    const dy0 = level - (centre.length ? meanY(out) : (pb.y1 + pb.y2) / 2);
    const len = sp.minArrow;
    // the block (arrow and product) goes there if the space is free, else as near as it can
    // (the block starts where the arrow does, a gap after what it follows)
    const w = len + sp.gap + (pb.x2 - pb.x1);
    const top = Math.min(pb.y1 + dy0, level - L / 2), bottom = Math.max(pb.y2 + dy0, level + L / 2);
    const want = { x: from.x2 + sp.gap + w / 2, y: (top + bottom) / 2 };
    const c = freeSpace(doc, w, bottom - top, want, 0.5 * L);
    // (the free-space grid is coarse: a spot that is free, or free just along the line, stays exactly on the line)
    const snap = (d: number) => (Math.abs(d) < 0.6 * L ? 0 : d);
    const shift = { x: snap(c.x - want.x), y: snap(c.y - want.y) };
    const tail = { x: from.x2 + sp.gap + shift.x, y: level + shift.y }, head = { x: tail.x + len, y: tail.y };
    // the product drawn to the right of the arrow
    const dx = head.x + sp.gap - pb.x1, dy = dy0 + shift.y;
    out.bulk(() => {
      for (const a of [...out.atoms.values()]) out.updateAtom(a.id, { x: a.x + dx, y: a.y + dy });
      for (const s of [...out.shapes.values()]) out.updateShape(s.id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}) });
      out.addArrow({ tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ...newArrowSizes(doc.style) });
    });
    const b = out.bounds()!;
    const sel = insertDrawing(doc, out, { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }, 'Draw Next Intermediate');
    this.selectThese({ ...sel, arrows: new Set() });
    this.changed();
    return { drawn: true, issues: reading.issues };
  }

  /** The box, circle or line a shape tool draws for a drag from a to b (Shift: square or circle). */
  private shapeGeometry(t: Extract<Tool, { kind: 'shape' }>, a: Vec, b: Vec, shift: boolean, alt: boolean): Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> | null {
    if (t.shape.kind === 'line') {
      const e = alt ? b : add(a, fromAngle(snapAngle(angleOf(sub(b, a))), dist(a, b)));
      return dist(a, e) < 2 ? null : { x1: a.x, y1: a.y, x2: e.x, y2: e.y };
    }
    if (t.from === 'center') {
      const r = dist(a, b);
      return r < 1 ? null : { x1: a.x - r, y1: a.y - r, x2: a.x + r, y2: a.y + r };
    }
    let w = b.x - a.x, h = b.y - a.y;
    if (shift) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    if (Math.abs(w) < 2 && Math.abs(h) < 2) return null;
    return { x1: Math.min(a.x, a.x + w), y1: Math.min(a.y, a.y + h), x2: Math.max(a.x, a.x + w), y2: Math.max(a.y, a.y + h) };
  }

  /** Can this symbol be dragged round its atom to aim it (everything but δ+ / δ−, which are text)? */
  private symbolAims(kind: SymbolKind): boolean {
    return kind !== 'DeltaPlus' && kind !== 'DeltaMinus';
  }

  /** How big a symbol is across, for keeping it clear of the label. */
  private symbolSize(kind: SymbolKind): number {
    if (isPairKind(kind)) return PAIR_SIZE;
    if (kind === 'CirclePlus' || kind === 'CircleMinus' || kind === 'Plus' || kind === 'Minus') return 4.5;
    if (kind === 'RadicalCation' || kind === 'RadicalAnion') return 6.5;
    if (kind === 'DeltaPlus' || kind === 'DeltaMinus') return 0.9 * this.doc.style.bondLength;
    if (kind === 'Lobe') return this.lobeLook().size * this.doc.style.bondLength;
    return 1.4;
  }

  /**
   * Which way a symbol dragged round an atom points: toward the pointer, in whole degrees, or in
   * 15° steps with Shift (or, but for a lone pair, Alt), the same steps as turning a structure.
   * Null with the pointer still on the atom.
   */
  private symbolAim(d: Drag, p: Vec): Vec | null {
    const h = d.hit;
    const atom = h?.kind === 'atom' ? this.doc.atoms.get(h.id) : undefined;
    if (!atom || dist(p, atom) < 0.5) return null;
    const ang = angleOf(sub(p, atom));
    return fromAngle(d.shift || (d.alt && !(this.tool.kind === 'symbol' && isPairKind(this.tool.symbol))) ? snapAngle(ang) : Math.round(ang / DEG) * DEG);
  }

  /**
   * Put a lone pair, radical dot, circled charge or δ+ / δ− on the clicked atom, in the most open
   * space round it (or toward `aim`, when it was dragged round the atom), or where the click was.
   * A circled or plain charge sign also gives the atom that charge (shown by the sign instead of in its label).
   */
  private placeSymbol(kind: SymbolKind, h: Hit, p: Vec, aim?: Vec): void {
    const doc = this.doc;
    const atom = h?.kind === 'atom' ? doc.atoms.get(h.id)! : null;
    if (kind === 'Lobe') { this.placeLobe(atom, p, aim); return; }
    const delta = kind === 'DeltaPlus' || kind === 'DeltaMinus';
    const plus = kind === 'CirclePlus' || kind === 'Plus';
    const signed = plus || kind === 'CircleMinus' || kind === 'Minus';
    const size = this.symbolSize(kind);
    let at = p, dir = { x: 0, y: -1 };
    const place = (a: Atom) => {
      if (aim) { dir = symbolDir(doc, this.measure(), a.id, aim); at = symbolAt(doc, this.measure(), a.id, dir, size); }
      else ({ at, dir } = this.openSpot(a, size, signed));
      return at;
    };
    if (atom) place(atom);
    if (atom && isPairKind(kind)) { this.placeLonePair(atom, aim ? dir : undefined, kind); return; }
    doc.edit('Symbol', () => {
      this.sel = emptySel();
      if (delta) {
        const c = doc.addCaption({ x: at.x, y: at.y, runs: [{ text: 'δ' }, { text: kind === 'DeltaPlus' ? '+' : '−', sup: true }], justify: 'left' });
        // centre it on the spot
        const b = this.r.captionBox(c);
        doc.updateCaption(c.id, { x: c.x + at.x - (b.x1 + b.x2) / 2, y: c.y + at.y - (b.y1 + b.y2) / 2 });
        this.sel.captions.add(c.id);
        return;
      }
      // a circled sign on an atom that already has a charge: the charge changes by one and is
      // shown as the + and − keys show it (one circled sign for a charge of one, the sign in the
      // label for more, none for none), so the signs drawn always say the atom's charge
      if (atom && signed && atom.charge) {
        applyCharge(doc, atom.id, atom.charge + (plus ? 1 : -1), true, place);
        // (the sign that shows it now, if any, is the tool's kind, circled or plain, and is selected, as a symbol placed is)
        for (const sg of ownSymbols(doc, doc.atoms.get(atom.id)!, CHARGE_SIGNS)) {
          const positive = sg.symbol === 'CirclePlus' || sg.symbol === 'Plus';
          doc.updateShape(sg.id, { symbol: kind === 'Plus' || kind === 'Minus' ? (positive ? 'Plus' : 'Minus') : positive ? 'CirclePlus' : 'CircleMinus' });
          this.sel.shapes.add(sg.id);
        }
        return;
      }
      // a radical cation or anion on an atom that already has a charge: the atom becomes a radical
      // and its charge changes by one; a charge of one is shown by the •+ or •− (its sign the new
      // charge's) alone, any other by one plain radical dot with the charge in the label
      if (atom && (kind === 'RadicalCation' || kind === 'RadicalAnion') && atom.charge) {
        const charge = atom.charge + (kind === 'RadicalCation' ? 1 : -1);
        applyCharge(doc, atom.id, charge, false, () => at);
        const now = doc.atoms.get(atom.id)!;
        const one = Math.abs(charge) === 1;
        const shown = ownSymbols(doc, now, one ? RADICAL_IONS : ['Electron']);
        // (a •+ or •− shows the radical and the charge: no other sign or dot of the atom's stays)
        if (one) for (const sg of [...ownSymbols(doc, now, CHARGE_SIGNS), ...(shown.length ? [] : ownSymbols(doc, now, ['Electron']))]) doc.removeShape(sg.id);
        const box = one ? { x1: at.x - 1.5, y1: at.y, x2: at.x + 1.5, y2: at.y } : { x1: at.x, y1: at.y, x2: at.x, y2: at.y };
        if (shown.length) for (const sg of shown) this.sel.shapes.add(sg.id);
        else {
          const s = doc.addShape({ kind: 'symbol', symbol: one ? (charge > 0 ? 'RadicalCation' : 'RadicalAnion') : 'Electron', ...box });
          stickSign(doc, s, atom.id);
          this.sel.shapes.add(s.id);
        }
        doc.updateAtom(atom.id, { radical: 'doublet', ...(one ? { hideCharge: true } : {}) });
        return;
      }
      // (round the label as it will be: a charge can add or take away a hydrogen)
      if (atom && signed) {
        doc.updateAtom(atom.id, { charge: atom.charge + (plus ? 1 : -1), hideCharge: true });
        place(doc.atoms.get(atom.id)!);
      }
      let box: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>;
      if (isPairKind(kind)) {
        // the two dots side by side across the direction they point
        const n = perp(dir);
        box = { x1: at.x - n.x * 1.12, y1: at.y - n.y * 1.12, x2: at.x + n.x * 1.12, y2: at.y + n.y * 1.12 };
      } else if (kind === 'Electron') box = { x1: at.x, y1: at.y, x2: at.x, y2: at.y };
      // a radical ion: its dot, then the middle of its sign
      else if (kind === 'RadicalCation' || kind === 'RadicalAnion') box = { x1: at.x - 1.5, y1: at.y, x2: at.x + 1.5, y2: at.y };
      else box = { x1: at.x - size / 2, y1: at.y - size / 2, x2: at.x + size / 2, y2: at.y + size / 2 };
      const sign = doc.addShape({ kind: 'symbol', symbol: kind, ...box });
      this.sel.shapes.add(sign.id);
      // a radical cation or anion: the atom is a radical with that charge, shown by the symbol
      if (atom && (kind === 'RadicalCation' || kind === 'RadicalAnion')) {
        doc.updateAtom(atom.id, { radical: 'doublet', charge: atom.charge + (kind === 'RadicalCation' ? 1 : -1), hideCharge: true });
      }
      // a radical's dot makes the atom a radical (one hydrogen fewer)
      if (atom && kind === 'Electron' && !atom.radical) doc.updateAtom(atom.id, { radical: 'doublet' });
      if (atom && !isPairKind(kind)) stickSign(doc, sign, atom.id);
      // (with its lone pairs or dot drawn, its charge goes by the atom too, not after its hydrogens)
      if (atom && kind === 'Electron') chargesByAtoms(doc, this.measure(), [atom.id]);
    });
    this.changed();
  }

  /**
   * One more lone pair on an atom: pointing `dir`, or in standard orientation, those already there making room. Past the
   * number the atom really has, the atom changes to hold it (makeRoomForPair); where it can't, the pair is drawn all the
   * same and the atom's valence is flagged.
   */
  private placeLonePair(atom: Atom, dir?: Vec, look?: 'LonePair' | 'LonePairBar'): void {
    const doc = this.doc, id = atom.id;
    let over = false;
    doc.edit('Lone Pair', () => {
      const known = !!electronsOf(doc, id, true);
      // (which of its pairs make room, asked before a hydrogen or π bond goes and their places change)
      const loose = loosePairs(doc, this.measure(), id);
      if (known && !pairsMissing(doc, id)) over = !makeRoomForPair(doc, id, (at, to) => this.setCharge(at, to));
      const m = this.measure();
      this.sel = emptySel();
      for (const made of drawPairs(doc, m, id, 1, dir, look, loose)) this.sel.shapes.add(made);
      // (its charge goes by the atom, not after its hydrogens, and clear of its pairs)
      chargesByAtoms(doc, m, [id]);
    });
    if (over) this.onNotice(`${SYMBOLS[atom.z] ?? 'This atom'} now has more lone pairs than it can hold.`);
    this.changed();
  }

  /** An orbital's single lobe for the lobe button, with the phases and length last picked in the Orbital window. */
  private lobeSpec(dir: Vec) {
    const k = this.lobeLook();
    return { kind: 'lobe' as const, look: k.look, ...(k.style ? { style: k.style } : {}), size: k.size * this.doc.style.bondLength, angle: angleOfDir(dir), ...(k.flip ? { flip: true } : {}), ...(k.colours ? { colours: k.colours } : {}) };
  }

  /**
   * Put a single lobe on the clicked atom, its point on the atom, in the most open space round it
   * (or toward `aim`, when dragged round the atom), stuck to the atom; on the paper, pointing up
   * from the click.
   */
  private placeLobe(atom: Atom | null, p: Vec, aim?: Vec): void {
    const doc = this.doc;
    const dir = aim ?? (atom ? openDirection(takenDirections(doc, atom.id)) : { x: 0, y: -1 });
    doc.edit('Orbital Lobe', () => {
      this.sel = emptySel();
      for (const id of putOrbital(doc, this.lobeSpec(dir), atom ? { x: atom.x, y: atom.y } : p, atom?.id)) this.sel.shapes.add(id);
    });
    this.changed();
  }

  /** The atom whose charge sign (beside a carbon, or in a label) is under the pointer, or null. */
  private chargeSignAt(p: Vec): number | null {
    const doc = this.doc;
    const pad = this.tol(2);
    // (not a hidden or locked figure's atom, an energy diagram's or a Newman projection's, which isn't moved: figureHeld)
    const held = figureHeld(doc);
    // (a resized structure's signs sit further out: as far as its largest atoms' would)
    let big = 1;
    for (const a of doc.atoms.values()) if (a.charge && (a.s ?? 1) > big) big = a.s!;
    for (const a of doc.atomsNear(p, doc.style.bondLength * big)) {
      if (this.lockHolds(a.id) || held.locked.atoms.has(a.id)) continue;
      const b = a.charge && Math.abs(a.charge) === 1 && !a.hideCharge && !oleHidden(a) ? this.r.chargeBox(doc, a) : null;
      if (b && p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad) return a.id;
    }
    return null;
  }

  /** The most open place round an atom for a symbol this big, clear of other symbols and short captions near it; a charge's `sign` goes above it, to the right if it can. */
  private openSpot(atom: Atom, size: number, sign = false): { at: Vec; dir: Vec } {
    const doc = this.doc;
    const L = doc.style.bondLength;
    const taken: Vec[] = [];
    for (const s of doc.shapes.values()) if (s.kind === 'symbol') { const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }; if (dist(c, atom) < 0.8 * L) taken.push(c); }
    for (const c of doc.captions.values()) { const b = this.r.captionBox(c); const m = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }; if (dist(m, atom) < 0.8 * L && plainText(c.runs).length <= 3) taken.push(m); }
    return sign ? { at: chargeSpot(doc, this.measure(), atom.id, size, taken), dir: { x: 0, y: -1 } } : symbolSpot(doc, this.measure(), atom.id, taken, size);
  }

  /**
   * Give an atom a charge (the + and − keys), inside an edit. A charge of one is shown in a
   * circle when circled charges are chosen (Edit ▸ Settings) or the atom's charge is already
   * circled; otherwise, and for larger charges, as a plain sign by the atom. `circled` false
   * (the Style panel's Charge box) circles only a charge that is circled already.
   */
  setCharge(id: number, charge: number, circled = this.options.circledCharges): void {
    applyCharge(this.doc, id, charge, circled, (a, size) => this.openSpot(a, size, true).at);
  }

  /**
   * Transition-state brackets: square brackets round the selection with a double dagger (‡) at
   * the upper right (‡ as IUPAC marks transition-state quantities, ΔG‡). False with nothing selected.
   */
  tsBrackets(): boolean {
    const doc = this.doc, m = this.measure();
    const box = selectionBox(doc, withFrameContents(doc, this.sel), m);
    if (!box) return false;
    const L = doc.style.bondLength;
    const r = { x1: box.x1 - L * 0.45, y1: box.y1 - L * 0.3, x2: box.x2 + L * 0.45, y2: box.y2 + L * 0.3 };
    doc.edit('Transition State Brackets', () => this.putBrackets(r, 'square', 'ts', false));
    this.changed();
    return true;
  }

  private addBrackets(r: Rect, bracket: NonNullable<Shape['bracket']>, form?: BracketForm): void {
    this.doc.edit(form === 'ts' ? 'Transition State Brackets' : form ? 'Bracket' : 'Brackets', () => this.putBrackets(r, bracket, form, true));
    this.changed();
  }

  /** Brackets round a box (inside an edit), selected; a transition state's get ‡ at the upper right. */
  private putBrackets(r: Rect, bracket: NonNullable<Shape['bracket']>, form: BracketForm | undefined, fresh: boolean): void {
    const doc = this.doc;
    if (fresh) this.sel = emptySel();
    const halves = bracketHalves(r, bracket, form);
    // (a pair: a click on either half selects both)
    const pair = halves.length === 2 ? newBracketPair(doc) : undefined;
    for (const b of halves) this.sel.shapes.add(doc.addShape(pair !== undefined ? { ...b, bracketPair: pair } : b).id);
    if (form !== 'ts') return;
    const L = doc.style.bondLength;
    const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: '‡' }], justify: 'left' });
    const cb = this.measure().captionBox(c);
    // just past the right bracket, its middle level with the bracket's top
    doc.updateCaption(c.id, { x: r.x2 + 0.15 * L - cb.x1, y: r.y1 - (cb.y2 - cb.y1) / 2 - cb.y1 });
    this.sel.captions.add(c.id);
  }

  /** Box round some atoms and their labels. */
  structureBox(atomIds: Iterable<number>): Rect {
    let r: Rect | null = null;
    for (const id of atomIds) {
      const a = this.doc.atoms.get(id);
      if (!a) continue;
      r = unionRect(r, { x1: a.x, y1: a.y, x2: a.x, y2: a.y });
      for (const b of this.r.atomInfo(this.doc, a).boxes) r = unionRect(r, b);
    }
    return r ?? { x1: 0, y1: 0, x2: 0, y2: 0 };
  }

  /** Select just this one thing. */
  /**
   * A part of an energy diagram picks the whole diagram first, as a group does in PowerPoint;
   * once the diagram is selected, a click picks the part.
   */
  private groupFirst(h: NonNullable<Hit>): NonNullable<Hit> {
    if (h.kind !== 'atom' && h.kind !== 'bond' && h.kind !== 'caption' && h.kind !== 'arrow' && h.kind !== 'shape') return h;
    const g = energyFrameOf(this.doc, h.kind, h.id) ?? plateFrameOf(this.doc, h.kind, h.id) ?? newmanFrameOf(this.doc, h.kind, h.id) ?? torsionFrameOf(this.doc, h.kind, h.id) ?? (h.kind === 'shape' || h.kind === 'arrow' ? diagramFrameOf(this.doc, h.kind, h.id) : null) ?? smartFrameOf(this.doc, h.kind, h.id);
    return g !== null && g !== (h.kind === 'shape' ? h.id : null) && !this.sel.shapes.has(g) ? { kind: 'shape', id: g } : h;
  }

  /** The energy diagram the selection is in (its frame), if any. */
  selectedEnergy(): number | null {
    for (const id of this.sel.shapes) if (this.doc.shapes.get(id)?.energy) return id;
    return this.ownerPicked('energy', ['caption', 'arrow', 'shape', 'atom']);
  }

  /** The Newman projection the selection is in (its frame), if any. */
  selectedNewman(): number | null {
    for (const id of this.sel.shapes) if (this.doc.shapes.get(id)?.newman) return id;
    return this.ownerPicked('newman', ['caption', 'arrow', 'shape']);
  }

  /** A Newman projection drawn on a page of its own, in this drawing's style (the Newman window's preview). */
  newmanPreview(d: NewmanData, eye?: string, rs?: [string | null | undefined, string | null | undefined]): { doc: Doc; box: Rect } {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    let id = 0;
    let box: Rect | null = null;
    tmp.edit('Preview', () => {
      id = putNewman(tmp, this.pageMeasure(tmp), { ...d, link: undefined, mark: undefined }, { x: 0, y: 0 });
      box = shapeBox(tmp.shapes.get(id)!);
      // a sawhorse with the eye that shows which end is looked from (the window's preview)
      const f = tmp.shapes.get(id)!.frame!;
      // (a page of its own has no chemistry engine: the front and back atoms' R/S are handed in)
      if (rs && f.atoms.length > 1) tmp.stereo = { atom: (a) => (a === f.atoms[0] ? rs[0] : a === f.atoms[1] ? rs[1] : null), bond: () => null };
      const back = eye && d.kind === 'sawhorse' && f.atoms.length > 1 ? tmp.atoms.get(f.atoms[1]) : undefined;
      if (back) {
        const mark = drawEyeMark(tmp, { x: 0, y: 0 }, back, eye, d.look.eye ?? 'plain');
        for (const p of [...mark.arrows.flatMap((a) => { const r = tmp.arrows.get(a)!; return [r.tail, r.head]; }), ...mark.shapes.flatMap((s) => { const r = shapeBox(tmp.shapes.get(s)!); return [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }]; })]) {
          box = { x1: Math.min(box!.x1, p.x), y1: Math.min(box!.y1, p.y), x2: Math.max(box!.x2, p.x), y2: Math.max(box!.y2, p.y) };
        }
      }
    });
    return { doc: tmp, box: box! };
  }

  /** Something drawn on a page of its own, with this drawing's style, for a picture beside the drawing; and its box. */
  drawnAside(draw: (page: Doc, m: Measure) => void): { doc: Doc; box: Rect } {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    tmp.edit('Preview', () => draw(tmp, this.pageMeasure(tmp)));
    const m = this.pageMeasure(tmp), box = { ...(tmp.bounds() ?? { x1: 0, y1: 0, x2: 1, y2: 1 }) };
    for (const c of tmp.captions.values()) { const b = m.captionBox(c); box.x1 = Math.min(box.x1, b.x1); box.y1 = Math.min(box.y1, b.y1); box.x2 = Math.max(box.x2, b.x2); box.y2 = Math.max(box.y2, b.y2); }
    return { doc: tmp, box };
  }

  /**
   * Draw a Newman projection beside its structure (or draw projection `id` again where it is),
   * with its viewing mark when `mark` gives a colour (null: none; left out: as it was), and
   * select it. `linked: false` lets go of the structure. `amend`
   * joins the last undo step (a linked projection worked out again after its structure changed).
   */
  putNewmanProjection(d: NewmanData, opts: { id?: number; mark?: string | null; linked?: boolean; amend?: boolean | object; page?: { w: number; h: number }; /** Where its middle goes (clicked with the pointer); left out, beside its structure. */ at?: Vec } = {}): number | null {
    const doc = this.doc, m = this.fullMeasure(), L = doc.style.bondLength;
    const old = opts.id !== undefined ? doc.shapes.get(opts.id) : undefined;
    let frame: number | null = null;
    const run = () => {
      let c = old ? newmanCentre(doc, old) : null;
      if (!c && opts.at) {
        // its middle where the pointer put it (it is drawn round its front atom)
        const b = this.newmanPreview(d).box;
        c = { x: opts.at.x - (b.x1 + b.x2) / 2, y: opts.at.y - (b.y1 + b.y2) / 2 };
      }
      if (!c) {
        // to the right of its structure, level with the bond
        const atoms = d.link ? doc.fragmentOf(d.link.front) : new Set<number>();
        const box = atoms.size ? atomsBox(doc, atoms, m) : null;
        const f = d.link ? doc.atoms.get(d.link.front) : undefined;
        c = box ? { x: box.x2 + 2.6 * L, y: f ? f.y : (box.y1 + box.y2) / 2 } : { x: 0, y: 0 };
      }
      let data: NewmanData = { ...d, mark: old?.newman?.mark ?? d.mark };
      if (opts.mark !== undefined) {
        if (opts.mark && d.link) data.mark = putMark(doc, data, opts.mark);
        else if (data.mark) { for (const x of data.mark.arrows) doc.removeArrow(x); for (const x of data.mark.shapes) doc.removeShape(x); data = { ...data, mark: undefined }; }
      }
      // not linked: it keeps no tie to the structure, and its mark is ordinary lines
      if (opts.linked === false) data = { ...data, link: undefined, mark: undefined };
      frame = putNewman(doc, m, data, c, old?.id);
      if (!old) { this.sel = emptySel(); this.sel.shapes.add(frame); if (!opts.at) this.moveClear(opts.page, undefined, true); }
    };
    const label = old ? 'Edit Newman Projection' : 'Newman Projection';
    // (one worked out again for its structure, `amend`, joins the step that changed it: with that step the
    // last and an edit after it undone, that edit can still be redone, as beside an attached descriptor's
    // new text; not one that changed the projection itself, whose parts are drawn anew here)
    const f = old?.frame, mark = old?.newman?.mark;
    const parts = old ? [`s${old.id}`, ...[...(f?.shapes ?? []), ...(mark?.shapes ?? [])].map((x) => `s${x}`), ...[...(f?.arrows ?? []), ...(mark?.arrows ?? [])].map((x) => `r${x}`), ...(f?.captions ?? []).map((x) => `c${x}`), ...(f?.atoms ?? []).flatMap((x) => [`a${x}`, ...(doc.adj.get(x) ?? []).map((b) => `b${b}`)])] : [];
    const joins = !!old && !!opts.amend && doc.topStep === opts.amend && !doc.redoHolds(parts);
    if (opts.amend) doc.amend(label, run, typeof opts.amend === 'object' ? opts.amend : undefined, joins); else doc.edit(label, run);
    if (frame !== null && !opts.amend) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
    return frame;
  }

  /** The torsional energy chart the selection is in (its frame), if any. */
  selectedTorsion(): number | null {
    for (const id of this.sel.shapes) if (this.doc.shapes.get(id)?.torsion) return id;
    return this.ownerPicked('torsion', ['caption', 'arrow', 'shape']);
  }

  /** A torsional energy chart drawn on a page of its own, in this drawing's style (the Energy Chart tab's preview). */
  torsionPreview(d: TorsionData): { doc: Doc; box: Rect } {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    let id = 0;
    tmp.edit('Preview', () => { id = putTorsion(tmp, this.pageMeasure(tmp), d, { x: 0, y: 0 }); });
    return { doc: tmp, box: shapeBox(tmp.shapes.get(id)!) };
  }

  /**
   * Draw a torsional energy chart below its structure (or chart `id` again where it is), and
   * select it.
   */
  putTorsionChart(d: TorsionData, opts: { id?: number; near?: number; page?: { w: number; h: number }; /** Where its middle goes (clicked with the pointer). */ at?: Vec } = {}): number | null {
    const doc = this.doc, m = this.fullMeasure(), L = doc.style.bondLength;
    const old = opts.id !== undefined ? doc.shapes.get(opts.id) : undefined;
    let frame: number | null = null;
    doc.edit(old ? 'Edit Torsional Energy Chart' : 'Torsional Energy Chart', () => {
      let at: Vec;
      if (old?.frame && old.torsion) {
        // where its plot was: the frame keeps the plot's corner a fixed way from its own
        const was = shapeBox(old);
        const tmp = this.torsionPreview(old.torsion).box;
        at = { x: was.x1 - tmp.x1, y: was.y1 - tmp.y1 };
      } else if (opts.at) {
        const b = this.torsionPreview(d).box;
        at = { x: opts.at.x - (b.x1 + b.x2) / 2, y: opts.at.y - (b.y1 + b.y2) / 2 };
      } else {
        // below its structure, the plot's left edge under the structure's
        const atoms = opts.near !== undefined && doc.atoms.has(opts.near) ? doc.fragmentOf(opts.near) : new Set<number>();
        const box = atoms.size ? atomsBox(doc, atoms, m) : null;
        const prev = this.torsionPreview(d).box;
        at = box ? { x: box.x1 - prev.x1, y: box.y2 + 1.5 * L - prev.y1 } : { x: 0, y: 0 };
      }
      frame = putTorsion(doc, m, d, at, old?.id);
      if (!old) { this.sel = emptySel(); this.sel.shapes.add(frame); if (!opts.at) this.moveClear(opts.page, undefined, true); }
    });
    if (frame !== null) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
    return frame;
  }

  /** Every Newman projection in the drawing drawn again in `look` (Settings ▸ Newman Projections). */
  restyleNewman(look: NewmanData['look']): void {
    const doc = this.doc, m = this.fullMeasure();
    const ids = [...doc.shapes.values()].filter((s) => s.newman).map((s) => s.id);
    if (!ids.length) return;
    doc.edit('Newman Projection Style', () => {
      for (const id of ids) {
        const s = doc.shapes.get(id)!;
        const c = newmanCentre(doc, s);
        if (c) putNewman(doc, m, remarked(doc, { ...s.newman!, look: structuredClone(look) }), c, id);
      }
    });
    this.changed();
  }

  /** One projection drawn again with part of its look changed (the Side Panel's options). */
  relookNewman(id: number, patch: Partial<NewmanData['look']>): void {
    const doc = this.doc, s = doc.shapes.get(id);
    const c = s?.newman ? newmanCentre(doc, s) : null;
    if (!s?.newman || !c) return;
    const d = { ...s.newman, look: { ...structuredClone(s.newman.look), ...patch } };
    doc.edit('Newman Projection Style', () => { putNewman(doc, this.fullMeasure(), remarked(doc, d), c, id); });
    this.changed();
  }

  /** Unlink: the projection stays as drawn and no longer follows its structure (its mark stays as ordinary lines). */
  unlinkNewman(id: number): void {
    const d = this.doc.shapes.get(id)?.newman;
    if (!d?.link) return;
    this.doc.edit('Unlink Newman Projection', () => this.doc.updateShape(id, { newman: { ...d, link: undefined, mark: undefined } }));
    this.changed();
  }

  /** The Smart Scheme the selection is in (its frame), if any. */
  selectedSmart(): number | null {
    for (const id of this.sel.shapes) if (this.doc.shapes.get(id)?.smart) return id;
    // which Smart Scheme each thing is in, worked out once per change of the drawing (as
    // smartFrameOf has it: the first scheme that holds it), not by every scheme for every thing picked
    return this.ownerPicked('smart', ['caption', 'arrow', 'shape', 'atom']);
  }

  /** The first of the figures of one sort (their frames) that a selected thing is in, the selection's `kinds` in turn. */
  private ownerPicked(sort: FigureSort, kinds: readonly ('caption' | 'arrow' | 'shape' | 'atom')[]): number | null {
    const own = this.figureOwners(sort);
    if (own) for (const k of kinds) {
      const m = own[k];
      for (const id of this.sel[`${k}s`]) { const g = m.get(id); if (g !== undefined) return g; }
    }
    return null;
  }

  private readonly ownersCache = new Map<FigureSort, { version: string; doc: Doc; own: FigureOwners | null }>();
  /** Which figure of one sort each thing is in (the first that holds it), kept while the drawing is as it is: every repaint of the selection asks. Null for a drawing with none. */
  private figureOwners(sort: FigureSort): FigureOwners | null {
    const doc = this.doc;
    const kept = this.ownersCache.get(sort);
    if (kept?.doc === doc && kept.version === doc.stamp) return kept.own;
    let own: FigureOwners | null = null;
    const put = (m: Map<number, number>, id: number, frame: number) => { if (!m.has(id)) m.set(id, frame); };
    for (const s of doc.shapes.values()) {
      if (!s[sort]) continue;
      own ??= { caption: new Map(), arrow: new Map(), shape: new Map(), atom: new Map() };
      own.shape.set(s.id, s.id);
      const f = s.frame;
      if (!f) continue;
      for (const id of f.captions) put(own.caption, id, s.id);
      for (const id of f.arrows) put(own.arrow, id, s.id);
      for (const id of f.shapes) put(own.shape, id, s.id);
      for (const a of f.atoms) {
        // (its structure is in one already, with it)
        if (own.atom.has(a)) continue;
        put(own.atom, a, s.id);
        if (doc.atoms.has(a)) for (const x of doc.fragmentOf(a)) put(own.atom, x, s.id);
      }
    }
    this.ownersCache.set(sort, { version: doc.stamp, doc, own });
    return own;
  }

  /** Called each time the overlay is drawn (the Smart Scheme pane keeps beside its scheme). */
  onOverlay: () => void = () => {};

  private smartMarksCache: { key: string; marks: ReturnType<typeof smartMarks> } | null = null;
  private smartMarksOf(id: number): ReturnType<typeof smartMarks> {
    const key = `${id} ${this.doc.stamp}`;
    if (this.smartMarksCache?.key !== key) this.smartMarksCache = { key, marks: smartMarks(this.doc, this.measure(), id) };
    return this.smartMarksCache.marks;
  }

  private smartHoverPt: Vec | null = null;
  private smartNearKey = '';

  /** Update the pointer position (in document coordinates) for hover-gated Smart Scheme + marks. */
  setSmartHover(p: Vec | null, ts?: number): void {
    this.smartHoverPt = p;
    const id = this.drag?.moved ? null : this.selectedSmart();
    const next = id !== null ? this.smartNearMarksKey(id, p) : '';
    if (next !== this.smartNearKey) {
      this.smartNearKey = next;
      this.requestOverlay(ts);
    }
  }

  private smartSpotsActive(id: number): boolean {
    return !this.sel.shapes.has(id) && this.tool.kind === 'select' && !this.drag && this.sel.arrows.size === 0
      && this.partOfOne() === null && !(this.sel.bonds.size > 0 && this.sel.atoms.size === 0);
  }

  private smartNearMarksKey(id: number, p: Vec | null): string {
    if (!p) return '';
    const reach = Math.max(3.2 * this.doc.style.bondLength, 42 / this.r.view.scale);
    if (this.sel.shapes.has(id)) {
      const marks = this.smartMarksOf(id);
      if (!marks) return '';
      const hits: number[] = [];
      marks.adds.forEach((a, i) => { if (dist(a.at, p) <= reach) hits.push(i); });
      return hits.length ? 'a:' + hits.join(',') : '';
    }
    if (!this.smartSpotsActive(id)) return '';
    const hits = this.smartSpots(id).filter((b) => distToSegment(p, b.from, b.at) <= reach).map((b) => b.side);
    return hits.length ? 'b:' + hits.join(',') : '';
  }

  private drawSmartMarks(ctx: CanvasRenderingContext2D, id: number, px: number): void {
    const marks = this.smartMarksOf(id);
    if (!marks) return;
    const wholeSelected = this.sel.shapes.has(id);
    const teal = this.dark ? '#4ea9bc' : (MARKS === BLUE_MARKS ? '#0f7688' : PREVIEW);
    const hot = this.smartHot?.frame === id ? marks.boxes[this.smartHot.slot] : undefined;
    const pt = this.smartHoverPt;
    const reach = Math.max(3.2 * this.doc.style.bondLength, 42 * px);
    const nearAdds = wholeSelected && pt ? marks.adds.filter((a) => dist(a.at, pt) <= reach) : [];
    const nearSpots = !wholeSelected && pt && this.smartSpotsActive(id) ? this.smartSpots(id).filter((b) => distToSegment(pt, b.from, b.at) <= reach) : [];
    if (!wholeSelected && !hot && !nearSpots.length) return;
    ctx.save();
    ctx.strokeStyle = teal;
    ctx.lineWidth = px;
    // whole Smart Scheme selected: one clean Canvas-teal dashed perimeter frame
    const frame = wholeSelected ? this.doc.shapes.get(id) : undefined;
    if (frame) {
      const fx = Math.min(frame.x1, frame.x2), fy = Math.min(frame.y1, frame.y2);
      const fw = Math.abs(frame.x2 - frame.x1), fh = Math.abs(frame.y2 - frame.y1);
      ctx.save();
      ctx.setLineDash([4 * px, 3 * px]);
      ctx.strokeRect(fx, fy, fw, fh);
      ctx.restore();
    }
    // the species whose row the cursor is in: a solid box, lightly filled
    if (hot) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = teal;
      ctx.fillRect(hot.x1, hot.y1, hot.x2 - hot.x1, hot.y2 - hot.y1);
      ctx.restore();
      ctx.lineWidth = 1.5 * px;
      ctx.strokeRect(hot.x1, hot.y1, hot.x2 - hot.x1, hot.y2 - hot.y1);
      ctx.lineWidth = px;
    }
    // subtle numbered pill badges (1..N) only when the whole Smart Scheme frame is selected
    if (wholeSelected) {
      ctx.font = `600 ${8.5 * px}px system-ui, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const pillFill = this.dark ? '#1c3138' : '#e4f3f6';
      marks.boxes.forEach((b, i) => {
        const label = String(i + 1);
        const h = 11 * px, r = h / 2;
        const w = Math.max(13 * px, (label.length * 5.2 + 6) * px);
        const x = b.x1, y = b.y1 - h - px;
        ctx.beginPath();
        ctx.arc(x + r, y + r, r, Math.PI / 2, -Math.PI / 2);
        ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fillStyle = pillFill;
        ctx.fill();
        ctx.lineWidth = 0.85 * px;
        ctx.stroke();
        ctx.fillStyle = teal;
        ctx.fillText(label, x + w / 2, y + h / 2 + 0.4 * px);
      });
      ctx.lineWidth = px;
    }
    const plus = (at: Vec) => {
      const r = 7 * px;
      ctx.fillStyle = this.dark ? '#23262e' : '#ffffff';
      ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(at.x - 3.5 * px, at.y); ctx.lineTo(at.x + 3.5 * px, at.y);
      ctx.moveTo(at.x, at.y - 3.5 * px); ctx.lineTo(at.x, at.y + 3.5 * px);
      ctx.lineWidth = 1.5 * px;
      ctx.stroke();
      ctx.lineWidth = px;
    };
    for (const a of nearAdds) plus(a.at);
    // beside a selected species: where a branch would lead away from it, when hovered nearby
    for (const b of nearSpots) {
      const d = { x: b.at.x - b.from.x, y: b.at.y - b.from.y }, l = Math.hypot(d.x, d.y) || 1;
      const u = { x: d.x / l, y: d.y / l }, end = { x: b.at.x - u.x * 8.5 * px, y: b.at.y - u.y * 8.5 * px };
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([3 * px, 2.5 * px]);
      ctx.beginPath(); ctx.moveTo(b.from.x, b.from.y); ctx.lineTo(end.x, end.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(end.x, end.y); ctx.lineTo(end.x - u.x * 5 * px - u.y * 2.5 * px, end.y - u.y * 5 * px + u.x * 2.5 * px);
      ctx.moveTo(end.x, end.y); ctx.lineTo(end.x - u.x * 5 * px + u.y * 2.5 * px, end.y - u.y * 5 * px - u.x * 2.5 * px);
      ctx.stroke();
      ctx.restore();
      plus(b.at);
    }
    ctx.restore();
  }

  /** Where branches can start beside the species selected in Smart Scheme `id` (none unless one species is selected). */
  private smartSpotsCache: { key: string; spots: ReturnType<typeof branchSpots>; slot: number } | null = null;
  private smartSpots(id: number): ReturnType<typeof branchSpots> {
    const key = `${id} ${this.doc.stamp} ${[...this.sel.captions].join()}|${[...this.sel.atoms].join()}|${[...this.sel.shapes].join()}|${this.sel.arrows.size}`;
    if (this.smartSpotsCache?.key !== key) {
      const slot = this.sel.shapes.has(id) ? undefined : this.smartPicked()?.slot;
      this.smartSpotsCache = { key, slot: slot ?? -1, spots: slot === undefined ? [] : branchSpots(this.doc, this.measure(), id, slot) };
    }
    return this.smartSpotsCache.spots;
  }

  /** A selected Smart Scheme's + button under a point, if any. */
  private smartAddAt(p: Vec): { frame: number; after: number; link?: number; lead?: boolean; side?: 1 | -1 } | null {
    const id = this.selectedSmart();
    if (id === null) return null;
    const wholeSelected = this.sel.shapes.has(id);
    if (!wholeSelected && !this.smartSpotsActive(id)) return null;
    const r = 8 / this.r.view.scale;
    if (!wholeSelected) {
      const spot = this.smartSpots(id).find((b) => dist(b.at, p) <= r);
      return spot ? { frame: id, after: this.smartSpotsCache!.slot, side: spot.side } : null;
    }
    const marks = this.smartMarksOf(id);
    const hit = marks?.adds.find((a) => dist(a.at, p) <= r);
    return hit ? { frame: id, after: hit.after, ...(hit.link !== undefined ? { link: hit.link } : {}), ...(hit.lead ? { lead: true } : {}) } : null;
  }

  /** A Smart Scheme change was held back by Lock Structures (the app says why). */
  onSmartLocked: () => void = () => {};

  /** Does Smart Scheme `id` have a structure in it (what Lock Structures holds)? */
  smartHoldsStructures(id: number | null): boolean {
    return id !== null && smartHoldsStructures(this.doc, this.fullMeasure(), id, this.heldOrAny);
  }

  /** Lock Structures is on and Smart Scheme `id` has a structure: typing in it does not lay it out again. */
  private keepsStructures(id: number): boolean { return this.structuresLocked && this.smartHoldsStructures(id); }

  /** Run a change to a Smart Scheme as one undoable step, keeping the scheme selected. */
  private smartEdit(id: number, label: string, f: (m: Measure) => unknown, typing = false): boolean {
    if (!this.doc.shapes.get(id)?.smart) return false;
    // (Lock Structures leaves every structure as it is: a change that lays out, scales or moves the scheme's own structures waits;
    // typing in a species or its conditions is taken without laying the scheme out again, and a scheme of text alone has no structure to hold)
    if (this.structuresLocked && !typing && this.smartHoldsStructures(id)) { this.onSmartLocked(); return false; }
    let ok = false;
    this.doc.edit(label, () => { ok = !!f(this.fullMeasure()); });
    if (this.doc.shapes.has(id)) this.selectOnly({ kind: 'shape', id });
    this.changed();
    return ok;
  }

  /** Add a species after slot `after` of Smart Scheme `id` (−1: before the first), and start typing it. */
  smartInsert(id: number, after: number, link?: number): boolean {
    let cap: number | null = null;
    const ok = this.smartEdit(id, 'Add Species', (m) => (cap = insertSlot(this.doc, m, id, after, undefined, link)) !== null);
    if (ok && cap !== null) this.onSmartAdded(id, cap);
    return ok;
  }

  /** After a species is added: the pane puts the caret in its row. */
  onSmartAdded: (frame: number, caption: number) => void = () => {};

  smartRemove(id: number, k: number): boolean { return this.smartEdit(id, 'Remove Species', (m) => removeSlot(this.doc, m, id, k)); }
  smartMove(id: number, from: number, to: number): boolean { return this.smartEdit(id, 'Move Species', (m) => moveSlot(this.doc, m, id, from, to)); }
  smartSlotText(id: number, k: number, text: string): boolean { return this.smartEdit(id, 'Type Species', (m) => setSlotText(this.doc, m, id, k, text), true); }
  smartStepText(id: number, k: number, part: StepPart, text: string): boolean { return this.smartEdit(id, 'Type Conditions', (m) => setStepText(this.doc, m, id, k, part, text, this.keepsStructures(id)), true); }
  /** Make species k of Smart Scheme `id` a dashed box to draw or paste its structure in (selected, ready for Ctrl+V). */
  smartToHolder(id: number, k: number): boolean {
    let box: number | null = null;
    const ok = this.smartEdit(id, 'Make Species a Structure', (m) => (box = slotToHolder(this.doc, m, id, k)) !== null);
    if (box !== null) { this.selectOnly({ kind: 'shape', id: box }); this.changed(); }
    return ok;
  }
  /** Select one shape on its own (a Smart Scheme's dashed species box, from the species list). */
  selectShape(id: number): void { if (this.doc.shapes.has(id)) { this.selectOnly({ kind: 'shape', id }); this.changed(); } }
  /** Make what joins or leaves at step k (above or below its arrow) a dashed box to draw or paste a structure in; the box is selected. */
  smartStepToHolder(id: number, k: number, part: 'above' | 'below'): boolean {
    let box: number | null = null;
    const ok = this.smartEdit(id, 'Make Reagent a Structure', (m) => (box = stepToHolder(this.doc, m, id, k, part)) !== null);
    if (box !== null) { this.selectOnly({ kind: 'shape', id: box }); this.changed(); }
    return ok;
  }
  /** Make a step's dashed reagent box text again. */
  smartStepToText(id: number, k: number, part: 'above' | 'below'): boolean { return this.smartEdit(id, 'Make Reagent Text', (m) => stepHolderToText(this.doc, m, id, k, part)); }
  /** Make species k's dashed box a text label again. */
  smartToText(id: number, k: number): boolean { return this.smartEdit(id, 'Make Species Text', (m) => holderToSlotText(this.doc, m, id, k) !== null); }
  /** The dashed species box selected on its own (a paste goes into it), or null. */
  selectedHolder(): number | null {
    const s = this.sel;
    if (s.shapes.size !== 1 || s.atoms.size || s.bonds.size || s.captions.size || s.arrows.size) return null;
    const id = [...s.shapes][0];
    return holderFrameOf(this.doc, id) !== null ? id : null;
  }
  /** Is this dashed species box in a Smart Scheme whose structures Lock Structures holds (filling it lays the scheme out again)? */
  boxHeld(holder: number): boolean {
    const frame = holderFrameOf(this.doc, holder);
    return frame !== null && this.keepsStructures(frame);
  }
  /** Put a drawing in place of a dashed species box: it goes in the middle of the box and becomes that species (`keepGroups`: insertDrawing's). */
  fillSpeciesBox(holder: number, drawing: Doc, keepGroups = false): boolean {
    const sh = this.doc.shapes.get(holder);
    const frame = holderFrameOf(this.doc, holder);
    if (!sh || frame === null) return false;
    if (this.boxHeld(holder)) { this.onSmartLocked(); return false; }
    let ok = false;
    this.doc.edit('Paste into Species', () => {
      const groups = heldGroups(this.doc);
      const sel = insertDrawing(this.doc, drawing, { x: (sh.x1 + sh.x2) / 2, y: (sh.y1 + sh.y2) / 2 }, 'Paste', keepGroups);
      ok = layoutWithGroups(this.doc, [...groups, ...groupsAmong(this.doc, sel)], () => fillHolder(this.doc, this.fullMeasure(), holder, [...sel.atoms], [...sel.captions]));
    });
    if (this.doc.shapes.has(frame)) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
    return ok;
  }
  /** The existing 2-D structure held by species k of Smart Scheme `id` (null when text-only or empty). */
  smartSlotContents(id: number, k: number): Contents | null {
    const read = readSmart(this.doc, this.fullMeasure(), id);
    const sl = read?.slots[k];
    if (!sl) return null;
    const atoms = new Set(sl.items.flatMap((it) => it.atoms));
    if (!atoms.size) return null;
    const bonds = new Set([...this.doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id));
    const captions = new Set([...this.doc.captions.values()].filter((c) => c.attach?.atoms.some((a) => atoms.has(a))).map((c) => c.id));
    return copiedDrawing(this.doc, { atoms, bonds, captions, arrows: new Set(), shapes: new Set(marksOf(this.doc, atoms)) }).contents();
  }
  /** The existing 2-D structure held on step k (above or below) of Smart Scheme `id` (null when text-only or empty). */
  smartStepContents(id: number, k: number, part: 'above' | 'below'): Contents | null {
    const read = readSmart(this.doc, this.fullMeasure(), id);
    const link = read?.links[k];
    if (!link) return null;
    const atoms = new Set(link[part].flatMap((it) => it.atoms));
    if (!atoms.size) return null;
    const bonds = new Set([...this.doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id));
    const captions = new Set([...this.doc.captions.values()].filter((c) => c.attach?.atoms.some((a) => atoms.has(a))).map((c) => c.id));
    return copiedDrawing(this.doc, { atoms, bonds, captions, arrows: new Set(), shapes: new Set(marksOf(this.doc, atoms)) }).contents();
  }
  /** Place a drawn 2-D structure directly into species k of Smart Scheme `id` in one atomic step (no placeholder box left on canvas). */
  smartPutSlotStructure(id: number, k: number, drawing: Doc): boolean {
    if (!drawing.atoms.size) return false;
    return this.smartEdit(id, 'Draw Species Structure', (m) => {
      const read = readSmart(this.doc, m, id);
      const sl = read?.slots[k];
      if (!sl) return false;
      const take = structureRemover(this.doc), groups = heldGroups(this.doc);
      const sel = insertDrawing(this.doc, drawing, { x: (sl.box.x1 + sl.box.x2) / 2, y: (sl.box.y1 + sl.box.y2) / 2 }, 'Draw');
      return layoutWithGroups(this.doc, [...groups, ...groupsAmong(this.doc, sel)], () => setSlotStructure(this.doc, m, id, k, [...sel.atoms], [...sel.captions], take));
    });
  }
  /** Place a drawn 2-D structure directly into step k's reagent slot (above or below) in one atomic step. */
  smartPutStepStructure(id: number, k: number, part: 'above' | 'below', drawing: Doc): boolean {
    if (!drawing.atoms.size) return false;
    return this.smartEdit(id, 'Draw Reagent Structure', (m) => {
      const read = readSmart(this.doc, m, id);
      const l = read?.links[k];
      if (!l) return false;
      const items = l[part];
      const L = this.doc.style.bondLength;
      const at = items.length
        ? {
            x: (Math.min(...items.map((x) => x.box.x1)) + Math.max(...items.map((x) => x.box.x2))) / 2,
            y: (Math.min(...items.map((x) => x.box.y1)) + Math.max(...items.map((x) => x.box.y2))) / 2,
          }
        : {
            x: (l.arrow.tail.x + l.arrow.head.x) / 2,
            y: (l.arrow.tail.y + l.arrow.head.y) / 2 + (part === 'above' ? -L : L),
          };
      const take = structureRemover(this.doc), groups = heldGroups(this.doc);
      const sel = insertDrawing(this.doc, drawing, at, 'Draw');
      return layoutWithGroups(this.doc, [...groups, ...groupsAmong(this.doc, sel)], () => setStepStructure(this.doc, m, id, k, part, [...sel.atoms], [...sel.captions], take));
    });
  }
  smartSlotRuns(id: number, k: number, parts: TextPart[]): boolean { return this.smartEdit(id, 'Type Species', (m) => setSlotRuns(this.doc, m, id, k, parts), true); }
  smartStepRuns(id: number, k: number, part: StepPart, parts: TextPart[]): boolean { return this.smartEdit(id, 'Type Conditions', (m) => setStepRuns(this.doc, m, id, k, part, parts, true, this.keepsStructures(id)), true); }
  /** Lay a Smart Scheme out again, with a new layout or other settings. */
  /** Add a loop of `count` new species to Smart Scheme `id`'s cycle, joined as `join` says. */
  smartAddLoop(id: number, join: LoopJoin, count: number): boolean { return this.smartEdit(id, 'Add Loop', (m) => addLoop(this.doc, m, id, join, count) !== null); }
  /** Take loop `loop` (not the first) out of Smart Scheme `id`'s cycle. */
  smartRemoveLoop(id: number, loop: number): boolean { return this.smartEdit(id, 'Remove Loop', (m) => removeLoop(this.doc, m, id, loop)); }
  /**
   * Add a species off the cycle at species `k`, or a branch off a line (leading away from species
   * `k`, into it, or in equilibrium with it; on `side` of its route when one is given), and start typing it.
   */
  smartAddBranch(id: number, k: number, dir: 'in' | 'out' | 'both', side: 1 | -1 | 0 = 0): boolean {
    let cap: number | null = null;
    const ok = this.smartEdit(id, this.smartIsCycle(id) ? 'Add Off-Cycle Species' : 'Add Branch', (m) => (cap = addBranch(this.doc, m, id, k, dir, undefined, side)) !== null);
    if (ok && cap !== null) this.onSmartAdded(id, cap);
    return ok;
  }
  /** Take branch `run` (not the main route) out of Smart Scheme `id`, with the branches off it. */
  smartRemoveBranch(id: number, run: number): boolean { return this.smartEdit(id, 'Remove Branch', (m) => removeBranch(this.doc, m, id, run)); }
  /** Turn step `k` of Smart Scheme `id` round (a branch that led away leads in, and back). */
  smartReverseStep(id: number, k: number): boolean { return this.smartEdit(id, 'Reverse Step', (m) => reverseStep(this.doc, m, id, k)); }
  smartLoopMiddle(id: number, loop: number, parts: TextPart[]): boolean { return this.smartEdit(id, 'Type Loop Middle', (m) => setLoopMiddle(this.doc, m, id, loop, parts, this.keepsStructures(id)), true); }
  /** The species whose row the caret is in, in the species list: marked on the page. */
  private smartHot: { frame: number; slot: number } | null = null;
  smartHotRow(id: number, slot: number | null): void {
    const next = slot === null ? null : { frame: id, slot };
    if (next?.frame === this.smartHot?.frame && next?.slot === this.smartHot?.slot) return;
    this.smartHot = next;
    this.requestOverlay();
  }
  /** The species or step of the selected Smart Scheme that is picked on the page (where Add Loop and Add Off-Cycle Species start). */
  smartPicked(): { slot?: number; step?: number } | undefined { return this.smartPartOf(this.sel); }
  /** The species or step of the selected Smart Scheme under the pointer. */
  smartPartAt(e: MouseEvent): { slot?: number; step?: number } | undefined {
    const h = this.hitTest(this.docPoint(e));
    if (!h) return undefined;
    const at = emptySel();
    if (h.kind === 'bond') { const b = this.doc.bonds.get(h.id); if (b) at.atoms.add(b.a1); }
    else if (h.kind === 'atom') at.atoms.add(h.id);
    else if (h.kind === 'caption') at.captions.add(h.id);
    else if (h.kind === 'arrow') at.arrows.add(h.id);
    else if (h.kind === 'shape') at.shapes.add(h.id);
    return this.smartPartOf(at);
  }
  private smartPartOf(sel: Selection): { slot?: number; step?: number } | undefined {
    const id = this.selectedSmart();
    const read = id === null ? null : readSmart(this.doc, this.fullMeasure(), id);
    if (!read) return undefined;
    const has = (it: { caption?: number; shape?: number; atoms: number[] }) => (it.caption !== undefined && sel.captions.has(it.caption)) || (it.shape !== undefined && sel.shapes.has(it.shape)) || it.atoms.some((a) => sel.atoms.has(a));
    const slot = read.slots.findIndex((sl) => sl.items.some(has));
    if (slot >= 0) return { slot };
    const step = read.links.findIndex((l) => sel.arrows.has(l.arrow.id) || [...l.inside, ...l.above, ...l.below].some(has));
    return step >= 0 ? { step } : undefined;
  }
  /** Whether an atom, bond or arrow inside a Smart Scheme is selected without the whole scheme frame. */
  smartSubSelected(): boolean {
    const id = this.selectedSmart();
    return id !== null && !this.sel.shapes.has(id) && (this.sel.atoms.size > 0 || this.sel.bonds.size > 0 || this.sel.arrows.size > 0);
  }
  /** Whether Smart Scheme `id` is laid out round a cycle (of one loop or several). */
  smartIsCycle(id: number): boolean {
    const d = this.doc.shapes.get(id)?.smart;
    if (!d) return false;
    const read = readSmart(this.doc, this.fullMeasure(), id);
    return smartLayoutOf(d, read) === 'cycle' && !smartIsFree(d, read);
  }
  /** The layouts Smart Scheme `id` can take (the one it has marked; laid out by hand, that comes first), for the Side Panel. */
  smartLayouts(id: number): { id: string; name: string; on: boolean }[] {
    const d = this.doc.shapes.get(id)?.smart, read = d ? readSmart(this.doc, this.fullMeasure(), id) : null;
    if (!d || !read) return [];
    const now = smartIsFree(d, read) ? null : smartLayoutOf(d, read);
    return [...(now === null ? [{ id: '', name: 'As laid out by hand', on: true }] : []), ...SMART_LAYOUTS.filter((l) => layoutFits(l.id, read)).map((l) => ({ id: l.id, name: l.name, on: l.id === now }))];
  }
  /** Whether Smart Scheme `id` takes branches: one in a line, down the page or as a tree (not a cycle, not one laid out by hand). */
  smartTakesBranch(id: number): boolean {
    const d = this.doc.shapes.get(id)?.smart;
    if (!d) return false;
    const read = readSmart(this.doc, this.fullMeasure(), id);
    return !!read && !smartIsFree(d, read) && !read.net && !read.closed && (!!read.tree || !!read.chain);
  }
  smartStepNames(id: number, how: 'short' | 'full'): boolean { return this.smartEdit(id, 'Step Names', (m) => setStepNames(this.doc, m, id, how)); }
  smartStepReagentArrows(id: number, stepIdx: number, on: boolean): boolean { return this.smartEdit(id, 'Reagent Arrows', (m) => setStepReagentArrows(this.doc, m, id, stepIdx, on)); }
  smartResize(id: number, wPt: number, hPt: number): boolean { return this.smartEdit(id, 'Resize Smart Scheme', (m) => resizeSmart(this.doc, m, id, wPt, hPt)); }
  /** Clean Up Cycle: the selected (or given) Smart Scheme's cycle onto one ellipse that fits it, its arrows along the ellipse. */
  smartCleanUpCycle(id = this.selectedSmart()): boolean { return id !== null && this.smartEdit(id, 'Clean Up Cycle', (m) => cleanUpCycle(this.doc, m, id)); }
  smartFormat(id: number, fmt: SmartFormat | undefined): boolean { return this.smartEdit(id, 'Format Smart Scheme', (m) => formatSmart(this.doc, m, id, fmt)); }
  // (these three lay the scheme out again, so its structures move: none moves through Lock Structures)
  smartArrange(id: number, patch?: Partial<SmartData>): boolean { return this.smartEdit(id, 'Arrange Smart Scheme', (m) => arrangeSmart(this.doc, m, id, patch)); }

  /** Chemistry ▸ Scheme ▸ Convert to Smart Scheme: the selected scheme becomes one object. */
  convertToSmart(): boolean {
    if (this.selectedSmart() !== null) return false;
    const sel = withFrameContents(this.doc, this.sel);
    let id: number | null = null;
    this.doc.edit('Convert to Smart Scheme', () => { id = makeSmart(this.doc, this.fullMeasure(), sel); });
    if (id === null) return false;
    this.selectOnly({ kind: 'shape', id });
    this.changed();
    return true;
  }

  /**
   * The Smart Scheme gallery's Line, Rows, Snake and Down: the selected structures joined by arrows
   * in reading order, or (with none selected) species to type over, as a Smart Scheme in that
   * layout. It is selected.
   */
  insertSmartScheme(at: Vec, page?: { w: number; h: number }, layout: Exclude<SmartData['layout'], 'cycle'> = 'line'): boolean {
    const doc = this.doc, m = this.fullMeasure();
    const picked = this.selectedStructures();
    let id: number | null = null, firstCap: number | null = null;
    doc.edit('Smart Scheme', () => {
      let sel = withFrameContents(doc, this.sel);
      if (picked.length < 2) {
        const L = doc.style.bondLength;
        // (four in rows of two, so rows and snake show what they do; a tree: one species leading to three)
        const wraps = layout === 'rows' || layout === 'snake', fan = layout === 'tree';
        const names = fan ? ['Starting material', 'Product 1', 'Product 2', 'Product 3'] : wraps ? ['Starting material', 'Intermediate 1', 'Intermediate 2', 'Product'] : ['Starting material', 'Intermediate', 'Product'];
        const spot = (i: number) => (fan ? { x: at.x + (i ? 4.5 : -4.5) * L, y: at.y + (i === 2 ? 3 : i === 3 ? -3 : 0) * L } : { x: at.x + (i - 1) * 9 * L, y: at.y });
        const caps = names.map((t, i) => doc.addCaption({ ...spot(i), runs: [{ text: t }], justify: 'center' }));
        firstCap = caps[0].id;
        sel = emptySel();
        for (const c of caps) sel.captions.add(c.id);
        for (let i = 0; i + 1 < caps.length; i++) {
          const a = fan ? 0 : i, p = spot(a), q = spot(i + 1);
          const r = doc.addArrow({
            headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ...newArrowSizes(doc.style),
            tail: { x: p.x + 3.5 * L, y: p.y - 0.3 * L }, head: { x: q.x - 3.5 * L, y: q.y - 0.3 * L },
            step: { reactants: ['c' + caps[a].id], products: ['c' + caps[i + 1].id], above: [], below: [], manual: true },
          });
          sel.arrows.add(r.id);
        }
      }
      const data: Partial<SmartData> = { layout, ...(picked.length < 2 && (layout === 'rows' || layout === 'snake') ? { perRow: 2 } : {}) };
      id = makeSmart(doc, m, sel, data);
      // (a tree of the structures picked: the first leads to each of the others)
      if (id !== null && layout === 'tree' && picked.length >= 2) fanSteps(doc, m, id);
      if (id !== null) arrangeSmart(doc, m, id, data);
      if (id !== null && picked.length < 2) { this.sel = emptySel(); this.sel.shapes.add(id); this.moveClear(page, undefined, true); }
    });
    if (id === null) return false;
    this.selectOnly({ kind: 'shape', id });
    this.changed();
    // a blank scheme: the caret goes straight into its first species' row, to type over it
    if (firstCap !== null) this.onSmartAdded(id, firstCap);
    return true;
  }

  /** Ungroup a Smart Scheme: back to ordinary structures, text and arrows (selected). */
  ungroupSmart(frame?: number): boolean {
    const id = frame ?? this.selectedSmart();
    if (id === null) return false;
    let members: Selection | null = null;
    this.doc.edit('Ungroup Smart Scheme', () => { members = ungroupSmart(this.doc, id); });
    if (!members) return false;
    this.sel = members;
    this.changed();
    return true;
  }

  /** The TLC plate or gel the selection is in (its frame), if any. */
  selectedPlate(): number | null {
    for (const id of this.sel.shapes) if (this.doc.shapes.get(id)?.plate) return id;
    return this.ownerPicked('plate', ['caption', 'arrow', 'shape', 'atom']);
  }

  /** A TLC plate or gel drawn on a page of its own, in this drawing's style (the window's preview). */
  platePreview(d: PlateData): { doc: Doc; box: Rect } {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    let id = 0;
    tmp.edit('Preview', () => { id = putPlate(tmp, this.pageMeasure(tmp), d, { x: 0, y: 0 }); });
    return { doc: tmp, box: shapeBox(tmp.shapes.get(id)!) };
  }

  /** An MO diagram drawn aside at width w: how much room its molecule's column leaves beside the atoms' levels (Fit Width). */
  moRoom(d: PlateData, w: number): number | undefined {
    if (!d.mo) return undefined;
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    let room: number | undefined;
    tmp.edit('Fit', () => { room = drawMo(tmp, this.pageMeasure(tmp), d.mo!, { x: 0, y: 0 }, w, d.h).room; });
    return room;
  }

  /** The level of a selected MO diagram last pressed, dragged or right-clicked: the Side Panel shows its settings. */
  moActive: { frame: number; level: number } | null = null;
  /** Where on a selected MO diagram the right-click menu was opened: the level there (or none), and the column and energy for a level added there. */
  contextMo: { frame: number; level: number | null; column: MoColumn; e: number } | null = null;
  /** A name or title of an MO diagram pressed twice: type it over in place (`caption` is the one drawn there). */
  onMoText: (frame: number, role: { level: number } | { title: number }, caption: number | null) => void = () => {};

  /** A selected MO diagram's frame, spec and where it is drawn. */
  private moFrames(): { id: number; d: PlateData; mo: MoSpec; at: Vec }[] {
    const L = this.doc.style.bondLength, out: { id: number; d: PlateData; mo: MoSpec; at: Vec }[] = [];
    for (const id of this.sel.shapes) {
      const s = this.doc.shapes.get(id);
      if (s?.plate?.kind === 'mo' && s.plate.mo) out.push({ id, d: s.plate, mo: s.plate.mo, at: plateFromBox(shapeBox(s), s.plate, L).at });
    }
    return out;
  }

  /** The level of a selected MO diagram under `p` (the diagram is selected first, like any object; then its levels take presses). */
  private moLevelUnder(p: Vec): Drag['spot'] | null {
    if (this.tool.kind !== 'select') return null;
    for (const f of this.moFrames()) {
      const i = moLevelAt(f.mo, f.at, f.d.w, f.d.h, this.doc.style.bondLength, p);
      if (i !== null) return { frame: f.id, lane: -1, index: i, at: f.at, mo: i };
    }
    return null;
  }

  /** The level of a selected Energy Diagram under `p`: once selected, its bars/peaks drag vertically on the page. */
  private energyLevelUnder(p: Vec): Drag['spot'] | null {
    if (this.tool.kind !== 'select') return null;
    const L = this.doc.style.bondLength;
    for (const id of this.sel.shapes) {
      const s = this.doc.shapes.get(id);
      if (!s?.energy || !s.frame) continue;
      const pl = plotFromBox(shapeBox(s), s.energy, L);
      const dPlot: EnergyData = { ...s.energy, w: pl.w, h: pl.h };
      const hit = energyLevelAt(dPlot, pl.at, L, p);
      if (!hit) continue;
      const geom = energyPlotGeometry(dPlot, pl.at, L);
      return { frame: id, lane: hit.path, index: hit.col, at: pl.at, energy: { path: hit.path, col: hit.col, label: hit.label, gAtY: geom.gAtY } };
    }
    return null;
  }

  /** A selected Energy Diagram's Max ΔG‡ or Overall ΔG double-arrow under `p`: drags horizontally along X. */
  private energySpanUnder(p: Vec): Drag['spot'] | null {
    if (this.tool.kind !== 'select') return null;
    const L = this.doc.style.bondLength;
    for (const id of this.sel.shapes) {
      const s = this.doc.shapes.get(id);
      if (!s?.energy || !s.frame) continue;
      const pl = plotFromBox(shapeBox(s), s.energy, L);
      const dPlot: EnergyData = { ...s.energy, w: pl.w, h: pl.h };
      const kind = energySpanAt(dPlot, pl.at, L, p);
      if (kind) return { frame: id, lane: 0, index: 0, at: pl.at, energySpan: { kind } };
    }
    return null;
  }

  /** A selected Energy Diagram's dashed + circle helper under `p`: clicking inserts a new species. */
  private energyGapAt(p: Vec): { frame: number; path: number; afterCol: number } | null {
    if (this.tool.kind !== 'select') return null;
    const L = this.doc.style.bondLength;
    const hitR = Math.max(0.55 * L, 10 / this.r.view.scale);
    for (const id of this.sel.shapes) {
      const s = this.doc.shapes.get(id);
      if (!s?.energy || !s.frame) continue;
      const pl = plotFromBox(shapeBox(s), s.energy, L);
      const geom = energyPlotGeometry({ ...s.energy, w: pl.w, h: pl.h }, pl.at, L);
      const hit = geom.gaps.find((g) => g.path === 0 && dist({ x: g.x, y: g.y }, p) <= hitR);
      if (hit) return { frame: id, path: hit.path, afterCol: hit.afterCol };
    }
    return null;
  }

  /** Insert a new species into Energy Diagram `frame` after column `afterCol`, in one undoable edit. */
  private energyInsertAt(frame: number, path: number, afterCol: number): void {
    const s = this.doc.shapes.get(frame);
    if (!s?.energy || !s.frame) return;
    const pl = plotFromBox(shapeBox(s), s.energy, this.doc.style.bondLength);
    const next = insertEnergySpeciesAt({ ...s.energy, w: pl.w, h: pl.h }, path, afterCol);
    this.doc.edit('Add Species', () => { putEnergy(this.doc, this.fullMeasure(), next, pl.at, frame); });
    this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
  }

  /** Selected Energy Diagram overlay: dashed + circles to add states, and hover highlights on draggable bars/spans. */
  private drawEnergyMarks(ctx: CanvasRenderingContext2D, id: number, px: number): void {
    const s = this.doc.shapes.get(id);
    if (!s?.energy || !s.frame || !this.sel.shapes.has(id)) return;
    const L = this.doc.style.bondLength;
    const pl = plotFromBox(shapeBox(s), s.energy, L);
    const dPlot: EnergyData = { ...s.energy, w: pl.w, h: pl.h };
    const geom = energyPlotGeometry(dPlot, pl.at, L);
    const teal = this.dark ? '#4ea9bc' : (MARKS === BLUE_MARKS ? '#0f7688' : PREVIEW);
    const pt = this.pointerInside ? this.pointer : null;
    const r = 7.5 * px;
    const hitR = Math.max(0.55 * L, 10 * px);

    ctx.save();
    // Hover highlight on draggable energy bars so users see they can drag vertically
    const hotLevel = pt && this.tool.kind === 'select' ? energyLevelAt(dPlot, pl.at, L, pt) : null;
    if (hotLevel) {
      const hw = geom.bar / 2 + 6 * px;
      const hh = 7.5 * px;
      const rx = Math.min(hh, 6 * px);
      const x1 = hotLevel.x - hw, y1 = hotLevel.y - hh, w = hw * 2, h = hh * 2;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x1, y1, w, h, rx);
      ctx.fillStyle = teal;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = teal;
      ctx.lineWidth = 1.4 * px;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hotLevel.x, hotLevel.y, 3.2 * px, 0, Math.PI * 2);
      ctx.fillStyle = teal;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1 * px;
      ctx.stroke();
      ctx.restore();
    }

    // Hover highlight on draggable Max ΔG‡ or Overall ΔG span arrows
    const hotSpanKind = !hotLevel && pt && this.tool.kind === 'select' ? energySpanAt(dPlot, pl.at, L, pt) : null;
    if (hotSpanKind) {
      const sp = geom.spans.find((x) => x.kind === hotSpanKind);
      if (sp) {
        const yMin = Math.min(sp.y1, sp.y2) - 4 * px, yMax = Math.max(sp.y1, sp.y2) + 4 * px;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(sp.x - 6 * px, yMin, 12 * px, Math.max(12 * px, yMax - yMin), 6 * px);
        ctx.fillStyle = teal;
        ctx.globalAlpha = 0.14;
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = teal;
        ctx.lineWidth = 1.3 * px;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Dashed circle + helpers (between states and at right end) when selected
    for (const g of geom.gaps) {
      if (g.path !== 0) continue;
      const hovered = !!pt && dist({ x: g.x, y: g.y }, pt) <= hitR;
      ctx.save();
      ctx.beginPath();
      ctx.arc(g.x, g.y, r, 0, Math.PI * 2);
      ctx.fillStyle = hovered ? (this.dark ? '#1c3138' : '#e4f3f6') : (this.dark ? '#1e242b' : '#ffffff');
      ctx.globalAlpha = hovered ? 1 : 0.88;
      ctx.fill();
      ctx.strokeStyle = hovered ? teal : (this.dark ? '#8ca0b0' : '#64748b');
      ctx.lineWidth = (hovered ? 1.4 : 1.1) * px;
      if (!hovered) ctx.setLineDash([2.5 * px, 2 * px]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = teal;
      ctx.lineWidth = 1.35 * px;
      const a = 3.2 * px;
      ctx.beginPath();
      ctx.moveTo(g.x - a, g.y); ctx.lineTo(g.x + a, g.y);
      ctx.moveTo(g.x, g.y - a); ctx.lineTo(g.x, g.y + a);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** The level whose name (a caption of an MO diagram) was hit. */
  private moLevelOfName(h: Hit): { frame: number; level: number } | null {
    if (!h || h.kind !== 'caption') return null;
    const frame = plateFrameOf(this.doc, 'caption', h.id), f = frame !== null ? this.doc.shapes.get(frame) : undefined;
    if (frame === null || !f?.plate?.mo || !f.frame) return null;
    const role = moCaptionRoles(f.plate.mo)[f.frame.captions.indexOf(h.id)];
    return role && 'level' in role ? { frame, level: role.level } : null;
  }

  /** Where `p` is on a selected MO diagram (inside its box), for the right-click menu. */
  private moPlaceAt(p: Vec): Editor['contextMo'] {
    for (const f of this.moFrames()) {
      if (p.x < f.at.x || p.x > f.at.x + f.d.w || p.y < f.at.y - 0.5 * this.doc.style.bondLength || p.y > f.at.y + f.d.h + 0.5 * this.doc.style.bondLength) continue;
      const L = this.doc.style.bondLength;
      return { frame: f.id, level: moLevelAt(f.mo, f.at, f.d.w, f.d.h, L, p), column: moColumnAt(f.mo, f.at, f.d.w, L, p), e: moEnergyAt(f.at, f.d.h, p.y) };
    }
    return null;
  }

  /** Where a level's name or a column's title of MO diagram `frame` is in the window (where the level's name would go, when it has none yet). */
  moTextRect(frame: number, role: { level: number } | { title: number }): { left: number; top: number; width: number; height: number } | null {
    const s = this.doc.shapes.get(frame), mo = s?.plate?.mo;
    if (!s?.plate || !mo || !s.frame) return null;
    const L = this.doc.style.bondLength, at = plateFromBox(shapeBox(s), s.plate, L).at;
    const i = moCaptionRoles(mo).findIndex((r) => ('level' in role ? 'level' in r && r.level === role.level : 'title' in r && r.title === role.title));
    const c = i >= 0 ? this.doc.captions.get(s.frame.captions[i]) : undefined;
    let b: Rect;
    if (c) b = this.r.captionBox(c);
    else if ('level' in role) {
      const l = mo.levels[role.level];
      if (!l) return null;
      const [x0, x1] = moColumns(mo, at, s.plate.w, L).span(l), y = moY(mo, at, s.plate.h)(l.e);
      b = l.column === 'left' ? { x1: x0 - 2.5 * L, y1: y - 0.5 * L, x2: x0 - 0.25 * L, y2: y + 0.5 * L } : { x1: x1 + 0.25 * L, y1: y - 0.5 * L, x2: x1 + 2.5 * L, y2: y + 0.5 * L };
    } else {
      const x = moColumns(mo, at, s.plate.w, L).colX[(['left', 'middle', 'right'] as const)[role.title]];
      b = { x1: x - L, y1: at.y + s.plate.h + 1.2 * L, x2: x + L, y2: at.y + s.plate.h + 2.2 * L };
    }
    const p = this.clientPoint({ x: b.x1, y: b.y1 }), q = this.clientPoint({ x: b.x2, y: b.y2 });
    return { left: p.x, top: p.y, width: q.x - p.x, height: q.y - p.y };
  }

  /** Draw MO diagram `frame` again with its levels and settings changed, as one step to undo. */
  setMo(frame: number, mo: MoSpec, what: string): void {
    const s = this.doc.shapes.get(frame);
    if (!s?.plate || s.plate.kind !== 'mo') return;
    const d = s.plate, at = plateFromBox(shapeBox(s), d, this.doc.style.bondLength).at;
    this.doc.edit(what, () => { putPlate(this.doc, this.fullMeasure(), { ...d, mo }, at, frame); });
    if (this.moActive?.frame === frame && !mo.levels[this.moActive.level]) this.moActive = null;
    this.changed();
  }

  /** A press on a level: one more electron, none again once it is full. An atom's own electrons stay as its ground state has them. */
  private clickMoLevel(frame: number, level: number): void {
    const mo = this.doc.shapes.get(frame)?.plate?.mo, l = mo?.levels[level];
    if (!mo || !l) return;
    if (!electronsFree(l)) { this.onNotice(mo.dsplit ? 'The free ion\'s electrons follow d Electrons in the Side Panel.' : mo.molecule ? 'These electrons are set by the molecule. Choose Custom for Molecule in the Side Panel to change them.' : 'An atom\'s electrons are set by the atom. Choose Custom for this side in the Side Panel to change them.'); this.changed(); return; }
    const next = withLevel(mo, level, { electrons: nextElectrons(l) });
    // (a d-orbital splitting diagram's d Electrons and free ion follow what is drawn in the split levels, in the same step)
    this.setMo(frame, mo.dsplit && l.column === 'middle' ? followDrawn(next) : next, l.electrons >= 2 * hund(l.n, 0).length ? 'Remove Electrons' : 'Add Electron');
  }

  /** Right-click ▸ Add Level: an empty level in the column and at the height the menu was opened. */
  addMoLevel(): boolean {
    const c = this.contextMo, mo = c && this.doc.shapes.get(c.frame)?.plate?.mo;
    if (!c || !mo) return false;
    const spec = toRelative(mo);
    this.moActive = { frame: c.frame, level: spec.levels.length };
    this.setMo(c.frame, { ...spec, levels: [...spec.levels, newLevel(c.column, c.e)] }, 'Add Level');
    return true;
  }

  /** Right-click ▸ Delete Level (or the Side Panel's): the level goes. One filled in from an atom stays (choose Custom for its side first). */
  deleteMoLevel(frame?: number, level?: number): boolean {
    const f = frame ?? this.contextMo?.frame, i = level ?? this.contextMo?.level ?? undefined;
    const mo = f !== undefined ? this.doc.shapes.get(f)?.plate?.mo : undefined;
    if (f === undefined || i === undefined || !mo?.levels[i] || mo.levels[i].auto) return false;
    this.moActive = null;
    this.setMo(f, withLevel(mo, i, null), 'Delete Level');
    return true;
  }

  /**
   * The spot of an unlocked TLC plate under `p` (with what the press hit, which is the plate's or
   * nothing: a notebook-sketch spot is only an outline), and where its plate is drawn.
   */
  private tlcSpotUnder(p: Vec, hit: Hit): Drag['spot'] | null {
    let frames: number[];
    if (hit) {
      const g = hit.kind === 'caption' || hit.kind === 'arrow' || hit.kind === 'shape' ? plateFrameOf(this.doc, hit.kind, hit.id) : null;
      if (g === null) return null;
      frames = [g];
    } else frames = [...this.doc.shapes.values()].filter((s) => s.plate?.kind === 'tlc').map((s) => s.id);
    const L = this.doc.style.bondLength;
    for (const id of frames) {
      const s = this.doc.shapes.get(id);
      // (a hidden or locked plate, as every ordinary press passes over it)
      if (!s?.plate || s.plate.kind !== 'tlc' || s.plate.locked || !this.shapePickable(id)) continue;
      const at = plateFromBox(shapeBox(s), s.plate, L).at;
      const spot = tlcSpotAt(s.plate, at, L, p);
      if (spot) return { frame: id, ...spot, at };
    }
    return null;
  }

  /** Dragging a TLC plate's spot, an MO level, an Energy Diagram level vertically, or an Energy span horizontally. */
  private dragSpot(sp: NonNullable<Drag['spot']>, p: Vec, fine = false): void {
    const s = this.doc.shapes.get(sp.frame);
    if (sp.energySpan) {
      if (!s?.energy) return;
      const pl = plotFromBox(shapeBox(s), s.energy, this.doc.style.bondLength);
      const frac = xFracAtX({ ...s.energy, w: pl.w, h: pl.h }, pl.at, p.x);
      const cur = sp.energySpan.kind === 'barrier' ? s.energy.barrierX : s.energy.overallX;
      if (cur === frac) return;
      const next: EnergyData = { ...s.energy, w: pl.w, h: pl.h, ...(sp.energySpan.kind === 'barrier' ? { barrierX: frac } : { overallX: frac }) };
      putEnergy(this.doc, this.fullMeasure(), next, pl.at, sp.frame);
      this.onHint(`${sp.energySpan.kind === 'barrier' ? 'Max barrier' : 'Overall change'} position: ${Math.round(frac * 100)}%`);
      return;
    }
    if (sp.energy) {
      if (!s?.energy) return;
      const pl = plotFromBox(shapeBox(s), s.energy, this.doc.style.bondLength);
      const g = sp.energy.gAtY(p.y, fine ? 0.1 : 0.5);
      const cur = s.energy.paths[sp.energy.path]?.points[sp.energy.col]?.g;
      if (cur === g) return;
      const next = withEnergyPoint({ ...s.energy, w: pl.w, h: pl.h }, sp.energy.path, sp.energy.col, g);
      putEnergy(this.doc, this.fullMeasure(), next, pl.at, sp.frame);
      const who = sp.energy.label ? `${sp.energy.label}: ` : '';
      this.onHint(`${who}${s.energy.quantity} = ${fixedText(g, fine ? 1 : Math.max(1, s.energy.digits))} ${s.energy.unit}`);
      return;
    }
    const d = s?.plate;
    if (!d) return;
    if (sp.mo !== undefined) {
      // an MO diagram's level: to the height of the pointer, kept inside the diagram (0 at its bottom, 1 at its top)
      if (!d.mo) return;
      const e = moEnergyAt(sp.at, d.h, p.y);
      const mo = withLevel(d.mo, sp.mo, { e });
      if (d.mo.relative && d.mo.levels[sp.mo]?.e === e) return;
      putPlate(this.doc, this.fullMeasure(), { ...d, mo }, sp.at, sp.frame);
      this.onHint(`Energy ${e.toFixed(2)} (0 is the bottom of the diagram, 1 the top)`);
      return;
    }
    const rf = rfAtY(d, sp.at, this.doc.style.bondLength, p.y);
    const lane = d.lanes[sp.lane];
    if (!lane) return;
    const marks = setMarkAt(lane.marks, sp.index, rf);
    if (marks === lane.marks) return;
    putPlate(this.doc, this.fullMeasure(), { ...d, lanes: d.lanes.map((l, i) => (i === sp.lane ? { ...l, marks } : l)) }, sp.at, sp.frame);
  }

  /** One undo step; with `onto`, joined to that step while it is still the newest (typing going on in a field beside a figure). */
  private editOnto(label: string, fn: () => void, onto?: object): void {
    if (onto) this.doc.amend(label, fn, onto); else this.doc.edit(label, fn);
  }

  /** Insert ▸ TLC Plate or Gel: draw one with its middle at `at` (or draw plate `id` again), and select it. `onto`: see editOnto. */
  putPlateAt(d: PlateData, at: Vec, id?: number, page?: { w: number; h: number }, onto?: object): void {
    const m = this.fullMeasure();
    let frame = id;
    const what = d.kind === 'tlc' ? 'TLC Plate' : d.kind === 'gel' ? 'Gel' : d.kind === 'crystal' ? 'Crystal Structure' : d.mo?.dsplit ? 'd-Orbital Splitting' : 'MO Diagram';
    this.editOnto(id === undefined ? what : `Edit ${what}`, () => {
      const s = id !== undefined ? this.doc.shapes.get(id) : undefined;
      const corner = s?.plate ? plateFromBox(shapeBox(s), s.plate, this.doc.style.bondLength).at : { x: at.x - d.w / 2, y: at.y - d.h / 2 };
      frame = putPlate(this.doc, m, d, corner, id);
      if (id === undefined) {
        this.sel = emptySel();
        this.sel.shapes.add(frame);
        this.moveClear(page);
      }
    }, onto);
    if (frame !== undefined) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
  }

  /** Take back the newest step, which changed the diagram `id` and then changed it back, with the diagram selected still. */
  forgetStep(id: number, step: object): void {
    if (!this.doc.dropStep(step)) return;
    if (this.doc.shapes.has(id)) this.selectOnly({ kind: 'shape', id });
    this.changed();
  }

  /** The SmartArt-style diagram the selection is in (its frame), if any. */
  selectedDiagram(): number | null {
    return this.ownerPicked('diagram', ['shape', 'arrow']);
  }

  /** Insert ▸ Diagram: draw one with its middle at `at` (or draw diagram `id` again with new text or look), and select it. `onto`: see editOnto. */
  putDiagramAt(d: DiagramData, at: Vec, id?: number, page?: { w: number; h: number }, structures?: Record<string, Contents>, onto?: object): number | undefined {
    const m = this.fullMeasure();
    let frame = id;
    // a new diagram put over structures already drawn neither replaces them nor takes them along as it moves clear
    const had = id === undefined ? new Set(this.doc.atoms.keys()) : undefined;
    this.editOnto(id === undefined ? 'Diagram' : 'Change Diagram', () => {
      const s = id !== undefined ? this.doc.shapes.get(id) : undefined;
      const corner = s ? { x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2) } : { x: at.x - d.w / 2, y: at.y - d.h / 2 };
      if (id !== undefined && s && structures) {
        frame = id;
        applyDiagramStructures(this.doc, id, structures, m, { diagram: d });
      } else {
        frame = putDiagram(this.doc, m, d, corner, id);
        if (structures && Object.keys(structures).length > 0) {
          applyDiagramStructures(this.doc, frame, structures, m, { fresh: id === undefined });
        }
      }
      if (id === undefined) {
        this.sel = emptySel();
        this.sel.shapes.add(frame);
        this.moveClear(page, had);
      }
    }, onto);
    if (frame !== undefined) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
    return frame;
  }

  /** Convert to Shapes: the selected diagram becomes plain shapes and connectors (selected). */
  ungroupSelectedDiagram(frame?: number): boolean {
    const id = frame ?? this.selectedDiagram();
    if (id === null) return false;
    const arrows = [...(this.doc.shapes.get(id)?.frame?.arrows ?? [])];
    let ids: number[] = [];
    this.doc.edit('Convert to Shapes', () => { ids = ungroupDiagram(this.doc, id); });
    this.sel = emptySel();
    for (const x of ids) this.sel.shapes.add(x);
    for (const x of arrows) if (this.doc.arrows.has(x)) this.sel.arrows.add(x);
    this.changed();
    return true;
  }

  /** Insert ▸ Energy Diagram: draw one with its middle at `at` (or draw diagram `id` again with new numbers), and select it. */
  /** An energy diagram drawn on a page of its own, in this drawing's style (the Energy Diagram window's preview). */
  energyPreview(d: EnergyData): { doc: Doc; box: Rect } {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    let id = 0;
    tmp.edit('Preview', () => { id = putEnergy(tmp, this.pageMeasure(tmp), d, { x: 0, y: 0 }); });
    return { doc: tmp, box: shapeBox(tmp.shapes.get(id)!) };
  }

  putEnergyDiagram(d: EnergyData, at: Vec, id?: number, page?: { w: number; h: number }, onto?: object): void {
    const m = this.fullMeasure();
    let frame = id;
    this.editOnto(id === undefined ? 'Energy Diagram' : 'Edit Energy Diagram', () => {
      const s = id !== undefined ? this.doc.shapes.get(id) : undefined;
      const L = this.doc.style.bondLength;
      const corner = s ? plotFromBox(shapeBox(s), s.energy!, L).at : { x: at.x - d.w / 2, y: at.y - d.h / 2 };
      frame = putEnergy(this.doc, m, d, corner, id);
      if (id === undefined) {
        this.sel = emptySel();
        this.sel.shapes.add(frame);
        this.moveClear(page);
      }
    }, onto);
    if (frame !== undefined) this.selectOnly({ kind: 'shape', id: frame });
    this.changed();
  }

  private selectOnly(h: NonNullable<Hit>): void {
    this.sel = emptySel();
    this.addToSel(h);
    this.requestOverlay();
    this.onChange();
  }

  /** The element the periodic table tool puts on atoms (its atomic number). */
  element = 7;

  /** Pick the periodic table tool's element; atoms already selected become that element too. */
  pickElement(z: number): void {
    this.element = z;
    const ids = [...this.sel.atoms].filter((id) => this.doc.atoms.has(id));
    if (ids.length) {
      this.doc.edit(`Make ${SYMBOLS[z]}`, () => { for (const id of ids) this.applyLabel(id, SYMBOLS[z], true); });
      this.changed();
    }
    this.setTool('element');
  }

  /** How many atoms the chain tool's click adds; set by the window it opens. */
  chainLength = 4;
  /** Asks how many atoms a clicked chain should add (null: cancelled). */
  askChainLength: ((last: number) => Promise<number | null>) | null = null;

  /** Draw a zig-zag chain of n new atoms on an atom, or of n atoms in empty space. */
  drawChain(from: number | null, p: Vec, n: number): void {
    const doc = this.doc;
    n = Math.max(1, Math.min(200, Math.round(n)));
    this.chainLength = n;
    // (in empty space the chain is n atoms, so n − 1 bonds: one atom on its own for 1)
    const bonds = from === null ? n - 1 : n;
    if (from !== null && !doc.atoms.has(from)) return;
    if (!this.sel.atoms.size) this.sel = emptySel();
    doc.edit('Chain', () => {
      const pts = bonds ? chainFrom(doc, from, p, bonds, doc.style.chainAngle) : [];
      let cur = from !== null ? doc.atoms.get(from)! : doc.addAtom(p.x, p.y);
      for (let i = 1; i < pts.length; i++) cur = bondTo(doc, cur, pts[i], 1, 'solid', 6, true, this.pickableAtom);
      this.lastEdited = cur.id;
    });
    this.setKeyHot({ kind: 'atom', id: this.lastEdited! });
    this.changed();
  }

  /** The angle steps (degrees) a chain being drawn points in: the increment in Settings, or 15° while Alt (or Space) is held. */
  private chainStep(d: Drag): number {
    return d.alt ? 15 : this.options.snapAngleStep;
  }

  private chainFirstUp(a: Vec & { id?: number }, p: Vec, step: number): boolean {
    // Lean the first bond towards the side the pointer is on, relative to the snapped axis.
    const ang = snapAngle(angleOf(sub(p, a)), step * DEG);
    const axis = fromAngle(ang);
    const off = (p.x - a.x) * perp(axis).x + (p.y - a.y) * perp(axis).y;
    return off <= 0;
  }

  /** Add an arrow from tail to head in the given style; `side` −1 bends a curved arrow the other way. */
  private addArrow(tail: Vec, head: Vec, style: ArrowStyle = {}, side = 1): Arrow {
    const lw = this.arrowWidth();
    const { retro, connector: _, s: sShape, ...rest } = style;
    // ChemDraw's defaults: heads ten line widths long and 2.5 wide (unless the drawing style gives sizes)
    const own = this.arrowLook;
    const a: Omit<Arrow, 'id'> = {
      tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false,
      equilibrium: false, sweep: 0, headLength: own.headLength ?? lw * 10, headWidth: own.headWidth ?? lw * 2.5,
      ...(own.width !== null ? { lineWidth: own.width } : {}), ...rest,
    };
    // an S drawn freely: its first bend to the side the pointer swung out to
    if (sShape && !a.bez) { a.bez = freeS(side); a.sweep = 0; }
    if (a.bez) {
      a.sweep = 0;
      // a half head's barb goes on the outside of the last bend
      if (headBend(a) < 0) { a.headStyle = swapHalf(a.headStyle); a.tailStyle = swapHalf(a.tailStyle); }
    } else if (a.sweep && side < 0) {
      a.sweep = -a.sweep;
      a.headStyle = swapHalf(a.headStyle);
      a.tailStyle = swapHalf(a.tailStyle);
    }
    // a retrosynthetic arrow, with the sizes ChemDraw gives one
    if (retro) Object.assign(a, { shaftSpacing: lw * 6, headLength: lw * 6, headWidth: lw * 1.5 });
    return this.doc.addArrow(a);
  }

  // ------------------------------------------------------------------ selection

  private isSelected(h: Hit): boolean {
    if (!h) return false;
    return this.selSet(h.kind).has(h.id);
  }

  private selSet(kind: NonNullable<Hit>['kind']): Set<number> {
    return kind === 'atom' ? this.sel.atoms : kind === 'bond' ? this.sel.bonds : kind === 'caption' ? this.sel.captions : kind === 'arrow' ? this.sel.arrows : this.sel.shapes;
  }

  /**
   * What clicks said about the selection they were made in: the atoms picked on their own (or
   * selected already when a bond was clicked), which taking a bond out leaves selected, and the
   * bonds taken out by Shift+click, which Delete leaves in place. Only for that selection: a new
   * one starts afresh.
   */
  private selNotes: { sel: Selection; own: Set<number>; out: Set<number> } | null = null;

  private notes(): { own: Set<number>; out: Set<number> } {
    if (this.selNotes?.sel !== this.sel) this.selNotes = { sel: this.sel, own: new Set(), out: new Set() };
    return this.selNotes;
  }

  /** A copy of what clicks said about the selection now (selNotes), to give a rebuilt selection with selectWithNotes. */
  selectionNotes(): { own: Set<number>; out: Set<number> } | null {
    const n = this.selNotes;
    return n && n.sel === this.sel ? { own: new Set(n.own), out: new Set(n.out) } : null;
  }

  /**
   * The selection as Copy takes it: a copy of it, with the bonds Shift+clicked out of it
   * (Selection.leftOut), which the copy leaves out as Delete leaves them in place.
   */
  copySelection(): Selection {
    const s = this.sel;
    const out: Selection = { atoms: new Set(s.atoms), bonds: new Set(s.bonds), captions: new Set(s.captions), arrows: new Set(s.arrows), shapes: new Set(s.shapes) };
    const left = this.leftOutOf(s);
    if (left.size) out.leftOut = left;
    return out;
  }

  /**
   * The bonds Shift+clicked out of the selection that Delete leaves in the drawing when it takes
   * `s` (the selection, or it with its compound parts): those whose two atoms it keeps
   * (keptByNotes). One with an atom picked on its own goes with that atom, so it is copied too.
   */
  leftOutOf(s: Selection): Set<number> {
    const n = this.selectionNotes(), left = new Set<number>();
    if (!n?.out.size) return left;
    const kept = this.keptByNotes(this.sel, s);
    for (const id of n.out) {
      const b = this.doc.bonds.get(id);
      if (b && !s.bonds.has(id) && kept.has(b.a1) && kept.has(b.a2)) left.add(id);
    }
    return left;
  }

  /** Select `sel`, a rebuilt copy of a selection, with what clicks said about that one (Cut's delete keeps a Shift+click's bond). */
  selectWithNotes(sel: Selection, notes: { own: Set<number>; out: Set<number> } | null): void {
    this.sel = sel;
    this.selNotes = notes ? { sel, own: new Set(notes.own), out: new Set(notes.out) } : null;
  }

  /**
   * Whether Delete takes `h` with the selection though it isn't selected: a bond to a multicentre
   * point (a variable attachment's, a ring middle's) that is selected alone, as a Variable
   * Attachment drag leaves it. With more selected, a ring and its middle say, the pointer's bond
   * is its own Delete, as before.
   */
  private goesWithSelection(h: NonNullable<Hit>): boolean {
    const s = this.sel;
    if (h.kind !== 'bond' || s.atoms.size !== 1 || s.bonds.size || s.captions.size || s.arrows.size || s.shapes.size) return false;
    const b = this.doc.bonds.get(h.id);
    return !!b && [b.a1, b.a2].some((a) => s.atoms.has(a) && !!this.doc.atoms.get(a)?.multi);
  }

  /** Whether no selected bond but `bond` holds atom `a`. */
  private heldByNoOtherBond(a: number, bond: number): boolean {
    return ![...(this.doc.adj.get(a) ?? [])].some((x) => x !== bond && this.sel.bonds.has(x));
  }

  private addToSel(h: NonNullable<Hit>): void {
    const notes = this.notes();
    if (h.kind === 'atom') notes.own.add(h.id);
    if (h.kind === 'bond') {
      const b = this.doc.bonds.get(h.id)!;
      // (an atom selected already, not through a bond, was picked on its own)
      for (const a of [b.a1, b.a2]) if (this.sel.atoms.has(a) && this.heldByNoOtherBond(a, h.id)) notes.own.add(a);
      notes.out.delete(h.id);
      this.sel.atoms.add(b.a1);
      this.sel.atoms.add(b.a2);
    }
    this.selSet(h.kind).add(h.id);
  }

  private toggleSel(h: NonNullable<Hit>): void {
    const s = this.selSet(h.kind);
    if (!s.has(h.id)) { this.addToSel(h); return; }
    s.delete(h.id);
    // an atom taken out takes its bonds out with it (a bond selected keeps both its atoms, so
    // Delete would still take the atom); a bond taken out takes out the atoms it brought, where
    // no other selected bond still holds them and they weren't picked on their own, and Delete
    // leaves it (see deleteSelection)
    const notes = this.notes();
    if (h.kind === 'atom') {
      notes.own.delete(h.id);
      for (const bid of this.doc.adj.get(h.id) ?? []) this.sel.bonds.delete(bid);
    } else if (h.kind === 'bond') {
      const b = this.doc.bonds.get(h.id);
      if (!b) return;
      notes.out.add(h.id);
      for (const a of [b.a1, b.a2]) if (!notes.own.has(a) && this.heldByNoOtherBond(a, h.id)) this.sel.atoms.delete(a);
    }
  }

  selectAll(): void {
    const d = this.doc;
    // what can be picked, as a drag round everything picks it: no hidden text or hidden ChemDraw objects, and no structures while they are locked
    const heldAtoms = figureHeld(d).locked.atoms;
    const atoms = [...d.atoms.values()].filter((a) => !this.lockHolds(a.id) && !oleHidden(a) && !heldAtoms.has(a.id)).map((a) => a.id);
    const bonds = [...d.bonds.values()].filter((b) => !this.lockHolds(b.a1) && !bondOleHidden(d, b) && !heldAtoms.has(b.a1) && !heldAtoms.has(b.a2)).map((b) => b.id);
    this.sel = { atoms: new Set(atoms), bonds: new Set(bonds), captions: new Set(visibleCaptions(d)), arrows: new Set(pickableArrows(d)), shapes: new Set(pickableShapes(d)) };
    // (a curved arrow's join pressed before is no longer what Delete takes out)
    this.activeHandle = null;
    this.requestOverlay();
    this.onChange();
  }

  /** Select one atom, bond, text box or bracket and bring it into view (from the list of warnings). */
  reveal(kind: 'atom' | 'bond' | 'caption' | 'shape', id: number): void {
    const doc = this.doc;
    let p: Vec;
    if (kind === 'caption') {
      const c = doc.captions.get(id);
      if (!c) return;
      const b = this.r.captionBox(c);
      p = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    } else if (kind === 'shape') {
      const s = doc.shapes.get(id);
      if (!s) return;
      p = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    } else if (kind === 'atom') {
      const a = doc.atoms.get(id);
      if (!a) return;
      p = a;
    } else {
      const b = doc.bonds.get(id);
      if (!b) return;
      const x = doc.atoms.get(b.a1)!, y = doc.atoms.get(b.a2)!;
      p = { x: (x.x + y.x) / 2, y: (x.y + y.y) / 2 };
    }
    this.sel = emptySel();
    this.addToSel({ kind, id });
    const v = this.r.view;
    const s = this.r.toScreen(p);
    const m = 60;
    // zoom in to at least 150% so the problem can be seen, and centre it if it's off screen
    const zoom = v.scale < 2;
    if (zoom) v.scale = 2;
    if (zoom || s.x < m || s.y < m || s.x > this.r.width - m || s.y > this.r.height - m) {
      v.ox = this.r.width / 2 - p.x * v.scale;
      v.oy = this.r.height / 2 - p.y * v.scale;
    }
    this.requestScene();
    this.onChange();
  }

  clearSelection(): void {
    this.sel = emptySel();
    this.requestOverlay();
    this.onChange();
  }

  hasSelection(): boolean {
    const s = this.sel;
    return s.atoms.size + s.bonds.size + s.captions.size + s.arrows.size + s.shapes.size > 0;
  }

  // ------------------------------------------------------------------ perspective

  /**
   * A Perspective tool pressed on a structure: it is picked (with the rest of the selection when
   * it is part of it) and got ready to turn. A 3-D shape that has to be built starts building
   * now, while the pointer is still down.
   */
  private startTurn(d: Drag, hit: Hit, real: boolean): void {
    if (!hit || (hit.kind !== 'atom' && hit.kind !== 'bond')) return;
    const atom = hit.kind === 'atom' ? hit.id : this.doc.bonds.get(hit.id)!.a1;
    if (!this.isSelected(hit)) this.selectFragment(atom, d.shift);
    const structures = structuresOf(this.doc, this.sel.atoms.size ? this.sel.atoms : [atom]);
    if (!structures.length) return;
    const t: PerspDrag = { real, ready: null, begun: false, dx: 0, dy: 0, shift: false, unshown: 0, told: false };
    d.persp = t;
    const doc = this.doc;
    const host = real ? this.perspectiveHost : null;
    if (real && !host) this.onNotice('3-D shapes can\'t be built here; rotating the structure as a flat drawing instead.');
    void prepareTurn(doc, structures, real, host ?? (real ? null : this.perspectiveHost)).then((prep) => {
      if (this.drag !== d || this.doc !== doc) {
        // let go before the shape was ready: it is kept, so the next drag turns it at once
        if (real && !prep.notes.length && t.told) this.onNotice('The 3-D shape is ready: drag the structure to rotate it.');
        return;
      }
      t.ready = prep;
      if (prep.notes.length) this.onNotice(`${prep.notes[0]} Rotating it as a flat drawing instead.`, 7000);
      if (d.moved) this.turnTo(d);
    });
  }

  /** The turn a Perspective drag has reached: a tilt handle counts only its own way (down for X, across for Y). */
  private dragTurnOf(t: PerspDrag): M3 {
    return dragTurn(t.axis === 'x' ? 0 : t.dx, t.axis === 'y' ? 0 : t.dy, t.shift);
  }

  /**
   * The selection box's tilt handles, only while a Perspective tool is in use and structures are
   * selected: above the middle of the box, where the selection tool's rotate handle would be, clear
   * of the captions and numbers under a structure. The left one tips the structures about the
   * left–right axis (drag down or up); the right one swings them about the up–down axis (drag
   * across). Never with the selection tool, so a plain selection shows only its own handles.
   */
  tiltHandles(): { x: Vec; y: Vec } | null {
    if (this.tool.kind !== 'perspective' || this.sel.atoms.size < 2 || !structuresOf(this.doc, this.sel.atoms).length) return null;
    const b = this.selBox();
    if (!b) return null;
    const mid = (b.x1 + b.x2) / 2, y = b.y1 - this.tol(24), gap = this.tol(TILT_GAP);
    return { x: { x: mid - gap, y }, y: { x: mid + gap, y } };
  }

  /** The tilt handle at a point, if any: 'x' tips (left of the rotate handle), 'y' swings (right of it). */
  private tiltAt(p: Vec): 'x' | 'y' | null {
    const t = this.tiltHandles();
    if (!t) return null;
    const r = this.tol(7);
    return dist(t.x, p) <= r ? 'x' : dist(t.y, p) <= r ? 'y' : null;
  }

  /** A tilt handle pressed: the selected structures get ready to turn as flat sheets, one way only. */
  private startTilt(d: Drag, axis: 'x' | 'y'): void {
    const structures = structuresOf(this.doc, this.sel.atoms);
    if (!structures.length) return;
    // the 3-D Perspective tool's handles turn the real 3-D shape (flat when it can't be built)
    const real = this.tool.kind === 'perspective' && this.tool.real && !!this.perspectiveHost;
    const t: PerspDrag = { real, axis, ready: null, begun: false, dx: 0, dy: 0, shift: false, unshown: 0, told: false };
    d.persp = t;
    const doc = this.doc;
    void prepareTurn(doc, structures, real, this.perspectiveHost).then((prep) => {
      if (this.drag !== d || this.doc !== doc) return;
      t.ready = prep;
      if (d.moved) this.turnTo(d);
    });
  }

  /** Turn the structures for the drag so far (nothing yet while a 3-D shape is building). */
  private turnTo(d: Drag): void {
    const t = d.persp!;
    if (!t.ready) {
      if (!t.told) { t.told = true; this.onHint('Building the 3-D shape…'); this.onNotice('Building the 3-D shape… (only the first time for a structure)'); }
      return;
    }
    if (!t.begun) { this.doc.begin(t.real ? '3-D Rotation' : 'Rotate in Perspective'); t.begun = true; }
    const R = this.dragTurnOf(t);
    t.unshown = t.ready.turn.apply(this.doc, R);
    if (!t.unshown) t.ready.turn.lastGood = R;
    this.onHint(t.unshown ? 'From this angle a stereocenter can\'t be drawn so it reads right: let go and it goes back to the last angle that worked.' : t.shift ? 'Turning in 15° steps' : 'Shift: turn in 15° steps, one way at a time');
    if (hasPins(this.doc)) followPins(this.doc);
    this.requestScene();
  }

  /** The drag ends: wedges and crossings are settled, and the drawing must still mean the same compound. */
  private finishTurn(d: Drag): void {
    const t = d.persp;
    if (!t?.begun || !t.ready) { this.requestScene(); return; }
    const turn = t.ready.turn;
    const R = t.unshown ? turn.lastGood : this.dragTurnOf(t);
    const left = turn.apply(this.doc, R, true);
    turn.remember(this.doc);
    this.doc.commit();
    this.changed();
    this.onHint('');
    if (t.unshown) this.onNotice('From that angle a stereocenter can\'t be drawn so it reads right, so the structure went back to the last angle where it could.', 6000);
    this.checkTurn(turn, left);
  }

  /** Take back a turn after which the drawing means another compound (a stereocentre that can't be shown from this side). */
  private checkTurn(turn: Prepared['turn'], unshown: number): void {
    const host = this.perspectiveHost;
    const doc = this.doc, version = doc.version;
    if (!host) return;
    void stillMeans(doc, turn, host).then((same) => {
      if (same !== false && !unshown) return;
      if (this.doc !== doc || doc.version !== version) return;
      doc.undo();
      this.afterUndo();
      this.onNotice('A stereocenter can\'t be drawn clearly from that angle, so the rotation was undone. Try a slightly smaller or larger angle.', 7000);
    });
  }

  /**
   * Turn the selected structures by angles (degrees): about x (left–right), then y (up–down),
   * then z (in the page), as a flat sheet or (`real`) in their true 3-D shape. False when
   * nothing is selected.
   */
  async turnSelectionBy(x: number, y: number, z: number, real: boolean): Promise<boolean> {
    if (!structuresOf(this.doc, this.sel.atoms).length) return false;
    const doc = this.doc;
    const prep = await this.prepareSelectionTurn(doc, real);
    if (this.doc !== doc) return true;
    if (!prep) return false;
    if (prep.notes.length) this.onNotice(`${prep.notes[0]} Rotating it as a flat drawing instead.`, 7000);
    const R: M3 = anglesTurn(x, y, z);
    let left = 0;
    doc.edit(real ? '3-D Rotation' : 'Rotate in Perspective', () => {
      left = prep.turn.apply(doc, R, true);
      prep.turn.remember(doc);
    });
    if (hasPins(doc)) followPins(doc);
    this.changed();
    this.checkTurn(prep.turn, left);
    return true;
  }

  /**
   * A live 3-D Rotation (the dialog): the selected structures got ready to turn, then turned by
   * angles from where they were as each is typed or slid, in one undoable step. `keep` settles
   * the wedges and keeps the turn; `cancel` puts everything back. Null when nothing is selected.
   */
  async previewTurn(real: boolean): Promise<TurnPreview | null> {
    if (!structuresOf(this.doc, this.sel.atoms).length) return null;
    const doc = this.doc;
    const prep = await this.prepareSelectionTurn(doc, real);
    if (this.doc !== doc || !prep) return null;
    const label = real ? '3-D Rotation' : 'Rotate in Perspective';
    let begun = false, done = false, R: M3 = IDENT_TURN, unshown = 0;
    const live = () => !done && this.doc === doc;
    return {
      notes: prep.notes,
      set: (x, y, z) => {
        if (!live()) return 0;
        if (!begun) { doc.begin(label); begun = true; }
        R = anglesTurn(x, y, z);
        unshown = prep.turn.apply(doc, R);
        if (!unshown) prep.turn.lastGood = R;
        if (hasPins(doc)) followPins(doc);
        this.requestScene();
        return unshown;
      },
      keep: () => {
        if (!live()) return;
        done = true;
        if (!begun) return;
        const left = prep.turn.apply(doc, unshown ? prep.turn.lastGood : R, true);
        prep.turn.remember(doc);
        doc.commit();
        this.changed();
        if (unshown) this.onNotice('From that angle a stereocenter can\'t be drawn so it reads right, so the structure went back to the last angle where it could.', 6000);
        this.checkTurn(prep.turn, left);
      },
      cancel: () => {
        if (!live()) return;
        done = true;
        if (begun) { doc.abandon(); this.afterUndo(); }
        this.requestScene();
      },
    };
  }

  /**
   * Give a structure its real 3-D shape where it lies (as 3-D Perspective does at its first
   * move), so it can turn as the molecule does (Turn in 3-D). `doc` defaults to the drawing; a
   * copy can be given to try it first. Returns why not when it can't.
   */
  async realShape(atom: number, doc: Doc = this.doc, still: () => boolean = () => true): Promise<string | null> {
    if (!structuresOf(doc, [atom]).length) return 'There is no structure there.';
    const prep = await this.prepareSelectionTurn(doc, true, [atom]);
    // (`still`: whether what it was asked for is still shown, as another slide may have come up meanwhile)
    if (!still()) return 'Another slide came up while the 3-D shape was being built, so nothing was changed.';
    if (!prep) return doc.atoms.has(atom) ? 'The structure changed while its 3-D shape was being built. Try again.' : 'There is no structure there.';
    if (prep.notes.length) return prep.notes[0];
    doc.edit('Real 3-D Shape', () => {
      prep.turn.apply(doc, IDENT_TURN, true);
      prep.turn.remember(doc);
    });
    if (doc === this.doc) this.changed();
    return null;
  }

  /**
   * The structures of the selection (or of `atoms`) got ready to turn, as they are once that is
   * done: a change made to the drawing meanwhile has them got ready again, from the drawing as it
   * is then. Null when they are gone, or the drawing keeps changing.
   */
  private async prepareSelectionTurn(doc: Doc, real: boolean, atoms?: number[]): Promise<Prepared | null> {
    for (let tries = 0; tries < 3; tries++) {
      const structures = structuresOf(doc, atoms ?? (doc === this.doc ? this.sel.atoms : []));
      if (!structures.length) return null;
      const version = doc.version;
      const prep = await prepareTurn(doc, structures, real, this.perspectiveHost);
      if (doc.version === version) return prep;
    }
    return null;
  }

  /** The drawing as Flatten left it when it last kept a structure's depth, and which structures it was asked for. */
  private flattenHeld: { version: number; key: string; sel: Selection; at: number } | null = null;

  /**
   * Flatten: the selected structures become ordinary flat drawings, looking as they do now. One that
   * would show another configuration, or none (a chair upside down, a drawing seen edge-on), keeps its depth; chosen again straight away, it is flattened
   * too. False when nothing is selected.
   */
  flattenSelection(): boolean {
    const structures = structuresOf(this.doc, this.sel.atoms);
    if (!structures.length) return false;
    const key = structures.flat().sort((a, b) => a - b).join(), held = this.flattenHeld;
    // (asked again of the selection it was asked of, soon after its notice: selected anew or later on, it is looked at and told of again)
    const anyway = held?.version === this.doc.version && held.key === key && held.sel === this.sel && Date.now() - held.at < FLATTEN_AGAIN_MS;
    let n = 0, kept = 0;
    this.doc.edit('Flatten', () => {
      if (anyway) n = flatten(this.doc, structures.flat());
      else ({ flattened: n, kept } = flattenSafely(this.doc, structures));
    });
    this.flattenHeld = kept ? { version: this.doc.version, key, sel: this.sel, at: Date.now() } : null;
    if (kept) {
      const one = kept === 1;
      this.onNotice(`${one ? 'A structure keeps its' : `${kept} structures keep their`} depth, because flat ${one ? 'it' : 'they'} may not show the same configuration. Rotate ${one ? 'it' : 'them'} back first, or choose Flatten again to flatten ${one ? 'it' : 'them'} anyway.`, 9000);
    } else if (anyway && n) this.onNotice('Flattened. The selected structures may no longer show the same configuration. Undo brings their depth back.', 9000);
    else if (!n) this.onNotice('The selected structures are already flat drawings.');
    this.changed();
    return true;
  }

  private selectFragment(atomId: number, add: boolean): void {
    const doc = this.doc;
    if (!add) this.sel = emptySel();
    // (what of the structure can't be picked, atoms of a hidden ChemDraw object bonded to shown ones,
    // isn't picked through the rest, so Delete and a move never reach what isn't drawn)
    for (const id of doc.fragmentOf(atomId)) {
      if (!atomPickable(doc, id)) continue;
      this.sel.atoms.add(id);
      for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid)!; if (atomPickable(doc, b.a1) && atomPickable(doc, b.a2)) this.sel.bonds.add(bid); }
    }
    this.requestOverlay();
    this.onChange();
  }

  /** A drag with the lasso (not Format Painter's box). */
  private lassoing(d: Drag): boolean {
    return this.tool.kind === 'select' && !!this.tool.lasso && !d.paint && !!d.path && d.path.length > 2;
  }

  private selectRect(a: Vec, b: Vec, add: boolean): void {
    const r: Rect = { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
    this.selectWithin(r, (x, y) => x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2, add);
  }

  /** Select what lies inside a freehand loop (the lasso), closed back to where it started. */
  private selectLasso(loop: readonly Vec[], add: boolean): void {
    const r: Rect = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (const q of loop) { r.x1 = Math.min(r.x1, q.x); r.y1 = Math.min(r.y1, q.y); r.x2 = Math.max(r.x2, q.x); r.y2 = Math.max(r.y2, q.y); }
    this.selectWithin(r, (x, y) => insideLoop(loop, x, y), add, loop);
  }

  /** Select the atoms, text, arrows and shapes wholly inside an area (`inside`, within the box `r`; `loop`, its outline where it is a bent one). */
  private selectWithin(r: Rect, inside: (x: number, y: number) => boolean, add: boolean, loop?: readonly Vec[]): void {
    if (!add) this.sel = emptySel();
    const doc = this.doc;
    const heldAtoms = figureHeld(doc).locked.atoms;
    for (const at of doc.atomsIn(r)) if (!this.lockHolds(at.id) && !oleHidden(at) && !heldAtoms.has(at.id) && inside(at.x, at.y)) this.sel.atoms.add(at.id);
    for (const id of this.sel.atoms) {
      for (const bid of doc.adj.get(id) ?? []) {
        const bb = doc.bonds.get(bid)!;
        if (this.sel.atoms.has(bb.a1) && this.sel.atoms.has(bb.a2)) this.sel.bonds.add(bid);
      }
    }
    // (a line wholly inside: both its ends are, and no part of the loop comes between them)
    // (a corner of the loop right on the line counts for one side of it, so a loop crossing there is seen)
    const left = (o: Vec, p: Vec, q: Vec) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x) > 0;
    const clear = (p: Vec, q: Vec) => !loop || loop.every((a, i) => { const b = loop[(i + 1) % loop.length]; return left(p, q, a) === left(p, q, b) || left(a, b, p) === left(a, b, q); });
    const run = (pts: readonly Vec[]) => pts.every((q) => inside(q.x, q.y)) && pts.every((q, i) => !i || clear(pts[i - 1], q));
    const allIn = (pts: readonly Vec[]) => pts.every((q) => inside(q.x, q.y)) && pts.every((q, i) => clear(q, pts[(i + 1) % pts.length]));
    const within = (b: Rect) => allIn([{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }]);
    const held = figureHeld(doc).locked;
    for (const c of doc.captions.values()) { if (c.hidden || oleHidden(c) || held.captions.has(c.id)) continue; if (within(this.r.captionBox(c)) || (c.rot && allIn(turnedCorners(this.r.captionFrame(c), c, c.rot)))) this.sel.captions.add(c.id); }
    for (const ar of doc.arrows.values()) if (!oleHidden(ar) && !held.arrows.has(ar.id) && run(arrowPoints(ar, 24, turnsIn(doc.shapes)))) this.sel.arrows.add(ar.id);
    // (a line of ink by its points: a loop drawn close round a slanted one leaves its box's corners out)
    const inkWithin = (s: Shape) => { const t = shapeTurn(s), m = shapeMid(s); return run(inkLine(s)!.pts.map((q) => (t ? turnAbout(q, m, t) : q))); };
    // (a turned shape by the corners it shows, an oval by its edge and a line all along, as an arrow is, so not one that leaves a bent loop between its ends: their boxes have empty corners)
    const edgeOf = (s: Shape): Vec[] => {
      if (s.kind === 'line') return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];
      if (s.kind !== 'oval') return shapeTurn(s) ? shapeCorners(s) : [];
      const m = shapeMid(s), t = shapeTurn(s), a = Math.abs(s.x2 - s.x1) / 2, b = Math.abs(s.y2 - s.y1) / 2;
      return Array.from({ length: 24 }, (_, k) => turnAbout({ x: m.x + a * Math.cos((k * Math.PI) / 12), y: m.y + b * Math.sin((k * Math.PI) / 12) }, m, t));
    };
    const edgeWithin = (s: Shape) => { const e = edgeOf(s); return e.length > 0 && allIn(e); };
    // (a bracket, each half of a pair, by its spine or by its outline as drawn: a loop close round a round one's arc leaves its spine out)
    const bracketWithin = (s: Shape) => { const drawn = bracketPoints(s, true); return bracketPoints(s, false).every((spine, k) => run(spine) || run(drawn[k])); };
    for (const s of doc.shapes.values()) if (!s.hidden && !oleHidden(s) && !s.locked && (isInk(s) ? inkWithin(s) : s.kind === 'bracket' ? bracketWithin(s) : s.kind === 'line' ? edgeWithin(s) : within(shapeBox(s)) || edgeWithin(s))) this.sel.shapes.add(s.id);
  }

  /**
   * The atoms, text, arrows and shapes that overlap any of these areas (from the figure preflight,
   * whose findings are places on the drawing). Bonds come with both their atoms.
   */
  touching(rects: readonly Rect[]): Selection {
    const sel = emptySel();
    if (!rects.length) return sel;
    const doc = this.doc;
    const overlaps = (b: Rect) => rects.some((r) => b.x1 <= r.x2 && b.x2 >= r.x1 && b.y1 <= r.y2 && b.y2 >= r.y1);
    const near = (x: number, y: number) => rects.some((r) => x >= r.x1 - 1 && x <= r.x2 + 1 && y >= r.y1 - 1 && y <= r.y2 + 1);
    // (nothing hidden in PowerPoint's Selection Pane, which isn't drawn: OleMark.hidden)
    for (const r of rects) for (const at of doc.atomsIn({ x1: r.x1 - 1, y1: r.y1 - 1, x2: r.x2 + 1, y2: r.y2 + 1 })) if (this.pickableAtom(at.id)) sel.atoms.add(at.id);
    // a bond whose middle is in a place takes both its atoms
    for (const b of doc.bonds.values()) {
      if (!this.pickableHit({ kind: 'bond', id: b.id })) continue;
      const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
      if (p && q && near((p.x + q.x) / 2, (p.y + q.y) / 2)) { sel.atoms.add(b.a1); sel.atoms.add(b.a2); }
    }
    const held = figureHeld(doc).locked;
    for (const c of doc.captions.values()) if (!c.hidden && !oleHidden(c) && !held.captions.has(c.id) && overlaps(this.r.captionBox(c))) sel.captions.add(c.id);
    for (const ar of doc.arrows.values()) {
      if (oleHidden(ar) || held.arrows.has(ar.id)) continue;
      const pts = arrowPoints(ar, 24, turnsIn(doc.shapes));
      const b = { x1: minOf(pts.map((q) => q.x)), y1: minOf(pts.map((q) => q.y)), x2: maxOf(pts.map((q) => q.x)), y2: maxOf(pts.map((q) => q.y)) };
      if (overlaps({ x1: b.x1 - 2, y1: b.y1 - 2, x2: b.x2 + 2, y2: b.y2 + 2 })) sel.arrows.add(ar.id);
    }
    for (const s of doc.shapes.values()) {
      if (s.hidden || oleHidden(s) || s.locked) continue;
      const b = s.kind === 'bracket' ? { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) } : shapeBox(s);
      if (overlaps(b)) sel.shapes.add(s.id);
    }
    return sel;
  }

  /**
   * Does any of these areas touch something touching() leaves out because it is held: an atom, text,
   * arrow or shape that is hidden, locked, in a hidden or locked figure or held by Lock Structures? (Where the
   * figure preflight sends its message about an issue that picked nothing.)
   */
  touchesHeld(rects: readonly Rect[]): boolean {
    const doc = this.doc;
    const overlaps = (b: Rect) => rects.some((r) => b.x1 <= r.x2 && b.x2 >= r.x1 && b.y1 <= r.y2 && b.y2 >= r.y1);
    for (const r of rects) for (const at of doc.atomsIn({ x1: r.x1 - 1, y1: r.y1 - 1, x2: r.x2 + 1, y2: r.y2 + 1 })) if (!this.pickableAtom(at.id)) return true;
    // (a bond whose middle is in a place, as touching() takes it: a drawn bond stops short of a labelled atom, so the place may hold only its middle)
    const near = (x: number, y: number) => rects.some((r) => x >= r.x1 - 1 && x <= r.x2 + 1 && y >= r.y1 - 1 && y <= r.y2 + 1);
    for (const b of doc.bonds.values()) {
      if (this.pickableHit({ kind: 'bond', id: b.id })) continue;
      const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
      if (p && q && near((p.x + q.x) / 2, (p.y + q.y) / 2)) return true;
    }
    const held = figureHeld(doc).locked;
    for (const c of doc.captions.values()) if ((c.hidden || oleHidden(c) || held.captions.has(c.id)) && overlaps(this.r.captionBox(c))) return true;
    for (const ar of doc.arrows.values()) {
      if (!oleHidden(ar) && !held.arrows.has(ar.id)) continue;
      const pts = arrowPoints(ar, 24, turnsIn(doc.shapes));
      if (overlaps({ x1: minOf(pts.map((q) => q.x)) - 2, y1: minOf(pts.map((q) => q.y)) - 2, x2: maxOf(pts.map((q) => q.x)) + 2, y2: maxOf(pts.map((q) => q.y)) + 2 })) return true;
    }
    for (const s of doc.shapes.values()) {
      if ((s.hidden || oleHidden(s) || s.locked) && overlaps(s.kind === 'bracket' ? { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) } : shapeBox(s))) return true;
    }
    return false;
  }

  /**
   * Chemistry > Labels and Numbers > Add Frame: a box round the selection, with a gap, that follows what it surrounds.
   * False when nothing is selected.
   */
  addFrame(): boolean {
    if (!this.hasSelection()) return false;
    const doc = this.doc;
    const f = frameAround(doc, this.sel, this.fullMeasure());
    if (!f) return false;
    doc.edit('Add Frame', () => this.selectOnly({ kind: 'shape', id: doc.addShape({ ...f, lineWidth: doc.style.lineWidth }).id }));
    this.changed();
    return true;
  }

  /** Make a box into a frame round what lies inside it (or fit a frame again), following its contents from now on. */
  fitFrame(id: number): void {
    const doc = this.doc;
    const s = doc.shapes.get(id);
    if (!s) return;
    const m = this.fullMeasure();
    doc.edit('Fit Frame', () => {
      const pad = defaultPad(doc);
      // (a frame emptied by deleting what it held takes what lies in it now, as a box made into a frame does)
      const refill = !s.frame || holdsNothing(doc, s);
      const { empty, ...held } = s.frame ?? { padX: pad, padY: pad };
      const frame: Frame = { ...(refill ? { ...held, ...thingsInside(doc, shapeBox(s), m, id) } : s.frame!), fit: true };
      if (empty && !(frame.atoms.length + frame.captions.length + frame.arrows.length + frame.shapes.length)) frame.empty = true;
      doc.updateShape(id, { frame });
      const b = frameBox(doc, frame, m);
      if (b) doc.updateShape(id, b);
    });
    this.changed();
  }

  /** Fill the rings in the selection (Chemistry > Highlight and Fill > Fill Rings), and select the fills so the Style panel shows them. */
  fillRings(): string {
    const doc = this.doc;
    const bonds = new Set(this.sel.bonds);
    // atoms selected without their bonds (one by one) count as their bonds between them
    for (const b of doc.bonds.values()) if (this.sel.atoms.has(b.a1) && this.sel.atoms.has(b.a2)) bonds.add(b.id);
    // a selected frame stands for the structures inside it
    for (const id of this.sel.shapes) {
      // (a diagram's too, found by where they sit in its items)
      const sh = doc.shapes.get(id);
      if (sh?.frame) for (const b of heldBy(doc, sh).bonds) bonds.add(b);
    }
    if (!bonds.size) return WHY.fillRings;
    let ids: number[] = [];
    doc.edit('Fill Rings', () => { ids = fillRings(doc, bonds); });
    if (!ids.length) return 'No rings in the selection.';
    this.sel = emptySel();
    for (const id of ids) this.sel.shapes.add(id);
    this.changed();
    return ringsFilledMessage(ids.length);
  }

  /**
   * Colour what is selected in one go (the Colours toolbox): the lines and text, the highlight
   * behind atoms and bonds, or the fill of shapes and ring fills. Undefined takes it off.
   */
  colourSelection(colour: string | undefined, what: 'line' | 'highlight' | 'fill'): boolean {
    const doc = this.doc, s = this.sel;
    if (!this.hasSelection()) return false;
    const black = colour?.toLowerCase() === '#000000' ? undefined : colour;
    doc.edit(what === 'highlight' ? 'Highlight' : what === 'fill' ? 'Fill Color' : 'Color', () => {
      if (what === 'highlight') {
        for (const id of s.atoms) doc.updateAtom(id, { highlight: colour });
        for (const id of s.bonds) doc.updateBond(id, { highlight: colour });
        return;
      }
      if (what === 'fill') {
        for (const id of s.shapes) {
          const sh = doc.shapes.get(id);
          if (sh && (sh.kind === 'rect' || sh.kind === 'oval' || sh.kind === 'geo' || sh.kind === 'ring')) doc.updateShape(id, colour ? { filled: true, fillColor: colour } : { filled: false });
        }
        return;
      }
      for (const id of s.atoms) doc.updateAtom(id, { color: black });
      for (const id of s.bonds) doc.updateBond(id, { color: black });
      for (const id of s.arrows) doc.updateArrow(id, { color: black });
      for (const id of s.captions) { const c = doc.captions.get(id); if (c) doc.updateCaption(id, { runs: c.runs.map((r) => ({ ...r, color: black })) }); }
      for (const id of s.shapes) { const sh = doc.shapes.get(id); if (sh && sh.kind !== 'ring' && sh.kind !== 'picture') doc.updateShape(id, { color: black }); }
    });
    this.changed();
    return true;
  }

  /** Highlight the selected atoms and bonds in a colour (Chemistry > Highlight and Fill > Highlight), or take it off (undefined). */
  highlight(colour: string | undefined, hl?: HighlightStyle): boolean {
    const doc = this.doc;
    if (!this.sel.atoms.size && !this.sel.bonds.size) return false;
    doc.edit(colour ? 'Highlight' : 'Remove Highlight', () => {
      for (const id of this.sel.atoms) doc.updateAtom(id, { highlight: colour, hl: colour ? hl : undefined });
      for (const id of this.sel.bonds) doc.updateBond(id, { highlight: colour, hl: colour ? hl : undefined });
    });
    this.changed();
    return true;
  }

  /** A drop shadow on the selected ring fills (and those on the selected structures), or off again. */
  ringShadow(): 'on' | 'off' | null {
    const doc = this.doc;
    const ids = new Set([...this.sel.shapes].filter((id) => doc.shapes.get(id)?.kind === 'ring'));
    for (const id of ringFillsOn(doc, this.sel.atoms)) ids.add(id);
    const rings = [...ids].map((id) => doc.shapes.get(id)!).filter(Boolean);
    if (!rings.length) return null;
    const on = !rings.every((s) => s.shadow);
    doc.edit(on ? 'Ring Fill Shadow' : 'No Ring Fill Shadow', () => { for (const s of rings) doc.updateShape(s.id, { shadow: on || undefined }); });
    this.changed();
    return on ? 'on' : 'off';
  }

  /**
   * Turn a highlight option on for the highlighted atoms and bonds selected (smooth: one even
   * band for round highlights; centre: midway between double bonds' lines), or off when it is
   * on for all of them already. Says which, or null when nothing selected is highlighted.
   */
  toggleHighlight(key: HighlightToggle): 'on' | 'off' | null {
    const doc = this.doc;
    const atoms = [...this.sel.atoms].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a?.highlight);
    const bonds = [...this.sel.bonds].map((id) => doc.bonds.get(id)).filter((b): b is Bond => !!b?.highlight);
    if (!atoms.length && !bonds.length) return null;
    // outline only: no fill and a line round it, or back to a filled highlight
    const has = (hl: HighlightStyle | undefined) => (key === 'outline' ? hl?.fill === 'none' && !!hl.line && hl.line !== 'none' : !!hl?.[key]);
    const on = ![...atoms, ...bonds].every((x) => has(x.hl));
    const patch: HighlightStyle = key === 'outline' ? (on ? { fill: 'none', line: 'solid' } : { fill: 'solid', line: 'none' }) : { [key]: on };
    const labels: Record<HighlightToggle, [string, string]> = {
      smooth: ['Smooth Highlight', 'Highlight with Discs'], centre: ['Center Highlight on Double Bonds', 'Highlight on the Bonds'],
      soft: ['Soft Highlight', 'Sharp Highlight'], shadow: ['Highlight Shadow', 'No Highlight Shadow'], glow: ['Highlight Glow', 'No Highlight Glow'],
      outline: ['Outline-Only Highlight', 'Filled Highlight'],
    };
    doc.edit(labels[key][on ? 0 : 1], () => {
      for (const a of atoms) doc.updateAtom(a.id, { hl: tidyStyle({ ...a.hl, ...patch }) });
      for (const b of bonds) doc.updateBond(b.id, { hl: tidyStyle({ ...b.hl, ...patch }) });
    });
    this.changed();
    return on ? 'on' : 'off';
  }

  /**
   * Give the selected highlights a look (a saved one): its style, and its colour when it has
   * one. With a colour, atoms and bonds that aren't highlighted yet are highlighted too.
   * `on`: what was selected when a window asked for the look, in place of what is selected now.
   */
  highlightLook(colour: string | undefined, style: HighlightStyle | undefined, on: { atoms: Iterable<number>; bonds: Iterable<number> } = this.sel): boolean {
    const doc = this.doc;
    const lit = (x: { highlight?: string }) => !!colour || !!x.highlight;
    const atoms = [...on.atoms].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a && lit(a));
    const bonds = [...on.bonds].map((id) => doc.bonds.get(id)).filter((b): b is Bond => !!b && lit(b));
    if (!atoms.length && !bonds.length) return false;
    const hl = style && tidyStyle(style);
    doc.edit('Highlight Style', () => {
      for (const a of atoms) doc.updateAtom(a.id, { highlight: colour ?? a.highlight, hl });
      for (const b of bonds) doc.updateBond(b.id, { highlight: colour ?? b.highlight, hl });
    });
    this.changed();
    return true;
  }

  /** The atoms of the structures the selected tables' cells and diagrams' items hold (a diagram's are found by position, as they are after opening a file). */
  private heldBySelected(): Set<number> {
    const doc = this.doc, out = new Set<number>();
    for (const id of this.sel.shapes) {
      const sh = doc.shapes.get(id);
      if (sh?.kind === 'table') for (const a of tableContents(doc, sh, (t) => this.r.tableLayout(t))) out.add(a);
      if (sh?.diagram) for (const a of diagramContents(doc, sh)) out.add(a);
    }
    return out;
  }

  private moveSelection(dx: number, dy: number, stay?: ReadonlySet<number>, drag?: { brackets?: readonly number[]; contents?: ReadonlySet<number> }): void {
    const doc = this.doc;
    // (in a drag, the structures its tables and diagrams held where it began: not those they pass over on the way)
    const contents = drag?.contents ?? this.heldBySelected();
    if (drag) drag.contents = contents;
    // a frame that follows its contents takes them with it
    const sel: Selection = { atoms: new Set(this.sel.atoms), bonds: this.sel.bonds, captions: new Set(this.sel.captions), arrows: new Set(this.sel.arrows), shapes: new Set(this.sel.shapes) };
    for (const id of this.sel.shapes) {
      // a ring's fill takes its structure along (it sits on the ring's atoms)
      const ring = doc.shapes.get(id)?.ring;
      if (ring?.length && doc.atoms.has(ring[0])) for (const a of doc.fragmentOf(ring[0])) sel.atoms.add(a);
      const sh = doc.shapes.get(id);
      if (!sh || !carriesContents(sh)) continue;
      const m = frameMembers(doc, sh.frame!);
      for (const k of ['atoms', 'captions', 'arrows', 'shapes'] as const) for (const x of m[k]) sel[k].add(x);
    }
    // a table or diagram takes the structures it holds along
    // (but not, given `stay`, structures that were there before a copy of it was put over them)
    for (const a of contents) if (!stay?.has(a) && doc.atoms.has(a)) sel.atoms.add(a);
    // the structures' repeat brackets go with them, picked or not (in a drag, those round them where it began)
    const brackets = drag?.brackets ?? this.bracketsMoving(sel.atoms);
    if (drag) drag.brackets = brackets;
    for (const id of brackets) sel.shapes.add(id);
    doc.moveAtoms(sel.atoms, dx, dy);
    // (what is stuck to atoms moved with it keeps where it was put in step, so it stays stuck however far off them it is)
    const d = { x: dx, y: dy };
    for (const id of sel.captions) { const c = doc.captions.get(id); if (c) doc.updateCaption(id, { x: c.x + dx, y: c.y + dy }); }
    for (const id of sel.arrows) {
      const r = doc.arrows.get(id);
      if (!r) continue;
      const patch: Partial<Arrow> = { tail: { x: r.tail.x + dx, y: r.tail.y + dy }, head: { x: r.head.x + dx, y: r.head.y + dy }, ...(r.pin ? { pin: shiftArrowPins(r.pin, d, sel.atoms) } : {}) };
      // a connector moved away from a shape that stays comes loose from it
      if (r.from && !sel.shapes.has(r.from.shape)) patch.from = undefined;
      if (r.to && !sel.shapes.has(r.to.shape)) patch.to = undefined;
      doc.updateArrow(id, patch);
    }
    for (const id of sel.shapes) {
      const s = doc.shapes.get(id);
      if (s) doc.updateShape(id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}), ...(s.pin ? { pin: shiftPin(s.pin, d, sel.atoms) } : {}) });
    }
  }

  /** The box of what moves with the selection: with the repeat brackets that go with its structures (`brackets`, or those round them now), picked or not. */
  movingBox(brackets: readonly number[] = this.bracketsMoving(withFrameContents(this.doc, this.sel).atoms)): Rect | null {
    const shapes = new Set([...this.sel.shapes, ...brackets]);
    const box = shapes.size > this.sel.shapes.size ? selectionBox(this.doc, { ...this.sel, shapes }, this.measure()) : this.selBox();
    return box && this.withPairs(box, shapes);
  }

  /** A box of things that hold these shapes, out to the other half of each pair of brackets drawn as one shape. */
  private withPairs(box: Rect, shapes: Iterable<number>): Rect {
    for (const id of shapes) { const s = this.doc.shapes.get(id); if (s?.kind === 'bracket' && s.pair) box = unionRect(box, paintedBox(s, this.doc.style.lineWidth)); }
    return box;
  }

  private movedLast: { doc: Doc; at: number[]; brackets: number[] } | null = null;

  /**
   * The repeat brackets that go with atoms being moved. A structure moved again (the arrow keys pressed one
   * after another, or dragged on) keeps those it was first moved with, though it may now lie over another repeat
   * group, whose brackets enclose some of its atoms and its own some of that one's: remembered as long as the same atoms
   * are moved, bonded alike and sitting as they did from each other and from the brackets that went along, and every other atom
   * and bracket is where it was: an ion deleted from inside a pair, or a pair moved by itself, changes whose brackets they are.
   */
  private bracketsMoving(atoms: ReadonlySet<number>): number[] {
    const doc = this.doc;
    const all = [...doc.shapes.values()].filter((s) => s.kind === 'bracket');
    if (!all.some((s) => s.repeat)) return [];
    const ids = [...atoms].filter((id) => doc.atoms.has(id)).sort((a, b) => a - b);
    if (!ids.length) return [];
    const o = doc.atoms.get(ids[0])!;
    const others = [...doc.atoms.values()].filter((a) => !atoms.has(a.id));
    // (numbers only: which atoms and brackets there are, and where they sit, those moved from the first atom, the rest on the page)
    const sit = (brackets: number[]): number[] => [
      ...ids.flatMap((id) => { const a = doc.atoms.get(id)!; return [id, a.x - o.x, a.y - o.y, doc.adj.get(id)?.length ?? 0]; }),
      ...all.flatMap((s) => [s.id, s.repeat ? 1 : 0]),
      ...brackets.flatMap((id) => { const s = doc.shapes.get(id); return s ? [s.x1 - o.x, s.y1 - o.y, s.x2 - o.x, s.y2 - o.y] : []; }),
      ...others.flatMap((a) => [a.id, a.x, a.y]),
      ...all.flatMap((s) => (brackets.includes(s.id) ? [] : [s.x1, s.y1, s.x2, s.y2])),
    ];
    const last = this.movedLast;
    if (last?.doc === doc) {
      const now = sit(last.brackets);
      if (now.length === last.at.length && now.every((v, i) => Math.abs(v - last.at[i]) < 1e-3)) return last.brackets;
    }
    // (empty brackets that were there before structures just put down inside them stay where they are)
    const fresh = ids.every((id) => doc.addedNow('a', id));
    const brackets = repeatBracketsOf(doc)(atoms).filter((id) => !fresh || doc.addedNow('s', id));
    this.movedLast = { doc, at: sit(brackets), brackets };
    return brackets;
  }

  /**
   * Delete the selection, with every part of the compound objects in it (withCompoundParts).
   * `asIs`: the selection already holds those parts, less any left in place on purpose (Cut keeps
   * what it couldn't copy), so it is deleted just as it is.
   * `whole`: a curved arrow with one of its joins pressed goes whole (Cut, which copied the whole
   * arrow; coordinators #932, from #972).
   */
  deleteSelection(opts: { asIs?: boolean; whole?: boolean } = {}): void {
    const asIs = !!opts.asIs;
    // a curved arrow's join that was pressed: Delete takes out just that join
    const a = opts.whole ? null : this.activePoint();
    const s0 = this.sel, alone = s0.arrows.size === 1 && !s0.atoms.size && !s0.bonds.size && !s0.captions.size && !s0.shapes.size;
    if (a && alone && a.i % 3 === 0 && this.removeBend(a.r.id, a.i)) return;
    // whole species of a Smart Scheme picked on the page: they go as × in its list takes them
    if (this.deleteSmartSpecies() !== null) return;
    const doc = this.doc;
    const picked = this.sel, s = asIs ? picked : withCompoundParts(doc, picked);
    // a bond taken out of the selection by Shift+click stays, with its atoms, though they are
    // still selected through their other bonds (those go), unless an atom was picked on its own
    const kept = this.keptByNotes(picked, s);
    // (the repeat brackets of groups that go whole go with them, worked out while all is still there)
    const brackets = this.bracketsGoing(s, kept);
    // (and the chiral flag of a structure that goes whole, stuck to it or not)
    const flags = flagsGoing(doc, this.atomsGoing(s, kept));
    doc.edit('Delete', () => {
      // (shapes first: a charge sign or radical dot finds the atom it is stuck to while it is still
      // there, rather than taking one from an atom nearby that stays)
      for (const id of s.shapes) removeShapeAndCharge(doc, id, s.shapes);
      for (const id of s.bonds) this.removeBondAndOrphans(id);
      for (const id of s.atoms) if (!kept.has(id)) doc.removeAtom(id);
      for (const id of s.captions) doc.removeCaption(id);
      for (const id of s.arrows) doc.removeArrow(id);
      for (const id of [...brackets, ...flags]) doc.removeShape(id);
    });
    this.sel = emptySel();
    this.changed();
  }

  /** The atoms that go when `s` is deleted: those in it (not in `kept`), and the bare carbons all of whose bonds go (removeBondAndOrphans). */
  private atomsGoing(s: Selection, kept: ReadonlySet<number>): Set<number> {
    const doc = this.doc;
    const gone = new Set([...s.atoms].filter((id) => !kept.has(id)));
    for (const bid of s.bonds) {
      const b = doc.bonds.get(bid);
      if (b) for (const id of [b.a1, b.a2]) {
        const a = doc.atoms.get(id);
        if (a && !a.label && a.z === 6 && (doc.adj.get(id) ?? []).every((x) => s.bonds.has(x))) gone.add(id);
      }
    }
    return gone;
  }

  /**
   * The repeat brackets of groups that go whole when `s` is deleted, picked or not, locked or not: left
   * behind, they would be empty and close round whatever is drawn there next (atomsGoing).
   */
  private bracketsGoing(s: Selection, kept: ReadonlySet<number>): number[] {
    const doc = this.doc, gone = this.atomsGoing(s, kept);
    // (and the signs of charges, lone pairs, radical dots and orbitals of atoms that go, not picked: the copy of a Cut has them)
    // (and a ligand's own brackets with its metal in them, which its copy has: left behind, they would say the metal is there three times)
    return [...new Set([...repeatBracketsOf(doc)(gone), ...ligandBrackets(doc, gone), ...marksOf(doc, gone)])];
  }

  /** The atoms Delete keeps of `s` (`picked` with its compound parts): those of a bond Shift+clicked out of the selection, unless picked on their own. */
  private keptByNotes(picked: Selection, s: Selection): Set<number> {
    const kept = new Set<number>();
    if (this.selNotes?.sel !== picked) return kept;
    for (const id of this.selNotes.out) {
      const b = this.doc.bonds.get(id);
      if (!b || s.bonds.has(id)) continue;
      for (const a of [b.a1, b.a2]) if (!this.selNotes.own.has(a)) kept.add(a);
    }
    return kept;
  }

  /**
   * Delete with whole species of a Smart Scheme selected (and nothing else): each goes with its
   * step, the arrows join up behind it and the scheme is laid out again, as × in the species list
   * does. A species that can't go (one of the last two, or one other steps join at) stays, with a word why.
   */
  private deleteSmartSpecies(tell = true): string | null {
    const plan = this.smartSpeciesPicked();
    if (!plan) return null;
    // (the species left are laid out again: held as the list's × is by Lock Structures)
    if (this.keepsStructures(plan.id)) { this.onSmartLocked(); return ''; }
    let got = { done: 0, kept: '' };
    this.doc.edit('Remove Species', () => { got = this.removeSpecies(this.doc, this.fullMeasure(), plan.id, plan.refs); });
    if (got.kept && tell) this.onNotice(got.kept, 6000);
    if (got.done) { this.sel = emptySel(); this.sel.shapes.add(plan.id); }
    this.changed();
    return got.kept;
  }

  /** Are whole species of a Smart Scheme selected that Lock Structures holds (Delete and Cut leave them)? */
  speciesHeld(): boolean {
    const plan = this.structuresLocked ? this.smartSpeciesPicked() : null;
    return !!plan && this.keepsStructures(plan.id);
  }

  /**
   * Cut's delete for whole Smart Scheme species selected: Remove Species, as Delete does, giving why
   * a species stayed ('' when none did) for Cut to say with its own message, or null when the
   * selection is not such species (nothing is deleted).
   */
  cutSpecies(): string | null {
    return this.deleteSmartSpecies(false);
  }

  /** The Smart Scheme whose whole species are selected (and nothing else), with those species, as Delete takes them out (deleteSmartSpecies); null otherwise. */
  private smartSpeciesPicked(): { id: number; refs: string[] } | null {
    const id = this.selectedSmart(), s = this.sel;
    if (id === null || s.shapes.has(id) || s.arrows.size) return null;
    const read = readSmart(this.doc, this.fullMeasure(), id);
    if (!read) return null;
    const whole = (it: { caption?: number; shape?: number; atoms: number[] }) => (it.caption !== undefined ? s.captions.has(it.caption) : it.shape !== undefined ? s.shapes.has(it.shape) : it.atoms.length > 0 && it.atoms.every((a) => s.atoms.has(a)));
    const gone = read.slots.filter((sl) => sl.items.length > 0 && sl.items.every(whole));
    if (!gone.length) return null;
    // (nothing else may be selected: part of another structure, a step's conditions)
    const mine = { atoms: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>() };
    for (const sl of gone) for (const it of [...sl.items, ...sl.labels]) { for (const a of it.atoms) mine.atoms.add(a); if (it.caption !== undefined) mine.captions.add(it.caption); if (it.shape !== undefined) mine.shapes.add(it.shape); }
    for (const a of s.atoms) if (!mine.atoms.has(a)) return null;
    for (const c of s.captions) if (!mine.captions.has(c)) return null;
    for (const x of s.shapes) if (!mine.shapes.has(x)) return null;
    return { id, refs: gone.map((sl) => sl.items[0].ref) };
  }

  /** Take the species `refs` out of Smart Scheme `id` in `doc` (inside an edit): how many went, and why one stayed. */
  private removeSpecies(doc: Doc, m: Measure, id: number, refs: string[]): { done: number; kept: string } {
    let done = 0, kept = '';
    for (const ref of refs) {
      const now = readSmart(doc, m, id);
      const k = now?.slots.findIndex((sl) => sl.items[0]?.ref === ref) ?? -1;
      if (!now || k < 0) continue;
      if (removeSlot(doc, m, id, k)) done++;
      else kept = now.slots.length <= 2 ? 'A Smart Scheme keeps at least two species. To remove it all, select the whole scheme and press Delete.' : 'Other steps join at that species. Remove its branches first, or use Ungroup to edit it freely.';
    }
    return { done, kept };
  }

  /**
   * `sel` with the structures in the cells of its tables, which go with a table when it is moved or copied, and what is
   * stuck to them (pinnedTo): a circled charge sign, lone pair or pinned arrow. The tables in a selected frame count too,
   * and structures that aren't shown (atomDrawn) don't.
   */
  private withCellStructures(sel: Selection, going = false): Selection {
    const doc = this.doc, cells = new Set<number>();
    // (`going`: the things being taken away, where a table inside a plain frame stays behind, so the
    // structures in its cells stay with it; a copy takes what the frame is drawn round)
    for (const id of going ? sel.shapes : withFrameMembers(doc, sel).shapes) {
      const sh = doc.shapes.get(id);
      if (sh?.kind === 'table') for (const a of tableContents(doc, sh, (t) => this.r.tableLayout(t))) if (atomDrawn(doc, a)) cells.add(a);
    }
    if (!cells.size) return sel;
    const pinned = pinnedTo(doc, cells);
    // (a chiral flag goes with a structure that goes whole, which withTiedText sees to: not with a ring copied open)
    const stuck = [...pinned.shapes].filter((id) => !isChiralFlag(doc.shapes.get(id)!));
    return { ...sel, atoms: new Set([...sel.atoms, ...cells]), arrows: new Set([...sel.arrows, ...pinned.arrows]), shapes: new Set([...sel.shapes, ...stuck]) };
  }

  /**
   * What the Copy commands take of `sel`: with a table, the structures in its cells (a table still goes out as
   * cells for Word and Excel: copyDrawing's `picked`); with a whole
   * structure, the text and chiral flag tied to it, as Cut takes them (withTiedText).
   */
  copyTargets(sel: Selection): Selection {
    const ids = copiedIds(this.doc, this.withCellStructures(sel));
    // (bonds clicked out of it only while something is still left out: a hydrogen the structure is read by brings its bond back)
    return withTiedText(this.doc, { ...sel, ...ids, leftOut: ids.leftOut });
  }

  /**
   * What Cut copies and then deletes, so it deletes nothing it didn't copy. The selection with every
   * part of the compound objects in it (withCompoundParts) and the text tied to a structure that goes
   * whole, which Delete takes with it (refitAttached). With whole species of a Smart Scheme selected
   * (`smart`), what Remove Species takes out: the species with their steps' arrows and conditions,
   * worked out on a copy of the drawing (empty when none of them can go; Delete then says why). `hydrogens`: those not
   * selected that go with the stereocentre they show.
   */
  cutTargets(): { took: Selection; smart: boolean; hydrogens?: number[] } {
    const doc = this.doc;
    const plan = this.smartSpeciesPicked();
    if (plan) {
      const scratch = new Doc();
      scratch.loadFrom(doc);
      scratch.edit('Remove Species', () => { this.removeSpecies(scratch, this.pageMeasure(scratch), plan.id, plan.refs); });
      const gone = <T>(m: Map<number, T>, there: Map<number, unknown>) => new Set([...m.keys()].filter((k) => !there.has(k)));
      const took: Selection = { atoms: gone(doc.atoms, scratch.atoms), bonds: gone(doc.bonds, scratch.bonds), captions: gone(doc.captions, scratch.captions), arrows: gone(doc.arrows, scratch.arrows), shapes: gone(doc.shapes, scratch.shapes) };
      // (a Smart Cycle's reagent arrow of a step that stays is drawn again under a new id: it isn't cut)
      for (const id of [...took.arrows]) {
        const step = doc.arrows.get(id)?.reagentFor;
        if (step !== undefined && scratch.arrows.has(step)) took.arrows.delete(id);
      }
      return { took: withTiedText(doc, took), smart: true };
    }
    // (text tied to a structure that keeps atoms Delete keeps, of a bond Shift+clicked out, stays with it)
    const all = this.withCellStructures(withCompoundParts(doc, this.sel), true), kept = this.keptByNotes(this.sel, all);
    // (and the hydrogen a stereocentre that goes is read by, or a repeat group isn't whole without, which the copy takes: not left behind on its own)
    const out = this.leftOutOf(all), read = [...new Set([...hydrogensReadBy(doc, all.atoms, out), ...hydrogensHeldBy(doc, all.atoms, out)])];
    // (one that is also on an atom that stays, a hydride between two metals, is copied but stays on that one)
    // (a hydrogen bond holds it to nothing)
    const holding = (h: number) => (doc.adj.get(h) ?? []).map((b) => doc.bonds.get(b)!).filter((b) => b.display !== 'hydrogen').map((b) => (b.a1 === h ? b.a2 : b.a1));
    const going = new Set([...all.atoms, ...read]), hs = [...new Set([...read, ...hydrogensOfHeld(doc, going), ...hydrogensOfLigand(doc, going)])].filter((h) => { const on = holding(h); return on.length > 0 && on.every((n) => all.atoms.has(n) && !kept.has(n)); });
    // (that hydrogen goes with the structure, so what is tied to all of it does too)
    const stays = new Set([...kept].filter((id) => !hs.includes(id)));
    const took = withTiedText(doc, hs.length ? { ...all, atoms: new Set([...all.atoms, ...hs]) } : all, stays);
    // (and the repeat brackets of groups that go whole, as Delete takes them)
    return { took: { ...took, shapes: new Set([...took.shapes, ...this.bracketsGoing(hs.length ? { ...all, atoms: new Set([...all.atoms, ...hs]) } : all, stays)]) }, smart: false, ...(hs.length ? { hydrogens: hs } : {}) };
  }

  private erase(h: NonNullable<Hit>): void {
    const doc = this.doc;
    if (h.kind === 'atom') {
      // (with the signs, lone pairs and orbitals on it, and its structure's chiral flag when it is the last of it, as Delete takes them)
      for (const id of [...marksOf(doc, new Set([h.id])), ...flagsGoing(doc, [h.id])]) doc.removeShape(id);
      doc.removeAtom(h.id);
    } else if (h.kind === 'bond') this.removeBondAndOrphans(h.id, true);
    else if (h.kind === 'caption') doc.removeCaption(h.id);
    else if (h.kind === 'arrow') doc.removeArrow(h.id);
    else {
      // (an energy diagram, plate or other compound object erased by its frame goes whole, as Delete takes it)
      const whole = withCompoundParts(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([h.id]) });
      if (whole.shapes.size === 1 && !whole.atoms.size && !whole.captions.size && !whole.arrows.size) { removeShapeAndCharge(doc, h.id); return; }
      const brackets = [...this.bracketsGoing(whole, new Set()), ...flagsGoing(doc, whole.atoms)];
      for (const id of whole.shapes) removeShapeAndCharge(doc, id, whole.shapes);
      for (const id of brackets) doc.removeShape(id);
      for (const id of whole.bonds) if (doc.bonds.has(id)) doc.removeBond(id);
      for (const id of whole.atoms) doc.removeAtom(id);
      for (const id of whole.captions) doc.removeCaption(id);
      for (const id of whole.arrows) doc.removeArrow(id);
    }
  }

  /**
   * Remove a bond and any bare carbon left on its own. The bond to a multicentre point selected
   * alone, as a Variable Attachment drag leaves it, takes the point and keeps the atom it was
   * dragged from, as the Delete key does (goesWithSelection; coordinators #1628).
   */
  private removeBondAndOrphans(id: number, alone = false): void {
    const doc = this.doc;
    const b = doc.bonds.get(id);
    if (!b) return;
    const point = this.goesWithSelection({ kind: 'bond', id });
    const going = [b.a1, b.a2].filter((aid) => {
      const a = doc.atoms.get(aid);
      return a && (!point || a.multi) && !a.label && a.z === 6 && (doc.adj.get(aid) ?? []).every((x) => x === id);
    });
    // (`alone`: nothing else goes with it, so with the chiral flag of a structure that was this bond; Delete has worked out its own)
    if (alone) for (const s of flagsGoing(doc, going)) doc.removeShape(s);
    doc.removeBond(id);
    for (const aid of going) {
      if (!doc.atoms.has(aid)) continue;
      // (with its charge sign, wherever that was moved to, and its other marks)
      for (const s of marksOf(doc, new Set([aid]))) doc.removeShape(s);
      doc.removeAtom(aid);
    }
  }

  // ------------------------------------------------------------------ arranging

  /** Sizes of labels and captions, for lining things up. Very large selections go by atom positions. */
  measure(): Measure {
    this.r.invalidate(this.doc);
    if (this.sel.atoms.size > 5000) return { ...POINTS, captionBox: (c) => this.r.captionBox(c) };
    return { atomBoxes: (a) => this.r.atomInfo(this.doc, a).boxes, atomInk: (a) => labelLetters(this.r.atomInfo(this.doc, a), a), captionBox: (c) => this.r.captionBox(c), bondSide: (b) => this.r.doubleSide(this.doc, b) };
  }

  private selBoxCache: { key: string; box: Rect | null } = { key: '', box: null };

  /**
   * Box round the selection (remembered until the drawing or the selection changes). `labels`: with the
   * atom labels measured however many atoms are selected (measure() goes by atom positions past 5000), for
   * a command that places something beside the selection once, not for a drag.
   */
  selBox(labels = false): Rect | null {
    const s = this.sel;
    if (labels && s.atoms.size > 5000) return selectionBox(this.doc, s, this.fullMeasure());
    // (the ids themselves: two selections of the same size can add up to the same)
    const ids = (x: Set<number>) => [...x].join(',');
    const key = `${this.doc.stamp}|${ids(s.atoms)}|${ids(s.captions)}|${ids(s.arrows)}|${ids(s.shapes)}`;
    if (key !== this.selBoxCache.key) this.selBoxCache = { key, box: selectionBox(this.doc, s, this.measure()) };
    return this.selBoxCache.box;
  }

  /** The round handle above the selection that turns it (select tool only). */
/** A caption's box as drawn (turned with the text), `pad` points bigger all round. */
  private captionOutline(c: Caption, pad = 0): Path2D {
    const f = this.r.captionFrame(c);
    const pts = turnedCorners({ x1: f.x1 - pad, y1: f.y1 - pad, x2: f.x2 + pad, y2: f.y2 + pad }, c, c.rot ?? 0);
    const path = new Path2D();
    pts.forEach((q, i) => (i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y)));
    path.closePath();
    return path;
  }

  /**
   * Which text turns when the selection is turned. In Slides and Design every text box turns, as
   * in PowerPoint. In a drawing, text stays level when it goes round with structures (as ChemDraw
   * keeps labels level), and turns when only text is selected. Labels tied to a structure stay level.
   */
  private textTurn(deg: number): TurnText {
    const s = this.sel;
    const onlyText = !s.atoms.size && !s.arrows.size && !s.shapes.size;
    const turns = this.textFirst || onlyText;
    return { deg, which: (c) => turns && !c.attach, shapes: this.textFirst };
  }

  /**
   * Whether the selection's dashed box would only clutter the blue highlight: one bond, or atoms
   * and bonds lying in a thin strip (a chain drawn straight across or down).
   */
  private boxInsideHighlight(b: Rect): boolean {
    const s = this.sel, doc = this.doc;
    // (only bonds, arrows and lines: anything else needs its box)
    const lines = [...s.shapes].every((id) => doc.shapes.get(id)?.kind === 'line');
    if (s.captions.size || !lines || (!s.bonds.size && !s.arrows.size && !s.shapes.size)) return false;
    // one bond (with its atoms): the highlight shows it well enough at any angle
    const one = s.bonds.size === 1 && !s.arrows.size && !s.shapes.size ? doc.bonds.get([...s.bonds][0]) : undefined;
    if (one && [...s.atoms].every((id) => id === one.a1 || id === one.a2)) return true;
    // one straight arrow or line on its own: its handles show it, as PowerPoint shows a line
    if (!s.bonds.size && s.arrows.size + s.shapes.size === 1) {
      const r = s.arrows.size ? doc.arrows.get([...s.arrows][0]) : undefined;
      if (!r || arrowPoints(r, 24, turnsIn(doc.shapes)).length === 2) return true;
    }
    // a box only as wide as the highlight (a level arrow, a straight chain) would be drawn along it
    return Math.min(b.x2 - b.x1, b.y2 - b.y1) < doc.style.bondLength * 0.3;
  }

  /** Is one atom with no bonds all that is selected, with the Selection tool? */
  private loneAtomSelected(): boolean {
    const s = this.sel;
    if (this.tool.kind !== 'select' || s.atoms.size !== 1 || s.arrows.size || s.shapes.size || s.captions.size) return false;
    const [id] = s.atoms;
    return this.doc.atoms.has(id) && this.doc.degree(id) === 0;
  }

  /** The handle above the selection that turns it (none when turning would do nothing). */
  rotateHandle(): Vec | null {
    const s = this.sel;
    if (this.tool.kind !== 'select' || (!s.atoms.size && !s.arrows.size && !s.shapes.size && !s.captions.size)) return null;
    // one atom on its own turns round itself, which does nothing (its label stays level): no handle
    if (s.atoms.size === 1 && !s.arrows.size && !s.shapes.size && !s.captions.size) return null;
    // a Smart Scheme frame on its own is an invisible container: turning the empty rect does not rotate the scheme
    if (!s.atoms.size && !s.arrows.size && !s.captions.size && s.shapes.size > 0 && [...s.shapes].every((id) => this.doc.shapes.get(id)?.smart)) return null;
    const tb = this.textBoxTop();
    if (tb) return tb.handle;
    const b = this.selBox();
    return b ? { x: (b.x1 + b.x2) / 2, y: b.y1 - this.tol(24) } : null;
  }

  /**
   * One text box selected on its own (Slides, Design): the middle of its top edge and its rotate
   * handle above it, both turned with the box, as in PowerPoint.
   */
  private textBoxTop(): { top: Vec; handle: Vec } | null {
    const ids = this.textBoxes();
    if (ids.length !== 1 || this.captionEd?.isOpen || !this.sel.captions.has(ids[0])) return null;
    const c = this.doc.captions.get(ids[0]), f = this.textBoxFrame(ids[0]);
    if (!c || !f) return null;
    const mid = (f.x1 + f.x2) / 2, rot = c.rot ?? 0;
    return { top: turnAbout({ x: mid, y: f.y1 }, c, rot), handle: turnAbout({ x: mid, y: f.y1 - this.tol(24) }, c, rot) };
  }

  // ---------------------------------------------------------------- focal points

  /** View: Show Focal Points (every structure's own focal point marked, not only selected ones). */
  showFocal = false;
  /** How focal points are marked. */
  focalLook: FocalLook = 'target';
  /** What pointing at Align, Distribute or Arrange would do (drawn until the pointer leaves). */
  private layoutPreview: LayoutPreview | null = null;

  /**
   * Show what a layout command would do while the pointer is on its button (null clears it):
   * align-hcenter, align-vcenter, distribute-h, distribute-v, distribute-h-focal,
   * distribute-v-focal, distribute-h-auto, distribute-v-auto (preview names only: the Distribute
   * buttons on Automatic), align-hcenter-auto/-box/-focal and align-vcenter-auto/-box/-focal (preview
   * names only: Align Center and Middle by the ▾ choice), arrange-row, arrange-column. Other commands
   * show the focal points only.
   */
  previewLayout(cmd: string | null): void {
    this.layoutPreview = null;
    if (cmd && this.hasSelection()) {
      const us = cmd.startsWith('arrange-') ? this.gridUnits() : this.pickedUnits();
      if (us.length >= 2) {
        const gap = this.doc.style.bondLength * 1.5;
        // align-hcenter / align-vcenter, with -box, -focal or -auto for how centers line up
        const aligning = /^align-[hv]center/.test(cmd);
        const alignBy: AlignBy = cmd.endsWith('-box') ? 'box' : cmd.endsWith('-focal') ? 'focal' : 'auto';
        const offsets =
          aligning ? alignOffsets(us, cmd.startsWith('align-hcenter') ? 'hcenter' : 'vcenter', alignBy)
          : cmd.startsWith('distribute-') ? distributeOffsets(us, cmd[11] === 'h' ? 'h' : 'v', cmd.endsWith('-focal') ? 'focal' : cmd.endsWith('-auto') ? 'auto' : 'gaps')
          : cmd === 'arrange-row' || cmd === 'arrange-column' ? this.gridMoves(us, { kind: cmd === 'arrange-row' ? 'row' : 'column', gap })
          : us.map(() => ({ x: 0, y: 0 }));
        const pv: LayoutPreview = { units: us, offsets, ...(aligning && alignBy === 'box' ? { centers: true } : {}) };
        if (aligning) {
          const u0 = us[0], f = alignBy === 'box' ? { x: (u0.box.x1 + u0.box.x2) / 2, y: (u0.box.y1 + u0.box.y2) / 2 } : focusOfUnit(u0), d = offsets[0];
          pv.line = cmd.startsWith('align-hcenter') ? { axis: 'x', at: f.x + d.x } : { axis: 'y', at: f.y + d.y };
        }
        this.layoutPreview = pv;
      }
    }
    this.requestOverlay();
  }

  /** The structures (as atom sets) that have a selected atom or bond. */
  private pickedStructures(): Set<number>[] {
    const out: Set<number>[] = [];
    const seen = new Set<number>();
    const starts = [...this.sel.atoms, ...[...this.sel.bonds].map((id) => this.doc.bonds.get(id)?.a1).filter((x): x is number => x !== undefined)];
    for (const id of starts) {
      if (seen.has(id) || !this.doc.atoms.has(id)) continue;
      const f = this.doc.fragmentOf(id);
      for (const a of f) seen.add(a);
      out.push(f);
    }
    return out;
  }

  /** The focal spot the selection names (an atom, a bond or a ring), or null. */
  focalSpot(): number[] | null {
    const own = focalTarget(this.doc, this.sel);
    if (own) return own;
    const r = this.contextRing;
    return r && r.every((id) => this.doc.atoms.has(id) && this.sel.atoms.has(id)) ? r : null;
  }

  /** The ring right-clicked inside last (until the next click). */
  private contextRing: number[] | null = null;

  /** Right-click or Home ▸ Focal Point ▸ Set as Focal Point: the selected atom, bond or ring. False when the selection isn't one. */
  setFocalPoint(): boolean {
    const on = this.focalSpot();
    if (!on) return false;
    this.doc.edit('Set as Focal Point', () => setFocal(this.doc, on));
    this.changed();
    return true;
  }

  /** Reset Focal Point: the selected structures center on the middle of their box again. False when none had its own. */
  resetFocalPoint(): boolean {
    const fs = this.pickedStructures();
    if (!fs.some((f) => focalAtoms(this.doc, f).length)) return false;
    this.doc.edit('Reset Focal Point', () => { for (const f of fs) clearFocal(this.doc, f); });
    this.changed();
    return true;
  }

  /** Home ▸ Focal Point ▸ Set as Focal Point with nothing selected (or the Style panel's Pick…): the next click names the focal point. */
  focalPicking = false;
  /** Told when a change took away a structure's focal point (its atom, bond or ring went). */
  onFocalLost: () => void = () => {};
  /** The atom a bond is being drawn from, while the drawing finishes (its structure keeps its focal point on a join). */
  private drawFrom: number | undefined;
  /** Told when a pick ends: what was set, or null when it was stopped or missed. */
  onFocalPicked: (kind: 'atom' | 'bond' | 'ring' | null) => void = () => {};

  startFocalPick(): void {
    this.focalPicking = true;
    this.r.overlay.style.cursor = 'crosshair';
    this.requestOverlay();
  }

  stopFocalPick(): void {
    if (!this.focalPicking) return;
    this.focalPicking = false;
    this.r.overlay.style.cursor = '';
    this.requestOverlay();
    this.onFocalPicked(null);
  }

  /** The focal spot under p while picking: an atom, a bond's two atoms, or the ring p is inside. */
  private focalSpotAt(p: Vec): number[] | null {
    const h = this.hitTestNow(p);
    if (h?.kind === 'atom') return [h.id];
    if (h?.kind === 'bond') { const b = this.doc.bonds.get(h.id); return b ? [b.a1, b.a2] : null; }
    // (not through a lock, as the right-click menu: a locked structure's ring isn't picked)
    return h ? null : this.ringAt(p);
  }

  private pickFocalAt(p: Vec): void {
    const spot = this.focalSpotAt(p);
    this.focalPicking = false;
    this.r.overlay.style.cursor = '';
    if (!spot) { this.requestOverlay(); this.onFocalPicked(null); return; }
    this.doc.edit('Set as Focal Point', () => setFocal(this.doc, spot));
    // its structure stays picked, with its new focal point marked
    const frag = this.doc.fragmentOf(spot[0]);
    this.clearSelection();
    // (only what can be picked: a hidden or held atom bonded to the ring stays out of the selection)
    for (const id of frag) if (this.pickableAtom(id)) this.sel.atoms.add(id);
    for (const b of this.doc.bonds.values()) if (this.sel.atoms.has(b.a1) && this.sel.atoms.has(b.a2)) this.sel.bonds.add(b.id);
    this.changed();
    this.onFocalPicked(spot.length === 1 ? 'atom' : spot.length === 2 ? 'bond' : 'ring');
  }

  /**
   * What the selection turns and flips about: one structure with a focal point of its own turns
   * about that (so it stays put in a row lined up on focal points); anything else, its box's middle.
   */
  private turnCentre(b: Rect): Vec {
    const fs = this.sel.arrows.size || this.sel.shapes.size ? [] : this.pickedStructures();
    const own = fs.length === 1 ? focalPoint(this.doc, fs[0]) : null;
    return own ?? { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
  }

  /** Two or more structures picked, one with a focal point of its own (Match Focal Points). */
  canMatchFocal(): boolean {
    const fs = this.pickedStructures();
    return fs.length > 1 && fs.some((f) => focalAtoms(this.doc, f).length > 0);
  }

  /** Do any of the selected structures have a focal point of their own? */
  hasOwnFocal(): boolean {
    return this.pickedStructures().some((f) => focalAtoms(this.doc, f).length > 0);
  }

  /**
   * The focal points on screen: every structure's own with Show Focal Points on; otherwise those
   * of selected structures (lighter); and the preview of a layout command being pointed at.
   */
  private drawFocal(ctx: CanvasRenderingContext2D, px: number): void {
    if (this.layoutPreview) { drawLayoutPreview(ctx, this.doc, this.layoutPreview, px, PREVIEW, this.focalLook); return; }
    if (this.focalPicking && this.pointerInside) {
      const spot = this.focalSpotAt(this.pointer);
      if (spot) {
        let x = 0, y = 0;
        for (const id of spot) { const a = this.doc.atoms.get(id)!; x += a.x; y += a.y; }
        drawFocalMark(ctx, { x: x / spot.length, y: y / spot.length }, px, PREVIEW, this.focalLook, true);
      }
    }
    const frags = this.showFocal ? shownFragments(this.doc) : this.pickedStructures();
    for (const f of frags) {
      const ids = focalAtoms(this.doc, f);
      if (!ids.length) continue;
      let x = 0, y = 0;
      for (const id of ids) { const a = this.doc.atoms.get(id)!; x += a.x; y += a.y; }
      drawFocalMark(ctx, { x: x / ids.length, y: y / ids.length }, px, PREVIEW, this.focalLook, true, !this.showFocal);
    }
  }

  /**
   * The tilt handles (see tiltHandles): small knobs either side of the rotate handle, each with a
   * two-headed arrow through it, up–down (tip) on the left and left–right (swing) on the right.
   * While one is dragged (`only`) just that one shows, where it started.
   */
  private drawTiltHandles(ctx: CanvasRenderingContext2D, px: number, b: Rect, only?: 'x' | 'y'): void {
    const r = 5.5 * px, a = 3.2 * px, head = 1.6 * px;
    const top = b.y1 - 24 * px, mid = (b.x1 + b.x2) / 2, gap = TILT_GAP * px;
    const knobs: { axis: 'x' | 'y'; at: Vec }[] = [
      { axis: 'x', at: { x: mid - gap, y: top } },
      { axis: 'y', at: { x: mid + gap, y: top } },
    ];
    ctx.save();
    ctx.lineWidth = px;
    for (const k of knobs) {
      if (only && k.axis !== only) continue;
      const u = k.axis === 'x' ? { x: 0, y: 1 } : { x: 1, y: 0 };
      ctx.beginPath();
      ctx.arc(k.at.x, k.at.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = PREVIEW;
      ctx.stroke();
      // the two-headed arrow: which way to drag
      const p1 = { x: k.at.x - u.x * a, y: k.at.y - u.y * a }, p2 = { x: k.at.x + u.x * a, y: k.at.y + u.y * a };
      const n = { x: u.y, y: u.x };
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
      for (const [tip, dir] of [[p1, -1], [p2, 1]] as const) {
        ctx.moveTo(tip.x - dir * u.x * head + n.x * head, tip.y - dir * u.y * head + n.y * head);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(tip.x - dir * u.x * head - n.x * head, tip.y - dir * u.y * head - n.y * head);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The selected objects as Align and Distribute take them: a group is one, and so is a structure with the text tied to it. */
  private pickedUnits(): ReturnType<typeof units> {
    return joinTied(this.doc, joinGroups(this.doc, units(this.doc, this.sel, this.measure())));
  }

  /**
   * Line up the selected objects; `by` says what Align Center and Middle line up (FocalPrefs.align).
   * Returns false when fewer than two are selected.
   */
  align(how: Align, by: AlignBy = 'auto'): boolean {
    const us = this.pickedUnits();
    if (us.length < 2) return false;
    const off = alignOffsets(us, how, by);
    this.doc.edit('Align', () => us.forEach((u, i) => moveUnit(this.doc, u, off[i])));
    this.changed();
    return true;
  }

  /**
   * Selected structures that share a ring but have no focal points of their own (the time to
   * point out focal points once: they would line up on the shared ring).
   */
  shareRingNoFocal(): boolean {
    const us = this.pickedUnits().filter((u) => u.atoms.length);
    if (us.length < 2 || us.some((u) => focalAtoms(this.doc, u.atoms).length)) return false;
    return sharedAnchors(this.doc, us).filter(Boolean).length >= 2;
  }

  /**
   * Space the selected objects evenly: equal gaps between them, or (`by` 'focal') their focal
   * points equally far apart; 'auto' does the second when any of them has a focal point set, else
   * the first. Returns false when fewer than three are selected.
   */
  distribute(axis: 'h' | 'v', by: 'gaps' | 'focal' | 'auto' = 'gaps'): boolean | 'still' {
    const us = this.pickedUnits();
    if (us.length < 3) return false;
    const off = distributeOffsets(us, axis, by);
    // nothing to move (already even, or only the outermost ones and one between): say so, no Undo step
    if (off.every((d) => Math.abs(d.x) < 1e-6 && Math.abs(d.y) < 1e-6)) return 'still';
    const focal = by === 'focal' || (by === 'auto' && distributeBy(us) === 'focal');
    this.doc.edit(focal ? 'Distribute Focal Points' : 'Distribute', () => us.forEach((u, i) => moveUnit(this.doc, u, off[i])));
    this.changed();
    return true;
  }

  /**
   * The things to set out in a row, column or grid: the selected ones (everything, with nothing
   * selected), each structure with its compound number even when the number isn't selected.
   */
  private gridUnits(): ReturnType<typeof units> {
    const doc = this.doc, m = this.measure();
    const none = !this.hasSelection();
    // (nothing picked: everything that can be picked, as Select All picks it, so hidden and locked
    // things stay where they are: a hidden ChemDraw object's structure, or a hidden or locked figure's)
    // (all structures are taken at first, so a number under a held one folds into it and stays with it below)
    const held = none ? figureHeld(doc).locked.atoms : new Set<number>();
    const sel = none
      ? { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set(visibleCaptions(doc)), arrows: new Set(pickableArrows(doc)), shapes: new Set(pickableShapes(doc)) }
      : this.sel;
    const chosen = joinTied(doc, joinGroups(doc, units(doc, sel, m)));
    // numbers under the chosen structures come along, picked or not
    const others = none ? [] : units(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(visibleCaptions(doc).filter((id) => !sel.captions.has(id))), arrows: new Set(), shapes: new Set() }, m);
    const folded = withLabels(doc, [...chosen, ...others], doc.style.bondLength);
    const loose = new Set(others.flatMap((u) => u.captions));
    // (nothing picked: a structure hidden in the Selection Pane, a hidden ChemDraw object's or a hidden or locked
    // figure's or one Lock Structures holds stays where it is, with its number, which folded into it above)
    const shown = none ? new Set(this.shownAtoms()) : null;
    const pickable = (id: number) => !!shown?.has(id) && !held.has(id) && !isHidden(doc.atoms.get(id)!);
    return folded.filter((u) => (!shown || u.atoms.every(pickable)) && (u.atoms.length || !u.captions.every((id) => loose.has(id)) || u.arrows.length || u.shapes.length));
  }

  /** How many things Arrange in a Grid would set out. */
  gridCount(): number {
    return this.gridUnits().length;
  }

  /** Format ▸ Align ▸ Arrange in a Row, Column or Grid. False with fewer than two things, or nothing to move. */
  arrangeGrid(how: GridHow): boolean {
    const us = this.gridUnits();
    if (us.length < 2) return false;
    return this.applyGrid(us, how, how.kind === 'row' ? 'Arrange in a Row' : how.kind === 'column' ? 'Arrange in a Column' : 'Arrange in a Grid');
  }

  /**
   * Clean Up's own arranging: when the picked structures (or, with nothing picked, a drawing of
   * nothing but structures and their numbers) clearly sit in rows, a column or a grid, even them
   * out, keeping the spacing they mostly have. False when it isn't clear or they are already even.
   */
  autoArrange(): boolean {
    // (quick look first: three or more structures)
    const doc = this.doc;
    const frags = this.sel.atoms.size ? doc.fragments().filter((f) => [...f].some((id) => this.sel.atoms.has(id))) : this.wholeDrawingFragments();
    if (frags.length < 3) return false;
    const us = this.gridUnits();
    // three or more structures (with their repeat brackets) and nothing else (a scheme is Clean Up Reaction's to tidy)
    if (us.length < 3 || us.some((u) => !u.atoms.length || u.arrows.length || u.shapes.some((id) => doc.shapes.get(id)?.kind !== 'bracket'))) return false;
    const boxes = us.map((u) => u.box);
    const shape = inferGrid(boxes);
    if (!shape) return false;
    return this.applyGrid(us, { kind: shape.kind, cols: shape.cols, gap: usualGap(boxes, this.doc.style.bondLength) }, 'Clean Up: Arrange', true);
  }

  /** Where Arrange in a Grid would move things, without moving them (for its preview). */
  gridPlan(how: GridHow): { units: ReturnType<typeof units>; offsets: Vec[] } {
    const us = this.gridUnits();
    return { units: us, offsets: this.gridMoves(us, how) };
  }

  private gridMoves(us: ReturnType<typeof units>, how: GridHow): Vec[] {
    // structures line up on their focal points; without any, structures that share a ring line up on it
    const anchors = us.some((u) => u.focus) ? us.map((u) => u.focus ?? null) : sharedAnchors(this.doc, us);
    return gridOffsets(us.map((u) => u.box), { anchors, ...how });
  }

  /** Clean Up's arranging was left out, since it would have put atoms inside another structure's repeat brackets. */
  private gridHeld = false;

  /** Whether every pair of repeat brackets, an empty one too, holds the same atoms after `change`, tried on a copy of the drawing. */
  private keepsRepeats(change: (trial: Doc) => void): boolean {
    const was = repeatReadings(this.doc);
    if (!was.size) return true;
    const trial = new Doc();
    trial.loadFrom(this.doc);
    change(trial);
    return sameRepeats(trial, was);
  }

  /** `keep`: only where every pair of repeat brackets holds the same atoms after it. */
  private applyGrid(us: ReturnType<typeof units>, how: GridHow, label: string, keep = false): boolean {
    const off = this.gridMoves(us, how);
    if (off.every((d) => Math.hypot(d.x, d.y) < 0.05)) return false;
    if (keep && !this.keepsRepeats((trial) => trial.bulk(() => us.forEach((u, i) => moveUnit(trial, u, off[i]))))) { this.gridHeld = true; return false; }
    this.doc.edit(label, () => us.forEach((u, i) => moveUnit(this.doc, u, off[i])));
    this.changed();
    return true;
  }

  /**
   * Mirror the selection left-to-right ('h') or top-to-bottom ('v'). A plain flip turns
   * stereocentres over (the mirror image, as in ChemDraw); with `keep`, wedges and hashes swap
   * too, so each centre keeps its configuration (the same molecule, turned over); a Haworth ring
   * keeps its bold front edge and is turned round instead (haworth.ts, the maintainer's choice).
   * Returns false with nothing selected, 'stereo' when a plain flip changed wedged bonds (main.ts
   * then asks the chemistry engine whether that made another molecule: a meso one stays itself).
   * `haworth` false flips a Haworth ring as any ring (its bold edge turned hashed): main.ts does so
   * when the engine reads the turned ring as another molecule (lastFlipHaworths says how many were turned).
   */
  flip(axis: 'h' | 'v', keep = false, haworth = true): boolean | 'stereo' {
    this.lastFlipHaworths = 0;
    this.lastFlipAxisLost = false;
    const b = this.selBox();
    if (!b || !this.hasSelection()) return false;
    const doc = this.doc;
    const snap = snapshot(doc, this.sel, this.measure());
    const c = this.turnCentre(b);
    const f = axis === 'h' ? mirrorX(c.x) : mirrorY(c.y);
    // the bonds flipped: those selected, those between selected atoms, and those the flip moves
    // with a selected auto-fit frame (its contents go with it); their stereo bonds turned over
    // as a mirror image meaning the same molecule draws them (mirrorRule: a dashed one too, a
    // ring's bold edge where it is read for a stereocentre)
    const moved = new Set(snap.bonds.map((x) => x.id));
    const rule = mirrorRule(doc);
    // (a Haworth ring keeps its bold front edge: it is turned round instead, haworth.ts)
    const haworths = keep && haworth ? haworthRings(doc, new Set(snap.atoms.map((x) => x.id))) : [];
    const ownTurn = haworthOwnBonds(haworths);
    // (the turn moves the groups as a whole, a turn in the page: their depths are not turned over)
    const turnedGroups = haworthGroupAtoms(haworths);
    const wedged: (readonly [number, BondDisplay])[] = [];
    for (const x of doc.bonds.values()) {
      if (!this.sel.bonds.has(x.id) && !moved.has(x.id)) continue;
      if (ownTurn.has(x.id)) continue;
      const to = rule(x);
      if (to !== x.display) wedged.push([x.id, to]);
    }
    const name = `Flip ${axis === 'h' ? 'Horizontal' : 'Vertical'}${keep ? ', Keeping Configuration' : ''}`;
    const ids = snap.atoms.map((x) => x.id);
    // the chiral axes (a biaryl's) of the structures flipped: one ring of BINOL flipped on its own is
    // the other atropisomer, whether or not the wedge is on that ring
    const whole = new Set<number>();
    for (const id of ids) if (!whole.has(id)) for (const x of doc.fragmentOf(id)) whole.add(x);
    const axes = drawnAxes(doc, whole);
    let axisTurned = false;
    // atoms drawn in perspective (a chair, a flattened one given its depths by the flip) show their configuration by their depth too
    let deep: number[] = [];
    doc.edit(name, () => {
      transform(doc, snap, f, true);
      deep = ids.filter((id) => doc.atoms.get(id)?.depth);
      if (keep) {
        for (const [id, display] of wedged) doc.updateBond(id, { display });
        turnDepthsOver(doc, ids.filter((id) => !turnedGroups.has(id)));
        turnHaworthRings(doc, haworths);
        const turns = axisTurns(doc, whole, axes);
        for (const [id, display] of turns ?? []) doc.updateBond(id, { display });
        this.lastFlipAxisLost = !turns || !agreeInDepth(doc, whole, new Set(ids), axes);
      // (only of a chiral one: a plain biphenyl's wedge shows no configuration to turn over)
      } else {
        axisTurned = axisTurns(doc, whole, axes.filter((x) => x.ranked))?.length !== 0;
        // (of the structures that show a configuration, each by itself)
        const shows = new Set([...wedged.map(([id]) => doc.bonds.get(id)!.a1), ...axes.flatMap((x) => (x.ranked ? x.ends : [])), ...ids.filter((id) => doc.atoms.get(id)?.hDot)]);
        mirrorFileLabels(doc, new Set(ids), whole, (structure) => [...structure].some((id) => shows.has(id)) || depthShowsStereo(doc, deep.filter((id) => structure.has(id))));
      }
    });
    this.lastFlipHaworths = haworths.length;
    this.changed();
    // (a plain flip makes the mirror image only where there is a configuration: depth on a plain
    // cyclohexane chair shows none)
    // (an H-Dot or H-Dash shows a configuration too)
    if (!keep && (wedged.length || axisTurned || ids.some((id) => doc.atoms.get(id)?.hDot) || (deep.length && depthShowsStereo(doc, deep)))) return 'stereo';
    return true;
  }

  /**
   * Move whole structures by point maps (Orient Like): each is turned, and turned over when
   * `mirror` is set, with its wedges and hashes swapped so its configuration is kept. One undo.
   */
  reorient(movesIn: { atoms: Iterable<number>; f: (p: Vec) => Vec; mirror: boolean }[], name = 'Orient Like'): void {
    // (never one whose repeat brackets would then go round other atoms: with an ion in them too, say, they don't turn with it)
    let moves = movesIn.map((m) => ({ ...m, atoms: [...m.atoms] }));
    const fits = (some: typeof moves): boolean => this.keepsRepeats((trial) => trial.bulk(() => this.turnEach(trial, some)));
    if (moves.length && !fits(moves)) { moves = moves.filter((m) => fits([m])); if (!fits(moves)) moves = []; }
    this.turnHeld = moves.length < movesIn.length;
    if (!moves.length) return;
    this.doc.edit(name, () => this.turnEach(this.doc, moves));
    this.changed();
  }

  /** The last Orient Like (or Clean Up and Orient Reaction) left a structure as it was drawn, as its repeat brackets would have gone round other atoms. */
  turnHeld = false;

  private turnEach(doc: Doc, moves: { atoms: Iterable<number>; f: (p: Vec) => Vec; mirror: boolean }[]): void {
    // how each stereo bond is drawn turned over, worked out first (the drawing as it is, once)
    const rule = mirrorRule(doc);
    const plans = moves.map((m) => {
      const atoms = new Set(m.atoms);
      const bonds = new Set([...doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id));
      const turned: [number, BondDisplay][] = [];
      if (m.mirror) for (const id of bonds) { const b = doc.bonds.get(id)!; const to = rule(b); if (to !== b.display) turned.push([id, to]); }
      return { m, atoms, bonds, turned };
    });
    // (each as it is before any is turned, with its own repeat brackets round it, those read once for all of them)
    const bracketsOf = repeatBracketsOf(doc);
    const snaps = plans.map(({ atoms, bonds }) => snapshot(doc, { atoms, bonds, captions: new Set(), arrows: new Set(), shapes: new Set() }, this.measure(), bracketsOf));
    for (const [k, { m, atoms, turned }] of plans.entries()) {
      const snap = snaps[k];
      transform(doc, snap, m.f, m.mirror);
      if (m.mirror) {
        for (const [id, display] of turned) doc.updateBond(id, { display });
        // (depths turned over too, as Flip, Keeping Configuration turns them)
        turnDepthsOver(doc, atoms);
      }
    }
  }

  /**
   * Clean Up and Orient Reaction: the structures turned as Orient Like First worked out (`moves`)
   * and the scheme tidied as Clean Up Reaction does, in one undo step. What Clean Up Reaction
   * returned (false: nothing to tidy).
   */
  cleanUpAndOrient(moves: { atoms: Iterable<number>; f: (p: Vec) => Vec; mirror: boolean }[]): false | 'matched' | 'fitted' {
    this.schemeHeld = this.turnHeld = false;
    // (no structure moves through Lock Structures: `moves` are of those drawn since, and Clean Up Reaction lays out their steps only)
    let tidied = false as false | 'matched' | 'fitted';
    this.doc.edit('Clean Up and Orient Reaction', () => {
      if (moves.length) this.reorient(moves);
      tidied = this.cleanUpReaction();
    });
    this.changed();
    return tidied;
  }

  /** Turn the selection about its centre; positive is clockwise. */
  rotateBy(deg: number): boolean {
    const b = this.selBox();
    if (!b || !this.hasSelection()) return false;
    const snap = snapshot(this.doc, this.sel, this.measure());
    const c = this.turnCentre(b);
    this.doc.edit('Rotate', () => transform(this.doc, snap, rotation(c, deg * DEG), false, this.textTurn(deg)));
    this.changed();
    return true;
  }

  /** What the last Clean Up did, so pressing it again on the same structures steps through the other ways. */
  private cleanCycle: { version: number; key: string; options: CleanUpOption[][]; k: number } | null = null;

  /**
   * The atoms a command with nothing selected works on: every atom of a structure that is shown
   * (live/visible.ts shownFragments), never one hidden in the Selection Pane. Empty when every
   * structure is hidden: a caller must not pass that on where an empty list means every atom.
   */
  shownAtoms(): number[] {
    return this.wholeDrawingFragments().flatMap((f) => [...f]);
  }

  /**
   * The structures a command works on with nothing selected: the shown ones (live/visible.ts shownFragments)
   * without a hidden or locked figure's, and through Lock Structures only those drawn since: the others stay as they are.
   */
  wholeDrawingFragments(): Set<number>[] {
    const held = figureHeld(this.doc).locked.atoms;
    return shownFragments(this.doc).filter((f) => ![...f].some((id) => held.has(id) || this.lockHolds(id)));
  }

  /** The structures Clean Up works on: the selected ones, or all of them when no atom is selected. */
  cleanUpTargets(): Set<number>[] {
    const doc = this.doc;
    // (nothing picked: every structure that can be picked, as Select All has it, so a hidden or
    // locked figure's structure, one hidden in the Selection Pane and a hidden ChemDraw object's stay as they are)
    const frags = this.sel.atoms.size ? doc.fragments().filter((f) => [...f].some((id) => this.sel.atoms.has(id))) : this.wholeDrawingFragments();
    return frags.filter((f) => f.size > 1);
  }

  /**
   * Redraw structures with even bonds and angles: the selected ones, or all of them when no atom
   * is selected. The first time keeps each structure where it was and turned the way it was
   * drawn; pressing it again straight away steps through other layouts and turns of the same
   * structures. `seeds` are other starting places for atoms (the chemistry engine's layouts),
   * tried for ring systems that need untangling. Returns which way was used (and how many there
   * are), false when there was nothing to change (an already tidy structure is left as it is), or
   * 'kept' when a structure was left as drawn because no tidy layout keeps a large ring's double bond or a chiral axis,
   * or 'brackets' because none keeps its repeat brackets round the same atoms (`only`: none but the one on the page does).
   */
  cleanUp(seeds: Map<number, Vec>[] = []): false | 'kept' | 'brackets' | { k: number; of: number; label: string; only?: true } {
    const doc = this.doc;
    const frags = this.cleanUpTargets();
    const key = frags.map((f) => minOf(f)).sort((a, b) => a - b).join(',');
    // stepping through other ways is for picked structures, not a whole drawing's worth
    const picked = this.sel.atoms.size > 0;
    const c = this.cleanCycle;
    this.schemeHeld = false;
    if (picked && c && c.version === doc.version && c.key === key) return this.nextCleanUp(c);
    this.bracketsHeld = this.gridHeld = false;
    const options = groupCleanUpOptions(frags.map((f) => cleanUpOptions(doc, f, seeds)));
    if (!options.length) return false;
    const cycle = { version: -1, key, options, k: 0 };
    this.cleanCycle = cycle;
    // the structures, then what they sit in: their scheme, or rows and grids (one undo)
    let did = false;
    doc.edit('Clean Up Structure', () => {
      did = this.applyCleanUp(options[0]);
      did = this.tidyLayout() || did;
    });
    // (the panels are told again once the step is finished: frames and pins are refitted by then)
    if (did) this.changed();
    if (!did) {
      // already tidy, or left as drawn to keep a ring double bond: as it is (Clean Up Options... still shows the other ways)
      this.cleanCycle = null;
      return this.bracketsHeld || this.gridHeld || this.schemeHeld ? 'brackets' : options[0].some((o) => o.held) ? 'kept' : false;
    }
    // the tidying round them (a scheme, a grid) may have moved whole structures: the other ways
    // go where each structure is now, so stepping through them doesn't undo that
    for (const [k, first] of options[0].entries()) {
      const ids = [...first.pos.keys()].filter((id) => doc.atoms.has(id));
      if (!ids.length) continue;
      const mean = (pick: (id: number) => Vec) => ids.reduce((s, id) => { const p = pick(id); return { x: s.x + p.x / ids.length, y: s.y + p.y / ids.length }; }, { x: 0, y: 0 });
      const now = mean((id) => doc.atoms.get(id)!), was = mean((id) => first.pos.get(id)!);
      const dx = now.x - was.x, dy = now.y - was.y;
      if (Math.hypot(dx, dy) < 1e-6) continue;
      for (const row of options) for (const [id, p] of row[k].pos) row[k].pos.set(id, { x: p.x + dx, y: p.y + dy });
    }
    cycle.version = doc.version;
    return { k: 0, of: options.length, label: options[0][0].label };
  }

  private nextCleanUp(c: { version: number; options: CleanUpOption[][]; k: number }): false | { k: number; of: number; label: string; only?: true } {
    const of = c.options.length;
    if (of < 2) return false;
    // (a layout that can't keep the repeat brackets round the same atoms is passed over)
    // (with every other one passed over, the one on the page stays the one the next turn starts from)
    const was = this.bracketsHeld, from = c.k;
    for (let n = 1; n < of; n++) {
      const k = (from + n) % of;
      if (this.applyCleanUp(c.options[k]) || !this.bracketsHeld) { c.k = k; break; }
    }
    const only = c.k === from;
    if (only) this.bracketsHeld = was;
    c.version = this.doc.version;
    return { k: c.k, of, label: c.options[c.k][0].label, ...(only ? { only } : {}) };
  }

  /**
   * Clean Up's tidying round the structures: the reaction scheme they are in (as Clean Up
   * Reaction), or, with no scheme, rows, a column or a grid they clearly sit in, evened out.
   */
  private tidyLayout(): boolean {
    // (no structure moves through Lock Structures: a structure Alt+clicked under it is cleaned up on its own, and the
    // arrows and text of its steps are fitted between the structures where they are)
    const locked = this.structuresLocked;
    const picked = this.hasSelection();
    if (locked && !picked && this.reactionHoldsStructures()) return false;
    if (!this.doc.arrows.size) return locked ? false : this.autoArrange();
    const steps = picked ? this.selectedSteps() : this.stepsToLay();
    const anySteps = [...this.doc.arrows.values()].some((r) => { const q = !r.sweep && (this.reactionRoles(r.id) ?? this.sequenceRoles(r.id)); return !!q && !isHidden(r) && (q.reactants.length > 0 || q.products.length > 0); });
    if (picked ? steps?.length : anySteps) {
      const m = this.fullMeasure();
      const plan = planCleanUp(this.doc, m, steps, undefined, locked ? { fixStructures: this.heldOrAny } : undefined);
      if (!plan) return false;
      if (!this.keepsRepeats((trial) => applySchemePlan(trial, m, plan))) { this.schemeHeld = true; return false; }
      applySchemePlan(this.doc, m, plan, 'Clean Up Structure');
      this.changed();
      return true;
    }
    return locked ? false : this.autoArrange();
  }

  /** The ways Clean Up can lay out the target structures, with one row per choice in the window. */
  cleanUpChoices(seeds: Map<number, Vec>[] = []): { frags: Set<number>[]; options: CleanUpOption[][] } {
    const c = this.cleanCycle;
    const frags = this.cleanUpTargets();
    const key = frags.map((f) => minOf(f)).sort((a, b) => a - b).join(',');
    // straight after a Clean Up, offer the ways worked out from the drawing as it was before it
    if (c && c.version === this.doc.version && c.key === key) return { frags, options: c.options };
    return { frags, options: groupCleanUpOptions(frags.map((f) => cleanUpOptions(this.doc, f, seeds))) };
  }

  /** A structure was left as drawn by the last applyCleanUp, since no place of its repeat brackets kept its repeat group in the new layout. */
  bracketsHeld = false;

  /** Put structures as the options say, their repeat brackets round the same atoms, as one undoable step. False when nothing changes. */
  applyCleanUp(options: CleanUpOption[]): boolean {
    const doc = this.doc;
    const laid = options.map((o): Relaid => {
      const moves: [number, Partial<Atom>][] = [];
      const looks: [number, Partial<Bond>][] = [];
      for (const [id, p] of o.pos) {
        const a = doc.atoms.get(id);
        if (!a) continue;
        const z = o.depth?.has(id) ? o.depth.get(id) : a.depth;
        // (a depth changed keeps the 3-D place in step, as the Perspective tools keep it)
        const deep = z !== a.depth ? { depth: z, ...(a.xyz ? { xyz: z === undefined ? undefined : [p.x, p.y, -z] as [number, number, number] } : {}) } : {};
        // (an H-Dot or H-Dash turned over with a flipped layout, or put on a ring drawn flat from a chair, which showed it by its shape)
        const h = o.hDot?.get(id);
        const dot = a.hDot && o.unmark?.includes(id) ? { hDot: undefined } : h && h !== a.hDot ? { hDot: h } : {};
        if (Math.hypot(a.x - p.x, a.y - p.y) > 1e-3 || z !== a.depth || 'hDot' in dot) moves.push([id, { x: p.x, y: p.y, ...(a.nudge ? { nudge: undefined } : {}), ...deep, ...dot }]);
      }
      for (const [id, d] of o.displays) {
        const b = doc.bonds.get(id);
        const e = o.ends?.get(id);
        // (a look left as it is isn't set again, which would take a chair's wavy bond from it)
        if (b && (b.display !== d || (e && e[0] !== b.a1))) looks.push([id, { ...(b.display !== d ? { display: d } : {}), ...(e && e[0] !== b.a1 ? { a1: e[0], a2: e[1] } : {}) }]);
      }
      return { atoms: moves, bonds: looks };
    });
    const fit = relaidWithBrackets(doc, laid);
    this.bracketsHeld = fit.left > 0;
    const moves = fit.layouts.flatMap((l) => l.atoms), looks = fit.layouts.flatMap((l) => l.bonds);
    if (!moves.length && !looks.length) return false;
    const flags = looseFlagMoves(doc, new Map(moves));
    doc.edit('Clean Up Structure', () => {
      for (const { flag, atom, by } of flags) carryFlag(doc, flag, atom, by);
      for (const [id, p] of moves) doc.updateAtom(id, p);
      for (const [id, d] of looks) doc.updateBond(id, d);
      for (const [id, at] of fit.brackets) doc.updateShape(id, at);
      // crossing bonds stacked again where depths changed (a mirror image turns them over)
      const restack = moves.filter(([id, p]) => 'depth' in p && doc.atoms.get(id)?.depth !== undefined).map(([id]) => id);
      if (restack.length) layerByDepth(doc, restack);
    });
    this.changed();
    return true;
  }

  // ------------------------------------------------------------------ reaction schemes

  /** Outline the parts of a reaction arrow's step, each in its role's colour with a small name. */
  private drawRoles(ctx: CanvasRenderingContext2D, arrowId: number, px: number): void {
    const roles = this.reactionRoles(arrowId);
    if (!roles) { this.drawNeighbors(ctx, arrowId, px); return; }
    const find = this.schemeFinder();
    const pad = 3 * px;
    ctx.save();
    ctx.lineWidth = 1.2 * px;
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.font = `${10 * px}px system-ui, sans-serif`;
    ctx.textBaseline = 'bottom';
    for (const k of ROLES) {
      const [colour, name] = ROLE_LOOK[k];
      for (const ref of roles[k]) {
        const it = find(ref);
        if (!it) continue;
        const b = it.box;
        ctx.strokeStyle = colour;
        ctx.strokeRect(b.x1 - pad, b.y1 - pad, b.x2 - b.x1 + 2 * pad, b.y2 - b.y1 + 2 * pad);
        ctx.fillStyle = colour;
        const tag = k === 'below' && it.caption !== undefined && this.doc.captions.get(it.caption)?.results ? 'results' : name;
        ctx.fillText(tag, b.x1 - pad, b.y1 - pad - px);
        this.roleTags.push({ arrow: arrowId, item: it, box: { x1: b.x1 - pad, y1: b.y1 - pad - 11 * px, x2: b.x1 - pad + ctx.measureText(tag).width, y2: b.y1 - pad } });
      }
    }
    ctx.restore();
  }

  /**
   * Show Reaction Roles: every step's roles at once, each arrow numbered in reading order and each
   * role named with its step's number ("1 product  2 starting material" on a structure between
   * two arrows, its outline dashed in both colors). With an arrow selected, the other steps fade.
   */
  private drawAllRoles(ctx: CanvasRenderingContext2D, px: number, picked: number | null): void {
    const steps = this.allSteps();
    if (!steps.length) return;
    const find = this.schemeFinder();
    const pad = 3 * px;
    const number = stepNumbers(steps, find);
    const on = new Map<Item, { n: number; role: Role; picked: boolean; arrow: number }[]>();
    steps.forEach(({ arrow, roles }, i) => {
      for (const k of ROLES) for (const ref of roles[k]) {
        const it = find(ref);
        if (!it) continue;
        const list = on.get(it) ?? [];
        if (!list.some((x) => x.n === number[i] && x.role === k)) list.push({ n: number[i], role: k, picked: picked === null || arrow.id === picked, arrow: arrow.id });
        on.set(it, list);
      }
    });
    ctx.save();
    ctx.lineWidth = 1.2 * px;
    ctx.font = `${10 * px}px system-ui, sans-serif`;
    ctx.textBaseline = 'bottom';
    const dash = 4 * px;
    for (const [it, list0] of on) {
      // (the selected arrow's roles first, the rest faded behind)
      const list = [...list0].sort((a, b) => Number(b.picked) - Number(a.picked) || a.n - b.n);
      const b = it.box;
      const x = b.x1 - pad, y = b.y1 - pad, w = b.x2 - b.x1 + 2 * pad, h = b.y2 - b.y1 + 2 * pad;
      // one outline, dashed in each role's color in turn
      list.forEach((e, j) => {
        ctx.globalAlpha = e.picked ? 1 : 0.3;
        ctx.strokeStyle = ROLE_LOOK[e.role][0];
        ctx.setLineDash([dash, dash * (list.length * 2 - 1)]);
        ctx.lineDashOffset = -j * 2 * dash;
        ctx.strokeRect(x, y, w, h);
      });
      // the names over the box (under it for text below an arrow, which would cover the arrow)
      const under = list.every((e) => e.role === 'below');
      ctx.textBaseline = under ? 'top' : 'bottom';
      let tx = x;
      for (const e of list) {
        const name = e.role === 'below' && it.caption !== undefined && this.doc.captions.get(it.caption)?.results ? 'results' : ROLE_LOOK[e.role][1];
        const text = `${e.n} ${name}`;
        ctx.globalAlpha = e.picked ? 1 : 0.35;
        ctx.fillStyle = ROLE_LOOK[e.role][0];
        ctx.fillText(text, tx, under ? y + h + px : y - px);
        const tw = ctx.measureText(text).width;
        this.roleTags.push({ arrow: e.arrow, item: it, box: under ? { x1: tx, y1: y + h + px, x2: tx + tw, y2: y + h + 12 * px } : { x1: tx, y1: y - 12 * px, x2: tx + tw, y2: y - px } });
        tx += tw + 6 * px;
      }
    }
    // each arrow's number, on its shaft by the tail
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${9 * px}px system-ui, sans-serif`;
    steps.forEach(({ arrow }, i) => {
      const len = Math.hypot(arrow.head.x - arrow.tail.x, arrow.head.y - arrow.tail.y) || 1;
      const u = { x: (arrow.head.x - arrow.tail.x) / len, y: (arrow.head.y - arrow.tail.y) / len };
      const c = { x: arrow.tail.x + u.x * 9 * px, y: arrow.tail.y + u.y * 9 * px };
      ctx.globalAlpha = picked === null || arrow.id === picked ? 1 : 0.35;
      ctx.fillStyle = ROLE_BADGE;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 7 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(number[i]), c.x, c.y + 0.5 * px);
    });
    ctx.restore();
  }

  /** A plain arrow's (resonance, retrosynthetic) structures before and after it: softly tinted, with no role names. */
  private drawNeighbors(ctx: CanvasRenderingContext2D, arrowId: number, px: number): void {
    const roles = this.sequenceRoles(arrowId);
    if (!roles) return;
    const find = this.schemeFinder();
    const pad = 3 * px;
    ctx.save();
    // (in the selection's color, the mode's accent, lightly)
    ctx.fillStyle = (this.dark ? MARKS.dark : MARKS.light).selFill;
    ctx.strokeStyle = (this.dark ? MARKS.dark : MARKS.light).selLine;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = px;
    ctx.setLineDash([3 * px, 3 * px]);
    for (const ref of [...roles.reactants, ...roles.products]) {
      const b = find(ref)?.box;
      if (!b) continue;
      ctx.fillRect(b.x1 - pad, b.y1 - pad, b.x2 - b.x1 + 2 * pad, b.y2 - b.y1 + 2 * pad);
      ctx.strokeRect(b.x1 - pad, b.y1 - pad, b.x2 - b.x1 + 2 * pad, b.y2 - b.y1 + 2 * pad);
    }
    ctx.restore();
  }

  /** The things in the drawing as scheme items (remembered until the drawing changes). */
  private itemsCache: { version: string; items: Item[]; find?: (ref: string) => Item | undefined } | null = null;
  schemeItems(): Item[] {
    if (this.itemsCache?.version !== this.doc.stamp) this.itemsCache = { version: this.doc.stamp, items: schemeItems(this.doc, this.fullMeasure()) };
    return this.itemsCache.items;
  }

  /** Finds a scheme item by ref (kept with the items, so it isn't built again on every pointer move). */
  schemeFinder(): (ref: string) => Item | undefined {
    const items = this.schemeItems();
    return (this.itemsCache!.find ??= itemFinder(items));
  }

  /** Label and caption sizes for every atom (schemes need whole structures, however big the selection). */
  fullMeasure(): Measure {
    this.r.invalidate(this.doc);
    return { atomBoxes: (a) => this.r.atomInfo(this.doc, a).boxes, atomInk: (a) => labelLetters(this.r.atomInfo(this.doc, a), a), captionBox: (c) => this.r.captionBox(c), bondSide: (b) => this.r.doubleSide(this.doc, b) };
  }

  /**
   * Sizes for a page of its own (a window's preview): its labels laid out afresh, not taken from
   * this drawing's label store, which keeps them by atom number (a page of its own numbers its
   * atoms from 1 too, so it would get other atoms' boxes). Double bonds go by their rings.
   */
  pageMeasure(doc: Doc): Measure {
    if (doc === this.doc) return this.fullMeasure();
    return { atomBoxes: (a) => this.r.atomLayout(doc, a).boxes, atomInk: (a) => labelLetters(this.r.atomLayout(doc, a), a), captionBox: (c) => this.r.captionBox(c) };
  }

  /**
   * An arrow's reaction roles: kept with it, or worked out from where things sit (a row's first
   * arrow going on from the last product of the row above, as in the steps saved to a file).
   */
  reactionRoles(arrowId: number): StepRoles | null {
    const r = this.doc.arrows.get(arrowId);
    // (an energy diagram's axis is an arrow, not a reaction step; nor is an MO diagram's or a torsion chart's)
    if (!r || !isShownStep(this.doc, r)) return null;
    const roles = rolesOf(r, this.schemeItems(), this.doc.style.bondLength, this.doc);
    // (only a row's first arrow, with nothing before it, can go on from the row above: the rest
    // need no other step, so one selected arrow doesn't work out every step in the drawing)
    if (roles.manual || roles.reactants.length || !roles.products.length) return roles;
    return this.allSteps().find((x) => x.arrow.id === arrowId)?.roles ?? roles;
  }

  /** Every reaction step in the drawing, in reading order (rows top to bottom, then along each row). */
  private stepsCache: { key: string; steps: { arrow: Arrow; roles: StepRoles }[] } | null = null;
  allSteps(): { arrow: Arrow; roles: StepRoles }[] {
    // (worked out again when the drawing changes, or how near a structure must be to count)
    const key = `${this.doc.stamp} ${ROLE_LIMITS.reach} ${ROLE_LIMITS.lane}`;
    if (this.stepsCache?.key !== key) {
      const bond = this.doc.style.bondLength;
      const steps = reactionSteps(this.doc, this.schemeItems());
      const mid = (r: Arrow) => ({ x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 });
      // rows: arrows top to bottom, a new row where one is more than two bond lengths below the
      // first of the row so far; along each row left to right
      const row = new Map<Arrow, number>();
      let top = -Infinity, n = -1;
      for (const { arrow } of [...steps].sort((a, b) => mid(a.arrow).y - mid(b.arrow).y)) {
        const y = mid(arrow).y;
        if (y - top > 2 * bond) { n++; top = y; }
        row.set(arrow, n);
      }
      steps.sort((a, b) => row.get(a.arrow)! - row.get(b.arrow)! || mid(a.arrow).x - mid(b.arrow).x);
      this.stepsCache = { key, steps };
    }
    return this.stepsCache.steps;
  }

  /** The reaction arrows a layout works on: the selected ones (selectedSteps); with nothing selected under Lock Structures, those of the steps drawn since, where there are any. */
  private stepsToLay(): number[] | undefined {
    const steps = this.selectedSteps();
    if (steps || !this.structuresLocked) return steps;
    const free = stepsNotHeld(this.doc, this.fullMeasure(), this.heldOrAny);
    return free.length ? free : undefined;
  }

  /** The reaction arrows to work on: those selected, those whose steps hold something selected, or all. */
  private selectedSteps(): number[] | undefined {
    const s = this.sel;
    if (s.arrows.size) return [...s.arrows];
    if (!this.hasSelection()) return undefined;
    const find = this.schemeFinder();
    const picked = new Set<Item>();
    for (const id of s.atoms) { const it = find('a' + id); if (it) picked.add(it); }
    for (const id of s.captions) { const it = find('c' + id); if (it) picked.add(it); }
    for (const id of s.shapes) { const it = find('s' + id); if (it) picked.add(it); }
    const out: number[] = [];
    for (const r of this.doc.arrows.values()) {
      const roles = this.reactionRoles(r.id) ?? this.sequenceRoles(r.id);
      if (roles && ROLES.some((k) => roles[k].some((ref) => { const it = find(ref); return it && picked.has(it); }))) out.push(r.id);
    }
    return out.length ? out : undefined;
  }

  /**
   * A plain straight arrow's (resonance, retrosynthetic) structures before and after it, as roles
   * (starting materials before, products after), for lining them up; null for any other arrow.
   */
  sequenceRoles(arrowId: number): StepRoles | null {
    const r = this.doc.arrows.get(arrowId);
    if (!r || !isSequenceArrow(r) || chartArrow(this.doc, arrowId)) return null;
    const n = neighborsOf(r, this.schemeItems(), this.doc.style.bondLength);
    return { reactants: n.before, products: n.after, above: [], below: [] };
  }

  /**
   * Clean Up Reaction: space the selected steps (or every step) evenly, add missing + signs,
   * centre the conditions and fit the arrows to them. False when there is no step to tidy.
   */
  cleanUpReaction(only?: SchemeParts): false | 'matched' | 'fitted' {
    // (the scheme's layout moves structures: none moves through Lock Structures; a reaction of text alone has none to move)
    this.reactionHeld = this.schemeHeld = false;
    if (this.structuresLocked && this.reactionHoldsStructures(only)) return false;
    const m = this.fullMeasure();
    const steps = only ? this.selectedSteps() : this.stepsToLay();
    const key = this.stepsKey(steps);
    // pressed again on the same steps: each arrow shrinks to fit its own text (the structures
    // move up to keep the spacing even); again, and they match once more
    const c = this.reactionCycle;
    const again = !!c && c.version === this.doc.version && c.key === key;
    const fitted = again ? !c!.fitted : false;
    const same = prefsOf(this.doc).sameLength;
    // (under Lock Structures what was there stays, and what shares a step with it: the rest is laid out round them, as Smart Clean does)
    const left: PlanExtra = { held: false, only, ...(this.structuresLocked ? { fixStructures: this.heldOrAny } : {}) };
    const plan = planCleanUp(this.doc, m, steps, fitted ? { sameLength: !same, fit: true } : undefined, left);
    this.reactionHeld = !!left.held;
    // (never a structure moved inside another one's repeat brackets, or an empty pair: it would be another compound)
    if (plan && !this.keepsRepeats((trial) => applySchemePlan(trial, m, plan))) { this.schemeHeld = true; return false; }
    if (plan) {
      applySchemePlan(this.doc, m, plan);
      this.changed();
    }
    this.reactionCycle = { version: this.doc.version, key, fitted };
    if (!plan) return false;
    return fitted === same ? 'fitted' : 'matched';
  }

  /** Does a step Clean Up Reaction would lay out (the selected ones, else all) have a structure in it (what Lock Structures holds)? */
  reactionHoldsStructures(only?: SchemeParts): boolean {
    return cleanUpMovesStructures(this.doc, this.fullMeasure(), only ? this.selectedSteps() : this.stepsToLay(), this.heldOrAny, only);
  }

  /** The last Clean Up Reaction left a step as it is because of a locked figure (what it says when nothing else changed). */
  reactionHeld = false;
  /** The last Clean Up or Clean Up Reaction left the scheme as it is, since a structure would have come to lie inside repeat brackets that aren't its own. */
  schemeHeld = false;

  /** The last Clean Up Reaction: which steps, and whether it fitted each arrow to its own text. */
  private reactionCycle: { version: number; key: string; fitted: boolean } | null = null;
  private stepsKey(steps: number[] | undefined): string { return steps ? [...steps].sort((a, b) => a - b).join(',') : 'all'; }

  /**
   * Is a scheme what Smart Clean is for: a reaction step or a resonance arrow among what is
   * selected (an arrow, or a structure in its step), or anywhere in the drawing with nothing selected?
   */
  schemeInContext(): boolean {
    const straight = (id: number) => { const r = this.doc.arrows.get(id); return !!r && !isHidden(r) && !r.sweep && !r.bez?.length && (isReactionArrow(r) || isSequenceArrow(r)); };
    const steps = this.hasSelection() ? this.selectedSteps() ?? [] : [...this.doc.arrows.keys()];
    return steps.some((id) => {
      if (!straight(id)) return false;
      const q = this.reactionRoles(id) ?? this.sequenceRoles(id);
      return !!q && (q.reactants.length > 0 || q.products.length > 0 || (this.sel.arrows.has(id) && q.above.length + q.below.length > 0));
    });
  }

  /** What Lock Structures holds of what Smart Clean would tidy with no structure selected: 'all' of it, the 'scheme' with structures drawn since left to tidy, or null. */
  smartCleanHeld(): 'all' | 'scheme' | null {
    if (!this.structuresLocked || this.sel.atoms.size) return null;
    const free = this.wholeDrawingFragments().length > 0, scheme = this.schemeInContext();
    if (scheme && this.reactionHoldsStructures()) return free && !this.hasSelection() ? 'scheme' : 'all';
    return free || scheme ? null : 'all';
  }

  /**
   * Smart Clean on a scheme: the structures tidied and the scheme laid out (as Clean Up Structure);
   * pressed again straight away, each arrow fits its own text, then they match again (as Clean Up
   * Reaction). 'tidied', the Clean Up Reaction result, or false when there was nothing to change.
   */
  smartCleanScheme(seeds: Map<number, Vec>[] = []): 'tidied' | 'matched' | 'fitted' | false {
    const key = this.stepsKey(this.stepsToLay());
    const c = this.reactionCycle;
    this.bracketsHeld = false;
    if (c && c.version === this.doc.version && c.key === key) return this.cleanUpReaction();
    const tidied = this.cleanUp(seeds);
    if (!tidied || tidied === 'kept' || tidied === 'brackets') return this.cleanUpReaction();
    // (pressed again: the arrows fit their text, rather than stepping through other layouts)
    this.cleanCycle = null;
    this.reactionCycle = { version: this.doc.version, key, fitted: false };
    return 'tidied';
  }

  /**
   * Arrange the selected scheme (or the whole drawing) in one go: in a line, in rows, as a
   * snake, down the page, round a catalytic cycle, or as a branching tree. Selected structures
   * that aren't in a step yet are joined on with new arrows. False when it can't be done, 'locked'
   * when that is because of a locked item, which stays with the steps that lead to it.
   */
  arrangeScheme(opts: ArrangeOptions): boolean | 'unchanged' | 'locked' {
    const m = this.fullMeasure();
    // (a layout moves structures: none moves through Lock Structures; a scheme of text alone has none to move)
    if (this.structuresLocked && this.arrangeHoldsStructures()) return false;
    const s = this.sel;
    const scope = { atoms: s.atoms, captions: s.captions, shapes: s.shapes, arrows: s.arrows };
    const plan = planArrange(this.doc, m, { ...scope, unlocked: true }, opts);
    if (!plan) return planArrange(this.doc, m, scope, opts) ? 'locked' : false;
    const top = this.doc.topStep;
    const mark = (): SelMark => ({ kind: 'sel', sel: copySel(this.sel) });
    const before = mark();
    const made = applyArrange(this.doc, m, plan);
    // (laid out that way already: no undo step was made, so there is none to take back)
    if (this.doc.topStep === top) return 'unchanged';
    for (const id of made) this.sel.arrows.add(id);
    // (what was selected comes back on Undo, not only what moved: the dialog lays the same things out another way)
    this.doc.markStep(before, mark());
    this.changed();
    return true;
  }

  /** Does what Arrange Scheme would lay out (the selected scheme, else the whole drawing's) have a structure in it (what Lock Structures holds)? */
  arrangeHoldsStructures(): boolean {
    const s = this.sel;
    const { nodes, links } = readScheme(this.doc, this.fullMeasure(), { atoms: s.atoms, captions: s.captions, shapes: s.shapes, arrows: s.arrows });
    return [...nodes.flatMap((n) => n.items), ...links.flatMap((l) => [...l.above, ...l.below, ...l.inside])].some((it) => it.atoms.some(this.heldOrAny));
  }

  /** The selected structures (any atom of one picks it all), in reading order: the species for a new catalytic cycle. */
  selectedStructures(): { atoms: number[] }[] {
    const its = this.schemeItems().filter((it) => it.atoms.some((a) => this.sel.atoms.has(a)));
    return readingOrder(its, this.doc.style.bondLength).map((it) => ({ atoms: it.atoms }));
  }

  /** A ready-made cycle drawn on a page of its own, in this drawing's style (the Smart Scheme gallery's pictures). */
  cyclePreview(spec: CycleSpec, look: CycleLook): Doc {
    const tmp = new Doc();
    tmp.style = { ...this.doc.style };
    tmp.textStyles = this.doc.textStyles;
    tmp.edit('Preview', () => { buildCycle(tmp, this.pageMeasure(tmp), spec, look, { x: 0, y: 0 }, []); });
    return tmp;
  }

  /**
   * The Smart Scheme gallery's Cycle layout and ready-made cycles: draw the cycle with its middle
   * at `at`, the selected structures (if any) standing for the first loop's species. The new
   * cycle is selected.
   */
  insertCycle(spec: CycleSpec, look: CycleLook, at: Vec, page?: { w: number; h: number }, exact = false): void {
    // (a ready-made cycle takes as many as its first loop has places for; the rest stay where they
    // are, outside the cycle, and are said to)
    const picked = this.selectedStructures(), room = spec.loops[0].stations.length;
    const stations = picked.slice(0, room), over = picked.length - stations.length;
    let smart: number | null = null;
    this.doc.edit('Catalytic Cycle', () => {
      const made = buildCycle(this.doc, this.fullMeasure(), spec, look, at, stations, this.sel.captions);
      // drawn round selected structures it stays put; otherwise it goes beside what is there
      smart = this.cycleSmart(made, stations.flatMap((st) => st.atoms), look, [], [], stations.length || exact ? undefined : () => this.moveClear(page, undefined, true));
    });
    if (smart !== null) this.selectOnly({ kind: 'shape', id: smart });
    this.changed();
    if (over) this.onNotice(`This cycle has places for ${room} structures, so ${over} of the ${picked.length} selected ${over === 1 ? 'was' : 'were'} left out. The Catalytic Cycle layout makes a place for each.`);
  }

  /**
   * A cycle just drawn (with these structures as species, and extra text or pictures that go
   * with it) made a Smart Scheme: one object, laid out round a loop. `place` moves it first,
   * selected. Call inside an edit.
   */
  private cycleSmart(made: { captions: number[]; arrows: number[] }, atoms: number[], look: CycleLook, captions: number[], shapes: number[], place?: () => void): number | null {
    this.sel = emptySel();
    for (const a of atoms) this.sel.atoms.add(a);
    for (const a of this.sel.atoms) for (const b of this.doc.adj.get(a) ?? []) this.sel.bonds.add(b);
    for (const id of [...made.captions, ...captions]) this.sel.captions.add(id);
    for (const id of made.arrows) this.sel.arrows.add(id);
    for (const id of shapes) this.sel.shapes.add(id);
    place?.();
    for (const r of this.doc.arrows.values()) if (r.reagentFor !== undefined && this.sel.arrows.has(r.reagentFor)) this.sel.arrows.add(r.id);
    return makeSmart(this.doc, this.fullMeasure(), this.sel, { layout: 'cycle', ...(look.anticlockwise ? { anticlockwise: true } : {}), ...(look.reagentArrows ? { reagentArrows: true } : {}) });
  }

  /** Where the mouse is on the drawing, or null when it is somewhere else (a menu, a panel). */
  get mouseOnPage(): Vec | null {
    return this.pointerInside && this.pointerCame ? { ...this.pointer } : null;
  }

  /** An empty title or text placeholder of a slide: only its prompt shows, so what is put down needn't keep clear of its box. */
  private onlyPrompt(id: number): boolean {
    const c = this.doc.captions.get(id);
    return !!c?.ph && isEmptyText(c);
  }

  /**
   * Move what was just pasted (the selection) the least it takes to sit clear of everything
   * else, so pasting twice doesn't stack one copy on the other. `onto`: no place was chosen for it
   * (it is in the middle of the window), so it goes wholly on one page first. Call inside an edit.
   */
  placeClear(page?: { w: number; h: number }, onto = false): void {
    const doc = this.doc, m = this.measure();
    if (onto) this.ontoPage(page);
    const mine = withFrameContents(doc, this.sel);
    const own = selectionBox(doc, mine, m), b = own && this.withPairs(own, mine.shapes);
    if (!b) return;
    const others = emptySel();
    for (const id of doc.atoms.keys()) if (!mine.atoms.has(id)) others.atoms.add(id);
    for (const id of doc.captions.keys()) if (!mine.captions.has(id) && !this.onlyPrompt(id)) others.captions.add(id);
    for (const id of doc.arrows.keys()) if (!mine.arrows.has(id)) others.arrows.add(id);
    for (const id of doc.shapes.keys()) if (!mine.shapes.has(id)) others.shapes.add(id);
    // (a group counts as one thing, so a copy of it is told by its whole box)
    const boxes = joinGroups(doc, units(doc, others, m)).map((u) => this.withPairs(u.box, u.shapes));
    const gap = doc.style.bondLength;
    let t = this.clearMove(b, boxes, gap, page);
    // (no clear spot near, on a full slide: never exactly over a copy put there before, a step down and to the right of it instead)
    if (!t.x && !t.y) t = clearOfCopies(b, boxes, gap / 2, this.roomFor(b, page));
    // (what was there before stays: a table or diagram pasted over its original doesn't take the original's structures along)
    const stay = new Set([...doc.atoms.keys()].filter((id) => !this.sel.atoms.has(id)));
    if (t.x || t.y) this.moveSelection(t.x, t.y, stay);
  }

  /** Where something put down there may go: on the slide, or on a drawing inside the page grid's fixed edges. */
  private roomFor(b: Rect, page?: { w: number; h: number }): Room | undefined {
    const walls = page ? null : this.walls?.();
    return page ?? (walls ? insetWalls(walls, PASTE_MARGIN, b) : undefined);
  }

  /** The least move that takes `b` clear of `boxes` (clearOffset), staying on the page of the grid it is on when that has room, and always inside the fixed edges. */
  private clearMove(b: Rect, boxes: readonly Rect[], gap: number, page?: { w: number; h: number }): Vec {
    const own = !page && this.doc.page && this.walls?.() ? pageCell(this.doc.page, b) : null;
    if (own) { const t = clearOffset(b, boxes, gap, insetWalls(own, PASTE_MARGIN, b)); if (t.x || t.y) return t; }
    return clearOffset(b, boxes, gap, this.roomFor(b, page));
  }

  /** Move the selection, put down where the window's middle happens to be, wholly onto one page of the page grid. */
  private ontoPage(page?: { w: number; h: number }): void {
    const b = !page && this.doc.page && this.walls?.() ? this.movingBox([]) : null;
    if (!b) return;
    const d = ontoOnePage(this.doc.page!, b);
    if (d.x || d.y) this.moveSelection(d.x, d.y, new Set([...this.doc.atoms.keys()].filter((id) => !this.sel.atoms.has(id))));
  }

  /**
   * Where a new object w × h goes beside the structure holding atom `atom` (Electron Count's
   * Insert as Table): right of the structure's drawn box, labels included, else below it, clear
   * of everything else and on the page when there is one (spotBeside). Its top-left corner.
   */
  spotBesideStructure(atom: number, w: number, h: number, page?: { w: number; h: number }): Vec | null {
    const doc = this.doc, m = this.measure();
    if (!doc.atoms.has(atom)) return null;
    const mine = emptySel();
    for (const id of doc.fragmentOf(atom)) { mine.atoms.add(id); for (const b of doc.adj.get(id) ?? []) mine.bonds.add(b); }
    const b = selectionBox(doc, mine, m);
    if (!b) return null;
    const others = emptySel();
    for (const id of doc.atoms.keys()) if (!mine.atoms.has(id)) others.atoms.add(id);
    for (const id of doc.captions.keys()) if (!this.onlyPrompt(id)) others.captions.add(id);
    for (const id of doc.arrows.keys()) others.arrows.add(id);
    for (const id of doc.shapes.keys()) others.shapes.add(id);
    return spotBeside(b, w, h, units(doc, others, m).map((u) => u.box), doc.style.bondLength, this.roomFor({ x1: 0, y1: 0, x2: w, y2: h }, page));
  }

  /**
   * Move what was just put down (the selection) off whatever else is on the page, the least it
   * takes (beside the nearest free gap, not past the whole drawing), then bring it into view.
   * `onto`: as placeClear's.
   * Call inside an edit.
   */
  private moveClear(page?: { w: number; h: number }, stay?: ReadonlySet<number>, onto = false): void {
    const doc = this.doc, m = this.measure();
    if (onto) this.ontoPage(page);
    // (what stays is no part of what moves, so it is what the selection moves clear of)
    const mine = withFrameContents(doc, this.sel, stay);
    const others = emptySel();
    for (const id of doc.atoms.keys()) if (!mine.atoms.has(id)) others.atoms.add(id);
    for (const id of doc.captions.keys()) if (!mine.captions.has(id) && !this.onlyPrompt(id)) others.captions.add(id);
    for (const id of doc.arrows.keys()) if (!mine.arrows.has(id)) others.arrows.add(id);
    for (const id of doc.shapes.keys()) if (!mine.shapes.has(id)) others.shapes.add(id);
    const own = selectionBox(doc, mine, m), b = own && this.withPairs(own, mine.shapes);
    if (!b) return;
    const gap = doc.style.bondLength;
    const boxes = units(doc, others, m).map((u) => this.withPairs(u.box, u.shapes));
    const hit = (o: Rect) => b.x1 < o.x2 && o.x1 < b.x2 && b.y1 < o.y2 && o.y1 < b.y2;
    let go = this.clearMove(b, boxes, gap, page);
    if (!go.x && !go.y && boxes.some(hit)) {
      // no free gap near: past everything else (to the right, or below when that runs off the page)
      const o = selectionBox(doc, others, m)!;
      const room = this.roomFor(b, page), r = room && roomBox(room);
      const over = (t: Vec) => !r ? 0 : Math.max(0, r.x1 - (b.x1 + t.x)) + Math.max(0, b.x2 + t.x - r.x2) + Math.max(0, r.y1 - (b.y1 + t.y)) + Math.max(0, b.y2 + t.y - r.y2);
      const tries = [{ x: o.x2 + gap - b.x1, y: 0 }, { x: 0, y: o.y2 + gap - b.y1 }, { x: o.x1 - gap - b.x2, y: 0 }, { x: 0, y: o.y1 - gap - b.y2 }];
      go = tries.reduce((best, t) => (over(t) < over(best) ? t : best));
      // on a page too full for it, as near that side as the page allows (it may overlap a little)
      if (r) {
        go.x = Math.min(Math.max(go.x, r.x1 - b.x1), r.x2 - b.x2);
        go.y = Math.min(Math.max(go.y, r.y1 - b.y1), r.y2 - b.y2);
      }
    }
    if (go.x || go.y) this.moveSelection(go.x, go.y, stay);
    this.showBox({ x1: b.x1 + go.x, y1: b.y1 + go.y, x2: b.x2 + go.x, y2: b.y2 + go.y });
  }

  /** Scroll (not zoom) so a box of the drawing is on screen: centred on it when any of it is out of view. */
  private showBox(box: Rect): void {
    const r = this.r;
    if (!r.width || !r.height) return;
    const v = r.visibleRect(-12);
    if (box.x1 >= v.x1 && box.x2 <= v.x2 && box.y1 >= v.y1 && box.y2 <= v.y2) return;
    const s = r.view.scale;
    r.view.ox = r.width / 2 - ((box.x1 + box.x2) / 2) * s;
    r.view.oy = r.height / 2 - ((box.y1 + box.y2) / 2) * s;
    this.requestScene();
  }

  /** What Number Compounds would replace that may not be a compound's number, with these choices (numberConflicts): asked about first. */
  numberConflicts(opts: NumberOptions): NumberConflict[] {
    const plan = planNumbers(this.doc, this.fullMeasure(), this.sel.atoms, opts);
    // (roman numerals that would run out number nothing)
    return (opts.style === 'roman' || opts.style === 'ROMAN') && plan.last > ROMAN_MOST ? [] : numberConflicts(this.doc, plan, opts);
  }

  /**
   * Number Compounds: a bold number under each selected structure (or every structure), in
   * scheme order. Numbers already under a structure are changed in place. Returns how many.
   */
  numberCompounds(opts: NumberOptions & { bold?: boolean; align?: boolean }): number | 'past-roman' {
    const doc = this.doc;
    const m = this.fullMeasure();
    const plan = planNumbers(doc, m, this.sel.atoms, opts);
    if (!plan.labels.length) return 0;
    // (roman numerals stop at MMMCMXCIX: nothing is numbered rather than some past it)
    if ((opts.style === 'roman' || opts.style === 'ROMAN') && plan.last > ROMAN_MOST) return 'past-roman';
    const bold = opts.bold ?? fullLook(doc.style, 'label').bold;
    const made: number[] = [];
    // (the yields to go below the numbers put above them)
    const moved: { number: number; under: TextsUnder; from?: number }[] = [];
    doc.edit('Number Compounds', () => {
      // the Bold box is the drawing style's ID label bold
      if (bold !== fullLook(doc.style, 'label').bold) {
        const idLook = { ...doc.style.idLook };
        if (bold === USUAL.label.bold) delete idLook.bold; else idLook.bold = bold;
        doc.setStyle({ ...doc.style, idLook: Object.keys(idLook).length ? idLook : undefined });
      }
      for (const l of plan.labels) {
        for (const id of l.drop ?? []) { this.sel.captions.delete(id); doc.removeCaption(id); }
        if (l.caption !== undefined) {
          const c = doc.captions.get(l.caption)!;
          // changed in place, and tied to its structure from now on
          const attach = c.attach ?? attachWhereItIs(doc, c, new Set(l.item.atoms), m, 'label') ?? undefined;
          doc.updateCaption(c.id, { runs: [{ ...c.runs[0], text: l.text, bold: bold || undefined }], attach });
          made.push(c.id);
          if (l.under && !l.under.fixed) moved.push({ number: c.id, under: l.under, from: m.captionBox(doc.captions.get(c.id)!).y2 });
          continue;
        }
        // centred under the structure and tied to it
        const c = doc.addCaption({ ...lookCaption(doc, 'label', l.item.atoms, [{ text: l.text }]), x: l.at.x, y: l.at.y });
        placeAttached(doc, c, m);
        if (placeNumber(doc, c.id, l.under, !!opts.above, m)) moved.push({ number: c.id, under: l.under! });
        this.sel.captions.add(c.id);
        made.push(c.id);
        // an arrow leaving from under the structure starts below the new number instead
        const nb = this.r.captionBox(doc.captions.get(c.id)!);
        const pad = 0.2 * doc.style.bondLength;
        const room = { x1: nb.x1 - pad, y1: nb.y1 - pad, x2: nb.x2 + pad, y2: nb.y2 + pad };
        for (const r of doc.arrows.values()) {
          if (isCurved(r)) continue;
          const t = exitParam(r.tail, r.head, room), h = exitParam(r.head, r.tail, room);
          const cut = (from: Vec, to: Vec, k: number) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
          const tail = t > 0 ? cut(r.tail, r.head, t) : r.tail, head = h > 0 ? cut(r.head, r.tail, h) : r.head;
          if ((t > 0 || h > 0) && dist(tail, head) > doc.style.bondLength) doc.updateArrow(r.id, { tail, head });
        }
      }
      if (opts.align ?? true) alignNumbers(doc, made, m);
      // (texts under a number that was there make room only where lining up the row moved it down)
      for (const { number, under, from } of moved) if (from === undefined || m.captionBox(doc.captions.get(number)!).y2 > from + 0.01) moveBelow(doc, under, number, m);
    });
    this.changed();
    return plan.labels.length;
  }

  /**
   * Aromatic rings in the selection (or the whole drawing) drawn with circles, or back as
   * alternating double bonds when they already have circles. Says what it did, or null.
   */
  /**
   * Fold the selected group into one label with this name (it keeps its chemistry: the name
   * becomes a nickname for the group). `builtIn` is the built-in names that mean this group, and
   * `checked` whether they were found (false when the engine couldn't say). Returns a problem to tell
   * the person, or null.
   */
  contractLabel(name: string, builtIn: string[] = [], checked = true): string | null {
    const doc = this.doc;
    const g = selectedGroup(doc, this.sel.atoms);
    if ('error' in g) return g.error;
    // (its SMILES has no stereo marks and its drawn atoms go: refused rather than lost)
    const lost = groupStereoLoss(doc, this.sel.atoms) ?? repeatLoss(doc, this.sel.atoms);
    if (lost) return lost;
    const label = name.trim();
    if (!label) return 'Type a name for the label.';
    // a built-in nickname is fine when the selection is that group (Ph, TBS, Boc), not otherwise
    const same = builtIn.includes(label);
    // (when the names couldn't be checked, a built-in name is neither accepted nor called another group's)
    if (isBuiltInNickname(label) && !same && !checked) return `Could not check whether “${label}” is the name of this group (the chemistry engine did not answer). Try again, or choose another name.`;
    if (isBuiltInNickname(label) && !same) return `“${label}” is already an abbreviation for a different group${builtIn.length ? ` (this one is ${builtIn.slice(0, 3).join(', ')})` : ''}. Choose another name.`;
    // (an element's symbol, with its hydrogens or not, is that element wherever it is typed: O, NH2)
    if (!same && typedElement(label)) return `“${label}” is read as an element, alone or with its hydrogens. Choose another name.`;
    // (NC is the isocyano group's own formula: that group may be written so, no other)
    if (isReservedNickname(label) && !same && !(label === 'NC' && g.smiles.includes('[C-]'))) return `“${label}” is ${label === 'NC' ? 'a formula' : 'an element\'s symbol'}. Choose another name.`;
    // (a name of the person's own or a file's, for another group: labels with it would change, here, in another drawing or on a slide)
    const taken = !same && Object.hasOwn(NICKNAMES, label) ? NICKNAMES[label] : undefined;
    if (taken !== undefined && !sameNicknameSmiles(taken, g.smiles)) {
      return `“${label}” is already an abbreviation for a different group. Choose another name, or change it with Define Abbreviation first.`;
    }
    // (one a file brought is the person's own from now on: another file's group of that name doesn't take its place)
    if (!same) addNicknames({ [label]: taken ?? g.smiles });
    // (an attachment point selected with it stays, the group's own as well as another structure's)
    const ids = [...this.sel.atoms].filter((id) => id !== g.start && doc.atoms.has(id) && !doc.atoms.get(id)!.attach);
    doc.edit('Contract Label', () => {
      // the signs the group's other atoms had (the ⊖ of a nitro group's O⁻, a radical's dot) go
      // with them: stuck to one, or nearest one of them (not a neighbour outside the group)
      const SIGNS = ['CirclePlus', 'CircleMinus', 'Plus', 'Minus', 'RadicalCation', 'RadicalAnion', 'Electron', 'LonePair', 'LonePairBar'];
      const gone = new Set<number>();
      for (const id of ids) { const a = doc.atoms.get(id); if (a) for (const s of ownSymbols(doc, a, SIGNS)) gone.add(s.id); }
      for (const id of marksOf(doc, new Set(ids))) gone.add(id);
      for (const id of gone) doc.removeShape(id);
      for (const id of ids) doc.removeAtom(id);
      // the group's SMILES holds the first atom's charge and isotope already, so the atom keeps
      // neither (nor a sign showing the charge, an H-Dot, a stereo mark or label marks, which the
      // new label has no use for); expanding it again would count the charge twice (a charge-separated NO2 as NO2+).
      // A radical isn't in the SMILES, so it stays on the atom, with its dots.
      const start = doc.atoms.get(g.start);
      if (start) {
        // (its own signs only: one nearer the neighbour outside the group is the neighbour's)
        for (const s of ownSymbols(doc, start, ['CirclePlus', 'CircleMinus', 'Plus', 'Minus'])) doc.removeShape(s.id);
        // (a radical cation's •+ gives way to a plain radical dot where it was)
        for (const s of ownSymbols(doc, start, ['RadicalCation', 'RadicalAnion'])) {
          doc.removeShape(s.id);
          doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: s.x1, y1: s.y1, x2: s.x1, y2: s.y1, ...(s.color ? { color: s.color } : {}), ...(s.pin ? { pin: makePin(doc, 'atom', [g.start], { x: s.x1, y: s.y1 }) ?? undefined } : {}) });
        }
        // (and the old label's marks, its characters' look, which belong to other text)
        doc.updateAtom(g.start, { charge: 0, hideCharge: undefined, isotope: 0, hDot: undefined, enhStereo: undefined, labelMarks: undefined });
      }
      this.applyLabel(g.start, label);
      doc.updateAtom(g.start, { group: g.smiles });
    });
    this.r.invalidate(doc);
    this.sel = emptySel();
    this.sel.atoms.add(g.start);
    this.changed();
    return null;
  }

  /** Show or hide the terminal methyls (CH3 or Me, as chosen) of the selection, or of the whole drawing. */
  toggleChainEnds(): string {
    let r = { count: 0, shown: false };
    // (nothing selected: the structures that are shown, not one hidden in the Selection Pane)
    const ids = this.sel.atoms.size ? this.sel.atoms : this.shownAtoms();
    // (an empty list would mean every atom, the hidden ones too)
    if (!this.sel.atoms.size && ![...ids].length) return this.structuresLocked ? LOCKED_WHY : 'No chain ends here: a chain end is a plain carbon with one bond.';
    this.doc.edit('Show/Hide Terminal Methyls', () => { r = toggleChainEndLabels(this.doc, ids, this.options.methylStyle); });
    if (!r.count) return 'No chain ends here: a chain end is a plain carbon with one bond.';
    this.changed();
    const how = this.options.methylStyle === 'Me' ? 'Me' : 'CH₃';
    return r.shown ? `${how} written out at ${r.count} chain end${r.count > 1 ? 's' : ''}.` : 'Chain ends back to plain lines.';
  }

  /** Write terminal methyls as CH3 or Me from now on, and rewrite the ones already shown in the selection (or the whole drawing). */
  setMethylStyle(style: MethylStyle, chosen?: Iterable<number>): number {
    this.options.methylStyle = style;
    // (nothing selected: the structures that are shown; none shown, nothing to rewrite, as an empty list means every atom)
    // (nor do atoms deleted since they were chosen stand for every atom)
    const ids = [...(chosen ?? (this.sel.atoms.size ? this.sel.atoms : this.shownAtoms()))].filter((id) => this.doc.atoms.has(id));
    if (!ids.length) return 0;
    let n = 0;
    this.doc.edit(`Terminal Methyls as ${style === 'CH3' ? 'CH₃' : style}`, () => { n = setMethylStyle(this.doc, ids, style); });
    if (n) this.changed();
    return n;
  }

  /** Hide the H atoms that don't matter, or draw the selected atoms' hydrogens as atoms. */
  toggleHydrogens(): string {
    // (nothing selected: the structures that are shown, never one hidden in the Selection Pane; an empty list would mean every atom)
    const picked = this.sel.atoms.size > 0;
    const ids = picked ? [...this.sel.atoms] : this.shownAtoms();
    if (!ids.length) return this.structuresLocked && !picked ? LOCKED_WHY : WHY.hydrogens;
    let r = { removed: 0, added: 0 };
    // (with nothing selected only the H atoms that don't matter are hidden, as before: none are drawn)
    this.doc.edit('Show/Hide Explicit Hydrogens', () => {
      if (picked) { r = toggleExplicitHydrogens(this.doc, ids); return; }
      const gone = removableHydrogens(this.doc, ids);
      for (const h of gone) this.doc.removeAtom(h);
      r = { removed: gone.length, added: 0 };
    });
    if (!r.removed && !r.added) return picked ? 'These atoms have no hydrogens to draw.' : WHY.hydrogens;
    this.sel = emptySel();
    this.changed();
    return r.removed ? `${r.removed} H atom${r.removed > 1 ? 's' : ''} hidden (those on wedges, charged, on heteroatoms or with an arrow or symbol stuck to them are kept).` : r.added > 1 ? `${r.added} hydrogens drawn as atoms.` : '1 hydrogen drawn as an atom.';
  }

  /**
   * Show/Hide Lone Pairs: draws the lone pairs missing from the selected atoms (or from the whole drawing), or with
   * none missing takes them away, but for one an arrow starts from. Gives what it did.
   */
  toggleLonePairs(): string {
    const doc = this.doc, picked = this.sel.atoms.size > 0;
    const ids = (picked ? [...this.sel.atoms] : this.shownAtoms()).filter((id) => atomPickable(doc, id));
    if (!ids.length) return this.structuresLocked && !picked ? LOCKED_WHY : WHY.pairs;
    const missing = ids.filter((id) => pairsMissing(doc, id) > 0);
    const all = new Set(ids), arrows = [...doc.arrows.values()];
    const drawn = missing.length ? [] : [...doc.shapes.values()].filter((s) => isLonePair(s) && !isHidden(s) && all.has(pairOwner(doc, s) ?? -1));
    const gone = drawn.filter((s) => !arrowFromPair(doc, s, arrows));
    if (!missing.length && !gone.length) return drawn.length ? 'Every lone pair here has an arrow starting from it, so none were hidden.' : picked ? 'These atoms have no lone pairs to draw.' : WHY.pairs;
    let added = 0;
    doc.edit('Show/Hide Lone Pairs', () => {
      const bare = gone.map((s) => pairOwner(doc, s)!);
      for (const s of gone) doc.removeShape(s.id);
      // (with the labels measured however many atoms are selected: measure() leaves them out for a big selection)
      const m = this.fullMeasure();
      // (and the charges that made way for the pairs go back in their labels)
      chargesBack(doc, m, bare);
      for (const id of missing) added += drawPairs(doc, m, id, pairsMissing(doc, id)).length;
      if (missing.length) chargesByAtoms(doc, m, missing);
    });
    this.changed();
    const kept = drawn.length - gone.length;
    return added ? (added === 1 ? '1 lone pair drawn.' : `${added} lone pairs drawn.`)
      : `${gone.length} lone pair${gone.length > 1 ? 's' : ''} hidden${kept ? ` (${kept === 1 ? 'one with an arrow is' : `${kept} with arrows are`} kept)` : ''}.`;
  }

  toggleAromaticCircles(): string | null {
    const doc = this.doc;
    const bonds = new Set(this.sel.bonds);
    for (const id of this.sel.atoms) for (const b of doc.adj.get(id) ?? []) bonds.add(b);
    // (nothing selected: the rings of the structures that are shown, never one hidden in the Selection Pane; an empty set would mean every ring)
    if (!bonds.size) {
      for (const id of this.shownAtoms()) for (const b of doc.adj.get(id) ?? []) bonds.add(b);
      if (!bonds.size) return this.structuresLocked ? LOCKED_WHY : null;
    }
    let msg: string | null = null;
    // (undone as the command is named)
    doc.edit('Aromatic Rings: Circle or Kekulé', () => {
      const n = circleRings(doc, bonds);
      if (n > 0) { msg = n === 1 ? 'Ring drawn with a circle.' : `${n} rings drawn with circles.`; return; }
      const failed = { rings: 0 };
      const k = kekulize(doc, bonds, failed);
      // (a ring system with no pattern keeps its circles while the others get double bonds)
      const kept = failed.rings > 0 ? ` ${failed.rings === 1 ? 'One ring keeps its circle' : `${failed.rings} rings keep their circles`}: no alternating double bonds fit.` : '';
      msg = k > 0 ? (k === 1 ? 'Ring drawn with double bonds.' : `${k} rings drawn with double bonds.`) + kept : k < 0 ? 'These rings can\'t be given alternating double bonds.' : null;
    });
    if (msg) this.changed();
    return msg;
  }

  /**
   * Where crossing bonds are drawn bring the selected bonds in front of (or behind) the bonds they
   * cross, or one step either way: the bond behind gets a gap. False when no bond is selected,
   * 'none' when none of the selected bonds crosses another bond.
   */
  setBondLayer(how: 'front' | 'back' | 'forward' | 'backward'): boolean | 'none' {
    const doc = this.doc;
    const ids = [...this.sel.bonds].filter((id) => doc.bonds.has(id));
    if (!ids.length) return false;
    const picked = new Set(ids);
    const crossing = new Map(ids.map((id) => [id, crossingBonds(doc, doc.bonds.get(id)!).filter((o) => !picked.has(o.id))]));
    if (![...crossing.values()].some((c) => c.length)) return 'none';
    let hi = -Infinity, lo = Infinity;
    for (const b of doc.bonds.values()) { const l = bondLayer(b); hi = Math.max(hi, l); lo = Math.min(lo, l); }
    // the selected bonds keep their order among themselves
    const order = ids.sort((a, b) => bondLayer(doc.bonds.get(a)!) - bondLayer(doc.bonds.get(b)!) || a - b);
    const label = { front: 'Bring to Front', back: 'Send to Back', forward: 'Bring Forward', backward: 'Send Backward' }[how];
    doc.edit(label, () => {
      if (how === 'front' || how === 'back') {
        order.forEach((id, i) => doc.updateBond(id, { z: how === 'front' ? hi + 1 + i : lo - order.length + i }));
      } else {
        // one step: just past the nearest bond it crosses in that direction (between it and the next)
        const up = how === 'forward';
        for (const id of up ? [...order].reverse() : order) {
          const me = bondLayer(doc.bonds.get(id)!);
          const ls = crossing.get(id)!.map(bondLayer).filter((l) => (up ? l > me : l < me)).sort((a, b) => (up ? a - b : b - a));
          if (!ls.length) continue;
          const past = ls.find((l) => l !== ls[0]);
          doc.updateBond(id, { z: past === undefined ? ls[0] + (up ? 1 : -1) : (ls[0] + past) / 2 });
        }
      }
      // the bonds crossing them are redrawn too (their gaps change)
      for (const c of crossing.values()) for (const o of c) doc.updateBond(o.id, {});
    });
    this.changed();
    return true;
  }

  /**
   * Bring the selected objects (shapes, pictures, tables, whole structures, text and arrows) in
   * front of everything else, or send them behind, or one step either way (issue #406). False when
   * no whole object is selected.
   */
  setObjectLayer(how: StackMove): boolean {
    const label = { front: 'Bring to Front', back: 'Send to Back', forward: 'Bring Forward', backward: 'Send Backward' }[how];
    let done = false;
    this.doc.edit(label, () => { done = restackObjects(this.doc, this.sel, how); });
    if (done) this.changed();
    return done;
  }

  /** The next free compound number in this drawing. */
  nextCompoundNumber(): number {
    return nextCompound(this.doc, this.fullMeasure());
  }

  /** The scheme items the selection covers (whole structures, captions and pictures). */
  pickedItems(): Item[] {
    const find = this.schemeFinder();
    const picked: Item[] = [];
    const add_ = (ref: string) => { const it = find(ref); if (it && !picked.includes(it)) picked.push(it); };
    for (const id of this.sel.atoms) add_('a' + id);
    for (const id of this.sel.captions) add_('c' + id);
    for (const id of this.sel.shapes) add_('s' + id);
    return picked;
  }

  /**
   * Give the selected things (other than the arrow) a role in the selected arrow's step by hand,
   * or ('none') take them out of it. The roles are then kept as they are.
   */
  setReactionRole(arrowId: number, role: Role | 'results' | 'none'): boolean {
    return this.setItemsRole(arrowId, this.pickedItems(), role);
  }

  /**
   * Give these things a role in an arrow's step by hand ('results': text below it marked as its
   * Results line; 'none': out of the step), in one undo step. The step's other roles stay as they
   * are now, and from then on all its roles are kept as set, saved with the file.
   */
  setItemsRole(arrowId: number, picked: Item[], role: Role | 'results' | 'none'): boolean {
    const r = this.doc.arrows.get(arrowId);
    const roles = this.reactionRoles(arrowId);
    if (!r || !roles || !picked.length) return false;
    const find = this.schemeFinder();
    const mine = new Set(picked.map((it) => it.ref)); // (by ref: the things may be from before the last change)
    const next: StepRoles = { reactants: [], products: [], above: [], below: [], plusses: [...(roles.plusses ?? [])], ...(roles.inside ? { inside: [...roles.inside] } : {}), manual: true };
    const others = (ref: string) => { const it = find(ref); return !it || !mine.has(it.ref); };
    for (const k of ROLES) next[k] = roles[k].filter(others);
    next.plusses = next.plusses!.filter(others);
    const into: Role | null = role === 'none' ? null : role === 'results' ? 'below' : role;
    if (into) for (const it of picked) (it.plus && (into === 'reactants' || into === 'products') ? next.plusses! : next[into]).push(it.ref);
    this.doc.edit('Set Role', () => {
      this.doc.updateArrow(arrowId, { step: next });
      // text set as the Results line is marked so; set as anything else, it is plain text again
      for (const it of picked) {
        const c = it.caption !== undefined ? this.doc.captions.get(it.caption) : undefined;
        if (!c) continue;
        if (role === 'results' && !c.results) this.doc.updateCaption(c.id, { results: true });
        else if (role !== 'results' && c.results) this.doc.updateCaption(c.id, { results: undefined });
      }
    });
    this.changed();
    return true;
  }

  /** A role's name over a structure was clicked (while roles show): main.ts opens its menu there. */
  onRoleTag: (arrowId: number, item: Item, clientX: number, clientY: number) => void = () => {};
  /** Where the role names are drawn now (drawing coordinates), for clicking. */
  private roleTags: { arrow: number; item: Item; box: Rect }[] = [];

  /** The role name at p that a click would open, if any (none over another structure or text). */
  private roleTagAt(p: Vec): { arrow: number; item: Item } | null {
    const tag = this.roleTags.find((t) => p.x >= t.box.x1 && p.x <= t.box.x2 && p.y >= t.box.y1 && p.y <= t.box.y2);
    if (!tag) return null;
    const h = this.hitTestNow(p);
    const ref = h?.kind === 'atom' ? 'a' + h.id : h?.kind === 'bond' ? 'a' + this.doc.bonds.get(h.id)?.a1 : h?.kind === 'caption' ? 'c' + h.id : null;
    // (a box or frame drawn round the scheme doesn't count: only a structure or text)
    if (ref && this.schemeFinder()(ref) !== tag.item) return null;
    return tag;
  }
  private roleTagHover = false;

  /**
   * The steps a thing can be given a role in, for its right-click menu: those it is in now, the
   * arrow last selected on its own, or else the reaction arrow nearest it (within a few bond
   * lengths). Each with its number in its scheme.
   */
  roleStepsFor(picked: Item[]): { arrow: number; n: number; role: Role | 'results' | null }[] {
    if (!picked.length) return [];
    const steps = this.allSteps();
    const find = this.schemeFinder();
    const number = stepNumbers(steps, find);
    const mine = new Set(picked.map((it) => it.ref));
    const out: { arrow: number; n: number; role: Role | 'results' | null }[] = [];
    const roleIn = (roles: StepRoles): Role | 'results' | null => {
      for (const k of ROLES) {
        const here = roles[k].map(find).filter((it): it is Item => !!it && mine.has(it.ref));
        if (here.length) return k === 'below' && here.every((it) => it.caption !== undefined && this.doc.captions.get(it.caption)?.results) ? 'results' : k;
      }
      return null;
    };
    steps.forEach(({ arrow, roles }, i) => { const role = roleIn(roles); if (role) out.push({ arrow: arrow.id, n: number[i], role }); });
    const add_ = (id: number) => {
      if (out.some((x) => x.arrow === id)) return;
      const i = steps.findIndex((x) => x.arrow.id === id);
      const roles = i >= 0 ? steps[i].roles : this.reactionRoles(id);
      if (!roles) return;
      out.push({ arrow: id, n: i >= 0 ? number[i] : 0, role: roleIn(roles) });
    };
    // how far an arrow is from the things (box to box)
    const box = picked.reduce((b, it) => ({ x1: Math.min(b.x1, it.box.x1), y1: Math.min(b.y1, it.box.y1), x2: Math.max(b.x2, it.box.x2), y2: Math.max(b.y2, it.box.y2) }), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
    const away = (r: Arrow) => {
      const ab = { x1: Math.min(r.tail.x, r.head.x), y1: Math.min(r.tail.y, r.head.y), x2: Math.max(r.tail.x, r.head.x), y2: Math.max(r.tail.y, r.head.y) };
      return Math.hypot(Math.max(0, ab.x1 - box.x2, box.x1 - ab.x2), Math.max(0, ab.y1 - box.y2, box.y1 - ab.y2));
    };
    const bond = this.doc.style.bondLength;
    // the arrow last selected on its own, when it is near (not one in another scheme)
    const last = this.lastRoleArrow !== null ? this.doc.arrows.get(this.lastRoleArrow) : undefined;
    if (last && away(last) <= 6 * bond) add_(last.id);
    if (!out.length) {
      // the nearest reaction arrow, within four bond lengths of the things
      let best: { id: number; d: number } | null = null;
      for (const r of this.doc.arrows.values()) {
        if (!isShownStep(this.doc, r)) continue;
        const d = away(r);
        if (d <= 4 * bond && (!best || d < best.d)) best = { id: r.id, d };
      }
      if (best) add_(best.id);
    }
    return out.sort((a, b) => a.n - b.n);
  }

  /** The reaction arrow last selected on its own: right-click ▸ Set Role offers its step. */
  lastRoleArrow: number | null = null;

  // ---- Link Steps in Order: click a scheme's structures and arrows in reading order

  /** The structures and arrows clicked so far, in order, while linking (null when not). */
  linking: { seq: ({ arrow: number } | { item: Item })[]; version: number } | null = null;
  /** Told as the sequence grows or shrinks (its length). */
  onLinking: (count: number) => void = () => {};
  /** Told when linking ends: how many steps were set, or null when it was canceled. */
  onLinked: (steps: number | null) => void = () => {};

  startLinking(): void {
    this.stopFocalPick();
    this.clearSelection();
    this.linking = { seq: [], version: this.doc.version };
    this.r.overlay.style.cursor = 'crosshair';
    this.requestOverlay();
    this.onLinking(0);
  }

  /** What a click at p would add: a reaction arrow, or a structure, caption or picture. */
  private linkTokenAt(p: Vec): { arrow: number } | { item: Item } | null {
    const h = this.hitTestNow(p);
    if (h?.kind === 'arrow') { const r = this.doc.arrows.get(h.id); return r && isStepArrow(this.doc, r) ? { arrow: h.id } : null; }
    const find = this.schemeFinder();
    const ref = h?.kind === 'atom' ? 'a' + h.id : h?.kind === 'bond' ? 'a' + this.doc.bonds.get(h.id)?.a1 : h?.kind === 'caption' ? 'c' + h.id : h?.kind === 'shape' ? 's' + h.id : null;
    const it = ref ? find(ref) : this.schemeItems().find((x) => x.atoms.length && p.x >= x.box.x1 && p.x <= x.box.x2 && p.y >= x.box.y1 && p.y <= x.box.y2);
    return it ? { item: it } : null;
  }

  /**
   * Is linking still on the drawing it began on? An edit, Undo or another tab while linking ends
   * it, setting nothing (what was clicked may be gone or moved).
   */
  private linkingCurrent(): boolean {
    if (!this.linking) return false;
    if (this.linking.version === this.doc.version) return true;
    this.stopLinking(false);
    return false;
  }

  private linkAt(p: Vec): void {
    if (!this.linkingCurrent()) return;
    const l = this.linking!;
    const t = this.linkTokenAt(p);
    if (!t) return;
    const last = l.seq[l.seq.length - 1];
    // (the same thing twice in a row, or two arrows with nothing between, adds nothing)
    if (last && ('arrow' in t ? 'arrow' in last && last.arrow === t.arrow : 'item' in last && last.item.ref === t.item.ref)) return;
    if (last && 'arrow' in t && 'arrow' in last) return;
    l.seq.push(t);
    this.onLinking(l.seq.length);
    this.requestOverlay();
  }

  /**
   * End Link Steps in Order: with `apply`, each arrow clicked gets what was clicked before it (back
   * to the arrow before) as its starting materials and what was clicked after it as its products,
   * the text and structures over and under it as worked out from where they sit; all kept as set by
   * hand, in one undo step. Returns how many steps were set.
   */
  stopLinking(apply: boolean): number {
    const l = this.linking;
    if (!l) return 0;
    if (l.version !== this.doc.version) apply = false;
    this.linking = null;
    this.r.overlay.style.cursor = '';
    const steps = apply ? linkedSteps(l.seq) : [];
    const bond = this.doc.style.bondLength;
    const items = this.schemeItems();
    const find = itemFinder(items);
    const set: [number, StepRoles][] = [];
    const chain = new Set(l.seq.flatMap((x) => ('item' in x ? [x.item.ref] : [])));
    const free = (refs: string[]) => refs.filter((ref) => { const it = find(ref); return !!it && !chain.has(it.ref); });
    const uniq = (refs: string[]) => refs.filter((ref, i) => refs.findIndex((x) => (find(x) ?? x) === (find(ref) ?? ref)) === i);
    for (const st of steps) {
      const r = this.doc.arrows.get(st.arrow);
      if (!r || (!st.before.length && !st.after.length)) continue;
      // what is over and under the arrow: as it has it now (set by hand, or kept from a file),
      // and what is stacked there as worked out, none of it clicked into the sequence
      const now = interpretArrow(r, items, bond);
      const cur = this.reactionRoles(r.id);
      // + signs clicked go with the + signs, not the starting materials or products
      const side = (its: Item[]) => its.filter((it) => !it.plus).map((it) => it.ref);
      const plusses = uniq([...st.before, ...st.after].filter((it) => it.plus).map((it) => it.ref).concat(free(now.plusses ?? [])));
      set.push([r.id, {
        reactants: side(st.before), products: side(st.after),
        above: uniq(free([...(cur?.above ?? []), ...now.above])), below: uniq(free([...(cur?.below ?? []), ...now.below])),
        plusses, ...(cur?.inside?.length ? { inside: [...cur.inside] } : {}), manual: true,
      }]);
    }
    if (set.length) {
      this.doc.edit('Link Steps in Order', () => { for (const [id, step] of set) this.doc.updateArrow(id, { step }); });
      this.changed();
    }
    this.requestOverlay();
    this.onLinked(apply ? set.length : null);
    return set.length;
  }

  /** The sequence clicked so far: a numbered dot on each thing, joined by a dashed line. */
  private drawLinking(ctx: CanvasRenderingContext2D, px: number): void {
    const l = this.linking;
    if (!l || !l.seq.length) return;
    const at = (t: { arrow: number } | { item: Item }): Vec | null => {
      if ('arrow' in t) { const r = this.doc.arrows.get(t.arrow); return r ? { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 } : null; }
      return { x: (t.item.box.x1 + t.item.box.x2) / 2, y: (t.item.box.y1 + t.item.box.y2) / 2 };
    };
    const pts = l.seq.map(at);
    ctx.save();
    ctx.strokeStyle = ROLE_BADGE;
    ctx.lineWidth = 1.5 * px;
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    pts.forEach((p, i) => { if (p) (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${10 * px}px system-ui, sans-serif`;
    pts.forEach((p, i) => {
      if (!p) return;
      ctx.fillStyle = ROLE_BADGE;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i + 1), p.x, p.y + 0.5 * px);
    });
    ctx.restore();
  }

  /** Forget roles chosen by hand (or read from a file): they are worked out from where things sit again. */
  resetReactionRoles(arrowId: number): void {
    if (!this.doc.arrows.get(arrowId)?.step) return;
    this.doc.edit('Reset to Automatic', () => this.doc.updateArrow(arrowId, { step: undefined }));
    this.changed();
  }

  /** Select everything in an arrow's step with the given role. */
  selectRole(arrowId: number, role: Role): void {
    const roles = this.reactionRoles(arrowId);
    if (!roles) return;
    const find = this.schemeFinder();
    this.clearSelection();
    for (const ref of roles[role]) {
      const it = find(ref);
      if (!it) continue;
      for (const a of it.atoms) this.sel.atoms.add(a);
      for (const b of this.doc.bonds.values()) if (it.atoms.includes(b.a1)) this.sel.bonds.add(b.id);
      if (it.caption !== undefined) this.sel.captions.add(it.caption);
      if (it.shape !== undefined) this.sel.shapes.add(it.shape);
    }
    this.changed();
  }

  /** Move the selection a few points (the arrow keys). False with nothing selected. */
  nudge(dx: number, dy: number): boolean {
    if (!this.hasSelection()) return false;
    // a curved arrow's handle or join that was pressed moves on its own
    const a = this.activePoint();
    if (a) {
      this.doc.edit('Nudge', () => this.putPath(a.r, dragPathPoint(a.pts, a.i, add(a.pts[a.i], { x: dx, y: dy }))));
      this.changed();
      return true;
    }
    const walls = this.walls?.(), b = walls && this.movingBox();
    if (walls && b) ({ x: dx, y: dy } = clampMove(b, { x: dx, y: dy }, walls));
    if (!dx && !dy) return true;
    this.doc.edit('Nudge', () => this.moveSelection(dx, dy));
    this.changed();
    return true;
  }

  /**
   * Show a carbon's one hydrogen as an H-Dot (toward the viewer) or H-Dash (away), the mark it has
   * already taking it off again. Says why, and changes nothing, on an atom that can't take one.
   */
  markH(id: number, mark: 'dot' | 'dash'): boolean {
    const a = this.doc.atoms.get(id);
    if (!a) return false;
    // (a mark left on an atom that can't have one now, bonded again since, comes off with either)
    // (a carbon that writes its own hydrogen keeps a mark it has, so the other mark replaces it)
    const off = !!a.hDot && (a.hDot === mark || !canMarkH(this.doc, id, true));
    if (!off && !canMarkH(this.doc, id, !!a.hDot)) {
      // (a bold, hashed, dashed or wavy bond with no narrow end describes the atom it starts at: the other one can take the mark)
      const other = [...(this.doc.adj.get(id) ?? [])].map((bid) => this.doc.bonds.get(bid)!)
        .filter((b) => !isWedge(b.display) && stereoAnchor(this.doc, b) === id && canMarkH(this.doc, b.a1 === id ? b.a2 : b.a1))
        // (and only where this atom could with the bond plain: not a carbon with four bonds, or a nitrogen)
        .find((b) => { const plain = new Doc(); plain.loadFrom(this.doc); plain.bulk(() => plain.updateBond(b.id, { display: 'solid' })); return canMarkH(plain, id); });
      this.onNotice(other ? 'The bold, hashed, dashed or wavy bond here already describes this carbon\'s configuration. Put the H-Dot or H-Dash on the carbon at the other end of that bond, or make the bond plain first.'
        : 'H-Dot and H-Dash go on a carbon with three single bonds and one hydrogen, such as a ring-fusion carbon, with no wedge, bold, hashed, dashed or wavy bond of its own.');
      return false;
    }
    this.doc.edit(off ? 'Remove H-Dot or H-Dash' : mark === 'dot' ? 'H-Dot' : 'H-Dash', () => this.doc.updateAtom(id, { hDot: off ? undefined : mark }));
    this.lastEdited = id;
    this.changed();
    return true;
  }

  /**
   * Right-click > Attachment Point, and the attachment point tools: make an atom a point of
   * attachment of this kind (a wavy bond, a star, a numbered diamond or a polymer bead), or a plain
   * carbon again (null; `whole`, as the tools and the key toggle it: a point they or the menu put on
   * a new bond goes with that bond). An atom at the end of a single bond becomes the point itself; an atom with
   * more bonds (a ring carbon), one on its own, or an N, O or other atom with a hydrogen to give up
   * gets a new bond out to one, so the point sits right on it. False when nothing changed.
   */
  setAttachPoint(id: number, kind: AttachKind | null, whole = false): boolean {
    const a = this.doc.atoms.get(id);
    if (!a || a.multi) return false;
    if (kind === null && !a.attach) return false;
    if (kind && this.noRoomForPoint(id)) return false;
    let at = id;
    this.doc.edit(kind ? 'Attachment Point' : 'Remove Attachment Point', () => { at = this.putAttachPoint(id, kind, whole); });
    this.selectOnly({ kind: 'atom', id: at });
    this.changed();
    return true;
  }

  /** The points of attachment put on a new bond, which the tools and the key take off with it. */
  // (by the drawing the document holds now: another tab's atoms can have the same numbers)
  // (with what the atom it hangs on was, and the label it was left with, to give its hydrogen back)
  private readonly ownBondPoints = new WeakMap<object, { byPoint: Map<number, number>; was: Map<string, Partial<Atom>> }>();

  /** Whether a point of attachment would be one bond too many for this atom: says so. */
  private noRoomForPoint(id: number): boolean {
    const doc = this.doc, a = doc.atoms.get(id)!;
    if (a.attach) return false;
    const less = a.label ? labelLessOneH(a.label, a.z) : null;
    // (a contracted group, or a label whose H can't be taken out of the text)
    if (a.label && (a.group ? !!less || labelKeepsNH(a.label) : !less && labelKeepsNH(a.label))) { this.onNotice('Expand this label first, then put the attachment point on its nitrogen.'); return true; }
    // one hydrogen by the valence rule for a plain atom (or its element with hydrogens, NH3+); for a label with groups
    // (NBoc, BocN), whether it can take one bond more
    const element = !a.label || labelHydrogens(labelWithoutCharge(a.label, a.z), a.z) !== null;
    const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b) && !otherIsMetal(doc, b, id))
      .reduce((sum, b) => sum + (b.order >= 2 ? b.order : 1), 0);
    // (an atom at the end of a double bond, a C=O's oxygen, too: as the point it would leave the double bond going to it)
    const full = !a.radical && (doc.degree(id) > 1 || bonds > 1) && ((element && !less && (a.z === 6 || a.z === 7 || a.z === 8) && implicitHydrogens(a.z, doc.valenceSum(id), ionCharge(a)) <= 0)
      || (!!a.label && (!element || !!less) && labelOverValent(less?.label ?? a.label, bonds + 1, chargeBeside(less ? { ...a, label: less.label } : a)).length > 0));
    // (nor the S of a C=S, nor an oxygen double-bonded to a metal)
    const ends = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
    const noH = full || (!a.radical && element && !less && ends.length === 1 && ends[0].order >= 2 && implicitHydrogens(a.z, ends[0].order, ionCharge(a)) <= 0);
    if (noH) this.onNotice('This atom has no hydrogen for an attachment point to replace.');
    return noH;
  }

  /** The way a new bond from an atom goes that ends clear of every drawn atom: the usual one where it does, else the nearest to it; the usual one again where none does. */
  private freeWay(id: number): Vec {
    const doc = this.doc, a = doc.atoms.get(id)!, L = bondLength(doc, a), usual = sproutDir(doc, id), at = angleOf(usual);
    const room = (d: Vec, apart: number) => !doc.atomsNear(add(a, mul(d, L)), 0.45 * L).some((x) => x.id !== id && atomDrawn(doc, x.id))
      && doc.neighbors(id).every((n) => dot(norm(sub(n, a)), d) < Math.cos((apart * Math.PI) / 180));
    if (room(usual, 0)) return usual;
    // (30° or more from the bonds it has)
    for (let turn = 15; turn <= 180; turn += 15) for (const side of [1, -1]) {
      const d = fromAngle(at + (side * turn * Math.PI) / 180);
      if (room(d, 30)) return d;
    }
    return usual;
  }

  /**
   * Make an atom a point of attachment, or a plain carbon again, as setAttachPoint says, inside an
   * edit (the atom is not a multicentre point). Gives the atom that is the point now.
   */
  private putAttachPoint(id: number, kind: AttachKind | null, whole = false): number {
    const doc = this.doc, a = doc.atoms.get(id)!;
    const look = (at: number, num?: number): Partial<Atom> => kind === 'Numbered'
      ? { attach: 'Unspecified', attachNum: num ?? nextNumber(doc, at, (x) => (x.attach ? x.attachNum : undefined)) }
      : { attach: kind!, attachNum: undefined };
    // (an OH or NH2 stays, bonded to the point: making it the point would take the O or N out of the drawing)
    // (nor an NHBoc or BocHN; an OMe or NO2 has no hydrogen to give up, so becomes the point as a carbon does)
    const less = a.label && !a.group ? labelLessOneH(a.label, a.z) : null;
    const keepsAtom = less?.group || (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return b.order >= 2 && !outsideValence(b); }) || (a.z !== 6 && a.z !== 0 && (a.label ? !!less : implicitHydrogens(a.z, doc.valenceSum(id), a.charge) > 0));
    // (the points this program made of an atom's hydrogens: which atom each is on, and what each atom
    // was before a point took a hydrogen, looked up by what the point left it as, so that taking one
    // away gives a hydrogen back whichever point goes and whatever has been undone since)
    const own = this.ownBondPoints.get(doc.contentsKey) ?? { byPoint: new Map<number, number>(), was: new Map<string, Partial<Atom>>() };
    this.ownBondPoints.set(doc.contentsKey, own);
    const leftAs = (at: number, of: Pick<Atom, 'label' | 'z'>, point?: number): string => `${point ?? ''}|${at}:${of.z}:${of.label ?? ''}`;
    const plain: Partial<Atom> = { z: 0, label: null, charge: 0, fileLabel: false, isotope: 0 };
    if (kind === null) {
      if (whole && own.byPoint.has(id) && doc.degree(id) === 1) {
        const [host] = doc.neighbors(id);
        // (with several points on one atom, each took a hydrogen in turn, NH3+ to NH2+ to NH+: what
        // comes back is what the atom was when it stood as it stands now, so one hydrogen comes back
        // whichever of the points is taken away)
        // (and first what it was when this very point was put on it as it stands now: another put on since and undone,
        // with the H-Dot made an H-Dash in between, says nothing of it)
        const back = own.was.get(leftAs(host.id, host, id)) ?? own.was.get(leftAs(host.id, host));
        doc.removeAtom(id);
        // (the hydrogen it took the place of comes back, unless the atom was changed since)
        if (back && host.charge === back.charge) doc.updateAtom(host.id, back);
        return host.id;
      }
      doc.updateAtom(id, { attach: undefined, attachNum: undefined, z: 6 });
    }
    else if (a.attach) doc.updateAtom(id, look(id, a.attach === 'Unspecified' || a.attach === 'Diamond' ? a.attachNum : undefined));
    else if (doc.degree(id) === 1 && !keepsAtom && !doc.neighbors(id).some((n) => n.attach)) { own.byPoint.delete(id); doc.updateAtom(id, { ...plain, ...look(id) }); }
    else {
      // (always an atom of its own: never one of another structure that happens to be where it lands)
      const was: Partial<Atom> = { label: a.label, z: a.z, charge: a.charge, fileLabel: a.fileLabel, hByRule: a.hByRule, ringH: a.ringH, labelMarks: a.labelMarks, hDot: a.hDot };
      const t = sprout(doc, id, 1, 'solid', 0, this.freeWay(id), () => false);
      doc.updateAtom(t.id, { ...plain, ...look(t.id) });
      // (the new bond takes one of the hydrogens the label shows)
      if (less && a.z === 6 && !less.group) doc.updateAtom(id, { label: less.label, fileLabel: false, hByRule: undefined });
      else if (less) this.applyLabel(id, less.label);
      if (less && was.labelMarks) doc.updateAtom(id, { labelMarks: marksWithout(was.label!, was.labelMarks, doc.atoms.get(id)!.label) });
      const { label, z } = doc.atoms.get(id)!;
      own.byPoint.set(t.id, id);
      own.was.set(leftAs(id, { label, z }), was);
      own.was.set(leftAs(id, { label, z }, t.id), was);
      return t.id;
    }
    return id;
  }

  /**
   * Make the selection bigger or smaller about its middle: positions, bond lengths, labels and
   * line widths together (captions keep their font size). False with nothing selected.
   * `about`: the point that stays put instead, during a drag of a group's handle.
   */
  scaleSelection(f: number, about?: Vec): boolean {
    const b = this.selBox();
    if (!b || !this.hasSelection() || !(f > 0) || f === 1) return false;
    const doc = this.doc, s = withFrameContents(this.doc, this.sel);
    const c = about ?? { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    const at = (p: Vec): Vec => add(c, mul(sub(p, c), f));
    // (with the structures' repeat brackets, picked or not)
    const shapes = new Set([...s.shapes, ...repeatBracketsOf(doc)(s.atoms)]);
    // (which table cell each structure scaled is in: a row of text doesn't grow with the table, so a structure
    // is put back in its own cell of the scaled table, with the text and arrows beside it there, not left in the one its place then falls in)
    const layoutOf = (t: NonNullable<Shape['table']>) => this.r.tableLayout(t), m = this.fullMeasure();
    const inTables = [...doc.shapes.values()].filter((sh) => sh.kind === 'table').map((sh) => ({ id: sh.id, cells: new Map([...tableCells(doc, sh, layoutOf)].filter(([, f]) => [...f].every((id) => s.atoms.has(id)))), extras: cellExtras(doc, sh, layoutOf, s.captions, s.arrows, m) }));
    const was = new Map([...s.atoms].flatMap((id) => { const a = doc.atoms.get(id); return a ? [[id, { x: a.x, y: a.y }] as const] : []; }));
    // (repeat brackets made bigger can come to reach round an atom of a structure beside theirs)
    const held = [...shapes].some((id) => doc.shapes.get(id)?.repeat) ? bracketedCopy(doc, s.atoms) : null;
    // (and a structure made bigger or smaller can come into the brackets of one that isn't)
    const beside: Doc[] = [], seen = new Set<number>();
    let read: ReturnType<typeof readRepeats> | undefined;
    if (s.atoms.size && doc.shapes.size > shapes.size) for (const g of keptRepeatGroups(doc)) {
      if (!g.inner.length || shapes.has(g.label.id) || shapes.has(g.other.id) || g.inner.every((id) => seen.has(id) || looseH(doc, id))) continue;
      const whole = doc.fragmentOf(g.inner.find((id) => !seen.has(id) && !looseH(doc, id))!), copy = bracketedCopy(doc, whole, read ??= readRepeats(doc));
      for (const id of whole) seen.add(id);
      if (copy) beside.push(copy);
    }
    doc.edit('Scale', () => {
      for (const id of s.atoms) {
        const a = doc.atoms.get(id);
        if (!a) continue;
        // (a 3-D place kept with it grows or shrinks with it too)
        const q = a.xyz && at({ x: a.xyz[0], y: a.xyz[1] });
        doc.updateAtom(id, { ...at(a), s: (a.s ?? 1) * f, ...(a.marginWidth !== undefined ? { marginWidth: a.marginWidth * f } : {}), ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2] * f] as [number, number, number] } : {}), ...(a.depth !== undefined ? { depth: a.depth * f } : {}), ...nudgeOver(a, at), ...scaleOwnLabels(a, f) });
      }
      for (const bd of doc.bonds.values()) {
        if (s.atoms.has(bd.a1) && s.atoms.has(bd.a2)) doc.updateBond(bd.id, { s: (bd.s ?? 1) * f, ...scaleOwnWidths(bd, f), ...scaleOwnLabels(bd, f) });
      }
      for (const id of s.captions) {
        const cap = doc.captions.get(id);
        if (cap) doc.updateCaption(id, at(cap));
      }
      for (const id of s.arrows) {
        const r = doc.arrows.get(id);
        if (!r) continue;
        // its own line widths and spacings grow with it too
        const own: Partial<Arrow> = {};
        for (const k of ['lineWidth', 'boldWidth', 'hashSpacing', 'shaftSpacing'] as const) if (r[k] !== undefined) own[k] = r[k]! * f;
        // (an end stuck to atoms resized with it stays stuck where it was put: see mapPin)
        doc.updateArrow(id, { tail: at(r.tail), head: at(r.head), headLength: r.headLength * f, headWidth: r.headWidth * f, ...own, ...(r.pin ? { pin: mapArrowPins(r.pin, at, s.atoms) } : {}) });
      }
      for (const id of shapes) {
        const sh = doc.shapes.get(id);
        if (!sh) continue;
        const p1 = at({ x: sh.x1, y: sh.y1 }), p2 = at({ x: sh.x2, y: sh.y2 });
        // (a rounded box's corners and a frame's gap round its contents grow with it too; coordinators #932, from #905)
        doc.updateShape(id, { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, ...(sh.lineWidth !== undefined ? { lineWidth: sh.lineWidth * f } : {}), ...(sh.poly ? { poly: sh.poly.map(at) } : {}), ...(sh.pin ? { pin: mapPin(sh.pin, at, s.atoms) } : {}),
          ...(sh.radius !== undefined || sh.rounded ? { radius: (sh.radius ?? 6 * doc.style.lineWidth) * f } : {}), ...(sh.frame ? { frame: { ...sh.frame, padX: sh.frame.padX * f, padY: sh.frame.padY * f } } : {}),
          ...scaleShapeData(sh, f), ...(sh.table ? { table: scaleTableByHand(sh.table, f, layoutOf(sh.table)) } : {}) });
        // (and a line of ink's thickness, which is in its outline)
        const line = inkLine(sh);
        if (line) doc.updateShape(id, inkWidthPatch(doc.shapes.get(id)!, line.width * f));
        const t = doc.shapes.get(id)!.table;
        if (t) { const lay = layoutOf(t); doc.updateShape(id, { x2: p1.x + lay.width, y2: p1.y + lay.height }); }
      }
      for (const { id, cells, extras } of inTables) putInCells(doc, doc.shapes.get(id)!, cells, extras, was, at, m, layoutOf);
      if (held) keepRepeats(doc, held);
      for (const d of beside) keepRepeats(doc, d);
    });
    if (!about) this.changed();
    return true;
  }

  /** The typical bond length in the selection (for the Scale window), in points. */
  selectionBondLength(): number | null {
    const ls: number[] = [];
    for (const b of this.doc.bonds.values()) {
      if (!this.sel.atoms.has(b.a1) || !this.sel.atoms.has(b.a2)) continue;
      ls.push(dist(this.doc.atoms.get(b.a1)!, this.doc.atoms.get(b.a2)!));
      if (ls.length > 2000) break;
    }
    // (a bond between atoms drawn on top of each other, or all but, has no length to go by)
    return typicalLength(ls, TINY_BOND * this.doc.style.bondLength);
  }

  /**
   * ChemDraw's Ctrl+arrow: a reaction arrow 90 pt long beside the selection, then a copy of the
   * selection past its head, which becomes the selection (so pressing it again carries on).
   */
  reactionStep(dir: 'right' | 'left' | 'down' | 'up'): boolean {
    const b = this.selBox(true);
    if (!b || !this.hasSelection()) return false;
    const GAP = 7.6, LENGTH = 90;
    const v = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, down: { x: 0, y: 1 }, up: { x: 0, y: -1 } }[dir];
    const c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    // (a bond Shift+clicked out of the selection is not copied past the arrow, as Copy leaves it)
    // (with the chiral flag and signs stuck to it, as Copy takes them, but not the text tied to it: a compound's number or name is not the next one's)
    const sel = this.copySelection();
    const part = copiedDrawing(this.doc, { ...this.copyTargets(sel), captions: sel.captions });
    const pb = part.bounds();
    // (the arrow starts past the flag and signs too, and the copy's are past its head)
    const all = pb ? { x1: Math.min(b.x1, pb.x1), y1: Math.min(b.y1, pb.y1), x2: Math.max(b.x2, pb.x2), y2: Math.max(b.y2, pb.y2) } : b;
    const edge = v.x ? { x: v.x > 0 ? all.x2 : all.x1, y: c.y } : { x: c.x, y: v.y > 0 ? all.y2 : all.y1 };
    const tail = add(edge, mul(v, GAP));
    const head = add(tail, mul(v, LENGTH));
    const shift = mul(v, 2 * GAP + LENGTH + (v.x ? all.x2 - all.x1 : all.y2 - all.y1));
    this.doc.edit('Reaction Step', () => {
      this.addArrow(tail, head);
      if (pb) this.sel = insertDrawing(this.doc, part, add({ x: (pb.x1 + pb.x2) / 2, y: (pb.y1 + pb.y2) / 2 }, shift));
    });
    this.changed();
    return true;
  }

  /** Select the next (or previous) structure, in the order they were drawn (Tab, Shift+Tab). */
  selectNextStructure(step: 1 | -1): boolean {
    // (no structure can be picked through Lock Structures but those drawn since)
    // (not a hidden or locked figure's structures, which a click passes through: figureHeld; nor a structure of a
    // ChemDraw object hidden in the Selection Pane: it can't be picked, so Delete or a move after Tab never reaches
    // what isn't shown)
    const held = figureHeld(this.doc).locked.atoms;
    const frags = this.doc.fragments().filter((f) => ![...f].some((id) => { if (held.has(id) || this.lockHolds(id)) return true; const a = this.doc.atoms.get(id); return !!a && oleHidden(a); }));
    if (!frags.length) return false;
    const cur = frags.findIndex((f) => [...this.sel.atoms].some((id) => f.has(id)));
    const i = cur < 0 ? (step > 0 ? 0 : frags.length - 1) : (cur + step + frags.length) % frags.length;
    this.selectFragment(frags[i].values().next().value!, false);
    this.tabPicked = [...this.sel.atoms].sort((a, b) => a - b).join(',');
    return true;
  }

  /**
   * Ctrl+J: join the two selected atoms, or the two selected bonds, into one (the smaller
   * structure moves). False when the selection isn't two atoms or two bonds.
   */
  join(): boolean {
    const s = this.sel;
    const bonds = [...s.bonds];
    // two bonds: their four atoms are selected too, so look at the bonds first
    const loose = [...s.atoms].filter((id) => ![...s.bonds].some((bid) => { const b = this.doc.bonds.get(bid); return b && (b.a1 === id || b.a2 === id); }));
    let ok = false;
    if (bonds.length === 2 && !loose.length) {
      this.doc.edit('Join', () => { ok = joinBonds(this.doc, bonds[0], bonds[1]); });
    } else if (s.atoms.size === 2 && !bonds.length) {
      const [a, b] = [...s.atoms];
      this.doc.edit('Join', () => {
        const kept = joinAtoms(this.doc, a, b);
        ok = kept !== null;
        if (kept !== null) this.sel = { ...emptySel(), atoms: new Set([kept]) };
      });
    }
    if (!ok) return false;
    if (bonds.length === 2) this.sel = emptySel();
    this.changed();
    return true;
  }

  // ------------------------------------------------------------------ keyboard

  /** Space is down: while drawing a bond or an arrow, it frees the angle as Alt does (for where the system takes Alt + drag, as many Linux desktops do). */
  private spaceHeld = false;

  /** A bond or arrow being drawn, whose angle Alt (or Space) frees from its steps however late it is pressed, or a chain, which it draws in 15° steps. */
  private freeAngleTool(d: Drag): boolean {
    return d.mode === 'draw' && d.button === 0 && (this.tool.kind === 'bond' || this.tool.kind === 'arrow' || this.tool.kind === 'chain');
  }

  /**
   * Alt or Space pressed or let go while drawing a bond, an arrow or a chain: the angle is freed (or snaps
   * again) at once, without waiting for the pointer to move. Returns whether the key was used.
   * The Alt key's default is stopped, so Windows doesn't take it for the window menu, and letting
   * it go doesn't send the keys to the menu bar.
   */
  private freeAngleKey(e: KeyboardEvent): boolean {
    // Space let go anywhere (in a text box, or while the drawing was paused) is no longer held
    if (e.type === 'keyup' && e.code === 'Space') this.spaceHeld = false;
    if (this.paused) return false;
    const target = e.target as HTMLElement | null;
    if (boxKeepsKey(target, e)) return false;
    const space = e.code === 'Space';
    if (space) this.spaceHeld = e.type === 'keydown';
    if (e.key !== 'Alt' && !space) return false;
    const d = this.drag;
    // (over an atom whose lone pair Alt lets go round it: the key is for that, not the window's menu)
    if (!d && e.key === 'Alt' && this.pointerInside && this.pairGhosts(this.pointer, true)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.setMods({ altKey: e.type === 'keydown', shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }, false);
      this.requestOverlay(e.timeStamp);
      return true;
    }
    if (!d || !this.freeAngleTool(d)) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    d.alt = e.altKey || (e.key === 'Alt' && e.type === 'keydown') || this.spaceHeld;
    if (e.key === 'Alt' && e.type === 'keyup') d.alt = this.spaceHeld;
    // the key stops here, so the hints beside the pointer learn of it here too
    this.setMods(e, false);
    this.requestOverlay(e.timeStamp);
    return true;
  }

  /** True when this editor lives inside a modal/settings dialog (such as the Keyboard Shortcuts demo canvas). */
  allowDialogHost = false;

  private onKey(e: KeyboardEvent): void {
    if (this.paused) return;
    const target = e.target as HTMLElement;
    if (boxKeepsKey(target, e)) return;
    const inOwnDialogHost = this.allowDialogHost && (this.pointerInside || (target instanceof Node && this.host.contains(target)));
    if (e.defaultPrevented || (!inOwnDialogHost && keyNotForPage(e, '.menu, .flyout, #backstage'))) return;
    // (Esc in a ribbon group dropped down from its button puts the group away, not the selection)
    if (e.key === 'Escape' && target?.closest?.('.rb-popped, .rb-folded')) return;
    // (Esc, Delete and Backspace in a floating box, a ribbon box's or a text box's drop-down, a ribbon
    // fly-out menu (Align), a ribbon group dropped down from its button, the Assistant, the NMR Spectrum
    // window, the template window or the reference list belong to that window, not the selection; Undo, Copy and tool keys still work there)
    if ((e.key === 'Escape' || e.key === 'Delete' || e.key === 'Backspace') && target?.closest?.('.float-box, .cr-pop, .cb-pop, .ai-bar, .rb-fly-menu, .rb-popped, .nmr-spec-win, .template-window, .refs-box')) return;
    // (and Delete and Backspace in any other pop-up on the page: Shape Styles, a color menu, Insert ▸ Shapes, Scheme
    // Format, a pane's settings, a right-click menu; Esc there is the pop-up's own business, each closes on it)
    if ((e.key === 'Delete' || e.key === 'Backspace') && !inOwnDialogHost) {
      const pop = target?.closest?.('[role="dialog"], [role="menu"]');
      if (pop && !pop.contains(this.host)) return;
      // (nor after a blank part of a floating window was clicked, which leaves the focus on the page)
      if (floatingWindowInUse()) return;
    }
    const chord = chordOf(e);
    if (!chord) return;
    if (this.focalPicking && chord === 'Escape') { e.preventDefault(); this.stopFocalPick(); return; }
    if (this.linking && this.linkingCurrent()) {
      if (chord === 'Escape') { e.preventDefault(); this.stopLinking(false); return; }
      if (chord === 'Enter') { e.preventDefault(); this.stopLinking(true); return; }
      if (chord === 'Backspace' || chord === 'Delete') { e.preventDefault(); this.linking.seq.pop(); this.onLinking(this.linking.seq.length); this.requestOverlay(); return; }
    }
    // Tab while a template is held: the next way it can go
    if ((chord === 'Tab' || chord === 'Shift+Tab') && this.cycleTemplate(chord === 'Tab' ? 1 : -1)) { e.preventDefault(); return; }
    // in the middle of a drag (its step still open), commands wait: Undo or a tab switch now
    // would act on a half-made change
    // (the pen and the ink eraser from the press on: it can be held still)
    if ((this.drag?.moved || this.drag?.mode === 'ink' || this.drag?.mode === 'ink-erase') && chord !== 'Escape' && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); return; }
    // Tab moves on through the window's buttons unless the drawing has the keys (or the mouse)
    if (/^(Shift\+)?Tab$/.test(chord) && !this.pointerInside && target !== this.r.overlay) return;
    // drawing a curved arrow through points: Enter ends it, Backspace takes back a point, Esc stops
    if (this.routeKey(chord) || this.penKey(chord)) { e.preventDefault(); return; }
    // a selected cyclohexane: Tab through its shapes (flat, chair, flipped chair, boat); on a chair
    // with substituents Tab and ] walk it round, [ walks it back, and Shift+Tab flips it; \ goes
    // between flat and chair
    const ringStep = this.pointerInside || target === this.r.overlay ? this.ringKey(chord) : null;
    if (ringStep) { e.preventDefault(); this.say(this.ringStep(ringStep)); return; }
    // on a focused button or menu, Enter, Space and Tab do their usual jobs (unless the mouse
    // is over the drawing: then they are drawing keys, as in ChemDraw)
    if (!this.pointerInside && target && target !== document.body && target !== this.r.overlay && /^(Shift\+)?(Enter|Space|Tab)$/.test(chord)) return;
    if (chord === 'Escape') {
      this.keyHot = null;
      // in the middle of a drag: it is called off, and what it moved goes back (as in Office and ChemDraw)
      if (this.drag?.moved || this.drag?.mode === 'ink' || this.drag?.mode === 'ink-erase') {
        // (a right-button pan called off: the menu event its release brings still doesn't open the menu)
        if (this.drag.button === 2) { this.rightDragged = true; this.pendingContext = null; }
        this.abandonPress();
        this.showPointer(e.ctrlKey || e.metaKey);
        this.requestOverlay();
        return;
      }
      if (this.cropping !== null) { this.cropping = null; this.requestOverlay(); this.onChange(); return; }
      // (Esc puts the pen down, as in Office)
      if (this.tool.kind === 'ink') { this.setTool('select'); return; }
      this.clearSelection();
      return;
    }
    const hs = this.hotspot();
    // Space: from the keyboard highlight, or from part of one structure selected (a clicked atom
    // or bond), to its whole molecule, selected; Tab always goes on to the next molecule (from the
    // highlighted one); Enter: back from a selected molecule to the highlight on it (the atom last
    // drawn), as on the cheat sheet
    if ((chord === 'Space' || chord === 'Tab') && this.keyHot && hs && (hs.kind === 'atom' || hs.kind === 'bond')) {
      e.preventDefault();
      this.keyHot = null;
      // (a highlight on what has since been hidden, Selection Pane, starts nothing; and what of the
      // molecule is hidden isn't selected with it, so Delete can't take what isn't drawn)
      const at = hs.kind === 'atom' ? this.doc.atoms.get(hs.id) : undefined;
      const bond = hs.kind === 'bond' ? this.doc.bonds.get(hs.id) : undefined;
      if (at ? !oleHidden(at) : bond && !bondOleHidden(this.doc, bond)) {
        this.selectFragment(at ? at.id : bond!.a1, false);
        this.dropHiddenFromSelection();
      }
      if (chord === 'Tab') this.selectNextStructure(1);
      return;
    }
    if (chord === 'Space' && !this.keyHot) {
      const grow = this.partOfOne();
      if (grow !== null) {
        e.preventDefault();
        this.selectFragment(grow, false);
        return;
      }
    }
    if (chord === 'Enter' && !this.keyHot && !this.liveHover() && this.sel.atoms.size) {
      e.preventDefault();
      const back = this.lastEdited !== null && this.sel.atoms.has(this.lastEdited) ? this.lastEdited : [...this.sel.atoms][0];
      this.clearSelection();
      this.setKeyHot({ kind: 'atom', id: back });
      return;
    }
    // Delete with a selection removes the selection, unless pointing at something outside it
    // (or at the bond to a selected variable attachment point or ring middle, which goes with it:
    // straight after a Variable Attachment drag the pointer is on that bond, and the bond's own
    // Delete would take a group atom left with no bonds as well)
    if ((chord === 'Delete' || chord === 'Backspace') && this.hasSelection() && (!hs || this.isSelected(hs) || this.goesWithSelection(hs))) {
      e.preventDefault();
      this.deleteSelection();
      return;
    }
    const place: KeyContext = hs?.kind === 'atom' ? 'atom' : hs?.kind === 'bond' ? 'bond' : 'space';
    for (const ctx of (this.slideKeys ? [place, 'slides', 'command'] : [place, 'command']) as KeyContext[]) {
      const action = keymap.lookup(ctx, chord, e);
      if (action && this.runAction(action, hs)) {
        e.preventDefault();
        this.inputTs = e.timeStamp;
        this.refreshHover();
        return;
      }
    }
  }

  /** Do what a key is bound to. False when it doesn't apply here (the key then does nothing). */
  runAction(action: string, hs: Hit = this.hotspot()): boolean {
    const { verb, arg } = parseAction(action);
    commandRun(verb === 'command' ? arg : action);
    switch (verb) {
      case 'label':
      case 'atom':
      case 'bond':
      case 'fuse': {
        if (hs?.kind !== (verb === 'label' || verb === 'atom' ? 'atom' : 'bond')) return false;
        // a label key on one of several selected atoms labels them all: Undo selects them again
        const many = verb === 'label' && this.sel.atoms.size > 1 && this.sel.atoms.has(hs.id);
        const top = this.doc.topStep;
        const done = verb === 'label' ? this.labelKey(hs.id, arg) : verb === 'atom' ? this.atomKey(hs.id, arg)
          : verb === 'bond' ? this.bondKey(hs.id, arg) : this.fuseKey(hs.id, arg);
        // Undo and Redo put the highlight back where the key found it (or left it), so typing
        // carries on from there
        if (done && !many && this.doc.topStep !== top) this.doc.markStep(hs, this.hotspot());
        return done;
      }
      case 'hotspot': return !!hs && (hs.kind === 'atom' || hs.kind === 'bond') && this.moveHotspot(hs, arg);
      case 'tool': if (!TOOLS[arg]) return false; this.setTool(arg); return true;
      case 'command': return this.runCommand(arg);
    }
    return false;
  }

  /**
   * A key on the on-screen keypad (touch screens): the same action as the hotkey, on the atom or
   * bond last drawn or highlighted, else on the one atom or bond selected. False when there is
   * nothing it applies to.
   */
  keypad(atomAction: string | null, bondAction: string | null): boolean {
    let hs = this.hotspot();
    if (!hs || (hs.kind !== 'atom' && hs.kind !== 'bond')) {
      const atoms = [...this.sel.atoms], bonds = [...this.sel.bonds];
      if (atoms.length === 1 && bonds.length === 0) hs = { kind: 'atom', id: atoms[0] };
      else if (bonds.length === 1 && atoms.length <= 2) hs = { kind: 'bond', id: bonds[0] };
      else if (atoms.length && atomAction?.startsWith('label ')) hs = { kind: 'atom', id: atoms[0] };
    }
    if (hs?.kind === 'atom' && atomAction) return this.runAction(atomAction, hs);
    if (hs?.kind === 'bond' && bondAction) return this.runAction(bondAction, hs);
    return false;
  }

  /** A guide is being dragged: Undo and Redo wait until it is let go (as for any other drag). */
  get draggingGuide(): boolean { return this.drag?.mode === 'guide'; }

  undo(): void {
    if (this.draggingGuide) return;
    const guides = this.doc.guides;
    if (this.doc.undo()) { if (!this.markedHot()) this.selectApplied(); this.afterUndo(); }
    if (this.doc.guides !== guides) this.onGuides();
  }

  redo(): void {
    if (this.draggingGuide) return;
    const guides = this.doc.guides;
    if (!this.doc.redo()) return;
    if (this.doc.guides !== guides) this.onGuides();
    const applied = this.doc.lastApplied;
    if (!this.markedHot()) this.selectApplied();
    this.afterUndo();
    this.reopenRedone(applied);
  }

  /**
   * After Redo: a text box it brought back empty (Add Caption, then Undo before anything was
   * typed) is open for typing again, as Add Caption left it, rather than an empty box nobody sees;
   * left empty again, it goes with its step as it would have then. Not one that only moved or changed in that step, nor
   * one put in with other things: closing it would take all of that back.
   */
  reopenRedone(applied: string[] = this.doc.lastApplied): void {
    const made = new Set(this.doc.lastMade());
    const id = applied.filter((k) => k[0] === 'c' && made.has(k) && made.size === 1).map((k) => Number(k.slice(1)))
      .find((c) => { const cap = this.doc.captions.get(c); return !!cap && !cap.ph && !plainText(cap.runs).trim(); });
    if (id !== undefined && !this.captionEd?.isOpen) this.typeInto(id);
  }

  /** The highlight a step taken back or done again by a key had (see runAction), if it is still there. */
  private markedHot(): Hit {
    const m = this.doc.lastMark as Hit | undefined;
    if (!m || (m.kind === 'atom' ? !this.doc.atoms.has(m.id) : m.kind !== 'bond' || !this.doc.bonds.has(m.id))) return null;
    return m;
  }

  /**
   * After Ctrl+Z or Ctrl+Y, select what the step changed that is still there: whole structures
   * for changed atoms and bonds, and the captions, arrows and shapes themselves. Nothing left
   * (an undone drawing) keeps the selection as it was.
   */
  /** Format > Group: the selection becomes one group. False with fewer than two things. */
  group(): boolean {
    let grp: number | null = null;
    this.doc.edit('Group', () => { grp = groupSelection(this.doc, this.sel); });
    if (grp === null) return false;
    this.sel = this.withGroupsPicked(this.sel);
    this.changed();
    return true;
  }

  /**
   * The Style panel's Select Partner / Deselect Partner for brackets drawn as a pair: whether the
   * selected brackets' other halves can be added ('select') or taken out ('deselect'), or null when
   * no selected bracket has one.
   */
  bracketPartnerState(): 'select' | 'deselect' | null {
    // (a hidden or locked half can't be picked through the other)
    const mates = [...this.sel.shapes].map((id) => bracketPartner(this.doc, id)).filter((x): x is number => x !== undefined && (this.sel.shapes.has(x) || this.shapePickable(x)));
    if (!mates.length) return null;
    return mates.every((m) => this.sel.shapes.has(m)) ? 'deselect' : 'select';
  }

  /** Select the other halves of the selected bracket pairs, or (with both halves selected) leave only the one picked first. */
  toggleBracketPartner(): void {
    const state = this.bracketPartnerState();
    if (!state) return;
    const sel = { ...this.sel, shapes: new Set(this.sel.shapes) };
    if (state === 'select') for (const id of this.sel.shapes) { const m = bracketPartner(this.doc, id); if (m !== undefined && this.shapePickable(m)) sel.shapes.add(m); }
    else {
      // keep the half that was clicked: the one first in the selection
      const keep = new Set<number>();
      for (const id of this.sel.shapes) { const m = bracketPartner(this.doc, id); if (m !== undefined && !keep.has(m)) keep.add(id); }
      for (const id of this.sel.shapes) if (bracketPartner(this.doc, id) !== undefined && !keep.has(id)) sel.shapes.delete(id);
    }
    this.sel = sel;
    this.changed();
  }

  /** Format > Ungroup: the groups the selection is in come apart (it stays selected). */
  ungroup(): boolean {
    let done = false;
    this.doc.edit('Ungroup', () => { done = ungroupSelection(this.doc, this.sel); });
    if (done) this.changed();
    return done;
  }

  /** The selection the last undo or redo made, while it is still the selection. */
  private undoSel: Selection | null = null;

  private selectApplied(): void {
    const doc = this.doc, sel = emptySel();
    for (const key of doc.lastApplied) {
      const id = Number(key.slice(1));
      switch (key[0]) {
        // (a structure is walked once, however many of its atoms and bonds the step touched: one already taken in is skipped)
        case 'a': if (doc.atoms.has(id) && !sel.atoms.has(id)) for (const x of doc.fragmentOf(id)) sel.atoms.add(x); break;
        case 'b': { const b = doc.bonds.get(id); if (b && !sel.atoms.has(b.a1)) for (const x of doc.fragmentOf(b.a1)) sel.atoms.add(x); break; }
        case 'c': if (doc.captions.has(id)) sel.captions.add(id); break;
        case 'r': if (doc.arrows.has(id)) sel.arrows.add(id); break;
        // (not one that is locked: a click passes through it, so Delete after Redo of Lock must not take it)
        case 's': if (doc.shapes.get(id)?.locked) this.sel.shapes.delete(id); else if (doc.shapes.has(id)) sel.shapes.add(id); break;
      }
    }
    doc.lastApplied = [];
    // a diagram moved or drawn again by the step is selected as the one object it is, not as all of its lines and names
    for (const id of [...sel.shapes]) {
      const s = doc.shapes.get(id);
      if (!s || !isChartFrame(s) || !s.frame || !sel.shapes.has(id)) continue;
      const m = frameMembers(doc, s.frame);
      for (const [from, own] of [[sel.atoms, m.atoms], [sel.captions, m.captions], [sel.arrows, m.arrows], [sel.shapes, m.shapes]]) for (const x of own) if (x !== id) from.delete(x);
    }
    if (!sel.atoms.size && !sel.captions.size && !sel.arrows.size && !sel.shapes.size) return;
    for (const b of doc.bonds.values()) if (sel.atoms.has(b.a1) && sel.atoms.has(b.a2)) sel.bonds.add(b.id);
    this.sel = this.undoSel = sel;
  }

  /** After an undo or redo (here or in a slide deck's history): forget things that have gone. */
  afterUndo(): void {
    const mark = this.doc.lastMark as SelMark | undefined;
    if (mark?.kind === 'sel') this.sel = copySel(mark.sel);
    // drop selected things that no longer exist
    for (const [set, map] of [[this.sel.atoms, this.doc.atoms], [this.sel.bonds, this.doc.bonds], [this.sel.captions, this.doc.captions], [this.sel.arrows, this.doc.arrows], [this.sel.shapes, this.doc.shapes]] as [Set<number>, Map<number, unknown>][]) {
      for (const id of set) if (!map.has(id)) set.delete(id);
    }
    // an arrow being drawn through points from something that is gone has nothing to start from
    this.liveRoute();
    this.keyHot = null;
    // a step made by a key: the highlight goes back to where it was, with nothing selected (else
    // the next letter would label the whole molecule Undo selected)
    const hot = this.markedHot();
    this.doc.lastMark = undefined;
    if (hot) { this.sel = emptySel(); this.setKeyHot(hot); }
    // (what the step hid or locked again, as Hide or Lock done over leaves it: not selected, for Delete to take)
    this.dropHiddenFromSelection();
    this.changed();
  }

  /** A label key: the atom pointed at, or every selected atom when it is one of them. */
  private labelKey(id: number, text: string): boolean {
    const doc = this.doc;
    if (!doc.atoms.has(id)) return false;
    const ids = this.sel.atoms.has(id) && this.sel.atoms.size > 1 ? [...this.sel.atoms] : [id];
    doc.edit('Label', () => { for (const a of ids) if (doc.atoms.has(a)) this.applyLabel(a, text); });
    this.lastEdited = id;
    this.changed();
    return true;
  }

  /** An atom key other than a label. Returns false if it does nothing here. */
  atomKey(id: number, act: string): boolean {
    const doc = this.doc;
    const a = doc.atoms.get(id);
    if (!a) return false;
    if ((SPROUT_KINDS as readonly string[]).includes(act)) {
      const kind = act as SproutKind;
      // the highlight is "under the mouse" when it is the mouse's own, or a keyboard one on the
      // atom the mouse is on (after a first 1 there), as ChemDraw counts it
      const fromMouse = this.keyHot === null || sameHit(this.keyHot, this.liveHover());
      let next: number | null = null;
      doc.edit(kind === 'bond' || kind === 'ring-bond' || kind === 'wedge' || kind === 'hash-wedge' ? 'Add Bond' : 'Add Group', () => { next = sproutGroup(doc, id, kind, this.pickableAtom); });
      this.lastEdited = next ?? id;
      // 1 and 0 on the atom under the mouse leave the highlight there (pressing 1 again adds
      // another branch); other keys, or keys after a keyboard move, follow the new atom
      const stay = (kind === 'bond' || kind === 'ring-bond') && fromMouse && this.options.keepHotspotOnBond;
      // staying, the highlight becomes a keyboard one, so it stays put when the mouse moves off
      if (stay) this.setKeyHot({ kind: 'atom', id });
      else if (next !== null && doc.atoms.has(next)) this.setKeyHot({ kind: 'atom', id: next });
      this.changed();
      return true;
    }
    switch (act) {
      case 'plus':
      case 'minus':
        doc.edit('Charge', () => this.setCharge(id, a.charge + (act === 'plus' ? 1 : -1)));
        break;
      case 'number':
        doc.edit('Atom Number', () => doc.updateAtom(id, a.showNumber
          ? { showNumber: false }
          : { showNumber: true, ...(a.atomNumber ? {} : numberByHand(a, String(nextNumber(doc, id, (x) => x.atomNumber)))) }));
        break;
      case 'attach': {
        // as Attachment Point ▸ Numbered: a ring atom (more than one bond) gets a new bond out to
        // the point, and a multicentre point is never one; on a point already, it goes again
        if (a.multi) return false;
        if (this.noRoomForPoint(id)) return true;
        let at = id;
        doc.edit(a.attach ? 'Remove Attachment Point' : 'Attachment Point', () => { at = this.putAttachPoint(id, a.attach ? null : 'Numbered', true); });
        this.lastEdited = at;
        // (the point is selected, as Attachment Point selects it, and the keys go on from it, as
        // after the bond keys: pressed again, the key takes it away)
        this.selectOnly({ kind: 'atom', id: at });
        if (doc.atoms.has(at)) this.setKeyHot({ kind: 'atom', id: at });
        this.changed();
        return true;
      }
      case 'cp-hapto':
      case 'arene-hapto': {
        // j and J on a metal: an η⁵-Cp or η⁶-benzene, as Add Ligand puts it on
        if (!isMetalAtom(a)) return false;
        doc.edit('Add Ligand', () => this.placeTemplateAt(act === 'cp-hapto' ? 'cp' : 'benzene', { kind: 'atom', id }, { x: a.x, y: a.y }, null, false));
        this.r.invalidate(doc);
        break;
      }
      case 'nickname': this.onNickname(id); return true;
      case 'properties': this.selectOnly({ kind: 'atom', id }); this.onProperties(); return true;
      case 'edit-label': this.editLabel(id); return true;
      case 'select': this.selectOnly({ kind: 'atom', id }); return true;
      case 'clear':
        doc.edit('Delete', () => {
          // the radical dot, radical-ion symbol or circled charge drawn beside it goes with what it showed:
          // only one that shows this atom's radical or charge (stuck to it, or the atom it would be
          // stuck to, symbolOwner: a radical cation's sign is its radical atom's, within reach of its neighbours)
          const owns = (sh: Shape, has: (x: Atom) => boolean) => has(a) && (sh.pin ? sh.pin.on === 'atom' && sh.pin.ref[0] === a.id : symbolOwner(doc, sh) === a.id);
          const signs = [
            ...radicalDotsOf(doc, a).filter((sh) => owns(sh, (x) => !!x.radical)),
            ...radicalIonsOf(doc, a).filter((sh) => owns(sh, (x) => !!x.radical && !!x.hideCharge && !!x.charge)),
            ...circledChargesOf(doc, a).filter((sh) => owns(sh, (x) => !!x.hideCharge && !!x.charge)),
          ];
          for (const sh of signs) doc.removeShape(sh.id);
          if (a.label || a.z !== 6 || a.charge || a.attach || a.radical || a.isotope) doc.updateAtom(id, { label: null, z: 6, charge: 0, hideCharge: undefined, isotope: 0, fileLabel: false, attach: undefined, attachNum: undefined, group: undefined, radical: undefined, hByRule: undefined });
          else {
            // (with its lone pairs and orbitals, as Delete takes them)
            for (const mark of [...marksOf(doc, new Set([id])), ...flagsGoing(doc, [id])]) doc.removeShape(mark);
            doc.removeAtom(id);
          }
        });
        break;
      default: return false;
    }
    this.lastEdited = id;
    this.changed();
    return true;
  }

  /** A bond key. Returns false if it does nothing here. */
  bondKey(id: number, act: string): boolean {
    const doc = this.doc;
    const b = doc.bonds.get(id);
    if (!b) return false;
    const SET: Record<string, Partial<Bond>> = {
      single: { order: 1, display: 'solid' }, double: { order: 2, display: 'solid', line2: undefined }, triple: { order: 3, display: 'solid', line2: undefined },
      dashed: { order: 1, display: 'dash' }, partial: { order: PARTIAL, display: 'dash' }, 'dashed-double': { order: 1.5, display: 'solid' }, bold: { order: 1, display: 'bold' },
      'bold-double': { order: 2, display: 'bold', line2: undefined }, wavy: { order: 1, display: 'wavy' }, hashed: { order: 1, display: 'hash' },
      left: { dpos: 'left' }, center: { dpos: 'center' }, right: { dpos: 'right' },
    };
    if (act === 'select') { this.selectOnly({ kind: 'bond', id }); return true; }
    if (act === 'properties') { this.selectOnly({ kind: 'bond', id }); this.onProperties(); return true; }
    doc.edit('Change Bond', () => {
      if (act === 'delete') { this.removeBondAndOrphans(id, true); return; }
      if (act === 'wedge' || act === 'hash-wedge') {
        const disp: BondDisplay = act === 'wedge' ? 'wedge' : 'hashWedge';
        // pressing it again turns the wedge round
        if (b.display === disp) doc.updateBond(id, { a1: b.a2, a2: b.a1 });
        else doc.updateBond(id, { order: 1, display: disp });
        dropSecondLine(doc, id);
        return;
      }
      const patch = { ...SET[act] };
      // (a bond made double takes a look a double bond has: a hydrogen, ionic or dative bond goes plain)
      if (patch.dpos && b.order !== 2) { patch.order = 2; patch.display = displayForOrder(2, b.display); }
      // (an order chosen by hand replaces a ChemDraw order kept from the file, even the one it is shown as)
      if (patch.order !== undefined && b.fileOrder) patch.fileOrder = undefined;
      if (patch.order !== undefined && b.plain) patch.plain = undefined;
      doc.updateBond(id, patch);
      // (a dashed or bold second line goes with the double bond: it doesn't come back with a later Double key)
      dropSecondLine(doc, id);
      straightenAt(doc, id);
    });
    if (!(act in SET) && act !== 'delete' && act !== 'wedge' && act !== 'hash-wedge') return false;
    this.lastEdited = doc.bonds.has(id) ? b.a1 : null;
    this.changed();
    return true;
  }

  /** Fuse a ring onto a bond. */
  private fuseKey(id: number, act: string): boolean {
    const doc = this.doc;
    const b = doc.bonds.get(id);
    if (!b) return false;
    const n = act === 'benzene' ? 6 : act === 'cyclopentadiene' ? 5 : Number(act);
    if (act !== 'chair' && act !== 'chair-2' && !(n >= 3 && n <= 8)) return false;
    let far: number | undefined;
    doc.edit('Fuse Ring', () => {
      if (act === 'chair' || act === 'chair-2') { fuseChair(doc, id, act === 'chair-2', this.pickableAtom); return; }
      const side = fuseSide(doc, b, n, this.pointer);
      const pts = fusedRing(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, n, side);
      const ids = placeRing(doc, pts, { aromatic: act === 'benzene' || act === 'cyclopentadiene', existing: [b.a1, b.a2], scale: b.s, like: b, ok: this.pickableAtom });
      // a and z leave the highlight on the bond, so the other key fuses on its other side (a z
      // gives indene); 3 to 8 move it to the new ring's far bond (on a five-ring, the one on the
      // first atom's side), ready to change the ring there: both as the cheat sheet's examples need
      if (act === 'benzene' || act === 'cyclopentadiene') return;
      const i = Math.ceil(n / 2);
      far = ids.length === n ? doc.bondBetween(ids[i], ids[(i + 1) % n])?.id : undefined;
    });
    if (far !== undefined) this.setKeyHot({ kind: 'bond', id: far });
    this.lastEdited = b.a1;
    this.changed();
    return true;
  }

  /**
   * Move the highlight with the arrow keys, atom to bond to atom, towards the arrow's direction
   * ("far": about three bonds).
   */
  private moveHotspot(hs: NonNullable<Hit>, how: string): boolean {
    const far = how.startsWith('far-');
    const dirName = far ? how.slice(4) : how;
    const dir: Vec = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } }[dirName] ?? { x: 0, y: 0 };
    let cur: NonNullable<Hit> = hs;
    for (let i = 0; i < (far ? 6 : 1); i++) {
      const next = this.hotspotStep(cur, dir);
      if (!next) break;
      cur = next;
    }
    if (!sameHit(cur, hs)) this.setKeyHot(cur);
    return true;
  }

  /** One arrow-key step: from an atom to a bond leaving it, or from a bond to one of its atoms. */
  private hotspotStep(h: NonNullable<Hit>, dir: Vec): Hit {
    const doc = this.doc;
    const here = h.kind === 'atom' ? doc.atoms.get(h.id) : (() => {
      const b = doc.bonds.get(h.id);
      return b ? mul(add(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!), 0.5) : undefined;
    })();
    if (!here) return null;
    let best: Hit = null, bestScore = 0.35;
    const consider = (c: NonNullable<Hit>, at: Vec) => {
      const v = sub(at, here);
      const l = Math.hypot(v.x, v.y);
      if (l < 1e-9) return;
      const score = (v.x * dir.x + v.y * dir.y) / l;
      if (score > bestScore + 1e-9) { bestScore = score; best = c; }
    };
    if (h.kind === 'atom') {
      for (const bid of doc.adj.get(h.id) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (!this.pickableHit({ kind: 'bond', id: bid })) continue;
        consider({ kind: 'bond', id: bid }, mul(add(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!), 0.5));
      }
    } else if (h.kind === 'bond') {
      const b = doc.bonds.get(h.id)!;
      for (const aid of [b.a1, b.a2]) if (this.pickableAtom(aid)) consider({ kind: 'atom', id: aid }, doc.atoms.get(aid)!);
      // an end of the bond roughly that way (within 45°) is the next step; otherwise a bond
      // joining this one may be (down from a level bond to the wedge hanging below its end)
      if (bestScore < Math.SQRT1_2) {
        for (const aid of [b.a1, b.a2]) for (const bid of doc.adj.get(aid) ?? []) {
          if (bid === h.id || !this.pickableHit({ kind: 'bond', id: bid })) continue;
          const o = doc.bonds.get(bid)!;
          consider({ kind: 'bond', id: bid }, mul(add(doc.atoms.get(o.a1)!, doc.atoms.get(o.a2)!), 0.5));
        }
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ labels and text

  /**
   * Set an atom's label from typed text: plain elements become automatic labels (OH ↔ HO). A
   * symbol that is also one of the program's group nicknames (Ac acetyl, Pr propyl, Np naphthyl,
   * Ts tosyl) is that group when typed on an atom with one bond at most; `asElement` (the periodic
   * table's pick) makes it the element (actinium) instead. `keepText`: a label that would become
   * automatic (Cl, OH) stays written as typed instead, as one with a look of its own must.
   */
  applyLabel(id: number, text: string, asElement = false, keepText = false): void {
    const was = this.doc.atoms.get(id), found = massAndLabel(text), z = found && elementNumber(/^[A-Z][a-z]?/.exec(found.label)![0]);
    // (only a mass its element has, and none on a group: ¹⁰Et)
    const heavy = found && z && isotopeOk(z, found.mass) ? found : null;
    text = plainFormula(heavy?.label ?? text);
    // (a mass is an element's: ²²⁵Ac is no acetyl)
    // (and so with its charge: ⁴⁰Ar⁺ and ¹⁴¹Pr⁺ are the element's ions, not an aryl or a propyl cation)
    const sign = heavy && !heavy.charge && /^([A-Z][a-z]?)([+\-−])$/.exec(text), named = !!heavy?.charge || !!sign && (sign[1] === 'Ar' || NICKNAMES[sign[1]] !== undefined);
    // (a charge typed is the atom's whole charge, the one it has already too: O⁻ over a nitride's N³⁻ is O⁻ and not O⁴⁻, and S⁻ over O⁻ has one −)
    // (not a salt's last charge, O-Na+, nor the same label typed again; a hybrid's charge is beside its brackets and stays, and an isotope's ion is given its own below)
    // (nor where the label it had wrote that same charge: NH2+ over NH3+)
    const typed = named || !was?.charge || was.hybrid || text === was.label ? 0 : labelCharge(text);
    if (typed && !(typed === was!.charge && was!.label && labelCharge(was!.label) === typed) && saysWholeCharge(text, typed)) applyCharge(this.doc, id, 0, false, (a, size) => this.openSpot(a, size, true).at);
    this.labelByRule(id, named && sign ? sign[1] : text, asElement || !!heavy);
    // (a circled sign it has takes the new charge, as one set by hand does)
    if (named) applyCharge(this.doc, id, heavy?.charge ?? (sign && sign[2] === '+' ? 1 : -1), false, (a, size) => this.openSpot(a, size, true).at);
    // (an ion on its own has no hydrogens but those typed: ¹¹⁹Sn²⁺ is no SnH₂²⁺)
    const ion = named ? this.doc.atoms.get(id) : undefined;
    if (ion && ion.label === null && !this.doc.degree(id) && hasImplicitH(ion.z) && implicitHydrogens(ion.z, 0, ion.charge) > 0) this.doc.updateAtom(id, { label: SYMBOLS[ion.z], fileLabel: false, asTyped: true });
    const now = this.doc.atoms.get(id);
    // (an attachment point labeled is that atom or group, a point no more, which would hide the label)
    if (was?.attach) this.doc.updateAtom(id, { attach: undefined, attachNum: undefined });
    // (a mass number is the element's own: a deuterium typed over with NH2 or HN is a plain N, not ²N, and
    // a ¹³C a plain N, not ¹³N. One kept on a hydrogen by an older version, the 119 of an H3Sn, is
    // the tin's: it stays where the new label joins by a tin too (SnH3, Bu3Sn; not CH2SnH3, whose first atom is the C), on that tin)
    const elements = (a: Atom) => (a.label && labelGraph(a.label)?.atoms.map((x) => x.z)) || [a.z];
    if (was?.isotope && now?.isotope) {
      const old = was.z === 1 && was.isotope > 3, owner = old ? massOwner(was.label ?? '', was.isotope, isotopeOk) : was.z;
      // (a tin label's own tin too: Me3Sn typed over a ¹¹⁹Sn, or HSnBu3, which is read from its other end)
      const heavy = old || (was.z > 1 && now.z !== was.z);
      if (heavy ? !owner || labelIsotopeAtom(now.label ?? '', owner, elements(now), was.isotope, now.label !== was.label) < 0 : was.z !== now.z) this.doc.updateAtom(id, { isotope: 0 });
      else if (heavy && now.z !== owner) this.doc.updateAtom(id, { z: owner });
    }
    const a = this.doc.atoms.get(id);
    // (not such an ion's: written out, Pr+ would be a propyl cation again)
    if (keepText && !named && text.trim() && a && a.label === null) this.doc.updateAtom(id, { label: text.trim(), fileLabel: false, hByRule: undefined });
    if (heavy) this.doc.updateAtom(id, { isotope: heavy.mass });
  }

  private labelByRule(id: number, text: string, asElement: boolean): void {
    const doc = this.doc;
    const t = text.trim();
    // a charge shown by a sign that is no longer there (deleted before signs took their charge
    // with them, #253): the label typed now says what the atom is, without it (a radical
    // cation's or anion's •+ or •− shows the charge too)
    const was = doc.atoms.get(id);
    // (a hybrid's is beside its brackets, and stays)
    if (was?.hybrid) { /* its charge is still shown */ }
    else if (was?.hideCharge && was.charge && !circledChargesOf(doc, was).length && !radicalIonsOf(doc, was).length) doc.updateAtom(id, { charge: 0, hideCharge: undefined });
    // (signs left that show only part of the charge, one ⊖ for a −2: the label shows the charge; #797 review)
    else if (was?.hideCharge && was.charge && signsShown(doc, was) !== was.charge) {
      doc.updateAtom(id, { hideCharge: undefined });
      for (const x of ownSymbols(doc, was, CHARGE_SIGNS)) doc.removeShape(x.id);
      radicalIonsToDots(doc, was);
    }
    if (!t) { doc.updateAtom(id, { label: null, z: 6, fileLabel: false }); return; }
    const z = elementNumber(t);
    // (a group only where it is one of the program's own nicknames, and on an atom with one bond
    // at most: Pr or Np at a metal's place, with several bonds or a dative one, stays the element;
    // Am, Bk, Cm, Es, No and Pm have no group of their own and are always the element)
    // (an atom that is that element already stays it: its label box closed with only the look of
    // its letters changed, say)
    const own = [...(doc.adj.get(id) ?? [])].map((b) => doc.bonds.get(b)).filter((b) => !!b);
    const already = !!was && !was.label && SYMBOLS[was.z] === t;
    // (a typed Ar is the generic aryl group, never argon, the maintainer's choice, coordinators #466:
    // argon is had from the periodic table)
    const asGroup = !asElement && !already && (t === 'Ar' || (typedGroup(t) && own.length <= 1 && !own.some((b) => b!.display === 'dative')));
    if (z !== undefined && t !== 'D' && t !== 'T' && !asGroup) { doc.updateAtom(id, { label: null, z, fileLabel: false }); return; }
    // "OH", "NH2", "HO", "H2N", "CH3": element with its normal hydrogens → automatic label
    const toks = tokenize(t);
    const els = toks.filter((k) => k.kind === 'el');
    if (els.length === toks.length && toks.length === 2 && !toks.some((k) => k.charge)) {
      const hTok = toks.find((k) => k.text === 'H');
      const heavy = toks.find((k) => k.text !== 'H');
      // (one heavy atom only: C2H3 and O2H are labels of their own, not a C or an O)
      if (hTok && heavy && heavy.count === 1) {
        const hz = elementNumber(heavy.text)!;
        // A typed ring NH or PH fixes which atom carries the hydrogen.
        if (hTok.count === 1 && (hz === 7 || hz === 15) && own.some((b) => aromaticBondInRing(doc, b.id))) {
          doc.updateAtom(id, { label: t, z: hz, fileLabel: false, hByRule: undefined, ringH: 'explicit' });
          return;
        }
        const bos = doc.valenceSum(id);
        const a = doc.atoms.get(id)!;
        // (not SnH3 or SnH4: tin's hydrogens are kept only as written, statedH, so the label stays)
        if (hasImplicitH(hz) && !statedH(hz) && implicitHydrogens(hz, bos, a.charge) === hTok.count) {
          doc.updateAtom(id, { label: null, z: hz, fileLabel: false });
          return;
        }
      }
    }
    // (one that can't be read at all, ZnTPPS4: a label as it is typed, on its metal)
    if (!toks.length) { doc.updateAtom(id, { label: t, z: leadingMetal(t) ?? 6, fileLabel: false, hByRule: undefined }); return; }
    const head = toks[0];
    // (an element with its hydrogens typed first, H3Sn, D3Sn or the H3Sn of H3SnCH2, is that element, as
    // SnH3 is, so the atom keeps its mass number: a hydrogen's would not be the tin's)
    const heavy = /^[HDT]$/.test(head.text) ? toks.find((k) => k.kind !== 'el' || !/^[HDT]$/.test(k.text)) : undefined;
    const lead = heavy?.kind === 'el' && elementNumber(heavy.text) !== undefined && heavy.count === 1 ? heavy : head;
    // (a group-like symbol alone is a group on a carbon, as a Newman projection writes it)
    const hz = lead && lead.kind === 'el' && !asGroup ? elementNumber(lead.text) ?? 6 : 6;
    doc.updateAtom(id, { label: t, z: hz, fileLabel: false, hByRule: undefined });
  }

  /**
   * A label typed in the label box, with the marks typed on its letters: styled in the alkyl look
   * (tBu as t-Bu, an italic t), put on through applyLabel, marks and all. The one way the label box
   * and Repeat Label both label an atom.
   */
  private applyTypedLabel(id: number, text: string, marks?: string): void {
    const doc = this.doc;
    const styled = styleLabel(text, marks);
    let sm = styled.marks ?? '';
    const label = withLoweredCount(styled.label, (at) => readMark(sm[at]).pos === 'down');
    // (a lowered character needs no mark to lower it again)
    if (label !== styled.label) sm = [...sm].map((m, i) => (label[i] === styled.label[i] ? m : withMark(m, { pos: 'auto' }))).join('');
    // a label with a look of its own (an italic N, a bold Br) stays as typed, so it keeps it
    // (the raised mass number before an element goes to the atom, and the marks on its digits with it: the C of ¹³CH₃ in italics stays the C)
    const mass = massAndLabel(label) ? /^\s*[⁰¹²³⁴-⁹]*/.exec(label)![0].length : 0;
    this.applyLabel(id, label, false, anyMarks(sm.slice(mass)));
    if (mass && doc.atoms.get(id)!.label?.length === label.trimEnd().length - mass) sm = sm.slice(mass);
    const now = doc.atoms.get(id)!;
    const m = now.label !== null && anyMarks(sm) ? sm : undefined;
    if (now.labelMarks !== m) doc.updateAtom(id, { labelMarks: m });
  }

  /**
   * Type an atom's label in a box over it: the first letter sits on the atom, in the label font,
   * counts drop and charges rise as you type, and the box grows with the text. Select characters
   * and press Ctrl+Shift+= to raise them or Ctrl+= to lower them (again to undo); the marks are
   * kept with the label.
   */
  editLabel(id: number): void {
    const doc = this.doc;
    const a = doc.atoms.get(id);
    if (!a) return;
    this.commitLabel();
    const box = document.createElement('div');
    box.className = 'label-input';
    box.contentEditable = 'true';
    box.spellcheck = false;
    box.setAttribute('role', 'textbox');
    box.setAttribute('aria-label', 'Atom label');
    const sp = this.r.toScreen(a);
    const real = doc.style.labelSize * (a.s ?? 1) * this.r.view.scale;
    const size = Math.max(11, real);
    const font = doc.style.labelFont || 'Arial';
    box.style.fontFamily = `"${font}", Arial, 'Liberation Sans', Helvetica, sans-serif`;
    box.style.fontSize = `${size}px`;
    // (one between two bonds that is shown turned round, HNOC for CONH, as it is shown)
    const shown = typedAsShown(doc, a), typed = shown ? { label: shown.text, labelMarks: shown.marks } : a;
    let text = typed.label ?? (a.z !== 6 ? SYMBOLS[a.z] ?? '' : '');
    const was = text;
    let marks = typed.label && typed.labelMarks ? typed.labelMarks.padEnd(text.length, '.').slice(0, text.length) : '.'.repeat(text.length);
    const wasMarks = marks;
    const look = () => labelLook({ label: text, supDigits: a.supDigits, labelMarks: marks });
    /** The look picked for what is typed next at a caret (Italic pressed with nothing selected). */
    let pending: { at: number; mark: Mark } | null = null;
    // the first letter's middle on the atom, the baseline where the label's is
    const g = document.createElement('canvas').getContext('2d')!;
    g.font = `${size}px "${font}", Arial, sans-serif`;
    const firstW = text ? g.measureText([...text][0]).width : size * 0.6;
    box.style.left = `${sp.x - firstW / 2 - 3}px`;
    box.style.top = `${sp.y + (CAP * size) / 2 - 0.92 * size - 2}px`;
    box.dataset.atom = String(id);
    /** Where the caret or selection is, as character offsets into the text. */
    const caret = (): [number, number] | null => {
      const sel = getSelection();
      if (!sel || !sel.rangeCount || !box.contains(sel.anchorNode)) return null;
      const r = sel.getRangeAt(0);
      const at = (node: Node, off: number) => {
        const pre = document.createRange();
        pre.selectNodeContents(box);
        pre.setEnd(node, off);
        return [...pre.toString()].length;
      };
      return [at(r.startContainer, r.startOffset), at(r.endContainer, r.endOffset)];
    };
    const place = (s: number, e: number) => {
      const find = (k: number): [Node, number] => {
        const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        let n: Node | null, left = k;
        let last: Node | null = null;
        while ((n = walk.nextNode())) {
          const len = [...(n.textContent ?? '')].length;
          if (left <= len) return [n, [...(n.textContent ?? '')].slice(0, left).join('').length];
          left -= len;
          last = n;
        }
        return last ? [last, (last.textContent ?? '').length] : [box, 0];
      };
      const r = document.createRange();
      const [sn, so] = find(s), [en, eo] = find(e);
      r.setStart(sn, so);
      r.setEnd(en, eo);
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    };
    /** Bold, Italic, Underline, Subscript or Superscript on the selected characters, or on what is typed next. */
    const toggle = (key: MarkToggle) => {
      const c = caret();
      if (!c) return;
      if (c[1] > c[0]) {
        marks = toggleMarks(marks, c[0], c[1], key);
        pending = null;
        show();
        place(c[0], c[1]);
      } else {
        const now = pending && pending.at === c[0] ? pending.mark : { ...readMark(marks[c[0] - 1]), pos: 'auto' as const };
        pending = { at: c[0], mark: toggledMark(now, key) };
      }
      CaptionEditor.onState?.();
    };
    // the text drawn as the label will show it: counts lowered, charges and marked characters raised
    const show = () => {
      box.textContent = '';
      const l = look();
      for (const p of text ? labelPieces(text, l.supDigits, l.marks) : []) {
        const span = document.createElement('span');
        span.textContent = p.text.replace(/−/g, '-');
        if (p.sub || p.sup) { span.className = p.sub ? 'sub' : 'sup'; span.style.fontSize = `${SUB_SCALE * 100}%`; }
        if (p.italic) span.style.fontStyle = 'italic';
        if (p.bold) span.style.fontWeight = 'bold';
        if (p.underline) span.style.textDecoration = 'underline';
        box.appendChild(span);
      }
      // what the label shows can differ from what was typed (a minus for a hyphen): keep the typed text
      if (box.textContent !== text) { box.textContent = ''; box.append(text); }
    };
    show();
    // the label drawn on the page hides while the box shows it
    const hide = (on: boolean) => {
      const len = Math.max(text.length, (a.label ?? '').length, 2) * doc.style.labelSize * (a.s ?? 1);
      doc.dirtyRects.push({ x1: a.x - len - 4, y1: a.y - 2 * len, x2: a.x + len + 4, y2: a.y + 2 * len });
      this.r.hiddenLabel = on ? id : null;
      this.requestScene();
    };
    hide(true);
    this.host.appendChild(box);
    box.focus();
    place(0, [...text].length);
    box.addEventListener('beforeinput', (e) => {
      // only plain typing: no bold, no pasted pictures or formatting
      if (/^format/.test(e.inputType) || e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') e.preventDefault();
    });
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      // (after a refused copy of a drawing the text on the clipboard is older than the copy: not pasted)
      if (copyWasRefused()) { this.onNotice(NO_TEXT_IN_DRAWING); return; }
      const t = (e.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' ').trim();
      if (t) document.execCommand('insertText', false, t);
      // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES": that, while the label is still being typed)
      else if (pasteLacksText(e.clipboardData)) void nativeText().catch(() => '').then((s) => { const w = s.replace(/\s+/g, ' ').trim(); if (w && document.activeElement === box) document.execCommand('insertText', false, w); });
    });
    box.addEventListener('compositionend', () => box.dispatchEvent(new Event('input')));
    box.addEventListener('input', (ev) => {
      // leave an input method's unfinished text alone until it is done
      if ((ev as InputEvent).isComposing) return;
      const now = [...(box.textContent ?? '')];
      const old = [...text];
      // keep the marks of the characters that stayed; new ones are plain, or in the look picked
      // for them (Italic pressed with nothing selected, then typed)
      let p = 0;
      while (p < now.length && p < old.length && now[p] === old[p]) p++;
      let q = 0;
      while (q < now.length - p && q < old.length - p && now[now.length - 1 - q] === old[old.length - 1 - q]) q++;
      const fresh = pending && pending.at === p ? writeMark(pending.mark) : '.';
      if (now.length - p - q > 0) pending = null;
      marks = marks.slice(0, p) + fresh.repeat(now.length - p - q) + marks.slice(old.length - q);
      text = now.join('');
      const c = caret();
      show();
      if (c) place(c[0], c[1]);
    });
    const finish = (ok: boolean) => {
      if (this.labelInput !== box) return;
      this.labelInput = null;
      this.labelTyping = null;
      // (ended by Enter, Esc or a blur too: nothing keeps this box, or its drawing, any longer)
      this.labelFinish = null;
      box.remove();
      hide(false);
      const lead = text.length - text.trimStart().length;
      const kept = marks.slice(lead, lead + text.trim().length);
      if (ok && doc.atoms.has(id) && (text !== was || marks !== wasMarks)) {
        // tBu, iPr… in the alkyl look chosen in Settings ▸ Preferences (t-Bu, an italic t)
        doc.edit('Label', () => typeOverShown(doc, id, shown, text.trim(), kept, () => this.applyTypedLabel(id, text.trim(), kept)));
        // remembered for Repeat Label on the right-click menu (clearing a label is not a label)
        // (as typed, with the marks typed: Repeat Label styles it again, as the label box did)
        // (one only styled, shown turned round, as it was typed: HNOC again would be another label)
        const styled = shown && text.trim() === shown.text ? doc.atoms.get(id) : undefined, last = styled?.label ? { text: styled.label, marks: styled.labelMarks ?? '' } : { text: text.trim(), marks: kept };
        if (last.text) this.lastLabel = { text: last.text, ...(anyMarks(last.marks) ? { marks: last.marks } : {}) };
        this.lastEdited = id;
        this.changed();
      }
      this.r.overlay.focus();
    };
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      // Esc keeps what was typed, as it does for text boxes (clear the box to leave the atom as it was)
      else if (e.key === 'Escape') { e.preventDefault(); finish(true); }
      else if ((e.ctrlKey || e.metaKey) && (e.code === 'Equal' || e.key === '=' || e.key === '+')) {
        // Ctrl+Shift+= raises the selected characters, Ctrl+= lowers them; again puts them back
        // (Ctrl++ raises too, from a key that types + on its own, as in a text box)
        e.preventDefault();
        toggle(e.shiftKey || e.key === '+' ? 'sup' : 'sub');
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[biu]$/i.test(e.key)) {
        // Ctrl+B, Ctrl+I, Ctrl+U on the selected characters (or what is typed next), as in a text box
        e.preventDefault();
        toggle(({ b: 'bold', i: 'italic', u: 'underline' } as const)[e.key.toLowerCase() as 'b' | 'i' | 'u']);
      }
      e.stopPropagation();
    });
    box.addEventListener('blur', () => finish(true));
    // (and what an input method is still composing, shown in the box but not yet taken as typed, is kept too)
    this.labelFinish = () => { if ((box.textContent ?? '') !== text) box.dispatchEvent(new Event('input')); finish(true); };
    // the ribbon shows which of Bold, Italic… the selected characters have
    const selMoved = () => { if (this.labelInput === box) CaptionEditor.onState?.(); else document.removeEventListener('selectionchange', selMoved); };
    document.addEventListener('selectionchange', selMoved);
    // the ribbon's and the typing bar's Bold, Italic, Underline, Subscript and Superscript (their
    // buttons keep the focus here, so the selection is still the one to change)
    this.labelTyping = {
      format: (f) => {
        if (f.kind === 'toggle' && isMarkToggle(f.key)) { toggle(f.key); return true; }
        if (f.kind === 'clear') {
          const c = caret();
          const [s0, e0] = c && c[1] > c[0] ? c : [0, marks.length];
          marks = marks.slice(0, s0) + '.'.repeat(e0 - s0) + marks.slice(e0);
          pending = null;
          show();
          if (c) place(c[0], c[1]);
          return true;
        }
        return false;
      },
      look: () => {
        const c = caret();
        if (c && c[0] === c[1] && pending && pending.at === c[0]) return styleOfMark(pending.mark);
        const span = c && c[1] > c[0] ? [...marks.slice(c[0], c[1])] : [marks[(c?.[0] ?? marks.length) - 1]];
        const all = span.map(readMark);
        const every = (k: 'italic' | 'bold' | 'underline') => all.every((m) => m[k]);
        return { ...(every('bold') ? { bold: true } : {}), ...(every('italic') ? { italic: true } : {}), ...(every('underline') ? { underline: true } : {}), ...(all.every((m) => m.pos === 'up') ? { sup: true } : {}), ...(all.every((m) => m.pos === 'down') ? { sub: true } : {}) };
      },
    };
    this.labelInput = box;
  }

  /**
   * Repeat Label: give these atoms the label last typed in an atom's label box (NHAc, OTBS, CO2Me…),
   * marks and all, in one step. False when no label has been typed or none of the atoms is left.
   */
  repeatLabel(ids: number[]): boolean {
    const last = this.lastLabel;
    const doc = this.doc;
    const live = ids.filter((id) => doc.atoms.has(id));
    if (!last || !live.length) return false;
    doc.edit('Repeat Last Label', () => {
      // (the typed text and marks, the way the label box put them)
      for (const id of live) this.applyTypedLabel(id, last.text, last.marks);
    });
    this.lastEdited = live[0];
    this.changed();
    return true;
  }

  /** Keeps what is typed in the label box (finish(true) of editLabel), whether or not the box has the focus. */
  private labelFinish: (() => void) | null = null;

  private commitLabel(): void {
    const done = this.labelInput ? this.labelFinish : null;
    this.labelFinish = null;
    done?.();
  }

  /** Whether an atom's label is being typed. */
  get typingLabel(): boolean { return this.labelInput !== null; }

  private captionEd: CaptionEditor | null = null;
  /** The caption being typed in (null for a new one). */
  private captionEdId: number | null = null;
  /** The number of the text box being typed in. */
  get typedCaptionId(): number | null { return this.typingCaption ? this.captionEdId : null; }
  /** Finish typing in a text box, which is then the thing selected. */
  pickTypedCaption(): void {
    const id = this.typedCaptionId;
    if (id === null) return;
    // (selected before the typing ends: what shows the selection is told of the text changed first)
    this.sel = emptySel();
    if (this.doc.captions.has(id)) this.sel.captions.add(id);
    this.closeCaption();
    // (an emptied text box is gone)
    if (!this.doc.captions.has(id)) this.sel.captions.delete(id);
  }

  /** The text being typed, if any. */
  get typingCaption(): CaptionEditor | null { return this.captionEd?.isOpen ? this.captionEd : null; }

  /** Finish typing in a caption or an atom's label, if one is open (before a save, Undo or tab change). */
  closeCaption(): void {
    this.captionEd?.finish();
    this.commitLabel();
  }

  /** Put the keyboard back in the text being typed, if any. */
  refocusText(): void {
    this.captionEd?.focusText();
  }

  /** True while a caption or a shape's text is being typed in. */
  get typing(): boolean {
    return this.captionEd !== null;
  }

  /**
   * The ribbon's Font and Paragraph buttons: on the text being typed (its selection, or what is
   * typed next), or else on the whole of each picked caption and shape with text, as in PowerPoint.
   * False when there is no text to change.
   */
  formatText(f: TextFormat): boolean {
    if (this.captionEd) { applyFormat(this.captionEd.ed, f); return true; }
    // an atom label being typed: Bold, Italic, Underline… on its selected characters
    if (this.labelTyping?.format(f)) return true;
    const doc = this.doc;
    const st = doc.style;
    const caps = [...this.sel.captions].map((id) => doc.captions.get(id)).filter((c): c is Caption => !!c);
    const shapes = [...this.sel.shapes].map((id) => doc.shapes.get(id)).filter((s): s is Shape => !!s && s.kind === 'geo');
    // Align Left, Center or Right with atom labels picked lines the labels up (Style panel ▸ Label alignment)
    if (f.kind === 'align' && f.j !== 'justify') {
      const labelled = [...this.sel.atoms].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a && (!!a.label || a.z !== 6 || !!a.showCarbon) && !a.multi);
      if (labelled.length && !caps.length && !shapes.length) {
        const note = doc.edit('Label Alignment', () => alignLabels(doc, labelled, f.j as LabelAlign));
        if (note) this.say(note);
        this.requestScene(); this.changed(); return true;
      }
    }
    // atoms picked on their own: Home ▸ Font sets their labels' font, size and bold
    if (!caps.length && !shapes.length) return this.formatLabels(f);
    // (with text picked too, the labels line up in the same step, so one Undo takes back the click)
    const labels = f.kind === 'align' && f.j !== 'justify' ? [...this.sel.atoms].map((id) => doc.atoms.get(id)).filter((a): a is Atom => !!a && (!!a.label || a.z !== 6 || !!a.showCarbon) && !a.multi) : [];
    doc.edit('Format Text', () => {
      if (labels.length) { const note = alignLabels(doc, labels, (f as { j: LabelAlign }).j); if (note) this.say(note); }
      for (const c of caps) {
        const base = c.ph ? doc.textStyles?.[c.ph] : undefined;
        const defaults = base ? { ...base } : { ...styleFromFace(st.captionFace), size: st.captionSize };
        const t = { runs: applyBase(c.runs, base), paras: c.paras, justify: c.justify, wrap: c.wrap, width: c.width, lineHeight: c.lineHeight, lineSpacing: c.lineSpacing };
        const res = formatWhole(t, f, defaults, base?.size ?? st.captionSize, (x, sz, family, style) => measureText(x, sz, family, style));
        doc.dirtyRects.push(this.r.captionBox(c));
        doc.updateCaption(c.id, { runs: stripBase(res.runs, base), paras: res.paras, justify: res.justify, lineHeight: res.lineHeight, lineSpacing: res.lineSpacing, ...(f.kind === 'wrap' ? { wrap: res.wrap, width: res.width } : {}) });
      }
      for (const sh of shapes) {
        // a shape's text: its look and lining up (line spacing, lists and a wrap width don't apply to it)
        if (!sh.text?.runs.length || f.kind === 'line' || f.kind === 'wrap') continue;
        const res = formatWhole({ runs: sh.text.runs, paras: sh.text.paras, justify: sh.textAlign ?? 'center' }, f, {}, this.r.geoTextSize());
        const text = { runs: res.runs, ...(res.paras?.length ? { paras: res.paras } : {}) };
        doc.dirtyRects.push(shapeBox(sh));
        doc.updateShape(sh.id, { text, textAlign: res.justify === 'center' ? undefined : res.justify });
      }
    });
    this.requestScene();
    this.changed();
    return true;
  }

  /** Home ▸ Font with atoms picked: their labels' font, size (in points) or bold. False when it doesn't apply to labels. */
  private formatLabels(f: TextFormat): boolean {
    const doc = this.doc;
    const atoms = labelAtoms(doc, this.sel.atoms);
    if (!atoms.length) return false;
    let label: string | null = null;
    let change: (() => void) | null = null;
    if (f.kind === 'style' && 'font' in f.patch) { label = 'Label Font'; change = () => setLabelFont(doc, atoms, f.patch.font); }
    else if (f.kind === 'style' && f.patch.size !== undefined) { const pt = f.patch.size; label = 'Label Size'; change = () => setLabelSize(doc, atoms, pt); }
    else if (f.kind === 'grow') { const now = labelLookOf(doc, atoms).size ?? doc.style.labelSize; label = 'Label Size'; change = () => setLabelSize(doc, atoms, Math.max(1, now + f.by)); }
    else if (f.kind === 'toggle' && f.key === 'bold') { label = 'Bold Labels'; change = () => toggleLabelBold(doc, atoms); }
    if (!change || !label) return false;
    doc.edit(label, change);
    this.requestScene();
    this.changed();
    return true;
  }

  /**
   * The text box settings on the ribbon (Text Direction, Align Text, Columns, AutoFit) for each
   * picked text box, or the one being typed in (finished first); Align Text for picked shapes too.
   * False when nothing it goes for is picked.
   */
  setTextBox(change: TextBoxChange): boolean {
    const typing = this.captionEd ? this.captionEdId : null;
    if (this.captionEd) this.closeCaption();
    const doc = this.doc;
    const ids = typing !== null ? [typing] : [...this.sel.captions];
    const caps = ids.map((id) => doc.captions.get(id)).filter((c): c is Caption => !!c);
    if (change.kind === 'align') return this.alignInBox(change.at, caps, typing);
    if (!caps.length) return false;
    doc.edit(change.kind === 'dir' ? 'Text Direction' : change.kind === 'cols' ? 'Columns' : 'AutoFit', () => {
      for (const c of caps) {
        const frame = this.r.captionFrame(c);
        doc.dirtyRects.push(this.r.captionBox(c));
        if (change.kind === 'dir') {
          const q = (d?: Caption['dir']) => (d === 'vert' ? 90 : d === 'vert270' ? -90 : 0);
          const by = q(change.dir) - q(c.dir);
          // (a placeholder given the direction it has already: it is its own from now on, and no longer its layout's)
          const own = c.ph ? { ownDir: true as const } : {};
          if (!by) { if (c.ph && !c.ownDir) doc.updateCaption(c.id, own); continue; }
          // a placeholder's box stays as it is, its text run the other way in it: a title's, turned with it, would go off the slide
          const kept = runTextIn(c, change.dir, doc.textStyles);
          if (kept) { doc.updateCaption(c.id, { ...kept, ...own }); continue; }
          // another text box turns a quarter about its middle for each step, so it stays where it was
          const box = this.r.captionBox(c);
          const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
          const at = turnAbout(c, mid, by);
          const rot = normDegrees((c.rot ?? 0) + by);
          doc.updateCaption(c.id, { x: at.x, y: at.y, rot: rot || undefined, dir: change.dir, ...own });
        } else if (change.kind === 'cols') {
          const n = Math.max(1, Math.min(16, Math.round(change.cols)));
          if (n === 1) { doc.updateCaption(c.id, { cols: undefined, colGap: undefined }); continue; }
          doc.updateCaption(c.id, { cols: n, colGap: change.gap ?? c.colGap ?? 18, wrap: c.wrap ?? Math.max(36, frame.x2 - frame.x1) });
        } else if (!c.ph) {
          // AutoFit: a box that grows with its text, or one that keeps the height it has now
          if (change.fit === 'grow') doc.updateCaption(c.id, { fit: undefined, boxH: undefined, inBox: undefined });
          else doc.updateCaption(c.id, { fit: change.fit, boxH: c.boxH ?? frame.y2 - frame.y1, wrap: c.wrap ?? Math.max(36, frame.x2 - frame.x1) });
        }
      }
    });
    if (typing === null) this.requestOverlay();
    this.requestScene();
    this.changed();
    return true;
  }

  /** Align Text: the text of these text boxes and the picked shapes put at the top, in the middle or at the bottom, the boxes left where they are. */
  private alignInBox(at: 'top' | 'middle' | 'bottom', caps: Caption[], typing: number | null): boolean {
    const doc = this.doc;
    const boxes = caps.filter(hasBoxHeight);
    const shapes = typing !== null ? [] : [...this.sel.shapes].map((id) => doc.shapes.get(id)).filter((s): s is Shape => !!s && takesText(s));
    if (!boxes.length && !shapes.length) return false;
    doc.edit('Align Text', () => {
      for (const c of boxes) {
        const anchor = at === 'middle' ? 'ctr' as const : at === 'bottom' ? 'b' as const : undefined;
        if (c.inBox?.anchor === anchor) continue;
        const { anchor: _was, ...room } = c.inBox ?? { l: 0, t: 0, r: 0, b: 0, dy: this.topOfText(c) };
        doc.dirtyRects.push(this.r.captionBox(c));
        // (back at the top of a box with no margins: as a box never aligned has it, so it is where it was; a title made smaller to stay on its template's band keeps its place in its box)
        if (!anchor && !c.pbox && !(c.ph === 'title' && c.fit === 'shrink') && !room.l && !room.t && !room.r && !room.b) {
          const a = ((c.rot ?? 0) * Math.PI) / 180, by = this.topOfText({ ...c, inBox: undefined }) - room.dy;
          doc.updateCaption(c.id, { x: c.x - by * Math.sin(a), y: c.y + by * Math.cos(a), inBox: undefined });
          continue;
        }
        doc.updateCaption(c.id, { inBox: { ...room, ...(anchor ? { anchor } : {}) } });
      }
      for (const s of shapes) doc.updateShape(s.id, { textValign: at === 'middle' ? undefined : at });
    });
    if (typing === null) this.requestOverlay();
    this.requestScene();
    this.changed();
    return true;
  }

  /** How far below its box's top the first baseline is, of text that starts at the top. */
  private topOfText(c: Caption): number {
    return c.y - (c.ph ? placeholderRect(c, this.doc.textStyles?.[c.ph]).y1 : this.r.captionTop(c));
  }

  /** Where the first picked text box's or shape's text is, up and down in it; `grows` for a text box as tall as its text, which has no room for another place. */
  alignTextLook(): { at: 'top' | 'middle' | 'bottom'; grows?: boolean } | null {
    // (typing in a shape: that shape)
    const typing = this.captionEd ? this.captionEdId : null, doc = this.doc;
    const caps = (typing !== null ? [typing] : [...this.sel.captions]).map((id) => doc.captions.get(id)).filter((c): c is Caption => !!c);
    const c = caps.find(hasBoxHeight);
    if (c) return { at: c.inBox?.anchor === 'ctr' ? 'middle' : c.inBox?.anchor === 'b' ? 'bottom' : 'top' };
    const s = typing !== null ? undefined : [...this.sel.shapes].map((id) => doc.shapes.get(id)).find((x) => x && takesText(x));
    if (s) return { at: s.textValign ?? 'middle' };
    return caps.length ? { at: 'top', grows: true } : null;
  }

  /** The text box settings of the first picked text box (or the one being typed in). */
  textBoxLook(): { dir: 'horz' | 'vert' | 'vert270'; cols: number; gap?: number; fit: 'grow' | 'shrink' | 'fixed'; ph: boolean } | null {
    const id = this.captionEd ? this.captionEdId : [...this.sel.captions][0];
    const c = id !== null && id !== undefined ? this.doc.captions.get(id) : undefined;
    if (!c) return null;
    return { dir: c.dir ?? 'horz', cols: c.cols ?? 1, ...(c.cols && c.cols > 1 ? { gap: c.colGap ?? 0 } : c.colGap !== undefined ? { gap: c.colGap } : {}), fit: c.fit ?? 'grow', ph: !!c.ph };
  }

  /** The space before and after every paragraph of the text boxes and shapes picked, null where they differ. */
  private spacingPicked(): { before: number | null; after: number | null } {
    const texts = [...[...this.sel.captions].map((id) => this.doc.captions.get(id)), ...[...this.sel.shapes].map((id) => this.doc.shapes.get(id)?.text)];
    const paras = texts.flatMap((t) => (t && (t.runs.length || t.paras?.length) ? fitParas(t.paras, t.runs.length ? paraCount(plainText(t.runs)) : 1) : []));
    return { before: paraShared(paras, 'spaceBefore'), after: paraShared(paras, 'spaceAfter') };
  }

  /** How the text the ribbon's Font and Paragraph buttons would change looks now (for showing which are on). */
  textLook(): { style: rt.RunStyle; align?: Justify; list?: 'bullet' | 'number'; line: number; before?: number | null; after?: number | null; wrap?: number; link?: boolean; defaultSize: number; defaultFont?: string; defaultColor?: string } | null {
    const st = this.doc.style;
    const ed = this.captionEd?.ed;
    if (this.labelTyping) return { style: this.labelTyping.look(), line: 1, defaultSize: st.labelSize, defaultFont: st.labelFont || 'Arial' };
    if (ed) {
      const p = ed.currentPara();
      return { style: ed.currentStyle(), align: ed.currentAlign(), list: p.list, line: ed.t.lineSpacing ?? 1, ...ed.spacingLook(), wrap: ed.t.wrap, link: !!ed.linkHere(), defaultSize: ed.defaultSize, defaultFont: ed.defaults.font ?? st.captionFont, ...(ed.defaults.color ? { defaultColor: ed.defaults.color } : {}) };
    }
    const c = [...this.sel.captions].map((id) => this.doc.captions.get(id)).find((x): x is Caption => !!x);
    if (c) {
      const base = c.ph ? this.doc.textStyles?.[c.ph] : undefined;
      const runs = applyBase(c.runs, base);
      const len = plainText(runs).length;
      return { style: len ? rt.commonStyle(runs, 0, len) : { ...(base ?? {}) }, align: c.justify ?? 'left', list: c.paras?.[0]?.list, line: c.lineSpacing ?? 1, ...this.spacingPicked(), wrap: c.wrap, defaultSize: base?.size ?? st.captionSize, defaultFont: base?.font ?? st.captionFont, ...(base?.color ? { defaultColor: base.color } : {}) };
    }
    const sh = [...this.sel.shapes].map((id) => this.doc.shapes.get(id)).find((x): x is Shape => !!x && x.kind === 'geo' && !!x.text?.runs.length);
    if (sh?.text) {
      const len = plainText(sh.text.runs).length;
      return { style: rt.commonStyle(sh.text.runs, 0, len), align: sh.textAlign ?? 'center', line: 1, ...this.spacingPicked(), defaultSize: this.r.geoTextSize(), defaultFont: st.captionFont };
    }
    // atoms picked: their labels (the font box shows the drawing's font, greyed, where they have none of their own)
    const atoms = labelAtoms(this.doc, this.sel.atoms);
    if (atoms.length) {
      const l = labelLookOf(this.doc, atoms);
      return { style: { ...(l.font ? { font: l.font } : {}), ...(l.size !== undefined ? { size: l.size } : {}), ...(l.bold ? { bold: true } : {}) }, line: 1, defaultSize: st.labelSize, defaultFont: l.mixedFont ? 'Mixed' : st.labelFont || 'Arial' };
    }
    return null;
  }

  // ------------------------------------------------------------------ text above and below arrows

  /** A new reaction arrow shows its "+" boxes for a few seconds; after that they show on hover. */
  private freshArrow: { id: number; until: number } | null = null;
  private helperHover: { id: number; side: ArrowSide } | null = null;
  private emptySides: { version: string; map: Map<number, Record<ArrowSide, boolean>> } | null = null;
  /** How long a new arrow's "+" boxes stay up (ms). */
  static HELPER_TIME = 4000;

  private offerArrowText(): void {
    const id = [...this.sel.arrows][0];
    const r = id !== undefined ? this.doc.arrows.get(id) : undefined;
    if (!r || !takesHelpers(r, this.doc) || !schemePrefs.helpers) return;
    const until = performance.now() + Editor.HELPER_TIME;
    this.freshArrow = { id: r.id, until };
    setTimeout(() => { if (this.freshArrow?.until === until) { this.freshArrow = null; this.requestOverlay(); } }, Editor.HELPER_TIME + 20);
  }

  /**
   * Which sides of an arrow offer a guide for new text (worked out once per change to the
   * drawing): above and below while empty, and the Results line once there is text below but no Results yet.
   */
  private sidesFree(r: Arrow): Record<ArrowSide, boolean> {
    // (and the role reach, Settings ▸ Schemes: which text an arrow owns depends on it)
    const v = `${this.doc.stamp} ${ROLE_LIMITS.reach} ${ROLE_LIMITS.lane}`;
    if (this.emptySides?.version !== v) this.emptySides = { version: v, map: new Map() };
    let got = this.emptySides.map.get(r.id);
    if (!got) {
      const t = arrowTexts(this.doc, this.measure(), r, this.schemeItems());
      got = { above: !t.above.length, below: !t.below.length, results: !!t.below.length && !t.results.length };
      this.emptySides.map.set(r.id, got);
    }
    return got;
  }

  /** The "+" box at a point: on a new arrow, or (`hovering`) one shown because the pointer is near it. */
  private helperAt(p: Vec, hovering: boolean): { id: number; side: ArrowSide } | null {
    if (!schemePrefs.helpers || this.captionEd || this.textFirst && this.tool.kind !== 'arrow') return null;
    const L = this.doc.style.bondLength;
    for (const r of this.doc.arrows.values()) {
      if (isHidden(r) || !takesHelpers(r, this.doc)) continue;
      const fresh = this.freshArrow?.id === r.id;
      const shown = (s: ArrowSide) => fresh || this.helperHover?.id === r.id && this.helperHover.side === s;
      for (const side of ARROW_SIDES) {
        if (!this.sidesFree(r)[side]) continue;
        const b = helperBox(this.doc, r, side, this.measure(), this.schemeItems());
        // hovering finds a box within reach; a click needs the box to be showing and under it
        const pad = hovering ? L * 0.5 : 0;
        if (p.x < b.x1 - pad || p.x > b.x2 + pad || p.y < b.y1 - pad || p.y > b.y2 + pad) continue;
        if (!hovering && !shown(side)) continue;
        if (this.sidesFree(r)[side]) return { id: r.id, side };
      }
    }
    return null;
  }

  private drawArrowHelpers(ctx: CanvasRenderingContext2D, px: number, colour: string): void {
    if (!schemePrefs.helpers || this.captionEd) return;
    const boxes: Rect[] = [];
    const f = this.freshArrow;
    const fr = f && performance.now() < f.until ? this.doc.arrows.get(f.id) : undefined;
    if (fr && !isHidden(fr) && takesHelpers(fr, this.doc)) for (const side of ARROW_SIDES) if (this.sidesFree(fr)[side]) boxes.push(helperBox(this.doc, fr, side, this.measure(), this.schemeItems()));
    const h = this.helperHover;
    const hr = h ? this.doc.arrows.get(h.id) : undefined;
    if (h && hr && hr !== fr && !isHidden(hr) && takesHelpers(hr, this.doc) && this.sidesFree(hr)[h.side]) boxes.push(helperBox(this.doc, hr, h.side, this.measure(), this.schemeItems()));
    if (!boxes.length) return;
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = px;
    ctx.setLineDash([3 * px, 2.5 * px]);
    for (const b of boxes) {
      ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      // a "+" in the middle
      const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2, k = Math.min(b.y2 - b.y1, b.x2 - b.x1) * 0.28;
      ctx.save();
      ctx.setLineDash([]);
      ctx.lineWidth = 1.4 * px;
      ctx.beginPath();
      ctx.moveTo(cx - k, cy); ctx.lineTo(cx + k, cy);
      ctx.moveTo(cx, cy - k); ctx.lineTo(cx, cy + k);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** Start typing reagents or conditions above or below an arrow, centred on it. */
  typeBesideArrow(id: number, side: ArrowSide): void {
    const r = this.doc.arrows.get(id);
    if (!r) return;
    this.freshArrow = null;
    this.helperHover = null;
    const m = this.measure();
    const slot = sideSlot(this.doc, m, r, side);
    // the first line's baseline, so the text sits about where it will settle
    const size = textSize(this.doc, side);
    const at = add(slot.mid, mul(slot.out, slot.gap + size * (side === 'above' ? 0.25 : 0.8)));
    this.sel = emptySel();
    this.openCaption(null, at, undefined, undefined, {
      justify: textJustify(this.doc, side, r),
      size,
      font: textFont(this.doc, side),
      // once typed: counted as the arrow's conditions, the arrow fitted to it and the text lined up
      done: (cid) => {
        const a = this.doc.arrows.get(id);
        if (a) adoptSideCaption(this.doc, this.measure(), a, cid, side);
      },
    });
    this.requestOverlay();
  }

  /** The text above and below a reaction arrow and its Results line (the side panel's fields), as plain text, with how each lines up. */
  arrowSideText(id: number): (Record<ArrowSide, string> & { align: Record<ArrowSide, 'left' | 'center' | 'right'> }) | null {
    const r = this.doc.arrows.get(id);
    if (!r || !isStepArrow(this.doc, r)) return null;
    const t = arrowTexts(this.doc, this.measure(), r, this.schemeItems());
    const one = (cs: Caption[]) => (cs[0] ? plainText(cs[0].runs) : '');
    const align = { above: sideAlign(this.doc, r, 'above', t.above), below: sideAlign(this.doc, r, 'below', t.below), results: sideAlign(this.doc, r, 'results', t.results) };
    return { above: one(t.above), below: one(t.below), results: one(t.results), align };
  }

  /** Set the text above or below the picked reaction arrow, or its Results line, from the side panel. */
  setArrowSideText(id: number, side: ArrowSide, text: string): void {
    const r = this.doc.arrows.get(id);
    if (!r) return;
    const before = this.doc.version;
    this.doc.edit(side === 'above' ? 'Text Above Arrow' : side === 'below' ? 'Text Below Arrow' : 'Results Under Arrow', () => setSideText(this.doc, this.measure(), r, side, text));
    if (this.doc.version !== before) this.changed();
  }

  /** Line up one side of an arrow's text its own way (null: as the drawing style says), then line the text up again. */
  setArrowTextAlign(id: number, side: ArrowSide, how: 'left' | 'center' | 'right' | null): void {
    const r = this.doc.arrows.get(id);
    if (!r) return;
    const align = { ...r.textLook?.align };
    if (how) align[side] = how; else delete align[side];
    const look = { ...r.textLook, align: Object.keys(align).length ? align : undefined };
    if (!look.align) delete look.align;
    this.doc.edit('Arrow Text Alignment', () => {
      this.doc.updateArrow(id, { textLook: Object.keys(look).length ? look : undefined });
      const now = this.doc.arrows.get(id)!;
      // with no choice of its own a side goes back to the drawing's alignment
      if (!how) {
        const t = arrowTexts(this.doc, this.measure(), now, this.schemeItems());
        const j = sideAlign(this.doc, now, side, t[side]);
        for (const c of t[side]) if (c.justify !== j) this.doc.updateCaption(c.id, { justify: j });
      }
      lineUpText(this.doc, this.measure(), now);
    });
    this.changed();
  }

  /** Show or hide the dashed text guides on the selected arrows (null: as usual, only on plain reaction arrows). */
  setArrowGuides(ids: number[], on: boolean | null, byDefault?: (r: Arrow, doc: Doc) => boolean): void {
    this.doc.edit(on === false ? 'Hide Text Guides' : on === true ? 'Show Text Guides' : 'Reset Text Guides', () => {
      for (const id of ids) {
        const r = this.doc.arrows.get(id);
        if (!r) continue;
        const look = { ...r.textLook };
        // (an arrow that shows them or not by default anyway is put back to its default, each arrow on its own)
        if (on === null || (byDefault && byDefault(r, this.doc) === on)) delete look.guides; else look.guides = on;
        this.doc.updateArrow(id, { textLook: Object.keys(look).length ? look : undefined });
      }
    });
    // shown at once, as a new arrow's are
    if (on && ids.length === 1) { const r = this.doc.arrows.get(ids[0]); if (r && takesHelpers(r, this.doc)) { const until = performance.now() + Editor.HELPER_TIME; this.freshArrow = { id: r.id, until }; setTimeout(() => { if (this.freshArrow?.until === until) { this.freshArrow = null; this.requestOverlay(); } }, Editor.HELPER_TIME + 20); } }
    this.changed();
  }

  /**
   * Make the selected arrows reaction, mechanism or plain arrows (Arrow Type). A curved arrow
   * can't be a reaction step (outside a catalytic cycle). How many changed.
   */
  setArrowKind(kind: ArrowKind): number {
    const ids = [...this.sel.arrows].filter((id) => {
      const r = this.doc.arrows.get(id);
      return !!r && arrowKind(r) !== kind && !(kind === 'reaction' && (r.sweep || r.bez?.length) && !r.step);
    });
    if (!ids.length) return 0;
    this.doc.edit('Arrow Type', () => {
      for (const id of ids) { const r = this.doc.arrows.get(id)!; this.doc.updateArrow(id, { kind: kind === drawnKind(r) ? undefined : kind }); }
    });
    this.changed();
    return ids.length;
  }

  /** Put each numbered step of the selected arrows' text (or selected text) on a line of its own ("1. n-BuLi; 2. PhCHO"). True when something changed. */
  splitSteps(): boolean {
    const ids = new Set<number>(this.sel.captions);
    const arrows: Arrow[] = [];
    for (const id of this.sel.arrows) {
      const r = this.doc.arrows.get(id);
      if (!r) continue;
      arrows.push(r);
      const t = arrowTexts(this.doc, this.measure(), r, this.schemeItems());
      for (const c of [...t.above, ...t.below, ...t.results]) ids.add(c.id);
    }
    const changes: [number, TextRun[]][] = [];
    for (const id of ids) { const c = this.doc.captions.get(id); const runs = c && splitStepRuns(c.runs); if (runs) changes.push([id, runs]); }
    if (!changes.length) return false;
    this.doc.edit('Split Steps onto Lines', () => {
      const boxes = arrows.map((r) => boxesRoundText(this.doc, this.measure(), r));
      for (const [id, runs] of changes) this.doc.updateCaption(id, { runs });
      arrows.forEach((r, i) => lineUpText(this.doc, this.measure(), this.doc.arrows.get(r.id)!, boxes[i]));
    });
    this.changed();
    return true;
  }

  /**
   * Text typed with the Text tool that is only an atom or group (Br, OMe, CO2Me), started on or
   * next to the end of a bond, becomes that atom's label, as if typed on the atom. True when it did.
   * `counted`: the text with a count lowered before its sign (O₂-), which is an ion of its own: it stays text, and that is said.
   */
  private labelFromText(caption: number, text: string, at: Vec, counted?: string): boolean {
    if (this.textFirst || !isAtomText(text)) return false;
    const doc = this.doc;
    let best: Atom | null = null, bestD = Infinity;
    for (const a of doc.atomsNear(at, doc.style.bondLength * 0.6 * 1.5)) {
      if (a.label || a.z !== 6 || !doc.degree(a.id) || a.multi || a.attach) continue;
      const d = dist(a, at);
      if (d <= doc.style.bondLength * 0.6 * (a.s ?? 1) && d < bestD) { best = a; bestD = d; }
    }
    // (the nearest atom it would have labeled is held, or hidden as a ChemDraw object: the text stays text, and is
    // not made an atom on top of it)
    if (best && !this.pickableAtom(best.id)) return false;
    if (!best) return this.atomFromText(caption, text);
    if (counted) { this.say(`“${counted}” stays text: its lowered number counts atoms, so it isn't a label for the end of a bond.`); return false; }
    const id = best.id;
    const styled = styleLabel(text.trim());
    doc.edit('Text to Atom', () => {
      doc.removeCaption(caption);
      this.applyLabel(id, styled.label);
      if (styled.marks && doc.atoms.get(id)?.label) doc.updateAtom(id, { labelMarks: styled.marks });
    });
    this.lastEdited = id;
    this.say(`${text} is now an atom on the bond. Undo (Ctrl+Z) to keep it as text.`);
    return true;
  }

  /**
   * Text typed with the Text tool away from any bond that is only an atom, a formula of one atom
   * (N, NH2, H2O) or a group (OMe, CO2Me) becomes an atom with that label, as a drawn atom is: a
   * ring or bond drawn on it takes it in (benzene on N makes pyridine). It reads as written, with
   * no hydrogens it doesn't show (N is N, not NH3; molfile.ts). A compound of more than one atom
   * (CH2Cl2, DMAP, MeOH), an ion and text over or under a reaction arrow stay text, read as
   * chemistry as before (chem/species.ts). True when it did.
   */
  private atomFromText(caption: number, text: string): boolean {
    const doc = this.doc;
    const c = doc.captions.get(caption);
    // (II, IV: numbers, not atoms)
    if (!c || /[+\-−–]$/.test(text) || /^[IVXL]{2,}$/.test(text)) return false;
    const sp = readSpecies(text);
    if (sp ? sp.charge || sp.graph.atoms.filter((a) => a.z !== 1).length > 1 : labelOverValent(text, 1).length) return false;
    const read = captionReading(doc, c, this.measure());
    if (!read.species && read.why === 'arrow') return false;
    // the label's first letter where the text's was
    const run = c.runs[0];
    const size = run?.size ?? doc.style.captionSize;
    const box = this.r.captionBox(c);
    const first = measureText([...text][0], size, run?.font ?? doc.style.captionFont, '');
    const p = { x: box.x1 + first / 2, y: c.y - size * 0.36 };
    const styled = styleLabel(text);
    // one element with or without hydrogens (N, NH2, H2O) is shown and read just as written
    // until it is bonded (Doc.addBond), not with the hydrogens worked out (NH3, OH2)
    const el = ELEMENT_WITH_H.exec(text)?.[1];
    // (Ac, Pr, Np and Ts written alone are the groups, as typed on an atom: applyLabel)
    // (and Ar the generic aryl group, as typed on an atom)
    const z = el && el !== 'D' && el !== 'T' && el !== 'Ar' && !typedGroup(text) ? elementNumber(el) : undefined;
    let id = 0;
    doc.edit('Text to Atom', () => {
      doc.removeCaption(caption);
      id = doc.addAtom(p.x, p.y, 6, { asTyped: true }).id;
      if (z !== undefined) {
        doc.updateAtom(id, { z, label: text });
      } else {
        this.applyLabel(id, styled.label);
        if (styled.marks && doc.atoms.get(id)?.label) doc.updateAtom(id, { labelMarks: styled.marks });
      }
    });
    this.lastEdited = id;
    this.say(`${text} is now an atom. Undo (Ctrl+Z) to keep it as text.`);
    return true;
  }

  private newCaption(p: Vec): void {
    this.openCaption(null, p);
  }

  /** Insert > Symbol with nothing being typed: a new text in the middle of the view, holding what is typed, still open for more (as PowerPoint makes a text box). */
  typeNew(text: string): void {
    const rect = this.r.overlay.getBoundingClientRect();
    this.openCaption(null, this.r.toDoc(rect.width / 2, rect.height / 2));
    this.captionEd?.ed.type(text);
  }

  /** Start typing into a caption (Add Caption, Add ID Label). */
  typeInto(id: number): void {
    this.editCaption(id);
    // (made by the newest step: left empty, it goes with that step, as text never typed does)
    if (this.captionEdId === id) this.freshCaption = { id, step: this.doc.topStep };
  }

  /** The caption typeInto opened, and the step that made it. */
  private freshCaption: { id: number; step: object | undefined } | null = null;
  /** Typing is being stopped for an Undo or Redo (finishTypingForUndo). */
  private forUndo = false;

  /**
   * Stop typing before Undo or Redo: the text is finished, except that a text box Add Caption just
   * made and left empty is left for the Undo, which takes it back with the step that made it.
   */
  finishTypingForUndo(): void {
    this.forUndo = true;
    try { this.closeCaption(); } finally { this.forUndo = false; }
  }

  private editCaption(id: number, client?: { x: number; y: number }): void {
    const c = this.doc.captions.get(id);
    if (!c) return;
    let at: Vec | undefined;
    if (client) {
      const rect = this.r.overlay.getBoundingClientRect();
      at = this.r.toDoc(client.x - rect.left, client.y - rect.top);
    }
    this.openCaption(c, { x: c.x, y: c.y }, at);
  }

  /**
   * Type into a new caption at a point (a text box when `wrap` is given), or into an existing
   * one, with the caret at `click`. New text takes the document's caption style; everything
   * can be restyled in the bar above the text.
   */
  private openCaption(c: Caption | null, at: Vec, click?: Vec, wrap?: number, opts?: { justify?: Justify; size?: number; font?: string; done?: (id: number) => void }): void {
    this.closeCaption();
    this.commitLabel();
    // (what was selected isn't what is typed now: left selected, Delete after typing would take it away)
    if (!c && this.hasSelection()) this.clearSelection();
    const doc = this.doc;
    const st = doc.style;
    // a slide's title and text placeholders take the slide master's formatting
    const base = c?.ph ? doc.textStyles?.[c.ph] : captionBase(st);
    // (a font asked for, the arrow text font beside an arrow, over the captions' own)
    const defaults = c?.ph && base ? { ...base } : { ...styleFromFace(st.captionFace), size: opts?.size ?? st.captionSize, ...base, ...(opts?.font && opts.font !== st.captionFont ? { font: opts.font } : {}) };
    const hide = (id: number | null) => {
      const shown = this.r.hiddenCaption !== null ? doc.captions.get(this.r.hiddenCaption) : null;
      if (shown) doc.dirtyRects.push(this.r.captionBox(shown));
      this.r.hiddenCaption = id;
      if (c) doc.dirtyRects.push(this.r.captionBox(c));
      this.requestScene();
    };
    if (c) hide(c.id);
    const id = c?.id ?? null;
    const r = this.r;
    const host = {
      host: this.host,
      // (read as it is used: a zoom or a view restored puts a new one in its place)
      get view() { return r.view; },
      toScreen: (p: Vec) => this.r.toScreen(p),
      measure: (t: string, size: number, family: string, style: string) => measureText(t, size, family, style),
      defaultSize: base?.size ?? st.captionSize,
      defaultFont: base?.font ?? st.captionFont,
      redraw: () => this.requestOverlay(),
      enterFinishes: () => this.enterFinishesText(c?.ph ? 'other' : 'text'),
      refused: (message: string) => this.onNotice(message),
      // a text box on a slide or design page shows its own frame and handles
      framed: this.textFirst && !!c,
      ...(c?.inBox ? { startOf: (t: RichText) => {
        const now = putInBox({ ...c, runs: t.runs, paras: t.paras, wrap: t.wrap, lineHeight: t.lineHeight, lineSpacing: t.lineSpacing }, base, st.captionSize);
        return { x: now.x, y: now.y };
      } } : {}),
    };
    // (on a slide, lines spaced as PowerPoint spaces them, as they are drawn)
    const lines = this.r.slideLines();
    const initial = c
      ? { runs: applyBase(c.runs, base), paras: c.paras, justify: c.justify, wrap: c.wrap, width: c.width, lineHeight: c.lineHeight, lineSpacing: c.lineSpacing, cols: c.cols, colGap: c.colGap, boxH: c.boxH, inBox: c.inBox, fit: c.fit, ph: c.ph, dir: c.dir, ...lines }
      : { runs: [], justify: opts?.justify ?? 'left' as const, wrap, ...lines };
    const ed = new CaptionEditor(host, at, initial, defaults, (res) => {
      if (this.captionEd === ed) { this.captionEd = null; this.captionEdId = null; }
      if (id !== null) hide(null);
      const empty = !plainText(res.runs).trim();
      const cur = id !== null ? doc.captions.get(id) : null;
      let made = 0;
      const fields: Partial<Caption> = {
        x: res.x, y: res.y, runs: stripBase(res.runs, base), justify: res.justify, paras: res.paras,
        wrap: res.wrap, width: res.width, lineHeight: res.lineHeight, lineSpacing: res.lineSpacing,
      };
      if (cur?.ph && empty) {
        // an emptied placeholder stays, showing its prompt again
        const paras = cur.ph === 'body' ? [{ list: 'bullet' as const }] : undefined;
        if (cur.runs.length || JSON.stringify(cur.paras) !== JSON.stringify(paras)) doc.edit('Edit Text', () => doc.updateCaption(cur.id, { runs: [], paras }));
      } else if (cur) {
        const fresh = this.freshCaption?.id === cur.id ? this.freshCaption : null;
        if (fresh) this.freshCaption = null;
        if (empty) {
          // a text box Add Caption just made, left empty: it goes with the step that made it (or,
          // stopped for Undo, is left for the Undo to take back with that step, so Redo has it)
          const unused = !!fresh && !plainText(cur.runs).trim() && doc.topStep === fresh.step;
          if (!(unused && (this.forUndo || doc.dropStep(fresh!.step)))) doc.edit('Delete Text', () => doc.removeCaption(cur.id));
        }
        // (nothing typed: no step, though the editor hands the runs back with their fields in another order)
        else if ((Object.keys(fields) as (keyof Caption)[]).some((k) => !sameData(k === 'runs' ? rt.normalizeRuns(cur.runs) : cur[k], fields[k]))) {
          doc.edit('Edit Text', () => doc.updateCaption(cur.id, fields));
        }
      } else if (!empty) {
        doc.edit('Caption', () => { const nc = doc.addCaption({ ...fields, x: res.x, y: res.y, runs: fields.runs!, justify: res.justify }); made = nc.id; opts?.done?.(nc.id); });
        // only an atom label, typed at a bond end: it becomes that atom (Undo brings the text back)
        if (!wrap && !opts?.done) {
          const typed = plainText(res.runs), text = typed.trim(), lead = typed.length - typed.trimStart().length;
          const sub = res.runs.flatMap((r) => Array<boolean>(r.text.length).fill(!!r.sub));
          // (O2- with its 2 lowered is superoxide, which no bond's end is: it stays text)
          const counted = withLoweredCount(text, (i) => sub[i + lead]);
          this.labelFromText(made, text, at, counted === text ? undefined : counted);
        }
      }
      const done = empty ? 0 : cur?.id ?? made;
      // on a slide, the text box stays selected when typing stops (Esc, or a click on the ribbon),
      // as in PowerPoint, for the ribbon's Font and Paragraph groups to change it as a whole; a
      // click on the slide picks what it lands on after this
      const keep = done || (cur?.ph ? cur.id : 0);
      if (doc.textStyles && keep && doc.captions.has(keep)) {
        this.sel = emptySel();
        this.sel.captions.add(keep);
        this.requestOverlay();
      }
      this.changed();
      if (done && doc.captions.has(done)) this.onCaptionDone(done);
    }, c?.rot ?? 0);
    this.captionEd = ed;
    this.captionEdId = id;
    if (click) {
      const q = c?.rot ? turnAbout(click, at, -c.rot) : click;
      ed.ed.setCaret(ed.ed.placeAt(q.x - at.x, q.y - at.y));
    }
    // the Slides ribbon shows the text's look from the start (a new, empty text box too)
    CaptionEditor.onState?.();
  }

  // ------------------------------------------------------------------ text in design shapes

  /** Select these shapes (from the Layers panel). */
  selectShapes(ids: number[]): void {
    this.closeCaption();
    this.sel = emptySel();
    for (const id of ids) if (this.doc.shapes.has(id)) this.sel.shapes.add(id);
    this.requestOverlay();
    this.onChange();
  }

  /** Select these objects (from the Animation pane). */
  selectThese(sel: Selection): void {
    this.closeCaption();
    this.sel = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(sel.captions), arrows: new Set(sel.arrows), shapes: new Set(sel.shapes) };
    for (const b of this.doc.bonds.values()) if (this.sel.atoms.has(b.a1) && this.sel.atoms.has(b.a2)) this.sel.bonds.add(b.id);
    this.requestOverlay();
    this.onChange();
  }

  /**
   * Take what is hidden or locked (in the Selection Pane: a shape's or text's Hide or Lock, or a ChemDraw object's
   * OleMark.hidden) out of the selection, so Delete, Cut and the arrow keys can't change something that isn't drawn or
   * that clicks pass through. Called after the Selection Pane hides or locks something.
   */
  dropHiddenFromSelection(): void {
    const d = this.doc, s = this.sel;
    const gone = (ids: Set<number>, hidden: (id: number) => boolean) => { let n = 0; for (const id of [...ids]) if (hidden(id)) { ids.delete(id); n++; } return n; };
    // (and the text and arrows of a figure hidden or locked with them, figureHeld)
    const held = figureHeld(d).locked;
    const dropped = gone(s.atoms, (id) => { const a = d.atoms.get(id); return !!a && (oleHidden(a) || held.atoms.has(id)); })
      + gone(s.bonds, (id) => { const b = d.bonds.get(id); return !!b && (bondOleHidden(d, b) || held.atoms.has(b.a1) || held.atoms.has(b.a2)); })
      + gone(s.captions, (id) => { const c = d.captions.get(id); return !!c && (!!c.hidden || oleHidden(c) || held.captions.has(id)); })
      + gone(s.arrows, (id) => { const r = d.arrows.get(id); return !!r && (oleHidden(r) || held.arrows.has(id)); })
      + gone(s.shapes, (id) => { const x = d.shapes.get(id); return !!x && (!!x.hidden || !!x.locked || oleHidden(x)); });
    if (!dropped) return;
    this.activeHandle = null;
    this.requestOverlay();
    this.onChange();
  }

  /** The shapes selected now. */
  selectedShapes(): number[] {
    return [...this.sel.shapes];
  }

  /** Typing into a text box finished, leaving it with text (for reading it as chemistry). */
  onCaptionDone: (id: number) => void = () => {};

  /** Smart guides: things moved snap into line with other structures, text, shapes and the page (presentations and designs; Alt turns them off while dragging). */
  smartGuides = false;
  /** The drawing's guides changed (added, moved, taken away): the file has changed, and the Guides toolbox shows it. */
  onGuides: () => void = () => {};

  /** Change the drawing's guides as one step of Undo named `label` (nothing changed: no step). */
  setGuides(g: CanvasGuides | null, label: string): void {
    // (no change, as a guide let go where it was picked up: no step, and the file isn't changed)
    if (JSON.stringify(g) === JSON.stringify(this.doc.guides)) { this.onGuides(); return; }
    this.doc.edit(label, () => this.doc.setGuides(g));
    this.onGuides();
    this.changed();
  }
  /** The guide lines the grabbed atom snapped onto in the move going on (shown brighter). */
  private guideSnapped: CanvasGuideLine[] = [];

  /** Moves snap to the drawing's guides. */
  private guidesSnap(): boolean {
    const g = this.doc.guides;
    return !!g && g.shown && !g.snapOff && (g.list.length > 0 || g.grid);
  }

  /** The guide under a point (the Select tool drags it). */
  private guideUnder(p: Vec): { index: number; part: 'middle' | 'x' | 'y' } | null {
    const g = this.doc.guides;
    return g ? guideAt(p, g, this.tol(4)) : null;
  }

  /** What part of the drawing the window shows, in points. */
  viewArea(): { x1: number; y1: number; x2: number; y2: number } {
    const a = this.r.toDoc(0, 0), b = this.r.toDoc(this.r.overlay.clientWidth, this.r.overlay.clientHeight);
    return { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
  }

  /** The point a move snaps to guides by: the atom grabbed, the end of the bond grabbed nearer the press, or a caption's corner. */
  private grabbedPoint(d: Drag): Vec | null {
    const h = d.hit;
    if (!h) return null;
    if (h.kind === 'atom') { const a = this.doc.atoms.get(h.id); return a ? { x: a.x, y: a.y } : null; }
    if (h.kind === 'bond') {
      const b = this.doc.bonds.get(h.id);
      const p = b && this.doc.atoms.get(b.a1), q = b && this.doc.atoms.get(b.a2);
      if (!p || !q) return null;
      return dist(p, d.start) <= dist(q, d.start) ? { x: p.x, y: p.y } : { x: q.x, y: q.y };
    }
    if (h.kind === 'caption') { const c = this.doc.captions.get(h.id); return c ? { x: c.x, y: c.y } : null; }
    return null;
  }

  /** Draw the guides: their lines across the window, ruler ticks along them, and a crosshair's middle. */
  private drawGuides(ctx: CanvasRenderingContext2D, px: number): void {
    const g = this.doc.guides;
    if (!g?.shown || (!g.list.length && !g.grid)) return;
    const area = this.viewArea();
    const colour = g.color ?? (this.dark ? '#4fc3f7' : '#1b8fd0');
    // (Guides toolbox > Look: how see-through, on top of the grid's own lightness)
    const solid = 1 - (g.clear ?? 0);
    const lines = guideLines(g, area);
    const minGap = 5 * px;
    ctx.save();
    ctx.strokeStyle = colour;
    for (const l of lines) {
      const snapped = this.drag?.mode === 'move' && this.guideSnapped.some((s) => s.axis === l.axis && s.at === l.at);
      ctx.globalAlpha = (l.guide === null ? 0.35 : snapped ? 1 : 0.8) * (snapped ? 1 : solid);
      ctx.lineWidth = (snapped ? 2 : 1) * px;
      ctx.beginPath();
      if (l.axis === 'x') { ctx.moveTo(l.at, area.y1); ctx.lineTo(l.at, area.y2); } else { ctx.moveTo(area.x1, l.at); ctx.lineTo(area.x2, l.at); }
      // the ticks, as on a ruler, major and minor, on every line (the grid's own lines too)
      const [a, b] = l.axis === 'x' ? [area.y1, area.y2] : [area.x1, area.x2];
      for (const t of ticksBetween(a, b, l.origin, g, minGap)) {
        const half = (t.major ? 6 : 3) * px;
        if (l.axis === 'x') { ctx.moveTo(l.at - half, t.at); ctx.lineTo(l.at + half, t.at); } else { ctx.moveTo(t.at, l.at - half); ctx.lineTo(t.at, l.at + half); }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = Math.max(0.3, solid);
    ctx.lineWidth = 1.5 * px;
    ctx.fillStyle = this.dark ? '#10161f' : '#ffffff';
    for (const x of g.list) {
      if (x.kind !== 'cross') continue;
      ctx.beginPath();
      ctx.arc(x.x, x.y, 4 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Where a moved selection (its box at the start, dragged `raw`) lands on the grid and drawing guides, when there are any (Slides). */
  moveSnap: ((box: Rect, raw: Vec, tol: number) => Vec) | null = null;
  /** Text boxes take a click as typing (Slides and Design), with an I-beam over them. */
  textFirst = false;
  /** View > Reading Mode is on: marks drawn over the page are made to show up on it. */
  dark = false;

  /** What the pointer was last over (to change the pointer when Ctrl is pressed or let go). */
  private lastHover: { onRotate: boolean; handle: Handle | null; h: Hit; tilt?: 'x' | 'y' | null } | null = null;
  /** The pointer is on a text box's border (Slides, Design). */
  private overBorder = false;

  /** Show the pointer that says what a click or drag will do where the mouse is. */
  private showPointer(ctrl: boolean): void {
    if (this.tool.kind === 'ink' && !this.drag && !this.painter) { this.showInkCursor(); return; }
    const o = this.lastHover;
    if (!o || this.drag) return;
    if (this.painter) { this.r.overlay.style.cursor = BRUSH; return; }
    const { onRotate, handle, h } = o;
    if (o.tilt) { this.r.overlay.style.cursor = o.tilt === 'x' ? 'ns-resize' : 'ew-resize'; return; }
    if (this.overBorder && !o.handle && !o.onRotate) { this.r.overlay.style.cursor = 'move'; return; }
    // a curved arrow tool over a selected S's line: a drag there reshapes it
    if (!onRotate && !handle && h?.kind === 'arrow' && this.curvedTool() && this.isSelected(h) && this.doc.arrows.has(h.id) && bezPoints(this.doc.arrows.get(h.id)!)) { this.r.overlay.style.cursor = BEND; return; }
    const r = !onRotate && handle?.kind === 'arrow' && (handle.which === 'ea' || handle.which === 'eb') ? this.doc.arrows.get(handle.id) : undefined;
    if (r && handle) { // (none once the arrow under the pointer is deleted or undone)
      this.r.overlay.style.cursor = arcHandleCursor(handle.which === 'ea' ? 'ea' : 'eb', angleOf(sub(r.head, r.tail)) / DEG);
      return;
    }
    this.r.overlay.style.cursor = onRotate ? ROTATE : handle ? (handle.kind === 'caption' ? turnedHandleCursor(handle.which, this.doc.captions.get(handle.id)?.rot ?? 0) : handleCursor(handle.which)) : pointerFor({
      tool: this.tool.kind,
      over: !h ? null : h.kind === 'atom' || h.kind === 'bond' ? 'chem' : 'object',
      overSelection: !!h && this.isSelected(h),
      ctrl,
      slides: this.textFirst,
      // in Slides and Design, text boxes show an I-beam: a click there types, a drag moves the box
      typing: this.textFirst && this.tool.kind === 'select' && h?.kind === 'caption',
      arrow: h?.kind === 'arrow',
    });
  }
  /** Structures ignore clicks and box selection, so text near them is easy to work on (Slides). */
  get structuresLocked(): boolean { return this.lockOn && !this.relockAfter; }
  set structuresLocked(on: boolean) {
    this.lockOn = on;
    this.lastHit = null;
    if (on) this.lockMark();
  }
  /** Lock Structures chosen (not only a tab with no slides shown and left again): what was drawn since the last time is held too. */
  lockAnew(): void { this.lockMarks = new WeakMap(); this.sinceLock = null; this.lastHit = null; this.lockMark(); }
  /**
   * For each slide shown since the structures were locked, the number its next atom had then: atoms numbered from there
   * on were drawn since, and the lock doesn't hold them, on this slide or on coming back to it. One brought back by Undo
   * or Redo has its old number, so it is held again.
   */
  private lockMarks = new WeakMap<Doc['atoms'], number>();
  private lockMark(): number {
    const { atoms, idMark } = this.doc;
    let mark = this.lockMarks.get(atoms);
    if (mark === undefined) this.lockMarks.set(atoms, (mark = idMark));
    return mark;
  }
  private sinceLock: { of: Doc['atoms']; stamp: string; atoms: Set<number> } | null = null;
  /**
   * The atoms of the structures drawn since Lock Structures was turned on: the lock doesn't hold them, so a bond just drawn
   * can be gone on from (locked again, they are held as the rest are). A structure with any atom that was there before, a
   * ring a new metal is bound to included, is held whole.
   */
  private drawnSinceLock(): ReadonlySet<number> {
    const doc = this.doc, mark = this.lockMark(), was = this.sinceLock;
    if (was && was.of === doc.atoms && was.stamp === doc.stamp) return was.atoms;
    const atoms = new Set<number>(), seen = new Set<number>();
    for (const id of doc.atoms.keys()) {
      if (id < mark || seen.has(id)) continue;
      const part = doc.fragmentOf(id);
      for (const at of part) seen.add(at);
      if (![...part].some((at) => at < mark)) for (const at of part) atoms.add(at);
    }
    this.sinceLock = { of: doc.atoms, stamp: doc.stamp, atoms };
    return atoms;
  }
  /** Lock Structures as set (structuresLocked, less an Alt+click press it is lifted for). */
  private lockOn = false;
  /** The guide lines shown while moving. */
  private guideLines: GuideLine[] = [];

  /**
   * What a moved selection lines up with: the shapes not being moved, the page, and the other
   * structures (by their atom centres), text and arrows.
   */
  private guideTargets(): GuideTarget[] {
    const out: GuideTarget[] = [];
    // (nothing hidden in the Selection Pane: it isn't drawn, so nothing lines up with it)
    for (const s of this.doc.shapes.values()) if (!this.sel.shapes.has(s.id) && !s.hidden && !oleHidden(s) && s.kind !== 'line' && s.kind !== 'bracket' && s.kind !== 'symbol') out.push(boxStops(shapeBox(s)));
    if (this.fitArea) out.push({ ...boxStops(this.fitArea()), open: true });
    // structures, text and arrows line up too (worked out once, when the move starts)
    const m = this.measure();
    const add = (sel: Selection) => { const b = selectionBox(this.doc, sel, m); if (b) out.push(boxStops(b)); };
    for (const f of shownFragments(this.doc)) {
      if ([...f].some((id) => this.sel.atoms.has(id))) continue;
      const box = selectionBox(this.doc, { ...emptySel(), atoms: f }, m);
      if (box) out.push({ box, ...this.withFocal(atomStops(this.doc, f), [f]) });
    }
    const held = figureHeld(this.doc).hidden;
    for (const c of this.doc.captions.values()) if (!this.sel.captions.has(c.id) && !c.hidden && !oleHidden(c) && !held.captions.has(c.id) && (c.runs.length || !c.ph)) add({ ...emptySel(), captions: new Set([c.id]) });
    for (const r of this.doc.arrows.values()) if (!this.sel.arrows.has(r.id) && !isHidden(r) && !held.arrows.has(r.id)) add({ ...emptySel(), arrows: new Set([r.id]) });
    return out;
  }

  /** Where a moved selection lines up from: its atom centres when it holds structures and nothing else. */
  private guideStops(): { xs: number[]; ys: number[] } | undefined {
    const s = this.sel;
    if (!s.atoms.size || s.captions.size || s.arrows.size || s.shapes.size) return undefined;
    return this.withFocal(atomStops(this.doc, s.atoms), this.pickedStructures());
  }

  /** Stops for smart guides with the structures' own focal points added (they line up too). */
  private withFocal(st: { xs: number[]; ys: number[] }, frags: Iterable<number>[]): { xs: number[]; ys: number[] } {
    for (const f of frags) { const p = focalPoint(this.doc, f); if (p) { st.xs.push(p.x); st.ys.push(p.y); } }
    return st;
  }

  /** Arrows drawn or dragged onto a shape's connection point stick to it (Design mode). */
  glueArrows = false;

  /** The connection point under `p`, on the shape in front (not one that is hidden: it isn't drawn, so a connector doesn't join it). */
  private portAt(p: Vec): ReturnType<typeof portNear> {
    return portNear(shapeOrder([...this.doc.shapes.values()].filter((s) => !isHidden(s))).reverse(), p, this.tol(9));
  }

  /**
   * Where a connector drawn from `a` to `b` goes: its ends on the connection points there.
   * Null for an ordinary arrow that touches no connection point.
   */
  private connectorEnds(style: ArrowStyle, a: Vec, b: Vec): { tail: Vec; head: Vec; glue: Pick<Arrow, 'from' | 'to'> } | null {
    if (!style.connector && !this.glueArrows) return null;
    const pa = this.portAt(a), pb = this.portAt(b);
    if (!pa && !pb && !style.connector) return null;
    const glue: Pick<Arrow, 'from' | 'to'> = {};
    if (pa) glue.from = { shape: pa.shape, port: pa.port };
    if (pb && pb.shape !== pa?.shape) glue.to = { shape: pb.shape, port: pb.port };
    return { tail: pa?.at ?? a, head: glue.to ? pb!.at : b, glue };
  }

  /** How new design shapes look (Design mode sets its own defaults; settable in settings). */
  geoLook: Partial<Shape> = {};

  /** Shapes put down go back to the Select tool, as in PowerPoint (unless kept with the setting). */
  keepGeoTool = false;
  private afterGeo(): void {
    if (!this.keepGeoTool) this.setTool('select');
  }

  /** Put a library shape down at its usual size, centred on `p` (a shape dropped from the library). */
  placeGeo(id: string, p: Vec): void {
    const t = geoTool(id, this.geoLook);
    if (!t || t.kind !== 'shape') return;
    this.closeCaption();
    this.commitLabel();
    const doc = this.doc;
    const [w, h] = geoDef(id).size;
    doc.edit('Shape', () => this.selectOnly({ kind: 'shape', id: doc.addShape({ ...t.shape, x1: p.x - w / 2, y1: p.y - h / 2, x2: p.x + w / 2, y2: p.y + h / 2 }).id }));
    this.changed();
  }

  /** Type into a design shape (its text wraps in the shape's text area and stays with the shape). */
  editGeoText(id: number, click?: Vec): void {
    this.closeCaption();
    this.commitLabel();
    const doc = this.doc;
    const s = doc.shapes.get(id);
    if (!s || s.kind !== 'geo' || isInk(s)) return;
    // where the first line starts: from the text there, or from a space while it's empty
    // (text in a shape flipped top to bottom is upside down, as it is drawn: laid out as for the half-turned shape)
    const as = s.flipV ? { ...s, flipH: !s.flipH, flipV: false } : s;
    const textAt = (t: { runs: TextRun[]; paras?: ParaStyle[] }, justify = s.textAlign) => this.r.geoText({ ...as, textAlign: justify }, t.runs.some((q) => q.text) ? { runs: t.runs, paras: t.paras } : { runs: [{ text: ' ' }] })!;
    const g = textAt(s.text ?? { runs: [] });
    // a turned shape's text is typed turned with it
    const rot = shapeTurn(s) + (s.flipV ? 180 : 0), mid = shapeMid(s);
    const size = this.r.geoTextSize();
    this.sel = emptySel();
    this.sel.shapes.add(id);
    this.r.geoEdit = id;
    doc.dirtyRects.push(shapeBox(s));
    this.requestScene();
    const r = this.r;
    const host = {
      host: this.host,
      // (read as it is used: a zoom or a view restored puts a new one in its place)
      get view() { return r.view; },
      toScreen: (p: Vec) => this.r.toScreen(p),
      measure: (t: string, sz: number, family: string, style: string) => measureText(t, sz, family, style),
      defaultSize: size,
      defaultFont: this.doc.style.captionFont,
      redraw: () => this.requestOverlay(),
      enterFinishes: () => this.enterFinishesText('other'),
      refused: (message: string) => this.onNotice(message),
      hint: 'Enter: new line · Esc: done',
      around: () => shapeBox(doc.shapes.get(id) ?? s),
      startOf: (t: RichText) => { const q = textAt(t, t.justify); return turnAbout({ x: q.x, y: q.y }, mid, rot); },
    };
    const wrap = Math.max(4, g.area.x2 - g.area.x1);
    const ed = new CaptionEditor(host, turnAbout({ x: g.x, y: g.y }, mid, rot), { runs: s.text?.runs ?? [], paras: s.text?.paras, justify: s.textAlign ?? 'center', wrap, ...this.r.slideLines() }, {}, (res) => {
      if (this.captionEd === ed) { this.captionEd = null; this.captionEdId = null; }
      this.r.geoEdit = null;
      const cur = doc.shapes.get(id);
      if (cur) {
        doc.dirtyRects.push(shapeBox(cur));
        const empty = !plainText(res.runs).trim();
        const text = empty ? undefined : { runs: res.runs, ...(res.paras?.length ? { paras: res.paras } : {}) };
        const align = res.justify === 'center' ? undefined : res.justify;
        // (nothing typed: no step, though the editor hands the runs back joined and with their fields in another order)
        const was = cur.text && plainText(cur.text.runs).trim() ? { runs: rt.normalizeRuns(cur.text.runs), ...(cur.text.paras?.length ? { paras: cur.text.paras } : {}) } : undefined;
        if (!sameData(text, was) || (align ?? 'center') !== (cur.textAlign ?? 'center')) doc.edit('Type in Shape', () => doc.updateShape(id, { text, textAlign: align }));
      }
      this.requestScene();
      this.changed();
    }, rot);
    this.captionEd = ed;
    // (not a caption: no caption is the one being typed in)
    this.captionEdId = null;
    if (click) { const q = turnAbout(click, mid, -rot); ed.ed.setCaret(ed.ed.placeAt(q.x - g.x, q.y - g.y)); }
  }

  // ------------------------------------------------------------------ tables

  /** The table cell (or title or footnotes) last clicked or typed into, for the Style panel's row and column commands. */
  tablePart: { id: number; part: TablePart } | null = null;

  /** Remember which part of a table was clicked. */
  private noteTablePart(id: number, p: Vec): void {
    const s = this.doc.shapes.get(id);
    if (!s?.table) return;
    const part = partAt(s.table, this.r.tableLayout(s.table), { x: p.x - s.x1, y: p.y - s.y1 });
    if (part) this.tablePart = { id, part };
  }

  /** Type into the part of a table at a point. */
  private editTableAt(id: number, p: Vec): void {
    const s = this.doc.shapes.get(id);
    if (!s?.table) return;
    const part = partAt(s.table, this.r.tableLayout(s.table), { x: p.x - s.x1, y: p.y - s.y1 });
    if (part) this.editTable(id, part, p);
  }

  /**
   * Type into a cell of a table (or its title or footnotes), with the caret at `click` or at the
   * end. The row grows as the text does; Tab and Shift+Tab go on to the next or previous cell
   * (Tab in the last cell adds a row), and dragging the text box's handle sets the column width.
   */
  editTable(id: number, part: TablePart, click?: Vec): void {
    this.closeCaption();
    this.commitLabel();
    const doc = this.doc;
    const s = doc.shapes.get(id);
    const t0 = s?.table;
    if (!s || !t0) return;
    if (typeof part !== 'string' && (!t0.rows[part.r] || part.c >= t0.cols.length)) return;
    const lay = this.r.tableLayout(t0);
    const size = part === 'notes' ? lay.size * NOTE_SCALE : lay.size;
    // where the text starts, and how wide it may be
    let at: Vec, wrap: number, justify = cellAlign(t0, 0, 0);
    if (part === 'title') {
      at = { x: s.x1, y: s.y1 + (lay.title?.y ?? ASCENT * size) };
      wrap = lay.width;
      justify = 'left';
    } else if (part === 'notes') {
      at = { x: s.x1, y: s.y1 + (lay.notes?.y ?? lay.height + 0.35 * lay.size + ASCENT * size) };
      wrap = lay.width;
      justify = 'left';
    } else {
      const cell = lay.cells[part.r][part.c]!;
      at = { x: s.x1 + cell.x, y: s.y1 + cell.y };
      wrap = lay.xs[part.c + spanOf(t0, part.r, part.c)] - lay.xs[part.c] - 2 * lay.padX;
      justify = cellAlign(t0, part.r, part.c);
    }
    // a cell's text is typed in its table style's colours, which are left off again when it is stored
    const look = typeof part === 'string' ? null : slideCellLook(t0, part.r, part.c);
    const own = partRuns(t0, part);
    const shown = { ...own, runs: styledRuns(own.runs, look) };
    this.tablePart = { id, part };
    // the table stays selected, so the Style panel shows its commands
    this.sel = emptySel();
    this.sel.shapes.add(id);
    const repaint = (t: typeof t0) => {
      const box = this.r.tableBox({ ...s, table: t });
      doc.dirtyRects.push(box);
      this.requestScene();
    };
    this.r.tableEdit = { id, table: t0, part };
    repaint(t0);
    const r = this.r;
    const host = {
      host: this.host,
      // (read as it is used: a zoom or a view restored puts a new one in its place)
      get view() { return r.view; },
      toScreen: (p: Vec) => this.r.toScreen(p),
      measure: (t: string, sz: number, family: string, style: string) => measureText(t, sz, family, style),
      defaultSize: size,
      defaultFont: this.doc.style.captionFont,
      redraw: () => this.requestOverlay(),
      enterFinishes: () => this.enterFinishesText('other'),
      refused: (message: string) => this.onNotice(message),
      hint: typeof part === 'string' ? 'Enter: new paragraph · Esc: done' : 'Tab: next cell · Shift+Tab: back · Enter: new line · Esc: done',
      around: () => { const cur = doc.shapes.get(id); return cur ? this.r.tableBox(cur) : this.r.tableBox(s); },
      typed: (rich: { runs: Caption['runs']; paras?: Caption['paras'] }) => {
        const cur = doc.shapes.get(id)?.table;
        if (!cur || this.r.tableEdit?.id !== id) return;
        const before = this.r.tableEdit.table;
        const draft = setPart(cur, part, { ...rich, runs: unstyledRuns(rich.runs, look) });
        this.r.tableEdit = { id, table: draft, part };
        repaint(before);
        repaint(draft);
      },
      keys: (e: KeyboardEvent) => {
        if (e.key !== 'Tab' || typeof part === 'string' || e.ctrlKey || e.altKey || e.metaKey) return false;
        const t = doc.shapes.get(id)?.table;
        if (!t) return false;
        let next = nextCell(t, part.r, part.c, e.shiftKey);
        ed.finish();
        if (!next && !e.shiftKey) {
          // Tab in the last cell adds a row, as in Word
          const cur = doc.shapes.get(id)!;
          // (the new row's first cell: the last cell can be a merged one that starts rows above)
          const added = cur.table!.rows.length;
          doc.edit('Add Table Row', () => this.updateTable(cur.id, insertRow(cur.table!, added)));
          this.changed();
          next = { r: added, c: 0 };
        }
        if (next) this.editTable(id, next);
        return true;
      },
    };
    // (what is typed in an empty cell has no run to take the style's look from: it starts out as the style's)
    const typed = { ...(look?.color ? { color: look.color } : {}), ...(look?.bold ? { bold: true } : {}) };
    const ed = new CaptionEditor(host, at, { runs: shown.runs, paras: shown.paras, justify, wrap }, typed, (res) => {
      if (this.captionEd === ed) { this.captionEd = null; this.captionEdId = null; }
      const cur = doc.shapes.get(id);
      if (this.r.tableEdit?.id === id) {
        const before = this.r.tableEdit.table;
        this.r.tableEdit = null;
        repaint(before);
      }
      if (!cur?.table) { this.changed(); return; }
      let t = setPart(cur.table, part, { runs: unstyledRuns(res.runs, look), paras: res.paras });
      // the text box's handle sets the width of the cell's column (or of the last column a spanning cell covers)
      if (typeof part !== 'string' && res.wrap !== undefined && Math.abs(res.wrap - wrap) > 0.01) {
        const last = part.c + spanOf(t, part.r, part.c) - 1;
        t = setColumnWidth(t, last, t.cols[last] + res.wrap - wrap);
      }
      // (nothing typed: no step, as for a shape's text)
      const own = partRuns(cur.table, part);
      if (!sameData(t, setPart(cur.table, part, { runs: unstyledRuns(rt.normalizeRuns(own.runs), look), paras: own.paras }))) doc.edit('Edit Table', () => this.updateTable(id, t));
      repaint(t);
      this.changed();
    });
    this.captionEd = ed;
    // (not a caption: no caption is the one being typed in)
    this.captionEdId = null;
    if (click) ed.ed.setCaret(ed.ed.placeAt(click.x - at.x, click.y - at.y));
    else ed.ed.selectAll();
    this.onChange();
  }

  /** Change a table, keeping its bounds in step with its layout. */
  updateTable(id: number, table: NonNullable<Shape['table']>): void {
    const s = this.doc.shapes.get(id);
    if (!s) return;
    const lay = this.r.tableLayout(table);
    this.doc.dirtyRects.push(this.r.tableBox(s));
    this.doc.updateShape(id, { table, x2: s.x1 + lay.width, y2: s.y1 + lay.height });
    this.doc.dirtyRects.push({ x1: s.x1, y1: s.y1, x2: s.x1 + lay.width, y2: s.y1 + lay.height });
  }

  // ------------------------------------------------------------------ overlay

  /** Tools whose drag reads Alt and Shift as they are held now (the others read them at the press). */
  private liveMods(d = this.drag): boolean {
    const k = this.tool.kind;
    // (an arrow pressed with Shift branches, however the keys are when it is let go)
    return k === 'symbol' || k === 'bond' || k === 'shape' || (k === 'arrow' && !d?.pressShift);
  }

  /** Note the modifier keys held (from a key or pointer event); the hints beside the pointer redraw when they change. */
  private setMods(e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }, redraw = true): void {
    const m = { shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
    if (m.shift === this.mods.shift && m.alt === this.mods.alt && m.ctrl === this.mods.ctrl) return;
    this.mods = m;
    // a ring being dragged out: Shift moves its double bonds round and Ctrl puts in the circle, as the keys go down and up
    const d = this.drag;
    if (d?.mode === 'draw' && this.tool.kind === 'ring') {
      d.shift = m.shift; d.ctrl = m.ctrl; this.requestOverlay();
    } else if (d?.mode === 'draw' && this.tool.kind === 'bond' && !this.options.fixedAngles && d.shift !== m.shift) {
      d.shift = m.shift;
      if (redraw) this.requestOverlay();
    }
    if (redraw && this.aids.hints && this.pointerInside) this.requestOverlay();
  }

  /** The line being drawn or dragged now (a bond, an arrow, a line, or an arrow's or line's end), for the angle beside the pointer. */
  private drawnSegment(): { a: Vec; b: Vec } | null {
    const d = this.drag;
    if (!d?.moved) return null;
    const doc = this.doc;
    const t = this.tool;
    if (d.mode === 'draw') {
      if (t.kind === 'bond' && !t.hapto && !t.variable) {
        const startAtom = d.hit?.kind === 'atom' ? doc.atoms.get(d.hit.id) ?? null : null;
        const start: Vec = startAtom ?? d.start;
        const L = startAtom ? bondLength(doc, startAtom) : doc.style.bondLength;
        return { a: start, b: this.snapEnd(start, d.last, L, startAtom?.id, d, t.order).pt };
      }
      if (t.kind === 'arrow') {
        if (this.freehand(d) || this.pushFor(d, d.last)) return null;
        const c = this.connectorEnds(t.style, d.start, d.last);
        if (c) return { a: c.tail, b: c.head };
        const start = this.branchStart(d);
        return { a: start, b: this.arrowEnd(start, d.last, d.alt) };
      }
      if (t.kind === 'shape' && t.shape.kind === 'line') {
        const g = this.shapeGeometry(t, d.start, d.last, d.shift, d.alt);
        return g ? { a: { x: g.x1, y: g.y1 }, b: { x: g.x2, y: g.y2 } } : null;
      }
      return null;
    }
    if (d.mode === 'handle' && d.handle) {
      const h = d.handle;
      if (h.kind === 'arrow' && (h.which === 'tail' || h.which === 'head')) {
        const r = doc.arrows.get(h.id);
        if (r && !isCurved(r)) return h.which === 'head' ? { a: r.tail, b: r.head } : { a: r.head, b: r.tail };
      }
      if (h.kind === 'shape' && (h.which === 'p1' || h.which === 'p2')) {
        const s = doc.shapes.get(h.id);
        if (s?.kind === 'line') return h.which === 'p2' ? { a: { x: s.x1, y: s.y1 }, b: { x: s.x2, y: s.y2 } } : { a: { x: s.x2, y: s.y2 }, b: { x: s.x1, y: s.y1 } };
      }
    }
    return null;
  }

  /**
   * What the status bar's hints go by: the drag in hand (once it has moved) with the keys that
   * change it (the ones the pointer's label shows), the keyboard highlight, and the selection.
   */
  statusState(): EditorStatus {
    const d = this.drag;
    const s = d?.moved && d.button === 0 ? this.hintState() : null;
    const hs = this.keyHot ? this.hotspot() : null;
    const sel = this.sel;
    let whole = sel.atoms.size > 0;
    if (whole) {
      outer: for (const id of sel.atoms) for (const n of this.doc.neighbors(id)) if (!sel.atoms.has(n.id)) { whole = false; break outer; }
    }
    // Join: two atoms, or two bonds (with their atoms), from two different structures
    const loose = sel.bonds.size === 2 && [...sel.atoms].every((id) => [...sel.bonds].some((bid) => { const b = this.doc.bonds.get(bid); return b && (b.a1 === id || b.a2 === id); }));
    const ends = sel.atoms.size === 2 && !sel.bonds.size ? [...sel.atoms] : loose ? [...sel.bonds].map((bid) => this.doc.bonds.get(bid)?.a1) : null;
    const apart = !!ends && ends[0] !== undefined && ends[1] !== undefined && !this.doc.fragmentOf(ends[0]).has(ends[1]);
    return {
      drag: s ? s.drag : 'none',
      dragKeys: s ? modifierHints(s, { shift: false, alt: false, ctrl: false }).map((h) => [h.key, h.text[0].toUpperCase() + h.text.slice(1)] as [string, string]) : [],
      copying: !!d?.moved && d.mode === 'move' && d.ctrl,
      highlight: hs?.kind === 'atom' || hs?.kind === 'bond' ? hs.kind : null,
      atoms: sel.atoms.size,
      bonds: sel.bonds.size,
      others: sel.captions.size + sel.arrows.size + sel.shapes.size,
      whole,
      joinable: apart,
      partOfOne: this.partOfOne() !== null,
    };
  }

  /**
   * An atom of the one structure that is partly selected (its atoms and bonds only, nothing
   * else), for Space to select it whole; null otherwise.
   */
  private partOfOne(): number | null {
    const s = this.sel;
    if (s.captions.size || s.arrows.size || s.shapes.size) return null;
    const first = s.atoms.size ? [...s.atoms][0] : s.bonds.size ? this.doc.bonds.get([...s.bonds][0])?.a1 : undefined;
    if (first === undefined || !this.doc.atoms.has(first)) return null;
    const frag = this.doc.fragmentOf(first);
    for (const id of s.atoms) if (!frag.has(id)) return null;
    for (const bid of s.bonds) { const b = this.doc.bonds.get(bid); if (!b || !frag.has(b.a1)) return null; }
    // already whole: nothing to grow
    // (counting what selectFragment picks: its atoms that show, and the bonds between them)
    let atoms = 0, ends = 0;
    for (const id of frag) {
      if (!atomPickable(this.doc, id)) continue;
      atoms++;
      for (const bid of this.doc.adj.get(id) ?? []) { const b = this.doc.bonds.get(bid)!; if (atomPickable(this.doc, b.a1) && atomPickable(this.doc, b.a2)) ends++; }
    }
    return s.atoms.size === atoms && s.bonds.size === ends / 2 ? null : first;
  }

  /** What the modifier keys care about right now (see modifierHints). */
  private hintState(): HintState {
    const d = this.drag;
    const t = this.tool;
    const drag: HintState['drag'] = d?.mode === 'pan' ? 'pan' : !d || d.button !== 0 ? 'none'
      : d.mode === 'draw' || (d.mode === 'none' && !d.moved) ? 'draw'
      : d.mode === 'move' || d.mode === 'rotate' || d.mode === 'handle' || d.mode === 'marquee' ? d.mode : 'other';
    // (Shift bends from the picked arrow's middle dot with a curved arrow tool, rather than branch)
    const dot = !d && this.curvedTool() ? this.lastHover?.handle : null, bends = dot?.kind === 'arrow' && dot.which === 'mid';
    const over = bends ? undefined : (d ? d.hit : this.liveHover())?.kind;
    const h = d?.mode === 'handle' ? d.handle : undefined;
    return {
      tool: t.kind,
      shape: t.kind === 'shape' ? t.shape.kind : undefined,
      curved: t.kind === 'arrow' && this.curvedTool(),
      aromatic: t.kind === 'ring' && t.aromatic,
      variable: t.kind === 'bond' && !!t.variable,
      drag: d && !d.moved && drag !== 'draw' && drag !== 'pan' ? 'none' : drag,
      over: over === 'atom' || over === 'bond' || over === 'arrow' || over === 'shape' || over === 'caption' ? over : null,
      // (none for a picture being cropped, which the keys don't change)
      handle: h && (h.kind === 'arrow' || h.kind === 'shape') && !(h.kind === 'shape' && h.id === this.cropping) ? { kind: h.kind, which: h.which, line: h.kind === 'shape' && this.doc.shapes.get(h.id)?.kind === 'line', straight: h.kind === 'arrow' && !!d?.arrow0 && !d.arrow0.sweep } : undefined,
      fixedAngles: this.options.fixedAngles,
      fixedLength: this.options.fixedLength,
      snapping: this.smartGuides || !!this.moveSnap || this.guidesSnap(),
      asksChain: !!this.askChainLength,
      chainStep: this.options.snapAngleStep,
      bondEnd: d?.mode === 'move' && !!d.pivot,
      // (a marquee's Shift is read as the button goes down: it adds only to what was selected then)
      selected: d?.mode === 'marquee' ? !!d.hadSel && d.shift : this.hasSelection(),
    };
  }

  /** The angle (and length) of what is being drawn, and the modifier keys' hints, beside the pointer. */
  private drawAids(ctx: CanvasRenderingContext2D, px: number): void {
    const a = this.aids;
    if ((!a.angle && !a.length && !a.hints) || !this.pointerInside || this.captionEd || this.paused) return;
    const seg = a.angle || a.length ? this.drawnSegment() : null;
    const readout = seg ? readoutText(seg.a, seg.b, a) : '';
    const d = this.drag;
    // while the button is up the hints show only as a key is held, saying what it will do
    const held = this.mods.shift || this.mods.alt || this.mods.ctrl;
    let hints = a.hints && (d?.moved || held) ? modifierHints(this.hintState(), this.mods) : [];
    if (!d?.moved && held) hints = hints.filter((x) => x.on);
    drawCursorAids(ctx, this.pointer, px, readout, hintLines(hints), { dark: this.dark, look: a.look });
  }

  /**
   * The atoms a variable attachment can be on, circled (dashed) while its bond or point is selected
   * or the Variable Attachment tool is in use, as ChemDraw shows them.
   */
  private drawVariableAtoms(ctx: CanvasRenderingContext2D, px: number): void {
    const doc = this.doc;
    const tool = this.tool.kind === 'bond' && !!this.tool.variable;
    const points = new Set<number>();
    for (const a of doc.atoms.values()) {
      // (not a hidden or locked figure's, nor a hidden ChemDraw object's: not drawn, so no circles on it)
      if (!a.variable || !a.multi || !this.pickableAtom(a.id)) continue;
      const picked = this.sel.atoms.has(a.id) || (doc.adj.get(a.id) ?? []).some((bid) => this.sel.bonds.has(bid));
      if (tool || picked) points.add(a.id);
    }
    if (!points.size) return;
    ctx.save();
    ctx.strokeStyle = this.dark ? MARKS.dark.selLine : MARKS.light.selLine;
    ctx.lineWidth = 1.2 * px;
    ctx.setLineDash([3 * px, 2 * px]);
    for (const id of points) {
      const c = doc.atoms.get(id)!;
      const r = doc.style.bondLength * 0.3 * (c.s ?? 1);
      for (const m of c.multi!) {
        const a = doc.atoms.get(m);
        if (!a) continue;
        ctx.beginPath();
        ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private marked: { atoms: number[]; sel: Selection; numbers?: { id: number; text: string }[] } | null = null;
  /** Ring these atoms on the drawing, and number some (never saved or printed), until something else is selected. */
  markAtoms(ids: number[], numbers?: { id: number; text: string }[]): void {
    this.marked = ids.length || numbers?.length ? { atoms: ids, sel: this.sel, numbers } : null;
    this.requestOverlay();
  }
  /** Is something shown in place of a structure now (showInPlace)? */
  get hasInPlace(): boolean { return this.inPlaceCurrent(); }
  /** Are atoms ringed or numbered now (markAtoms)? */
  get hasMarks(): boolean { return this.marked?.sel === this.sel; }

  private inPlace: (InPlace & { version: number; key: object; sel: Selection  }) | null = null;
  private inPlaceCurrent = (): boolean => !!this.inPlace && this.inPlace.version === this.doc.version && this.inPlace.key === this.doc.contentsKey && this.inPlace.sel === this.sel;
  /** Show a structure in place of the one drawn, until the drawing or the selection changes (null: the drawing again). Never saved, printed or undone. */
  showInPlace(v: InPlace | null): void {
    const was = this.inPlace;
    if (!v && !was) return;
    this.inPlace = v && { ...v, version: this.doc.version, key: this.doc.contentsKey, sel: this.sel };
    this.r.hiddenParts = v && { atoms: v.atoms, shapes: v.shapes };
    if (!was || !v || was.atoms !== v.atoms) {
      const pad = 2 * this.doc.style.bondLength;
      for (const atoms of new Set([was?.atoms, v?.atoms])) {
        const box = atoms && placesBox(this.doc, atoms);
        if (box) this.doc.dirtyRects.push({ x1: box.x1 - pad, y1: box.y1 - pad, x2: box.x2 + pad, y2: box.y2 + pad });
      }
      this.requestScene();
    }
    this.requestOverlay();
  }
  private drawInPlace(ctx: CanvasRenderingContext2D, px: number, mk: typeof MARKS.light): void {
    const v = this.inPlace!, L = this.doc.style.bondLength;
    ctx.save();
    ctx.fillStyle = mk.hot;
    // (one area, so where two meet isn't darker)
    ctx.beginPath();
    for (const g of v.glow) { const x = (g.x1 + g.x2) / 2, y = (g.y1 + g.y2) / 2, q = Math.min(0.32 * L, Math.max(0.24 * L, 0.5 * Math.hypot(g.x2 - g.x1, g.y2 - g.y1) + 0.05 * L)); ctx.moveTo(x + q, y); ctx.arc(x, y, q, 0, Math.PI * 2); }
    ctx.fill();
    ctx.strokeStyle = mk.hover;
    ctx.lineWidth = 2 * px;
    for (const id of v.ring) { const a = v.doc.atoms.get(id); if (a) { ctx.beginPath(); ctx.arc(a.x, a.y, 0.3 * L, 0, Math.PI * 2); ctx.stroke(); } }
    ctx.save();
    v.paint(ctx, v.doc);
    ctx.restore();
    // its name under it, always the same size on screen
    const b = v.box;
    ctx.font = `600 ${12 * px}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const x = (b.x1 + b.x2) / 2, y = Math.min(b.y2 + 16 * px, (this.r.height - this.r.view.oy) * px - 14 * px), w = ctx.measureText(v.label).width / 2 + 7 * px;
    ctx.fillStyle = this.dark ? mk.hover : PREVIEW;
    ctx.beginPath(); ctx.roundRect(x - w, y - 10 * px, 2 * w, 20 * px, 10 * px); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(v.label, x, y);
    ctx.restore();
  }

  /** Go on ringing them for the same things selected again (their orbital drawn anew). */
  keepMarks(was: Selection): void { if (this.marked?.sel === was) this.marked.sel = this.sel; }

  /** Each number in a small disk beside its atom, on the side away from its bonds. */
  private drawMarkNumbers(ctx: CanvasRenderingContext2D, px: number, color: string): void {
    const doc = this.doc, L = doc.style.bondLength;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { id, text } of this.marked?.numbers ?? []) {
      const a = doc.atoms.get(id);
      if (!a) continue;
      let dx = 0, dy = 0;
      for (const b of doc.neighbors(id)) { const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; dx += (a.x - b.x) / d; dy += (a.y - b.y) / d; }
      // (up or down, clear of a label that runs sideways)
      const y = a.y + (dy > 0.2 ? 1 : -1) * L * 0.62, x = a.x + Math.sign(dx) * L * 0.12, r = Math.max(L * 0.2, 7 * px);
      ctx.fillStyle = text === '?' ? '#6b7280' : color; // (gray: a site without a value)
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${r * 1.35}px "IBM Plex Sans", sans-serif`;
      ctx.fillText(text, x, y + r * 0.08);
    }
    ctx.restore();
  }

  private drawOverlay(): void {
    this.captionEd?.place();
    const ctx = this.r.clearOverlay();
    this.underlay?.(ctx);
    const doc = this.doc;
    const scale = this.r.view.scale;
    const px = 1 / scale;
    const mk = this.dark ? MARKS.dark : MARKS.light;
    // videos (an animation on a slide) show their first frame here: a play mark says they move
    for (const sh of doc.shapes.values()) {
      // (not on one hidden in the Selection Pane, which isn't drawn)
      if (sh.kind !== 'picture' || !sh.video || sh.hidden) continue;
      const r = 9 * px, cx = Math.min(sh.x1, sh.x2) + r + 4 * px, cy = Math.min(sh.y1, sh.y2) + r + 4 * px;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.35, cy - r * 0.5); ctx.lineTo(cx + r * 0.55, cy); ctx.lineTo(cx - r * 0.35, cy + r * 0.5); ctx.closePath(); ctx.fill();
    }
    // selection (left out while a layout command's preview shows, so the copies read clearly)
    const s = this.sel;
    if (this.inPlace) { if (this.inPlaceCurrent()) { this.roleTags = []; this.drawInPlace(ctx, px, mk); ctx.restore(); return; } this.showInPlace(null); }
    if (!this.layoutPreview && (s.atoms.size || s.bonds.size || s.captions.size || s.arrows.size || s.shapes.size)) {
      ctx.fillStyle = mk.selFill;
      ctx.strokeStyle = mk.selLine;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const L = doc.style.bondLength;
      // The bonds' bands and the atoms' discs are one area, filled once, so where they meet (at
      // the joints, and round each atom) the see-through tint isn't laid on twice and darker.
      // An atom with none of its bonds selected keeps the lighter tint of its own.
      const area = new Path2D(), dots = new Path2D(), onBond = new Set<number>();
      for (const id of s.bonds) {
        const b = doc.bonds.get(id);
        if (!b) continue;
        const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
        selBand(area, p, q, L * 0.11);
        onBond.add(b.a1).add(b.a2);
      }
      for (const id of s.atoms) {
        const a = doc.atoms.get(id);
        if (a) selDisc(onBond.has(id) ? area : dots, a, L * 0.14);
      }
      ctx.fillStyle = mk.selLine;
      ctx.fill(area);
      ctx.fillStyle = mk.selFill;
      ctx.fill(dots);
      ctx.lineWidth = px;
      const boxes = new Path2D();
      // (text boxes showing their own frame and handles, Slides and Design, have no tint, as in PowerPoint)
      const framed = new Set(this.textBoxes());
      for (const id of s.captions) { const c = doc.captions.get(id); if (c && !framed.has(id)) boxes.addPath(this.captionOutline(c)); }
      ctx.fill(boxes);
      // the arrows as one path, stroked once, so two that cross aren't darker where they do
      ctx.lineWidth = L * 0.15;
      ctx.beginPath();
      for (const id of s.arrows) { const r = doc.arrows.get(id); if (r) arrowPoints(r, 24, turnsIn(doc.shapes)).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); }
      ctx.stroke();
      ctx.lineJoin = 'miter';
      const plain = untinted(doc, s.shapes);
      for (const id of s.shapes) {
        const sh = doc.shapes.get(id);
        // a table being typed into shows only a thin frame, so its text stays easy to read
        if (sh && id === this.r.tableEdit?.id) { const b = this.r.tableBox(sh); ctx.save(); ctx.lineWidth = px; ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1); ctx.restore(); }
        else if (sh?.kind === 'table') { const b = this.r.tableBox(sh); ctx.fillRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1); }
        else if (sh && !sh.smart && !plain.has(id)) outlineShape(ctx, sh);
      }
    }
    this.drawVariableAtoms(ctx, px);
    // (a coefficient that is away from its atom: which one it belongs to, while the pointer is on it or it is selected)
    const over = this.hover?.kind === 'shape' ? this.hover.id : undefined, on = over !== undefined && doc.shapes.get(over)?.orb?.pi?.mark ? over : s.shapes.size === 1 ? [...s.shapes][0] : undefined, held = on === undefined ? undefined : doc.shapes.get(on), line = held && !held.hidden ? coefLeader(doc, held) : null;
    if (line) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = this.dark ? '#ffffff' : '#000000';
      ctx.lineWidth = doc.style.lineWidth;
      ctx.setLineDash([2.5 * doc.style.lineWidth, 2 * doc.style.lineWidth]);
      ctx.beginPath(); ctx.moveTo(line[0].x, line[0].y); ctx.lineTo(line[1].x, line[1].y); ctx.stroke();
      ctx.restore();
    }
    if (this.marked) {
      // (ringed only while what they were ringed for is still selected)
      if (this.marked.sel !== this.sel) this.marked = null;
      else {
        // (bolder with numbers, to stand out from the highlight of a selected structure)
        ctx.strokeStyle = this.marked.numbers ? mk.hover : mk.hot;
        ctx.lineWidth = 2 * px;
        for (const id of this.marked.atoms) { const a = doc.atoms.get(id); if (a) { ctx.beginPath(); ctx.arc(a.x, a.y, doc.style.bondLength * 0.3, 0, Math.PI * 2); ctx.stroke(); } }
        this.drawMarkNumbers(ctx, px, this.dark ? mk.hover : PREVIEW);
      }
    }
    this.roleTags = [];
    if (s.arrows.size === 1 && s.atoms.size + s.captions.size + s.shapes.size === 0) this.lastRoleArrow = [...s.arrows][0];
    if (this.linking && this.linkingCurrent()) this.drawLinking(ctx, px);
    else if (this.showAllRoles && !this.drag) this.drawAllRoles(ctx, px, s.arrows.size === 1 ? [...s.arrows][0] : null);
    else if (this.showRoles && s.arrows.size === 1 && !this.drag) this.drawRoles(ctx, [...s.arrows][0], px);
    // a selected Smart Scheme: a dashed box round each species, numbered, and + buttons to add one
    const smartId = this.drag?.moved ? null : this.selectedSmart();
    if (smartId !== null) this.drawSmartMarks(ctx, smartId, px);
    // a selected Energy Diagram: dashed + circles to add states, and hover highlights on draggable bars/spans
    const energyId = this.drag?.moved ? null : this.selectedEnergy();
    if (energyId !== null) this.drawEnergyMarks(ctx, energyId, px);
    this.onOverlay();
    // hotspot
    const join = this.drag?.joinTo;
    const hs = this.drag ? (this.drag.mode === 'draw' ? this.hydrogenGhosts(this.drag.last, this.drag.alt, this.drag) : null)
      : this.pointerInside && !this.pairGhosts(this.pointer, this.mods.alt)?.hot ? this.hydrogenGhosts(this.pointer, this.mods.alt) : null;
    const h: Hit = hs?.hot ? null : join !== undefined ? { kind: 'atom', id: join } : this.drag?.mode === 'move' || this.drag?.mode === 'rotate' ? null : this.arrowSpot(this.hotspot());
    if (h) {
      ctx.fillStyle = mk.hot;
      ctx.strokeStyle = mk.hot;
      if (h.kind === 'atom') {
        const a = doc.atoms.get(h.id);
        if (a) {
          const r = doc.style.bondLength * 0.26 * (a.s ?? 1);
          ctx.beginPath();
          ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
          ctx.fill();
          // a green dot where 1 would grow the next bond, as in ChemDraw
          const dot = add(a, mul(sproutDir(doc, a.id), bondLength(doc, a) * 0.46));
          ctx.fillStyle = mk.next;
          ctx.beginPath();
          ctx.arc(dot.x, dot.y, Math.max(0.9, 2.6 * px), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (h.kind === 'bond') {
        const b = doc.bonds.get(h.id);
        if (b) {
          const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
          const d = norm(sub(q, p));
          const n = perp(d);
          const w = doc.style.bondLength * 0.17 * (b.s ?? 1);
          const inset = dist(p, q) * 0.12;
          const p1 = add(p, mul(d, inset)), q1 = sub(q, mul(d, inset));
          ctx.beginPath();
          ctx.moveTo(p1.x + n.x * w, p1.y + n.y * w);
          ctx.lineTo(q1.x + n.x * w, q1.y + n.y * w);
          ctx.lineTo(q1.x - n.x * w, q1.y - n.y * w);
          ctx.lineTo(p1.x - n.x * w, p1.y - n.y * w);
          ctx.closePath();
          ctx.fill();
        }
      } else if (h.kind === 'caption') {
        const c = doc.captions.get(h.id);
        if (c) { ctx.lineWidth = px; ctx.strokeStyle = mk.hover; ctx.stroke(this.captionOutline(c, 1)); }
      } else if (h.kind === 'arrow') {
        const r = doc.arrows.get(h.id);
        if (r) { ctx.lineWidth = doc.style.bondLength * 0.2; ctx.lineCap = 'round'; strokeAlong(ctx, arrowPoints(r, 24, turnsIn(doc.shapes))); }
      } else if (h.kind === 'shape') {
        const sh = doc.shapes.get(h.id);
        if (sh?.smart) {
          // skip hover outline when the Smart Scheme is already selected (drawSmartMarks draws its dashed perimeter)
          if (!this.sel.shapes.has(h.id)) {
            ctx.save();
            ctx.lineWidth = 1.2 * px;
            ctx.strokeStyle = mk.hover;
            ctx.setLineDash([4 * px, 3 * px]);
            ctx.strokeRect(Math.min(sh.x1, sh.x2), Math.min(sh.y1, sh.y2), Math.abs(sh.x2 - sh.x1), Math.abs(sh.y2 - sh.y1));
            ctx.restore();
          }
        } else if (sh) { ctx.lineWidth = doc.style.bondLength * 0.15; ctx.lineCap = 'round'; outlineShape(ctx, sh); }
      }
    }
    // a picture being cropped: the part cut off shows faintly around it
    const crop = this.cropping !== null ? doc.shapes.get(this.cropping) : undefined;
    if (crop?.src) {
      const c = crop.crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const x1 = Math.min(crop.x1, crop.x2), y1 = Math.min(crop.y1, crop.y2), w = Math.abs(crop.x2 - crop.x1), hh = Math.abs(crop.y2 - crop.y1);
      const W = w / cropFraction(c.l, c.r), H = hh / cropFraction(c.t, c.b);
      const img = imageFor(crop.src);
      ctx.save();
      const turn = shapeTurn(crop);
      if (turn) { const m = shapeMid(crop); ctx.translate(m.x, m.y); ctx.rotate(turn * DEG); ctx.translate(-m.x, -m.y); }
      // (a flipped picture shows flipped, its cut-off parts on the other sides)
      if (flipsFreely(crop) && (crop.flipH || crop.flipV)) { const m = shapeMid(crop); ctx.translate(m.x, m.y); ctx.scale(crop.flipH ? -1 : 1, crop.flipV ? -1 : 1); ctx.translate(-m.x, -m.y); }
      ctx.globalAlpha = 0.35;
      if (img) ctx.drawImage(img, x1 - c.l * W, y1 - c.t * H, W, H);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = px;
      ctx.strokeRect(x1 - c.l * W, y1 - c.t * H, W, H);
      ctx.restore();
    }
    // a curved arrow being drawn through points: the curve so far, on to the pointer, and its points
    const route = this.liveRoute();
    if (route) {
      const d = this.drag;
      const at = [...route.at], dirs = [...route.dirs];
      if (d?.mode === 'route' && d.moved) { at.push(d.start); dirs.push(sub(d.last, d.start)); }
      else if (this.pointer && dist(this.pointer, at[at.length - 1]) > this.tol(3)) { at.push(this.pointer); dirs.push(null); }
      ctx.save();
      ctx.strokeStyle = PREVIEW;
      ctx.lineWidth = 1.5 * px;
      const pts = throughPoints(at, dirs);
      if (pts.length) strokeAlong(ctx, arrowPoints({ tail: pts[0], head: pts[pts.length - 1], sweep: 0, bez: bezFrom(pts[0], pts[pts.length - 1], pts) }, 24 * at.length));
      ctx.fillStyle = PREVIEW;
      for (const q of route.at) { ctx.beginPath(); ctx.arc(q.x, q.y, 2.5 * px, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // the line of ink being drawn, as it will look
    if (this.drag?.mode === 'ink') {
      const at = this.drag.path!, look = this.inkLooks[this.drag.inkPen ?? 'pen'];
      ctx.save();
      ctx.globalAlpha = 1 - look.transparency;
      ctx.strokeStyle = ctx.fillStyle = look.color;
      ctx.lineWidth = look.width;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      if (at.length === 1) { ctx.arc(at[0].x, at[0].y, look.width / 2, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.moveTo(at[0].x, at[0].y); for (const q of at) ctx.lineTo(q.x, q.y); ctx.stroke(); }
      ctx.restore();
    }
    // the freeform being drawn: its sides so far and on to the pointer, its points as dots
    const pen = this.pen;
    if (pen || (this.drag?.mode === 'pen')) {
      const d = this.drag;
      const at = pen ? [...pen.at] : [], dirs = pen ? [...pen.dirs] : [];
      if (d?.mode === 'pen') {
        if (!at.length || dist(at[at.length - 1], d.start) > this.tol(3)) { at.push(d.start); dirs.push(null); }
        if (d.moved) dirs[dirs.length - 1] = sub(d.last, d.start);
      } else if (at.length && dist(this.pointer, at[at.length - 1]) > this.tol(3)) { at.push(this.pointer); dirs.push(null); }
      ctx.save();
      ctx.strokeStyle = PREVIEW;
      ctx.lineWidth = 1.5 * px;
      if (at.length > 1) {
        const pts = dirs.some((x) => !!x) ? smoothThrough(at, false, dirs) : straightThrough(at, false);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i + 2 < pts.length; i += 3) ctx.bezierCurveTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, pts[i + 2].x, pts[i + 2].y);
        ctx.stroke();
      }
      if (d?.mode === 'pen' && d.moved) { ctx.setLineDash([2 * px, 2 * px]); ctx.beginPath(); ctx.moveTo(d.start.x, d.start.y); ctx.lineTo(d.last.x, d.last.y); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = PREVIEW;
      for (const q of pen?.at ?? []) { ctx.beginPath(); ctx.arc(q.x, q.y, 2.5 * px, 0, Math.PI * 2); ctx.fill(); }
      // the first point is where a click closes the shape
      if (pen && pen.at.length >= 3) { ctx.beginPath(); ctx.arc(pen.at[0].x, pen.at[0].y, 5 * px, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    }
    // a text box's own frame (Slides, Design): dashed while it is typed in, solid while it is
    // selected, as in PowerPoint (the typing has no box of its own inside it)
    if (this.drag?.mode !== 'move') {
      const typing = !!this.captionEd?.isOpen;
      ctx.save();
      ctx.lineWidth = px;
      ctx.strokeStyle = PREVIEW;
      if (typing) ctx.setLineDash([4 * px, 3 * px]);
      for (const id of this.textBoxes()) {
        const f = this.textBoxFrame(id), c = this.doc.captions.get(id);
        if (!f || !c) continue;
        ctx.beginPath();
        turnedCorners(f, c, c.rot ?? 0).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
    // handles on selected arrows and shapes
    const handles = this.drag?.mode === 'move' ? [] : this.handles();
    if (handles.length) {
      const k = 3.5 * px;
      ctx.lineWidth = px;
      ctx.strokeStyle = PREVIEW;
      ctx.fillStyle = '#fff';
      // an S-shaped arrow's control points, tied to the ends (and joins) they pull on
      ctx.save();
      ctx.setLineDash([2 * px, 2 * px]);
      ctx.beginPath();
      const ofArrow = new Map<Arrow, Vec[] | null>();
      for (const hd of handles) {
        if (hd.kind !== 'arrow' || hd.which[0] !== 'b') continue;
        const r = doc.arrows.get(hd.id);
        // (its points worked out once, not for each of them: an arrow read from a file can have thousands)
        const pts = r && (ofArrow.has(r) ? ofArrow.get(r)! : bezPoints(r));
        if (r) ofArrow.set(r, pts ?? null);
        if (!pts) continue;
        const k = Number(hd.which.slice(1)) + 1;
        // a control point hangs off the point next to it (a join has none of its own)
        const to = k % 3 === 1 ? pts[k - 1] : k % 3 === 2 ? pts[k + 1] : null;
        if (to) { ctx.moveTo(hd.at.x, hd.at.y); ctx.lineTo(to.x, to.y); }
      }
      // an arc arrow's width (across its two sides half way up) and height (from between its ends to its top)
      for (const hd of handles) {
        if (hd.kind !== 'arrow' || hd.which !== 'ea') continue;
        const r = doc.arrows.get(hd.id);
        const a = r && arcSpan(r);
        if (!a) continue;
        const across = sub(hd.at, add(a.mid, mul(a.top, 0.5)));
        ctx.moveTo(hd.at.x, hd.at.y); ctx.lineTo(hd.at.x - 2 * across.x, hd.at.y - 2 * across.y);
        ctx.moveTo(a.mid.x, a.mid.y); ctx.lineTo(a.mid.x + a.top.x, a.mid.y + a.top.y);
      }
      ctx.stroke();
      ctx.restore();
      // while a diamond is dragged: how wide the curve is for its height
      const dh = this.drag?.mode === 'handle' ? this.drag.handle : undefined;
      if (dh && dh.kind === 'arrow' && (dh.which === 'ea' || dh.which === 'eb')) {
        const r = doc.arrows.get(dh.id);
        const span = r && arcSpan(r);
        if (span) {
          const at = dh.which === 'ea' ? arcShoulder(span) : add(span.mid, span.top);
          ctx.save();
          ctx.font = `${11 * px}px system-ui, sans-serif`;
          ctx.fillStyle = PREVIEW;
          // beside the width diamond; past the top for the height, clear of the curve
          const text = `Width/Height ${Math.round(arcRatio(span) * 100)}%`;
          const out = norm(span.top);
          const x = dh.which === 'ea' ? at.x + 8 * px : at.x + out.x * 14 * px - (out.x < -0.3 ? ctx.measureText(text).width : out.x > 0.3 ? 0 : ctx.measureText(text).width / 2);
          const y = dh.which === 'ea' ? at.y - 8 * px : at.y + out.y * 14 * px + 4 * px;
          ctx.fillText(text, x, y);
          ctx.restore();
        }
      }
      for (const hd of handles) {
        ctx.beginPath();
        if (hd.kind === 'shape' && hd.id === this.cropping) {
          // crop handles: black bars along the edges and corners, as in PowerPoint
          ctx.fillStyle = '#000';
          const t = 2.2 * px, l = 9 * px;
          const sx = hd.which.includes('w') ? 1 : hd.which.includes('e') ? -1 : 0, sy = hd.which.includes('n') ? 1 : hd.which.includes('s') ? -1 : 0;
          if (sx) ctx.rect(hd.at.x - (sx < 0 ? t : 0), hd.at.y - (sy ? (sy < 0 ? l : 0) : l / 2), t, l);
          if (sy) ctx.rect(hd.at.x - (sx ? (sx < 0 ? l : 0) : l / 2), hd.at.y - (sy < 0 ? t : 0), l, t);
          ctx.fill();
          ctx.fillStyle = '#fff';
          continue;
        }
        if (hd.which === 'mid') ctx.arc(hd.at.x, hd.at.y, k * 1.1, 0, Math.PI * 2);
        else if (hd.which[0] === 'b' && (Number(hd.which.slice(1)) + 1) % 3 === 0) ctx.arc(hd.at.x, hd.at.y, k * 1.1, 0, Math.PI * 2);
        // a text box's handles are round, as in PowerPoint
        else if (hd.kind === 'caption') ctx.arc(hd.at.x, hd.at.y, k * 1.15, 0, Math.PI * 2);
        else if (hd.which[0] === 'b' || hd.which === 'ea' || hd.which === 'eb') { ctx.moveTo(hd.at.x, hd.at.y - k * 1.2); ctx.lineTo(hd.at.x + k * 1.2, hd.at.y); ctx.lineTo(hd.at.x, hd.at.y + k * 1.2); ctx.lineTo(hd.at.x - k * 1.2, hd.at.y); ctx.closePath(); }
        else ctx.rect(hd.at.x - k, hd.at.y - k, 2 * k, 2 * k);
        // the handle or join the arrow keys move is filled in
        const active = this.activeHandle?.id === hd.id && this.activeHandle.which === hd.which && hd.kind === 'arrow';
        if (active) ctx.fillStyle = PREVIEW;
        ctx.fill();
        ctx.stroke();
        if (active) ctx.fillStyle = '#fff';
      }
    }
    // the groups the selection is in, each outlined in grey so the rest of the group shows
    if (this.options.groupOutline && !this.drag?.moved) {
      ctx.save();
      ctx.lineWidth = px;
      ctx.strokeStyle = 'rgba(110, 110, 110, 0.85)';
      ctx.setLineDash([5 * px, 3 * px]);
      for (const g of selectedGroups(this.doc, this.sel)) {
        const b = selectionBox(this.doc, groupMembers(this.doc, g), this.measure());
        if (b) ctx.strokeRect(b.x1 - 5 * px, b.y1 - 5 * px, b.x2 - b.x1 + 10 * px, b.y2 - b.y1 + 10 * px);
      }
      ctx.restore();
    }
    // text linked to a structure: a dashed line from the text to it while either is selected
    if (!this.drag?.moved && (this.sel.captions.size || this.sel.atoms.size)) {
      ctx.save();
      ctx.lineWidth = px;
      ctx.strokeStyle = 'rgba(110, 110, 110, 0.85)';
      ctx.setLineDash([2 * px, 3 * px]);
      const m = this.measure();
      for (const c of this.doc.captions.values()) {
        const at = c.attach?.atoms.filter((id) => this.doc.atoms.has(id));
        if (!at?.length || !(this.sel.captions.has(c.id) || at.some((id) => this.sel.atoms.has(id)))) continue;
        const s = selectionBox(this.doc, { ...emptySel(), atoms: new Set(at) }, m);
        if (!s) continue;
        const t = m.captionBox(c);
        const tc = { x: (t.x1 + t.x2) / 2, y: (t.y1 + t.y2) / 2 };
        // from the text's middle to the nearest point of the structure's box
        const to = { x: Math.max(s.x1, Math.min(s.x2, tc.x)), y: Math.max(s.y1, Math.min(s.y2, tc.y)) };
        ctx.beginPath();
        ctx.moveTo(tc.x, tc.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
      ctx.restore();
    }
    // the selection's box and the handle that turns it
    const still = !(this.drag && this.drag.mode !== 'rotate') && !this.layoutPreview;
    const rh = still ? this.rotateHandle() : null;
    // (a molecule of one atom, HCl or CH4, has no handle, and its atom's highlight hides behind the label)
    if (still && !rh && this.loneAtomSelected()) {
      const b = this.selBox()!;
      ctx.lineWidth = px;
      ctx.strokeStyle = mk.box;
      ctx.setLineDash([3 * px, 3 * px]);
      ctx.strokeRect(b.x1 - 2 * px, b.y1 - 2 * px, b.x2 - b.x1 + 4 * px, b.y2 - b.y1 + 4 * px);
      ctx.setLineDash([]);
    }
    if (rh) {
      const b = this.selBox()!;
      ctx.lineWidth = px;
      ctx.strokeStyle = mk.box;
      // no box round a bond, a straight run of bonds or a straight arrow: it would sit inside their
      // highlight; nor round text boxes showing their own frame (Slides, Design), nor round a
      // selected Smart Scheme that already shows its own dashed perimeter frame
      const smartFramed = smartId !== null && this.sel.shapes.has(smartId);
      if (!this.boxInsideHighlight(b) && !this.textBoxes().length && !smartFramed) {
        ctx.setLineDash([3 * px, 3 * px]);
        ctx.strokeRect(b.x1 - 2 * px, b.y1 - 2 * px, b.x2 - b.x1 + 4 * px, b.y2 - b.y1 + 4 * px);
        ctx.setLineDash([]);
      }
      // the stem, from the top of the box (a text box's own top, turned with it) to the handle
      const tb = this.textBoxTop();
      const top = tb ? tb.top : { x: rh.x, y: b.y1 - 2 * px };
      const u = norm(sub(top, rh));
      // (a text box has a round handle on that spot: the stem stops at its edge, behind it)
      const from = tb ? sub(top, mul(u, 3.5 * 1.15 * px)) : top;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(rh.x + u.x * 4.5 * px, rh.y + u.y * 4.5 * px);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rh.x, rh.y, 4.5 * px, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = PREVIEW;
      ctx.stroke();
      const r = this.drag?.rot;
      if (r && this.drag!.moved) {
        ctx.font = `${12 * px}px system-ui, sans-serif`;
        ctx.fillStyle = PREVIEW;
        ctx.fillText(`${Math.round(r.angle / DEG)}°`, this.pointer.x + 10 * px, this.pointer.y - 10 * px);
      }
    }
    // a Perspective tool with structures selected: their box and its tilt handles (never with the
    // selection tool, where a plain selection shows only its own handles)
    if (!this.drag && !this.layoutPreview && this.tiltHandles()) {
      const b = this.selBox()!;
      ctx.lineWidth = px;
      ctx.strokeStyle = mk.box;
      ctx.setLineDash([3 * px, 3 * px]);
      ctx.strokeRect(b.x1 - 2 * px, b.y1 - 2 * px, b.x2 - b.x1 + 4 * px, b.y2 - b.y1 + 4 * px);
      ctx.setLineDash([]);
      this.drawTiltHandles(ctx, px, b);
    }
    // while a tilt handle is dragged: the box, the handle, and how far it has turned
    const tp = this.drag?.persp;
    if (tp?.axis && !rh) {
      const b = this.selBox();
      if (b) this.drawTiltHandles(ctx, px, b, tp.axis);
      if (this.drag!.moved) {
        const deg = Math.round((tp.axis === 'x' ? tp.dy : tp.dx) * DEG_PER_PX);
        const shown = tp.shift ? Math.round(deg / 15) * 15 : deg;
        ctx.font = `${12 * px}px system-ui, sans-serif`;
        ctx.fillStyle = PREVIEW;
        ctx.fillText(`${shown}°`, this.pointer.x + 10 * px, this.pointer.y - 10 * px);
      }
    }
    // how far an arrow is bent, while bending it
    const dh = this.drag?.mode === 'handle' && this.drag.moved ? this.drag.handle : undefined;
    if (dh && dh.kind === 'arrow' && dh.which === 'mid') {
      const r = doc.arrows.get(dh.id);
      if (r) {
        ctx.font = `${12 * px}px ${'system-ui, sans-serif'}`;
        ctx.fillStyle = PREVIEW;
        ctx.fillText(r.sweep ? `${Math.round(Math.abs(r.sweep) / DEG)}°` : 'straight', this.pointer.x + 10 * px, this.pointer.y - 10 * px);
      }
    }
    this.drawPorts(ctx, px);
    this.drawGuides(ctx, px);
    this.drawFocal(ctx, px);
    if (this.guideLines.length && this.drag?.mode === 'move') {
      ctx.save();
      ctx.strokeStyle = '#e8336d';
      ctx.lineWidth = px;
      ctx.setLineDash([4 * px, 3 * px]);
      ctx.beginPath();
      for (const g of this.guideLines) { ctx.moveTo(g.x1, g.y1); ctx.lineTo(g.x2, g.y2); }
      ctx.stroke();
      ctx.restore();
    }
    // the hydrogens an atom has that aren't drawn, offered in gray (under the arrow being drawn)
    const fromH = this.drag?.mode === 'draw' ? this.drag.fromH : this.liveRoute()?.fromH;
    if (fromH && !this.drag?.alt && doc.atoms.has(fromH.atom)) this.drawHydrogenGhosts(ctx, { atom: fromH.atom, ways: [fromH.way], hot: fromH.way });
    if (hs && !this.captionEd?.isOpen) this.drawHydrogenGhosts(ctx, hs);
    // previews of what a drag will draw
    const d = this.drag;
    // a template shows where it will go as soon as the mouse is pressed
    const pressing = !!d && !d.moved && d.button === 0 && d.mode === 'none' && this.tool.kind === 'template';
    if (d && (d.moved || pressing)) {
      ctx.strokeStyle = PREVIEW;
      ctx.lineWidth = Math.max(doc.style.lineWidth, px * 1.2);
      ctx.lineCap = 'round';
      if (d.mode === 'marquee') {
        ctx.setLineDash([4 * px, 3 * px]);
        ctx.lineWidth = px;
        ctx.strokeStyle = mk.marquee;
        if (this.lassoing(d)) {
          ctx.beginPath();
          d.path!.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          ctx.closePath();
          ctx.stroke();
        } else ctx.strokeRect(Math.min(d.start.x, d.last.x), Math.min(d.start.y, d.last.y), Math.abs(d.last.x - d.start.x), Math.abs(d.last.y - d.start.y));
        ctx.setLineDash([]);
      } else if (d.mode === 'draw' || pressing) {
        this.drawPreview(ctx, d);
      }
    }
    // the lone pairs an atom has that aren't drawn, offered in gray
    const g = !d && this.pointerInside && !this.captionEd?.isOpen ? this.pairGhosts(this.pointer, this.mods.alt) : null;
    if (g) {
      const m = this.measure(), look = this.tool.kind === 'symbol' && this.tool.symbol === 'LonePairBar' ? 'LonePairBar' : this.tool.kind === 'symbol' ? 'LonePair' : pairLook(doc, g.atom);
      ctx.save();
      for (const way of g.ways) {
        ctx.globalAlpha = way === g.hot ? 1 : 0.5;
        this.drawSymbolGhost(ctx, g.dot ? 'Electron' : look, symbolAt(doc, m, g.atom, way, g.dot ? DOT_SIZE : PAIR_SIZE), way);
      }
      ctx.restore();
    }
    this.drawArrowHelpers(ctx, px, mk.box);
    this.captionEd?.draw(ctx);
    this.drawAids(ctx, px);
    this.overlayTop?.(ctx);
  }

  /** While drawing a connector (or dragging its end), the connection points of the shape under the pointer. */
  private drawPorts(ctx: CanvasRenderingContext2D, px: number): void {
    const dh = this.drag?.mode === 'handle' ? this.drag.handle : undefined;
    const r = dh?.kind === 'arrow' ? this.doc.arrows.get(dh.id) : undefined;
    const drawing = this.tool.kind === 'arrow' && (this.tool.style.connector || this.glueArrows);
    const dragging = !!r && (dh!.which === 'tail' || dh!.which === 'head') && (this.glueArrows || !!r.from || !!r.to || isElbow(r));
    if (!drawing && !dragging) return;
    const p = this.pointer;
    const near = this.portAt(p);
    const pad = 14 * px;
    ctx.save();
    ctx.lineWidth = 1.2 * px;
    for (const s of this.doc.shapes.values()) {
      const ps = isHidden(s) ? null : shapePorts(s);
      if (!ps) continue;
      const b = shapeBox(s);
      if (p.x < b.x1 - pad || p.x > b.x2 + pad || p.y < b.y1 - pad || p.y > b.y2 + pad) continue;
      ps.forEach((q, i) => {
        const hot = near && near.shape === s.id && near.port === i;
        ctx.beginPath();
        ctx.arc(q.x, q.y, (hot ? 5 : 3.5) * px, 0, Math.PI * 2);
        ctx.fillStyle = hot ? '#2f80ed' : '#fff';
        ctx.strokeStyle = '#2f80ed';
        ctx.fill();
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  /** A lone pair, radical dot or circled charge as it will be placed, centred on `at`, pointing along `dir`. */
  private drawSymbolGhost(ctx: CanvasRenderingContext2D, kind: SymbolKind, at: Vec, dir: Vec): void {
    if (kind === 'Lobe') { this.drawLobeGhost(ctx, at, dir); return; }
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = PREVIEW;
    ctx.beginPath();
    if (kind === 'LonePairBar') {
      const n = mul(perp(dir), PAIR_HALF);
      const p = add(at, n), q = sub(at, n);
      ctx.lineWidth = this.doc.style.lineWidth;
      ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    } else if (kind === 'LonePair') {
      const n = perp(dir);
      for (const k of [-1.12, 1.12]) { const c = add(at, mul(n, k)); ctx.moveTo(c.x + 0.55, c.y); ctx.arc(c.x, c.y, 0.55, 0, Math.PI * 2); }
      ctx.fill();
    } else if (kind === 'CirclePlus' || kind === 'CircleMinus' || kind === 'Plus' || kind === 'Minus') {
      const r = this.symbolSize(kind) / 2;
      ctx.lineWidth = this.doc.style.lineWidth;
      if (kind === 'CirclePlus' || kind === 'CircleMinus') ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
      ctx.moveTo(at.x - r * 0.6, at.y); ctx.lineTo(at.x + r * 0.6, at.y);
      if (kind === 'CirclePlus' || kind === 'Plus') { ctx.moveTo(at.x, at.y - r * 0.6); ctx.lineTo(at.x, at.y + r * 0.6); }
      ctx.stroke();
    } else {
      ctx.arc(at.x, at.y, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A single lobe as it will be placed: its point at `at`, pointing along `dir`. */
  private drawLobeGhost(ctx: CanvasRenderingContext2D, at: Vec, dir: Vec): void {
    const on = 'id' in at ? this.doc.atoms.get((at as Atom).id) : undefined;
    const sh = orbitalShapes({ ...this.lobeSpec(dir), line: lobeLine(this.doc) }, at, undefined, on && labelGap(this.doc, on.id))[0];
    const def = GEO_BY_ID.get(ORBITAL_LOBE);
    if (!def) return;
    const steps = turnSteps(moveSteps(def.draw(sh.x2 - sh.x1, sh.y2 - sh.y1).body, sh.x1, sh.y1), partCentre(sh), sh.rot ?? 0);
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = PREVIEW;
    ctx.lineWidth = this.doc.style.lineWidth;
    ctx.beginPath();
    traceSteps(ctx, steps);
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    ctx.restore();
  }

  private drawPreview(ctx: CanvasRenderingContext2D, d: Drag): void {
    const doc = this.doc;
    const t = this.tool;
    const h = d.hit;
    const startAtom = h && h.kind === 'atom' ? doc.atoms.get(h.id)! : null;
    const start: Vec = startAtom ?? d.start;
    const L = startAtom ? bondLength(doc, startAtom) : doc.style.bondLength;
    const poly = (pts: Vec[], close: boolean) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (close) ctx.closePath();
      ctx.stroke();
    };
    // bonds as they will be drawn: a double bond's second line on the side its neighbors are (inside a ring), else either side of the middle
    const bonds = (list: { a: Vec; b: Vec; order: number; side?: Vec | null }[]) => {
      const gap = doubleBondGap(doc.style) * (L / doc.style.bondLength);
      ctx.beginPath();
      for (const { a, b, order, side } of list) {
        const u = norm(sub(b, a)), n = perp(u), l = dist(a, b);
        const line = (off: number, trim: number) => {
          const p = add(add(a, mul(n, off)), mul(u, trim)), q = add(add(b, mul(n, off)), mul(u, -trim));
          ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
        };
        const k = Math.round(order);
        if (k === 2 && side) {
          line(0, 0);
          line(dot(sub(side, a), n) >= 0 ? gap : -gap, Math.min(gap, l * 0.2));
        } else if (k === 2) { line(gap / 2, 0); line(-gap / 2, 0); }
        else if (k >= 3) { line(0, 0); line(gap, 0); line(-gap, 0); }
        else line(0, 0);
      }
      ctx.stroke();
    };
    if (t.kind === 'symbol') {
      // the symbol where it will go, turned toward the pointer
      const aim = startAtom && this.symbolAim(d, d.last);
      if (aim && t.symbol === 'Lobe') this.drawSymbolGhost(ctx, t.symbol, startAtom, aim);
      else if (aim) { const m = this.measure(), dir = symbolDir(doc, m, startAtom.id, aim); this.drawSymbolGhost(ctx, t.symbol, symbolAt(doc, m, startAtom.id, dir, this.symbolSize(t.symbol)), dir); }
    } else if (t.kind === 'text') {
      ctx.setLineDash([4 / this.r.view.scale, 3 / this.r.view.scale]);
      ctx.lineWidth = 1 / this.r.view.scale;
      ctx.strokeRect(Math.min(d.start.x, d.last.x), Math.min(d.start.y, d.last.y), Math.abs(d.last.x - d.start.x), Math.abs(d.last.y - d.start.y));
      ctx.setLineDash([]);
    } else if (t.kind === 'bond' && t.variable) {
      // the line from the group into the ring, with the ring's atoms outlined (none through a lock)
      const ring = this.ringAt(d.last);
      const from = startAtom ?? d.start;
      const at = ring ? doc.centreOf({ multi: ring })! : d.last;
      poly([from, at], false);
      if (ring) {
        ctx.save();
        ctx.setLineDash([3 / this.r.view.scale, 2 / this.r.view.scale]);
        poly(ring.map((id) => doc.atoms.get(id)!), true);
        ctx.restore();
      }
    } else if (t.kind === 'bond' && t.hapto) {
      // the line from one end's atom or π-system to the other's, with the π-system outlined
      const from = this.haptoEnd(d.start), to = this.haptoEnd(d.last, from.atom?.id);
      const at = (e: ReturnType<Editor['haptoEnd']>, p: Vec): Vec => e.atom ?? e.pi?.at ?? p;
      const end = from.atom && !to.atom && !to.pi
        ? this.snapEnd(from.atom, d.last, from.atom === startAtom ? L : bondLength(doc, from.atom), from.atom.id, d).pt
        : from.pi && !to.atom && !to.pi ? this.haptoMetalAt(from.pi.at, d.last, d)
        : at(to, d.last);
      poly([at(from, d.start), end], false);
      ctx.save();
      ctx.setLineDash([3 / this.r.view.scale, 2 / this.r.view.scale]);
      for (const e of [from, to]) if (e.pi) poly(e.pi.atoms.map((id) => doc.atoms.get(id)!), e.pi.atoms.length > 2);
      ctx.restore();
    } else if (t.kind === 'bond') {
      const end = this.snapEnd(start, d.last, L, startAtom?.id, d, t.order);
      bonds([{ a: start, b: end.pt, order: t.display === 'solid' || t.display === 'bold' || t.order === 2 ? t.order : 1 }]);
    } else if (t.kind === 'chain') {
      const pts = chainPoints(start, d.last, L, doc.style.chainAngle, this.chainFirstUp(start, d.last, this.chainStep(d)), this.chainStep(d));
      poly(pts, false);
      ctx.fillStyle = PREVIEW;
      ctx.font = `${10 / this.r.view.scale}px sans-serif`;
      const e = pts[pts.length - 1];
      ctx.fillText(String(pts.length - 1), e.x + 4 / this.r.view.scale, e.y - 4 / this.r.view.scale);
    } else if (t.kind === 'ring') {
      let pts: Vec[];
      // (on a crowded atom, or with Alt: the new bond the ring hangs on, as finishDraw makes it)
      const dir = startAtom && norm(fromAngle(snapAngle(angleOf(sub(d.last, startAtom)))));
      const grow = startAtom && this.ringBondDir(startAtom, d.alt, dir!);
      if (h && h.kind === 'bond') {
        const b = doc.bonds.get(h.id)!;
        pts = fusedRing(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, t.size, fuseSide(doc, b, t.size, d.last));
      } else if (startAtom) {
        const on = grow ? add(startAtom, mul(grow, L)) : startAtom;
        pts = ringOnAtom(on, grow ?? dir!, t.size, L);
        if (grow) bonds([{ a: startAtom, b: on, order: 1 }]);
      } else pts = freeRing(d.start, t.size, L, d.last);
      // the whole ring as it will be drawn: its double bonds where they will go (Shift moves them round), and the circle with Ctrl
      const ids = ringAtomsAt(doc, pts, h && h.kind === 'bond' ? [doc.bonds.get(h.id)!.a1, doc.bonds.get(h.id)!.a2] : startAtom && !grow ? [startAtom.id] : undefined, this.pickableAtom);
      const dbl = ringDoubles(doc, ids, { aromatic: t.aromatic, shiftPhase: d.shift });
      const c = pts.reduce((s, q) => add(s, mul(q, 1 / pts.length)), { x: 0, y: 0 });
      const circled = t.aromatic && d.ctrl;
      bonds(pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const ex = ids[i] !== undefined && ids[(i + 1) % pts.length] !== undefined ? doc.bondBetween(ids[i]!, ids[(i + 1) % pts.length]!) : undefined;
        return { a, b, order: circled ? 1 : Math.max(ex?.order ?? 1, dbl[i] ? 2 : 1), side: c };
      }));
      if (circled) { ctx.beginPath(); ctx.arc(c.x, c.y, dist(c, pts[0]) * 0.62, 0, Math.PI * 2); ctx.stroke(); }
    } else if (t.kind === 'arrow') {
      if (this.freehand(d)) { poly(d.path ?? [d.start, d.last], false); return; }
      const push = this.pushFor(d, d.last);
      if (push) {
        poly(arrowPoints(push), false);
        if (push.pair) this.drawSymbolGhost(ctx, this.pairSymbol(push.start), push.pair.at, push.pair.dir);
        return;
      }
      const c = this.connectorEnds(t.style, d.start, d.last);
      if (c) { poly(arrowPoints({ tail: c.tail, head: c.head, sweep: 0, elbow: t.style.elbow, ...c.glue }, 24, turnsIn(doc.shapes)), false); return; }
      const start = this.branchStart(d);
      const end = this.arrowEnd(start, d.last, d.alt);
      const side = this.bendSide(d, start, end, d.last);
      const sweep = (t.style.sweep ?? 0) * side;
      poly(arrowPoints({ tail: start, head: end, sweep, ...(t.style.s ? { bez: [{ x: 0.25, y: -0.8 * side }, { x: 0.75, y: 0.8 * side }] } : {}) }), false);
    } else if (t.kind === 'shape') {
      const g = this.shapeGeometry(t, d.start, d.last, d.shift, d.alt);
      if (g) outlineShape(ctx, { id: 0, ...t.shape, ...g });
    } else if (t.kind === 'fragment') {
      // (as far as it will be drawn: across the structure it breaks, not on over the next)
      const line = brokenLine(doc, d.start, d.last);
      outlineShape(ctx, { id: 0, kind: 'line', dashed: true, x1: line.p.x, y1: line.p.y, x2: line.q.x, y2: line.q.y });
      // the bonds that will break
      ctx.save();
      ctx.lineWidth = Math.max(ctx.lineWidth, 3 / this.r.view.scale);
      ctx.strokeStyle = '#e0141e';
      ctx.beginPath();
      for (const id of brokenBonds(doc, d.start, d.last)) {
        const b = doc.bonds.get(id)!, a1 = doc.atoms.get(b.a1)!, a2 = doc.atoms.get(b.a2)!;
        ctx.moveTo(a1.x, a1.y); ctx.lineTo(a2.x, a2.y);
      }
      ctx.stroke();
      ctx.restore();
    } else if (t.kind === 'bracket') {
      const r = { x1: Math.min(d.start.x, d.last.x), y1: Math.min(d.start.y, d.last.y), x2: Math.max(d.start.x, d.last.x), y2: Math.max(d.start.y, d.last.y) };
      for (const b of bracketHalves(r, t.bracket, t.form)) outlineShape(ctx, { id: 0, ...b });
    } else if (t.kind === 'template') {
      const tp = templateById(t.id);
      const place = tp && this.templatePlacement(tp, h, d.start, d.moved ? d.last : null, d.alt, d);
      if (tp && place) {
        const pts = templatePoints(tp, place.pl);
        // (without the bond ends placing it leaves out, a chair's axial or equatorial bond at a full ring N)
        const how = { existing: place.existing, bondFrom: place.bondFrom, noMerge: place.noMerge, ok: this.pickableAtom };
        const out = templateBondEndsLeftOut(doc, tp, place.pl, how), { orders, drawn } = templateOrders(doc, tp, place.pl, how);
        // (one line on a bond that is drawn already with the order it will have: its own second line shows under the preview)
        // (nor on the bonds of a ring drawn with a circle, which has none)
        const sideKey = (a: number, b: number) => (a < b ? `${a} ${b}` : `${b} ${a}`), circled = new Set((tp.circle ?? []).flatMap((ring) => ring.map((a, i) => sideKey(a, ring[(i + 1) % ring.length]))));
        const shown = tp.bonds.flatMap(([a, b, , display], k): [number, number, number, typeof display][] => (out.has(a) || out.has(b) ? [] : [[a, b, drawn[k] === orders[k] || circled.has(sideKey(a, b)) ? 1 : orders[k], display]]));
        ctx.beginPath();
        // (its double and triple bonds too, each second line on the side of the bond's neighbors)
        const nbrs = (i: number, skip: number) => shown.flatMap(([p, q]) => (p === i && q !== skip ? [pts[q]] : q === i && p !== skip ? [pts[p]] : []));
        bonds(shown.map(([a, b, order, display]) => {
          const around = [...nbrs(a, b), ...nbrs(b, a)];
          const side = around.length ? around.reduce((s, q) => add(s, mul(q, 1 / around.length)), { x: 0, y: 0 }) : null;
          return { a: pts[a], b: pts[b], order: !display || display === 'solid' || display === 'bold' ? order : 1, side };
        }));
        ctx.beginPath();
        for (const ring of tp.circle ?? []) {
          // the circle, or the ellipse of a ring seen at an angle, as it will be drawn
          const c = circleIn(ring.map((i) => pts[i])), ax = c.ellipse && ellipseAxes(c.ellipse);
          const rx = ax ? Math.hypot(ax.major.x, ax.major.y) : c.radius, ry = ax ? Math.hypot(ax.minor.x, ax.minor.y) : c.radius, turn = ax ? Math.atan2(ax.major.y, ax.major.x) : 0;
          ctx.moveTo(c.center.x + rx * Math.cos(turn), c.center.y + rx * Math.sin(turn));
          ctx.ellipse(c.center.x, c.center.y, rx, ry, turn, 0, Math.PI * 2);
        }
        // (a metal's bond to the middle of its ring or π-bond, and a group's to the middle of the ring it may be anywhere on)
        for (const [from, over, ring] of [...(tp.hapto ?? []), ...(tp.variable ?? [])] as (readonly [number, readonly number[], unknown?])[]) {
          const on = Array.isArray(ring) && ring.length > 2 ? ring as number[] : over;
          if (out.has(from) || !on.length) continue;
          ctx.moveTo(pts[from].x, pts[from].y);
          ctx.lineTo(on.reduce((s, i) => s + pts[i].x, 0) / on.length, on.reduce((s, i) => s + pts[i].y, 0) / on.length);
        }
        if (place.bondFrom !== undefined) { const f = doc.atoms.get(place.bondFrom)!; ctx.moveTo(f.x, f.y); ctx.lineTo(pts[tp.attach].x, pts[tp.attach].y); }
        for (const [kind, x1, y1, x2, y2] of tp.shapes ?? []) {
          const a = placePoint(place.pl, x1, y1), b = placePoint(place.pl, x2, y2);
          if (kind === 'oval') { const r = dist(a, b) / 2 / Math.SQRT2; ctx.moveTo((a.x + b.x) / 2 + r, (a.y + b.y) / 2); ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, r, 0, Math.PI * 2); } else { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
        }
        ctx.stroke();
        // how many ways there are, and how to go through them
        const pick = d.tpl;
        if (pick && pick.choices.length > 1) {
          const px = 1 / this.r.view.scale;
          const text = `${place.note ? place.note + ' · ' : ''}${pick.index + 1} of ${pick.choices.length} · Tab: next`;
          ctx.save();
          ctx.font = `${11 * px}px system-ui, sans-serif`;
          const w = ctx.measureText(text).width;
          // under the outline and the structure it joins, so it hides neither
          const near = [...pts];
          const from = h?.kind === 'bond' ? doc.bonds.get(h.id)?.a1 : h?.kind === 'atom' ? h.id : undefined;
          if (from !== undefined) for (const id of doc.fragmentOf(from)) near.push(doc.atoms.get(id)!);
          const at = { x: Math.min(...pts.map((q) => q.x)), y: Math.max(...near.map((q) => q.y), d.last.y) + 22 * px };
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.fillRect(at.x - 4 * px, at.y - 11 * px, w + 8 * px, 15 * px);
          ctx.fillStyle = PREVIEW;
          ctx.fillText(text, at.x, at.y);
          ctx.restore();
        }
      }
    }
  }
}

/**
 * A selected bond's highlight as an area: a band `w` either side of the line from p to q with
 * round ends. Every piece is traced the same way round (clockwise on screen, as arc() traces a
 * circle), so filling many at once with the non-zero rule paints where they overlap only once.
 */
function selBand(path: Path2D, p: Vec, q: Vec, w: number): void {
  const d = sub(q, p), l = len(d);
  if (l > 1e-9) {
    const n = mul(perp(mul(d, 1 / l)), w);
    let ring = [add(p, n), add(q, n), sub(q, n), sub(p, n)];
    let area = 0;
    ring.forEach((v, i) => { const u = ring[(i + 1) % 4]; area += v.x * u.y - u.x * v.y; });
    if (area < 0) ring = ring.reverse();
    path.moveTo(ring[0].x, ring[0].y);
    for (const v of ring.slice(1)) path.lineTo(v.x, v.y);
    path.closePath();
  }
  selDisc(path, p, w);
  selDisc(path, q, w);
}

/** A disc traced clockwise on screen (see selBand). */
function selDisc(path: Path2D, c: Vec, r: number): void {
  path.moveTo(c.x + r, c.y);
  path.arc(c.x, c.y, r, 0, Math.PI * 2);
  path.closePath();
}

function strokeAlong(ctx: CanvasRenderingContext2D, pts: Vec[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
}

/** Trace a shape's outline (or fill it, when the shape is filled) with the current style. */
function outlineShape(ctx: CanvasRenderingContext2D, s: Shape): void {
  const rot = shapeTurn(s);
  if (!rot) { outlineFlat(ctx, s); return; }
  // a turned shape's outline turns with it
  const c = shapeMid(s), a = rot * DEG;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(a);
  ctx.translate(-c.x, -c.y);
  outlineFlat(ctx, s);
  ctx.restore();
}

function outlineFlat(ctx: CanvasRenderingContext2D, s: Shape): void {
  const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
  ctx.beginPath();
  switch (s.kind) {
    case 'line': ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); return;
    case 'bracket': {
      // spine plus lips, on the right of the spine's direction
      const d = norm({ x: s.x2 - s.x1, y: s.y2 - s.y1 }), n = perp(d), lip = bracketLip(Math.hypot(w, h));
      ctx.moveTo(s.x1 + n.x * lip, s.y1 + n.y * lip); ctx.lineTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.lineTo(s.x2 + n.x * lip, s.y2 + n.y * lip);
      ctx.stroke();
      return;
    }
    case 'rect': ctx.rect(x, y, w, h); break;
    case 'oval': ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'geo': {
      // a line of ink is a band with round ends laid on it, so its outline would cross itself: a thin
      // one gets a tint round it, and a wide one a line along its middle (its own color stays plain)
      const ink = inkLine(s);
      if (ink?.pts.length) {
        const [a, ...rest] = ink.pts;
        ctx.save();
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.lineWidth = ink.width > ctx.lineWidth * 1.5 ? ctx.lineWidth / 2 : ctx.lineWidth + ink.width;
        ctx.moveTo(a.x, a.y);
        for (const q of rest.length ? rest : [a]) ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.restore();
        return;
      }
      traceSteps(ctx, moveSteps(shapeOutline(s, w, h).body, x, y)); ctx.stroke(); return;
    }
    case 'picture': ctx.rect(x, y, w, h); ctx.stroke(); return;
    default: ctx.rect(x, y, w, h); ctx.fill(); return;
  }
  if (s.filled) ctx.fill(); else ctx.stroke();
}

/** The tool that draws a shape from the library, looking as `look` says. */

function geoTool(id: string, look: Partial<Shape>): Tool | undefined {
  const shape = geoShapeStyle(id, look);
  return shape ? { kind: 'shape', shape: shape as ShapeStyle, from: 'corner' } : undefined;
}

export interface GuideLine { x1: number; y1: number; x2: number; y2: number }

/**
 * Something a moved selection can line up with: its box, and the places along each axis that
 * count (for a structure its atom centres, so guides follow atoms and bonds, not label edges).
 */
export interface GuideTarget { box: Rect; xs: number[]; ys: number[]; /** Never passed over (the page). */ open?: boolean }

const boxStops = (r: Rect): GuideTarget => ({ box: r, xs: [r.x1, (r.x1 + r.x2) / 2, r.x2], ys: [r.y1, (r.y1 + r.y2) / 2, r.y2] });
const asTarget = (t: Rect | GuideTarget): GuideTarget => ('box' in t ? t : boxStops(t));

/** The gap between two boxes (0 when they overlap). */
function boxGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x1 - b.x2, b.x1 - a.x2), dy = Math.max(0, a.y1 - b.y2, b.y1 - a.y2);
  return Math.hypot(dx, dy);
}

/** Whether another target's box crosses the guide between the moved box and its target. */
function blocked(line: GuideLine, from: Rect, to: GuideTarget, all: GuideTarget[]): boolean {
  if (to.open) return false;
  const vertical = line.x1 === line.x2;
  const holds = (b: Rect, r: Rect) => b.x1 <= r.x1 && b.y1 <= r.y1 && b.x2 >= r.x2 && b.y2 >= r.y2;
  for (const o of all) {
    const b = o.box;
    if (o === to || o.open || holds(b, from) || holds(b, to.box)) continue;
    if (vertical) {
      if (b.x1 > line.x1 || b.x2 < line.x1) continue;
      const lo = Math.min(from.y2, to.box.y2), hi = Math.max(from.y1, to.box.y1);
      if (b.y1 < hi && b.y2 > lo) return true;
    } else {
      if (b.y1 > line.y1 || b.y2 < line.y1) continue;
      const lo = Math.min(from.x2, to.box.x2), hi = Math.max(from.x1, to.box.x1);
      if (b.x1 < hi && b.x2 > lo) return true;
    }
  }
  return false;
}

/**
 * Smart guides: how far to move a box (`raw` is how far the pointer moved) so one of its stops
 * (left, middle, right, or the given `stops`) lines up with one of a target's, when within `tol`;
 * and the lines that show what it lined up with. At most one guide each way: the closest match,
 * and of equally close ones the nearest target. A target with another thing in between along
 * the guide is passed over.
 */
export function guideSnap(box: Rect, raw: Vec, targets: (Rect | GuideTarget)[], tol: number, stops?: { xs: number[]; ys: number[] }): { offset: Vec; lines: GuideLine[] } {
  const ts = targets.map(asTarget);
  const own = stops ?? boxStops(box);
  const moved = { x1: box.x1 + raw.x, y1: box.y1 + raw.y, x2: box.x2 + raw.x, y2: box.y2 + raw.y };
  type Best = { d: number; at: number; t: GuideTarget; far: number };
  const better = (c: Best, b: Best | null) => !b || Math.abs(c.d) < Math.abs(b.d) - 1e-6 || (Math.abs(c.d) <= Math.abs(b.d) + 1e-6 && c.far < b.far);
  let bx: Best | null = null, by: Best | null = null;
  for (const t of ts) {
    const far = boxGap(moved, t.box);
    for (const a0 of own.xs) for (const b of t.xs) {
      const d = b - (a0 + raw.x);
      if (Math.abs(d) > tol) continue;
      const c = { d, at: b, t, far };
      if (!better(c, bx)) continue;
      if (blocked({ x1: b, y1: 0, x2: b, y2: 1 }, moved, t, ts)) continue;
      bx = c;
    }
    for (const a0 of own.ys) for (const b of t.ys) {
      const d = b - (a0 + raw.y);
      if (Math.abs(d) > tol) continue;
      const c = { d, at: b, t, far };
      if (!better(c, by)) continue;
      if (blocked({ x1: 0, y1: b, x2: 1, y2: b }, moved, t, ts)) continue;
      by = c;
    }
  }
  const offset = { x: raw.x + (bx?.d ?? 0), y: raw.y + (by?.d ?? 0) };
  const end = { x1: box.x1 + offset.x, y1: box.y1 + offset.y, x2: box.x2 + offset.x, y2: box.y2 + offset.y };
  const lines: GuideLine[] = [];
  if (bx) lines.push({ x1: bx.at, y1: Math.min(end.y1, bx.t.box.y1), x2: bx.at, y2: Math.max(end.y2, bx.t.box.y2) });
  if (by) lines.push({ x1: Math.min(end.x1, by.t.box.x1), y1: by.at, x2: Math.max(end.x2, by.t.box.x2), y2: by.at });
  return { offset, lines };
}

/**
 * Compound numbers below structures side by side in one row of a scheme, moved down to one line:
 * each row's numbers line up with the lowest of them (the structures stay where they are).
 */
export function alignNumbers(doc: Doc, ids: number[], m: Measure): void {
  type Item = { id: number; box: Rect; top: number; bottom: number };
  const items: Item[] = [];
  for (const id of ids) {
    const c = doc.captions.get(id);
    if (!c?.attach || c.attach.side !== 'below') continue;
    const s = selectionBox(doc, { ...emptySel(), atoms: new Set(c.attach.atoms) }, m);
    if (!s) continue;
    items.push({ id, box: m.captionBox(c), top: s.y1, bottom: s.y2 });
  }
  // a row: structures whose heights overlap by half the shorter one, chained left to right
  items.sort((a, b) => a.box.x1 - b.box.x1);
  const rows: Item[][] = [];
  for (const it of items) {
    const row = rows.find((r) => r.some((o) => Math.min(o.bottom, it.bottom) - Math.max(o.top, it.top) > 0.5 * Math.min(o.bottom - o.top, it.bottom - it.top) || Math.abs((o.top + o.bottom) / 2 - (it.top + it.bottom) / 2) < 0.75 * doc.style.bondLength));
    if (row) row.push(it); else rows.push([it]);
  }
  for (const row of rows) {
    if (row.length < 2) continue;
    const y = Math.max(...row.map((it) => it.box.y1));
    for (const it of row) {
      const down = y - it.box.y1;
      if (down < 0.01) continue;
      const c = doc.captions.get(it.id)!;
      doc.updateCaption(it.id, { attach: { ...c.attach!, gap: c.attach!.gap + down } });
      placeAttached(doc, doc.captions.get(it.id)!, m);
    }
  }
}

/** A structure's guide stops: each atom centre across and down, and the middle of them all. */
function atomStops(doc: Doc, ids: Iterable<number>): { xs: number[]; ys: number[] } {
  const xs = new Set<number>(), ys = new Set<number>();
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const id of ids) {
    const a = doc.atoms.get(id);
    if (!a) continue;
    xs.add(a.x); ys.add(a.y);
    x1 = Math.min(x1, a.x); y1 = Math.min(y1, a.y); x2 = Math.max(x2, a.x); y2 = Math.max(y2, a.y);
  }
  if (x1 <= x2) { xs.add((x1 + x2) / 2); ys.add((y1 + y2) / 2); }
  return { xs: [...xs], ys: [...ys] };
}

function sameHit(a: Hit, b: Hit): boolean {
  return a === b || (!!a && !!b && a.kind === b.kind && a.id === b.id);
}

export { MERGE_FRACTION, atomAt };


/** The marks of a label's letters (Atom.labelMarks) once some letters in a row are taken out of it; none if it changed otherwise. */
function marksWithout(label: string, marks: string, next: string | null): string | undefined {
  if (!next || next.length > label.length) return undefined;
  let p = 0;
  while (p < next.length && label[p] === next[p]) p++;
  const gone = label.length - next.length;
  return label.slice(p + gone) === next.slice(p) ? marks.slice(0, p) + marks.slice(p + gone) : undefined;
}

/** An aromatic bond a file drew as one plain line, made another order: the plain look goes with the aromatic bond. */
function dropPlain(doc: Doc, id: number): void {
  const b = doc.bonds.get(id);
  if (b?.plain && b.order !== 1.5) doc.updateBond(id, { plain: undefined });
}

/**
 * Stick a sign or radical's dot to the atom it was put on where it lies too far out to be taken for that atom's (past a
 * long label, or dragged there): left loose, deleting it would leave its charge or radical behind, hidden.
 */
function stickSign(doc: Doc, s: Shape, atom: number): void {
  if (symbolOwner(doc, s) === atom) return;
  const pin = makePin(doc, 'atom', [atom], { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
  if (pin) doc.updateShape(s.id, { pin });
}

/**
 * Give an atom a charge, inside an edit. A charge of one goes in a circle (a ⊕ or ⊖ symbol at
 * `spot`, with the label leaving the sign out) when `circled` is chosen or the atom's charge is
 * circled already; other charges, and every charge otherwise, show as a plain sign.
 */
export function applyCharge(doc: Doc, id: number, charge: number, circled: boolean, spot: (a: Atom, size: number) => Vec): void {
  const a = doc.atoms.get(id);
  if (!a) return;
  // (the atom's own signs: one beside a neighbour, nearer it, is the neighbour's and stays)
  const near = ownSymbols(doc, a, CHARGE_SIGNS);
  // (an isotope's ion typed on its own shows no hydrogens; with another charge it is an atom as any other, its hydrogens worked out)
  if (a.asTyped && a.isotope && a.charge && charge !== a.charge && a.label === SYMBOLS[a.z]) doc.updateAtom(id, { label: null, asTyped: undefined });
  // a radical cation's or anion's •+ or •− shows the charge too: with a charge of one it takes the
  // new sign where it is; with any other it gives way to a plain radical dot in the same place
  // (the atom stays a radical) and the charge shows in the label
  const ions = a.hideCharge ? ownSymbols(doc, a, RADICAL_IONS) : [];
  if (ions.length && Math.abs(charge) === 1) {
    for (const s of ions) doc.updateShape(s.id, { symbol: charge > 0 ? 'RadicalCation' : 'RadicalAnion' });
    for (const s of near) doc.removeShape(s.id);
    doc.updateAtom(id, { charge, hideCharge: true });
    return;
  }
  for (const s of ions) {
    doc.removeShape(s.id);
    const dot = { x: s.x1, y: s.y1 };
    const pin = s.pin ? makePin(doc, 'atom', [id], dot) ?? undefined : undefined;
    doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: dot.x, y1: dot.y, x2: dot.x, y2: dot.y, ...(s.color ? { color: s.color } : {}), ...(pin ? { pin } : {}) });
  }
  const ring = circled || (!!a.hideCharge && near.length > 0);
  if (ring && Math.abs(charge) === 1 && near.length) {
    // the sign already drawn takes the new charge where it is (moved or stuck to the atom)
    const [keep, ...rest] = near;
    const plain = keep.symbol === 'Plus' || keep.symbol === 'Minus';
    doc.updateShape(keep.id, { symbol: plain ? (charge > 0 ? 'Plus' : 'Minus') : charge > 0 ? 'CirclePlus' : 'CircleMinus' });
    for (const s of rest) doc.removeShape(s.id);
    doc.updateAtom(id, { charge, hideCharge: true });
    return;
  }
  for (const s of near) doc.removeShape(s.id);
  if (ring && Math.abs(charge) === 1) {
    const size = 4.5;
    // (placed round the label as it will be: a charge can add or take away a hydrogen)
    doc.updateAtom(id, { charge, hideCharge: true });
    const at = spot(doc.atoms.get(id)!, size);
    const sign = doc.addShape({ kind: 'symbol', symbol: charge > 0 ? 'CirclePlus' : 'CircleMinus', x1: at.x - size / 2, y1: at.y - size / 2, x2: at.x + size / 2, y2: at.y + size / 2 });
    stickSign(doc, sign, id);
  } else doc.updateAtom(id, { charge, hideCharge: undefined });
}

/**
 * Take an atom's charge of one out of its label (or from beside its carbon) as a + or − sign of
 * its own, where it was drawn, stuck to the atom so it can be moved round it: the same as
 * ChemDraw's charge drawn with the charge tool. Inside an edit; returns the sign's shape.
 */
export function freeCharge(doc: Doc, id: number, box: Rect): number {
  const a = doc.atoms.get(id)!;
  const size = signSize(box);
  const c = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  const pin = makePin(doc, 'atom', [id], c) ?? undefined;
  const s = doc.addShape({ kind: 'symbol', symbol: a.charge > 0 ? 'Plus' : 'Minus', x1: c.x - size / 2, y1: c.y - size / 2, x2: c.x + size / 2, y2: c.y + size / 2, ...(a.color ? { color: a.color } : {}), ...(pin ? { pin } : {}) });
  doc.updateAtom(id, { hideCharge: true });
  return s.id;
}

/**
 * Remove a shape, inside an edit. A charge sign (⊕, ⊖, or a + or − moved off a label) that shows
 * an atom's charge takes that charge with it, so the atom gets its hydrogens back as it should
 * (deleting the + of an OH⁺ leaves O, not an OH with a hidden charge).
 */
export function removeShapeAndCharge(doc: Doc, id: number, going?: ReadonlySet<number>): void {
  const s = doc.shapes.get(id);
  const sign = s?.kind === 'symbol' ? ({ Plus: 1, CirclePlus: 1, Minus: -1, CircleMinus: -1, RadicalCation: 1, RadicalAnion: -1 } as Record<string, number>)[s.symbol ?? ''] : undefined;
  doc.removeShape(id);
  if (s?.kind === 'symbol' && s.symbol === 'Electron') {
    // A radical's dot: the radical goes with it once no other dot or radical-ion symbol shows one,
    // as deleting the dot says the atom isn't a radical (left a radical, it would get a dot drawn
    // for it again: render/radical-dots.ts). (Whether the dot or something else made the atom a
    // radical isn't kept.)
    const pinned = s.pin?.on === 'atom' ? doc.atoms.get(s.pin.ref[0]) : undefined;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    // (a dot stuck to an atom that is gone takes no radical from another atom nearby)
    const owner = s.pin?.on === 'atom' ? pinned : [...doc.atomsNear(c, 0.8 * doc.style.bondLength)].filter((a) => a.radical === 'doublet' && atomPickable(doc, a.id)).sort((p, q) => dist(p, c) - dist(q, c))[0];
    if (owner?.radical === 'doublet' && !radicalDotsOf(doc, owner).length && !radicalIonsOf(doc, owner).length) doc.updateAtom(owner.id, { radical: undefined });
    return;
  }
  if (!s || !sign) return;
  // (a radical cation or anion symbol gave its atom a radical as well as the charge)
  const ion = s.symbol === 'RadicalCation' || s.symbol === 'RadicalAnion';
  const pinned = s.pin?.on === 'atom' ? doc.atoms.get(s.pin.ref[0]) : undefined;
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  // the atom whose charge the sign shows (the nearest); failing that, for a radical-ion symbol, a
  // radical whose charge is not of the sign's kind: in a drawing made before a radical ion placed
  // on a charged atom was drawn as the + and − keys draw the new charge, the •+ or •− stayed
  // whatever charge it left (an anion made neutral, −2 made −1), and taking it away gives the
  // charge it took back
  const showsCharge = (a: Atom) => !!a.hideCharge && Math.sign(a.charge) === sign;
  // (not an atom a sign deleted with this one has just taken to 0: that charge is gone already; #797 review)
  const leftNeutral = (a: Atom) => ion && !!a.radical && Math.sign(a.charge) !== sign && !(going && a.charge === 0);
  // (not an atom of a hidden or locked figure: a sign beside one was never its charge)
  const near = [...doc.atomsNear(c, 0.8 * doc.style.bondLength)].filter((a) => atomPickable(doc, a.id)).sort((p, q) => dist(p, c) - dist(q, c));
  // (a sign stuck to an atom that is gone takes no charge from another atom nearby)
  const owner = s.pin?.on === 'atom' ? (pinned && (showsCharge(pinned) || leftNeutral(pinned)) ? pinned : undefined)
    // (nor an atom whose own signs, stuck to it, show its charge: a spare sign put beside it is none of them)
    : near.find((a) => showsCharge(a) && !chargeShown(doc, a, s) && (!ion || !!a.radical)) ?? near.find(leftNeutral);
  if (!owner) {
    // (its charge already taken by a sign deleted with it: its radical goes when nothing staying shows one)
    if (going && ion && pinned?.radical && pinned.charge === 0 && ownSymbols(doc, pinned, [...RADICAL_IONS, 'Electron']).every((x) => going.has(x.id))) doc.updateAtom(pinned.id, { radical: undefined });
    return;
  }
  const charge = owner.charge - sign;
  // (other signs of this atom deleted with it, `going`: the charge keeps its look until the last
  // of them goes, which settles it, so each takes its own one off; #797 review)
  // (a radical ion's radical goes now when no dot or radical-ion symbol is left that is staying, and
  // a charge taken to 0 is not left hidden, so the order the signs go in does not matter)
  if (going && ownSymbols(doc, owner, [...CHARGE_SIGNS, ...RADICAL_IONS]).some((x) => going.has(x.id))) {
    const lastDot = ion && !ownSymbols(doc, owner, RADICAL_IONS).length && ownSymbols(doc, owner, ['Electron']).every((x) => going.has(x.id));
    doc.updateAtom(owner.id, { charge, hideCharge: charge ? owner.hideCharge : undefined, ...(lastDot ? { radical: undefined } : {}) });
    return;
  }
  // (the atom's own signs and dots: a neighbour's, nearer it, show the neighbour's)
  // the charge stays hidden only while the signs left show all of it: one ⊖ left for a −2 would
  // say −1, so the label shows the charge instead (coordinators #797, from #606)
  const shown = signsShown(doc, owner);
  // the radical goes too, unless another dot or radical-ion symbol still shows one
  const dots = ion && !ownSymbols(doc, owner, [...RADICAL_IONS, 'Electron']).length;
  doc.updateAtom(owner.id, { charge, hideCharge: charge && shown === charge ? true : undefined, ...(dots ? { radical: undefined } : {}) });
  // (and the circled signs left go, so the charge is not shown twice, in the label and by a sign,
  // and a radical-ion symbol left becomes a plain radical dot, as the + and − keys make it; #797 review)
  if (shown !== charge) {
    if (charge) for (const x of ownSymbols(doc, owner, CHARGE_SIGNS)) doc.removeShape(x.id);
    radicalIonsToDots(doc, owner);
  }
}

/** The atom's radical-ion symbols (•+, •−) made plain radical dots at one point, as the + and − keys make them. */
function radicalIonsToDots(doc: Doc, a: Atom): void {
  for (const s of ownSymbols(doc, a, RADICAL_IONS)) {
    doc.removeShape(s.id);
    const dot = { x: s.x1, y: s.y1 };
    const pin = s.pin ? makePin(doc, 'atom', [a.id], dot) ?? undefined : undefined;
    doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: dot.x, y1: dot.y, x2: dot.x, y2: dot.y, ...(s.color ? { color: s.color } : {}), ...(pin ? { pin } : {}) });
  }
}

/** The charge an atom's own circled signs and radical-ion symbols show, added up. */
export function signsShown(doc: Doc, a: Atom): number {
  return ownSymbols(doc, a, [...CHARGE_SIGNS, ...RADICAL_IONS]).reduce((t, x) => t + (/Plus|Cation/.test(x.symbol ?? '') ? 1 : -1), 0);
}

/**
 * Symbols of a kind that are an atom's own: stuck to it, or (stuck to none) the ones it would be
 * stuck to (symbolOwner, the rule pinning uses: the nearest atom, so a sign beside a neighbour
 * isn't taken for it, and a radical ion's sign for the radical atom whose charge it shows).
 */
function symbolsBeside(doc: Doc, a: Atom, kinds: string[]): Shape[] {
  return [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && kinds.includes(s.symbol ?? '')
    && (s.pin ? s.pin.on === 'atom' && s.pin.ref[0] === a.id : symbolOwner(doc, s) === a.id));
}

/** Symbols of a kind that are an atom's own (see symbolsBeside). */
export function ownSymbols(doc: Doc, a: Atom, kinds: string[]): Shape[] {
  return symbolsBeside(doc, a, kinds);
}

/** The radical cation and anion symbols beside an atom. */
function radicalIonsOf(doc: Doc, a: Atom): Shape[] {
  return symbolsBeside(doc, a, ['RadicalCation', 'RadicalAnion']);
}

/** The radical dots beside an atom. */
function radicalDotsOf(doc: Doc, a: Atom): Shape[] {
  return symbolsBeside(doc, a, ['Electron']);
}

/**
 * Is typed label text a group rather than the element of the same symbol: a symbol that is also
 * one of the program's own group nicknames (Ac acetyl, Pr propyl, Np naphthyl, Ts tosyl). Am, Bk,
 * Cm, Es, No and Pm have no such group, so are the elements.
 */
export function typedGroup(text: string): boolean {
  const t = text.trim();
  return GROUP_LIKE.has(t) && isBuiltInNickname(t);
}

/** Which kind of attachment point an atom is, as the commands name them (a file's diamond is Numbered); undefined for an atom that is none. */
export function attachKindOf(a: Atom): AttachKind | undefined {
  if (!a.attach) return undefined;
  return a.attach === 'Wavy' || a.attach === 'Star' || a.attach === 'PolymerBead' ? a.attach : 'Numbered';
}

/** The charge signs (⊕, ⊖, or + and − moved off a label) that are an atom's own (see symbolsBeside). */
export function circledChargesOf(doc: Doc, a: Atom): Shape[] {
  return symbolsBeside(doc, a, ['CirclePlus', 'CircleMinus', 'Plus', 'Minus']);
}

/** Is (x, y) inside the loop (closed from its last point back to its first)? Even-odd rule. */
export function insideLoop(loop: readonly Vec[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** What Fill Rings says when it has filled n rings: it sends you to the Style panel. */
export function ringsFilledMessage(n: number): string {
  return `${n} ring${n > 1 ? 's' : ''} filled: choose the color, gradient or pattern in the Style panel.`;
}

/** Fill Rings' message says rings were filled (not that there was nothing to fill), so the Style panel should show. */
export function ringsWereFilled(msg: string): boolean {
  return /^\d+ rings? filled:/.test(msg);
}

/**
 * After part of a structure drawn with depths is flipped, its chiral axes kept on the page by their
 * wedges (axisTurns): the depths put in step, or the next turn in 3-D, which reads the axes from
 * them, would draw the other atropisomer. The depths of all, of the part left alone or of the part
 * flipped are turned over, whichever puts the axes right without turning over a stereocentre;
 * where none does and no depth shows a configuration, the structure is made flat. False when an
 * axis is still the other way round in space. Call inside an edit.
 */
function agreeInDepth(doc: Doc, whole: Set<number>, flipped: Set<number>, axes: readonly DrawnAxis[]): boolean {
  const off = () => axesDiffer(axes, drawnAxes(doc, whole, undefined, undefined, true));
  if (!axes.length || ![...whole].some((id) => doc.atoms.get(id)?.depth) || !off()) return true;
  const centres = possibleStereocentres(doc, whole);
  for (const part of [[...whole], [...whole].filter((id) => !flipped.has(id)), [...flipped].filter((id) => whole.has(id))]) {
    if (!part.length || part.some((id) => centres.has(id) || doc.atoms.get(id)?.hDot)) continue;
    turnDepthsOver(doc, part);
    if (!off()) return true;
    turnDepthsOver(doc, part);
  }
  if (depthCentres(doc, whole).size) return false;
  for (const id of whole) doc.updateAtom(id, { depth: undefined, xyz: undefined });
  return true;
}

/**
 * A mirror image turned over through the page, so it is the same molecule: each atom's depth (a
 * chair's, a 3-D template's) and ring-fusion H-Dot or H-Dash the other way, its 3-D place kept in step as the Perspective tools
 * keep it, and crossing bonds stacked again by the new depths. Call inside an edit.
 */
function turnDepthsOver(doc: Doc, ids: Iterable<number>): void {
  const turned: number[] = [];
  const list = [...ids];
  const mids = depthMiddles(doc, list);
  for (const id of list) {
    const a = doc.atoms.get(id);
    const mid = mids.get(id) ?? 0;
    // a ring-fusion H-Dot (toward you) is an H-Dash (away) in the mirror image, and back
    if (a?.hDot) doc.updateAtom(id, { hDot: turnedHDot(a.hDot) });
    if (!a) continue;
    // (an atom with a 3-D place but no depth, which the flip mirrored side to side, is turned over
    // too, or its handedness would be the mirror image's; coordinators #1133, from #1094)
    if (a.depth === undefined) {
      if (a.xyz) doc.updateAtom(id, { xyz: [a.xyz[0], a.xyz[1], 2 * mid - a.xyz[2] || 0] });
      // (a flat atom, on the page at depth 0, is turned over with the rest: away from the page's
      // plane when that isn't the middle, or the part would come back in front of it, a mirror image)
      else if (mid) {
        doc.updateAtom(id, { depth: -2 * mid || 0 });
        turned.push(id);
      }
      continue;
    }
    const depth = -(2 * mid + (Number.isFinite(a.depth) ? a.depth : 0)) || 0;
    doc.updateAtom(id, { depth, ...(a.xyz ? { xyz: [...spaceOf(a).slice(0, 2), -depth] as [number, number, number] } : {}) });
    turned.push(id);
  }
  if (turned.length) layerByDepth(doc, turned);
}

/**
 * The middle depth each atom of `ids` is turned over about, as z (z = −depth): 0, the page, for a
 * structure turned over whole; for part of one, the mean of its selected atoms' z, a flat atom
 * counted at 0, so the part is mirrored about its own middle depth and stays on the side of the
 * page it was on beside the atoms bonded to it that stay, not sent through the page (coordinators
 * #1158). A depth that is not a number counts as 0.
 */
function depthMiddles(doc: Doc, ids: number[]): Map<number, number> {
  const all = new Set(ids), out = new Map<number, number>(), seen = new Set<number>();
  const zOf = (id: number): number => {
    const a = doc.atoms.get(id);
    const z = a?.depth !== undefined ? -a.depth : a?.xyz ? a.xyz[2] : 0;
    return Number.isFinite(z) ? z : 0;
  };
  for (const id of ids) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const f = doc.fragmentOf(id);
    const part = [...f].filter((x) => all.has(x));
    for (const x of part) seen.add(x);
    const mid = part.length === f.size ? 0 : part.reduce((t, x) => t + zOf(x), 0) / part.length;
    for (const x of part) out.set(x, mid);
  }
  return out;
}
