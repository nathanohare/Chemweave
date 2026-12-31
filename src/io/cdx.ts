// CDX, ChemDraw's binary format, which ChemDraw puts on the clipboard. CDX holds the same
// objects and properties as CDXML, so this converts between the two: copying writes our CDXML
// as CDX, and pasting turns ChemDraw's CDX into CDXML for the CDXML reader.
//
// Written from CambridgeSoft's published CDX format documentation, and checked against CDX
// files saved by ChemDraw 25; where the two disagree, this follows ChemDraw's files. A CDX file
// is a 28-byte header, then a tree of objects, each a 2-byte tag (top bit set), a 4-byte id, its
// properties and child objects, and two zero bytes. A property is a 2-byte tag, a 2-byte length
// and the data. Numbers are little-endian; coordinates are 1/65536 of a point.
//
// CDXML attributes with no known CDX property (chemical-property captions and so on) are left
// out of CDX; nothing that changes how the drawing looks depends on them. Where the documentation
// is silent or wrong, the numbers follow Revvity's own ChemDraw file library (BSD 3-Clause, read
// for reference only; tests/revvity-oracle.test.ts checks this file against it).
// CDX properties not known here (ChemDraw 25's ChemProp label templates, reaction numbering…)
// are kept as they are (audit G1-08): read into an attribute of ours holding their bytes
// (CDX_KEEP), and written back from it, so a CDX file opened and saved as CDX keeps them.
// An object of a kind not known here is kept the same way, in an element of ours (CDX_OBJECT).
// A CDXML file leaves both out (withoutCdxOnly): they mean nothing to ChemDraw there.

import { withoutDoctype, MAX_NESTING, MAX_OBJECT_ID } from './xml';
import { pushAll } from './min-max';
import { addCount, CDX_OBJECT, skippedText } from './chemdraw-names';

// ---------------------------------------------------------------- objects

/** The attribute of ours that keeps a CDX property not known here: its tag (4 hex digits) after this, its bytes as hex. */
export const CDX_KEEP = 'ChemIllustratorCdx';
const KEEP_RE = new RegExp(`^${CDX_KEEP}([0-9A-F]{4})$`);

const KEPT_ATTR = new RegExp(` ${CDX_KEEP}[0-9A-F]{4}="[0-9A-F]*"`, 'g');
/** The tags of a kept object's element (CDX_OBJECT), not what is inside it. */
const KEPT_OBJECT = /<\/?ChemIllustratorCdxObject(?=[\s/>])[^<>]*>/g;

/** CDXML text without the CDX properties and objects kept for CDX (see CDX_KEEP and CDX_OBJECT); what such an object held stays. */
export function withoutCdxOnly(text: string, notes?: string[]): string {
  // (those with nothing to show, a document's own settings, are not spoken of)
  let n = 0;
  if (notes && text.includes(CDX_OBJECT)) {
    // (one inside another goes with it, and is not counted again)
    const open: boolean[] = [];
    let inside = 0;
    for (const [tag] of text.matchAll(KEPT_OBJECT)) {
      if (tag.startsWith('</')) { if (open.pop()) inside--; continue; }
      const shows = !/ CdxTag="803[01]"/.test(tag);
      if (shows && !inside) n++;
      if (!tag.endsWith('/>')) { open.push(shows); if (shows) inside++; }
    }
  }
  if (n) notes!.push(`${n === 1 ? 'an object' : `${n} objects`} from the CDX file that Chemweave doesn't know ${n === 1 ? 'was' : 'were'} left out: a CDX file keeps ${n === 1 ? 'it' : 'them'}`);
  return text.includes(CDX_KEEP) ? text.replace(KEPT_ATTR, '').replace(KEPT_OBJECT, '') : text;
}

const OBJECTS: Record<string, number> = {
  page: 0x8001, group: 0x8002, fragment: 0x8003, n: 0x8004, b: 0x8005, t: 0x8006, graphic: 0x8007,
  curve: 0x8008, embeddedobject: 0x8009, altgroup: 0x800a, templategrid: 0x800b, regnum: 0x800c,
  scheme: 0x800d, step: 0x800e, spectrum: 0x8010, objecttag: 0x8011, sequence: 0x8013,
  crossreference: 0x8014, splitter: 0x8015, table: 0x8016, bracketedgroup: 0x8017,
  bracketattachment: 0x8018, crossingbond: 0x8019,
  // The documentation numbers the rest from 0x8020, skipping 0x801A to 0x801F, but ChemDraw's
  // numbers carry on without the gap: its CDX files store arrows as 0x8021, not 0x8027.
  border: 0x801a, geometry: 0x801b, constraint: 0x801c, tlcplate: 0x801d, tlclane: 0x801e,
  tlcspot: 0x801f, chemicalproperty: 0x8020, arrow: 0x8021,
  // an annotation (a keyword and a note, nothing drawn): 0x802B in Revvity's ChemDraw library
  annotation: 0x802b,
  // a ring fill (bonds' enclosed area coloured in): 0x8032 in ChemDraw 25's files, its colour in
  // bgcolor and its ring in BasisObjects (the bonds round it)
  ColoredMolecularArea: 0x8032,
};
const OBJECT_NAMES = new Map(Object.entries(OBJECTS).map(([k, v]) => [v, k]));

// ---------------------------------------------------------------- property types

type Kind =
  | 'i8' | 'u8' | 'i16' | 'u16' | 'i32' | 'u32' | 'f64'
  | 'coord' | 'pt2' | 'pt3' | 'rect' | 'str' | 'id' | 'ids' | 'idsCounted' | 'i16list' | 'curvepts'
  | 'bool' | 'boolImplied' | 'implied' | 'hex' | 'elemlist' | 'genlist'
  | 'x10' | 'deg65536' // INT16 stored ×10 (bond spacing, arc angles); INT32 angle × 65536
  | 'x20' // line heights: UINT16 in 1/20 pt, with 0 and 1 kept for "variable" and "auto"
  | 'enum8' | 'enum16' | 'bits16' | 'bits8'
  | 'side'; // the side of a double bond's second line (see DoublePosition below)

interface Prop { tag: number; kind: Kind; values?: Record<string, number> }

// Enumerations, CDXML name → CDX number, from the documentation's property pages.
const list = (...names: string[]) => Object.fromEntries(names.map((n, i) => [n, i]).filter(([n]) => n !== ''));
const DISPLAY = list('Solid', 'Dash', 'Hash', 'WedgedHashBegin', 'WedgedHashEnd', 'Bold', 'WedgeBegin', 'WedgeEnd', 'Wavy',
  'HollowWedgeBegin', 'HollowWedgeEnd', 'WavyWedgeBegin', 'WavyWedgeEnd', 'Dot', 'DashDot');
const JUSTIFY = { Right: -1, Left: 0, Center: 1, Full: 2, Above: 3, Below: 4, Auto: 5, Best: 6 };
const ALIGN = list('Auto', 'Left', 'Center', 'Right', 'Above', 'Below', 'Best');
const NODE_TYPE = list('Unspecified', 'Element', 'ElementList', 'ElementListNickname', 'Nickname', 'Fragment', 'Formula',
  'GenericNickname', 'AnonymousAlternativeGroup', 'NamedAlternativeGroup', 'MultiAttachment', 'VariableAttachment',
  'ExternalConnectionPoint', 'LinkNode');
const ORDER = {
  '1': 0x1, '2': 0x2, '3': 0x4, '4': 0x8, '5': 0x10, '6': 0x20, '0.5': 0x40, '1.5': 0x80, '2.5': 0x100, '3.5': 0x200,
  '4.5': 0x400, '5.5': 0x800, dative: 0x1000, ionic: 0x2000, hydrogen: 0x4000, threecenter: 0x8000,
};
// The side of a double bond's second line: 0 centre, 1 right, 2 left, plus 0x100 when the user
// chose the side. ChemDraw writes the side it picked itself too, but leaves those out of CDXML,
// so only sides the user chose are carried over.
const SIDES = ['Center', 'Right', 'Left'];
const USER_SIDE = 0x100;
// Arrowheads of `arrow` objects. The documentation names these properties but its pages for
// their values are missing. CDX files saved by ChemDraw 25 confirm Full = 2, Solid = 1 and
// fill None = 1; the other values are a best guess from the order of the names.
const HEAD = list('Unspecified', 'None', 'Full', 'HalfLeft', 'HalfRight');
const HEAD_TYPE = list('Unspecified', 'Solid', 'Hollow', 'Angle');
// fill types are bits, not a list (CDXConstants.h of Revvity's ChemDraw library, CDXFillType):
// Shaded is 4, not 3
const FILL = { Unspecified: 0, None: 1, Solid: 2, Shaded: 4, Gradient: 8, Pattern: 16 };
const NOGO = list('Unspecified', 'None', 'Cross', 'Hash');

/** kCDXProp_LineWidth. */
const LINE_WIDTH = 0x0807;
const P: Record<string, Prop> = {
  // general
  CreationUserName: { tag: 0x0001, kind: 'str' },
  CreationProgram: { tag: 0x0003, kind: 'str' },
  ModificationUserName: { tag: 0x0004, kind: 'str' },
  ModificationProgram: { tag: 0x0006, kind: 'str' },
  Name: { tag: 0x0008, kind: 'str' },
  Comment: { tag: 0x0009, kind: 'str' },
  Z: { tag: 0x000a, kind: 'i16' },
  RegistryNumber: { tag: 0x000b, kind: 'str' },
  RegistryAuthority: { tag: 0x000c, kind: 'str' },
  IgnoreWarnings: { tag: 0x000f, kind: 'implied' },
  Warning: { tag: 0x0010, kind: 'str' },
  Visible: { tag: 0x0011, kind: 'bool' },
  // the documentation says 0x0012; ChemDraw's files use 0x0013
  SupersededBy: { tag: 0x0013, kind: 'id' },
  // positions
  p: { tag: 0x0200, kind: 'pt2' },
  xyz: { tag: 0x0201, kind: 'pt3' },
  extent: { tag: 0x0202, kind: 'pt2' },
  BoundingBox: { tag: 0x0204, kind: 'rect' },
  // stored in 1/65536 degree in CDXML as well (ChemDraw 25 writes 17694720 for 270°)
  RotationAngle: { tag: 0x0205, kind: 'i32' },
  BoundsInParent: { tag: 0x0206, kind: 'rect' },
  Head3D: { tag: 0x0207, kind: 'pt3' },
  Tail3D: { tag: 0x0208, kind: 'pt3' },
  TopLeft: { tag: 0x0209, kind: 'pt2' },
  TopRight: { tag: 0x020a, kind: 'pt2' },
  BottomRight: { tag: 0x020b, kind: 'pt2' },
  BottomLeft: { tag: 0x020c, kind: 'pt2' },
  Center3D: { tag: 0x020d, kind: 'pt3' },
  MajorAxisEnd3D: { tag: 0x020e, kind: 'pt3' },
  MinorAxisEnd3D: { tag: 0x020f, kind: 'pt3' },
  // colours
  color: { tag: 0x0301, kind: 'u16' },
  bgcolor: { tag: 0x0302, kind: 'i16' },
  FadePercent: { tag: 0x0303, kind: 'i16' }, // how faint an orbital is drawn (from ChemDraw's files)
  // an atom's or bond's highlight colour (a colour table index, as color): found by saving the same
  // drawing with and without highlights from ChemDraw 25 as CDX and comparing the files
  highlightColor: { tag: 0x0308, kind: 'u16' },
  // atoms
  NodeType: { tag: 0x0400, kind: 'enum16', values: NODE_TYPE },
  LabelDisplay: { tag: 0x0401, kind: 'enum8', values: list('Auto', 'Left', 'Center', 'Right', 'Above', 'Below', 'BestInitial') },
  Element: { tag: 0x0402, kind: 'i16' },
  Isotope: { tag: 0x0420, kind: 'i16' },
  Charge: { tag: 0x0421, kind: 'i8' },
  Radical: { tag: 0x0422, kind: 'enum8', values: { None: 0, Singlet: 1, Doublet: 2, Triplet: 3 } }, // Singlet seen in ChemDraw's files
  FreeSites: { tag: 0x0423, kind: 'u8' },
  ImplicitHydrogens: { tag: 0x0424, kind: 'implied' },
  RxnChange: { tag: 0x0427, kind: 'implied' },
  AbnormalValence: { tag: 0x0429, kind: 'implied' },
  NumHydrogens: { tag: 0x042b, kind: 'u16' },
  HDot: { tag: 0x042e, kind: 'implied' },
  HDash: { tag: 0x042f, kind: 'implied' },
  // a list of elements (or of generic names, such as R or X), "NOT" first for a list of exclusions
  ElementList: { tag: 0x0403, kind: 'elemlist' },
  GenericList: { tag: 0x0441, kind: 'genlist' },
  // the names and numbers from Revvity's ChemDraw library (CDXNode.cpp; Tetrahedral 7 as in ChemDraw's files)
  Geometry: {
    tag: 0x0430, kind: 'enum8', values: {
      Unknown: 0, '1': 1, Linear: 2, Bent: 3, TrigonalPlanar: 4, TrigonalPyramidal: 5, SquarePlanar: 6, Tetrahedral: 7,
      TrigonalBipyramidal: 8, SquarePyramidal: 9, '5': 10, Octahedral: 11, '6': 12, '7': 13, '8': 14, '9': 15, '10': 16,
    },
  },
  BondOrdering: { tag: 0x0431, kind: 'ids' },
  Attachments: { tag: 0x0432, kind: 'idsCounted' },
  GenericNickname: { tag: 0x0433, kind: 'str' },
  AltGroupID: { tag: 0x0434, kind: 'id' },
  SubstituentsUpTo: { tag: 0x0435, kind: 'u8' },
  SubstituentsExactly: { tag: 0x0436, kind: 'u8' },
  AS: { tag: 0x0437, kind: 'enum8', values: list('U', 'N', 'R', 'S', 'r', 's', 'u') },
  AtomNumber: { tag: 0x0439, kind: 'str' },
  ShowAtomQuery: { tag: 0x043a, kind: 'bool' },
  ShowAtomStereo: { tag: 0x043b, kind: 'bool' },
  ShowAtomNumber: { tag: 0x043c, kind: 'bool' },
  LinkCountLow: { tag: 0x043d, kind: 'i16' },
  LinkCountHigh: { tag: 0x043e, kind: 'i16' },
  ExternalConnectionType: { tag: 0x0440, kind: 'enum8', values: list('Unspecified', 'Diamond', 'Star', 'PolymerBead', 'Wavy') },
  // not in the documentation; matched to CDXML in ChemDraw's files (one byte)
  ExternalConnectionNum: { tag: 0x044b, kind: 'u8' },
  // documented as present-means-yes, but ChemDraw 25 writes these with a yes/no byte
  ShowTerminalCarbonLabels: { tag: 0x0442, kind: 'bool' },
  ShowNonTerminalCarbonLabels: { tag: 0x0443, kind: 'bool' },
  HideImplicitHydrogens: { tag: 0x0444, kind: 'bool' },
  ShowAtomEnhancedStereo: { tag: 0x0445, kind: 'bool' },
  EnhancedStereoType: { tag: 0x0446, kind: 'enum8', values: list('Unspecified', 'None', 'Absolute', 'Or', 'And') },
  EnhancedStereoGroupNum: { tag: 0x0447, kind: 'u16' },
  // not in the documentation; matched to CDXML in ChemDraw's files
  NeedsClean: { tag: 0x0448, kind: 'implied' },
  AtomID: { tag: 0x044d, kind: 'i32' },
  // fragments
  Racemic: { tag: 0x0500, kind: 'bool' },
  Absolute: { tag: 0x0501, kind: 'bool' },
  Relative: { tag: 0x0502, kind: 'bool' },
  Weight: { tag: 0x0504, kind: 'f64' },
  ConnectionOrder: { tag: 0x0505, kind: 'ids' },
  // bonds
  Order: { tag: 0x0600, kind: 'bits16', values: ORDER },
  Display: { tag: 0x0601, kind: 'enum16', values: DISPLAY },
  Display2: { tag: 0x0602, kind: 'enum16', values: DISPLAY },
  DoublePosition: { tag: 0x0603, kind: 'side' },
  B: { tag: 0x0604, kind: 'id' },
  E: { tag: 0x0605, kind: 'id' },
  BeginAttach: { tag: 0x0608, kind: 'u8' },
  EndAttach: { tag: 0x0609, kind: 'u8' },
  BS: { tag: 0x060a, kind: 'enum8', values: list('U', 'N', 'E', 'Z') },
  BondCircularOrdering: { tag: 0x060b, kind: 'ids' },
  ShowBondQuery: { tag: 0x060c, kind: 'bool' },
  ShowBondStereo: { tag: 0x060d, kind: 'bool' },
  CrossingBonds: { tag: 0x060e, kind: 'ids' },
  ShowBondRxn: { tag: 0x060f, kind: 'bool' },
  // text
  Justification: { tag: 0x0701, kind: 'enum8', values: JUSTIFY },
  LineHeight: { tag: 0x0702, kind: 'x20', values: { variable: 0, auto: 1 } },
  WordWrapWidth: { tag: 0x0703, kind: 'i16' },
  LineStarts: { tag: 0x0704, kind: 'i16list' },
  LabelAlignment: { tag: 0x0705, kind: 'enum8', values: ALIGN },
  LabelLineHeight: { tag: 0x0706, kind: 'x20', values: { variable: 0, auto: 1 } },
  CaptionLineHeight: { tag: 0x0707, kind: 'x20', values: { variable: 0, auto: 1 } },
  InterpretChemically: { tag: 0x0708, kind: 'bool' }, // a yes/no byte in ChemDraw 25's files
  // document and drawing settings
  PrintMargins: { tag: 0x0802, kind: 'rect' },
  ChainAngle: { tag: 0x0803, kind: 'deg65536' },
  BondSpacing: { tag: 0x0804, kind: 'x10' },
  BondLength: { tag: 0x0805, kind: 'coord' },
  BoldWidth: { tag: 0x0806, kind: 'coord' },
  LineWidth: { tag: LINE_WIDTH, kind: 'coord' },
  // the side of a table cell a border is on; the numbers are from a CDX table saved by ChemDraw 25
  Side: { tag: 0x0825, kind: 'enum16', values: { top: 1, left: 2, bottom: 3, right: 4 } },
  MarginWidth: { tag: 0x0808, kind: 'coord' },
  HashSpacing: { tag: 0x0809, kind: 'coord' },
  CaptionJustification: { tag: 0x080c, kind: 'enum8', values: JUSTIFY },
  FractionalWidths: { tag: 0x080d, kind: 'bool' }, // a yes/no byte in ChemDraw 25's files
  Magnification: { tag: 0x080e, kind: 'i16' },
  WidthPages: { tag: 0x080f, kind: 'i16' },
  HeightPages: { tag: 0x0810, kind: 'i16' },
  DrawingSpace: { tag: 0x0811, kind: 'enum8', values: { pages: 0, poster: 1 } },
  Width: { tag: 0x0812, kind: 'coord' },
  Height: { tag: 0x0813, kind: 'coord' },
  PageOverlap: { tag: 0x0814, kind: 'coord' },
  Header: { tag: 0x0815, kind: 'str' },
  HeaderPosition: { tag: 0x0816, kind: 'coord' },
  Footer: { tag: 0x0817, kind: 'str' },
  FooterPosition: { tag: 0x0818, kind: 'coord' },
  PrintTrimMarks: { tag: 0x0819, kind: 'implied' },
  LabelColor: { tag: 0x0820, kind: 'i16' },
  CaptionColor: { tag: 0x0821, kind: 'i16' },
  BondSpacingAbs: { tag: 0x0822, kind: 'coord' },
  LabelJustification: { tag: 0x0823, kind: 'enum8', values: JUSTIFY },
  // the document's sequence settings, with the numbers and kinds of Revvity's ChemDraw library
  // (CDXConstants.h, CDXDocument.cpp): the yes/no ones written as one byte but read as yes when
  // empty (boolImplied), the counts as one signed byte
  AminoAcidTermini: { tag: 0x0828, kind: 'enum8', values: { HOH: 1, NH2COOH: 2 } },
  ShowSequenceTermini: { tag: 0x0829, kind: 'boolImplied' },
  ShowSequenceBonds: { tag: 0x082a, kind: 'boolImplied' },
  ResidueWrapCount: { tag: 0x082b, kind: 'i8' },
  ResidueBlockCount: { tag: 0x082c, kind: 'i8' },
  ShowSequenceUnlinkedBranches: { tag: 0x0832, kind: 'boolImplied' },
  WindowIsZoomed: { tag: 0x0900, kind: 'implied' },
  WindowPosition: { tag: 0x0901, kind: 'pt2' },
  WindowSize: { tag: 0x0902, kind: 'pt2' },
  // graphics
  GraphicType: { tag: 0x0a00, kind: 'enum16', values: list('Undefined', 'Line', 'Arc', 'Rectangle', 'Oval', 'Orbital', 'Bracket', 'Symbol') },
  LineType: { tag: 0x0a01, kind: 'bits16', values: { Solid: 0, Dashed: 1, Bold: 2, Wavy: 4 } },
  ArrowType: { tag: 0x0a02, kind: 'bits16', values: { NoHead: 0, HalfHead: 1, FullHead: 2, Resonance: 4, Equilibrium: 8, Hollow: 16, RetroSynthetic: 32, NoGo: 64, Dipole: 128 } },
  RectangleType: { tag: 0x0a03, kind: 'bits16', values: { Plain: 0, RoundEdge: 1, Shadow: 2, Shaded: 4, Filled: 8, Dashed: 16, Bold: 32 } },
  // no name for 0: ChemDraw's code knows none, and reads "Plain" as Circle (CDXGraphic.cpp in
  // Revvity's ChemDraw library), so an oval with no bits set is written with no OvalType
  OvalType: { tag: 0x0a04, kind: 'bits16', values: { Circle: 1, Shaded: 2, Filled: 4, Dashed: 8, Bold: 16, Shadowed: 32 } },
  BracketType: { tag: 0x0a06, kind: 'enum16', values: list('RoundPair', 'SquarePair', 'CurlyPair', 'Square', 'Curly', 'Round') },
  SymbolType: { tag: 0x0a07, kind: 'enum16', values: list('LonePair', 'Electron', 'RadicalCation', 'RadicalAnion', 'CirclePlus', 'CircleMinus', 'Dagger', 'DoubleDagger', 'Plus', 'Minus', 'Racemic', 'Absolute', 'Relative', 'LonePairBar') },
  OrbitalType: {
    tag: 0x0a05, kind: 'enum16', values: {
      s: 0, oval: 1, lobe: 2, p: 3, hybridPlus: 4, hybridMinus: 5, dz2Plus: 6, dz2Minus: 7, dxy: 8,
      sShaded: 256, ovalShaded: 257, lobeShaded: 258, pShaded: 259,
      sFilled: 512, ovalFilled: 513, lobeFilled: 514, pFilled: 515, hybridPlusFilled: 516, hybridMinusFilled: 517,
      dz2PlusFilled: 518, dz2MinusFilled: 519, dxyFilled: 520,
    },
  },
  CurveType: { tag: 0x0a08, kind: 'i16' },
  // a count, then each point y first (as 2D points are)
  CurvePoints: { tag: 0x0a23, kind: 'curvepts' },
  HeadSize: { tag: 0x0a20, kind: 'i16' },
  AngularSize: { tag: 0x0a21, kind: 'x10' },
  LipSize: { tag: 0x0a22, kind: 'i16' },
  // two bytes on a bracketed group in ChemDraw 25's files (one on a graphic: OWN_KIND)
  BracketUsage: { tag: 0x0a24, kind: 'enum16', values: list('Unspecified', 'Unused1', 'Unused2', 'SRU', 'Monomer', 'Mer', 'Copolymer',
    'CopolymerAlternating', 'CopolymerRandom', 'CopolymerBlock', 'Crosslink', 'Graft', 'Modification', 'Component',
    'MixtureUnordered', 'MixtureOrdered', 'MultipleGroup', 'Generic', 'Anypolymer') },
  PolymerRepeatPattern: { tag: 0x0a25, kind: 'enum8', values: list('HeadToTail', 'HeadToHead', 'EitherUnknown') },
  PolymerFlipType: { tag: 0x0a26, kind: 'enum8', values: list('Unspecified', 'NoFlip', 'Flip') },
  BracketedObjectIDs: { tag: 0x0a27, kind: 'ids' },
  RepeatCount: { tag: 0x0a28, kind: 'f64' },
  ComponentOrder: { tag: 0x0a29, kind: 'i16' },
  SRULabel: { tag: 0x0a2a, kind: 'str' },
  GraphicID: { tag: 0x0a2b, kind: 'id' },
  BondID: { tag: 0x0a2c, kind: 'id' },
  InnerAtomID: { tag: 0x0a2d, kind: 'id' },
  ArrowheadType: { tag: 0x0a2f, kind: 'enum16', values: HEAD_TYPE },
  ArrowheadCenterSize: { tag: 0x0a30, kind: 'u16' },
  ArrowheadWidth: { tag: 0x0a31, kind: 'u16' },
  ShadowSize: { tag: 0x0a32, kind: 'u16' },
  ArrowShaftSpacing: { tag: 0x0a33, kind: 'u16' },
  ArrowEquilibriumRatio: { tag: 0x0a34, kind: 'u16' },
  ArrowheadHead: { tag: 0x0a35, kind: 'enum16', values: HEAD },
  ArrowheadTail: { tag: 0x0a36, kind: 'enum16', values: HEAD },
  FillType: { tag: 0x0a37, kind: 'enum16', values: FILL },
  // a curve's outline joins up (no data, as Revvity's ChemDraw library writes it: CDXCurve.cpp)
  Closed: { tag: 0x0a39, kind: 'implied' },
  Dipole: { tag: 0x0a3a, kind: 'implied' }, // no data in ChemDraw 25's files, and it won't open a file with a byte here
  NoGo: { tag: 0x0a3b, kind: 'enum8', values: NOGO },
  CornerRadius: { tag: 0x0a3c, kind: 'i16' },
  // reactions
  ReactionStepAtomMap: { tag: 0x0c00, kind: 'ids' },
  ReactionStepReactants: { tag: 0x0c01, kind: 'ids' },
  ReactionStepProducts: { tag: 0x0c02, kind: 'ids' },
  ReactionStepPlusses: { tag: 0x0c03, kind: 'ids' },
  ReactionStepArrows: { tag: 0x0c04, kind: 'ids' },
  ReactionStepObjectsAboveArrow: { tag: 0x0c05, kind: 'ids' },
  ReactionStepObjectsBelowArrow: { tag: 0x0c06, kind: 'ids' },
  ReactionStepAtomMapManual: { tag: 0x0c07, kind: 'ids' },
  ReactionStepAtomMapAuto: { tag: 0x0c08, kind: 'ids' },
  // object tags (stereo labels, and the paragraph styles Chemweave keeps with a text);
  // the values are from ChemDraw's files. A String value is stored like any text, a Double as
  // FLOAT64 and a Long as INT32.
  TagType: { tag: 0x0d00, kind: 'enum16', values: { Unknown: 0, Double: 1, Long: 2, String: 3 } },
  Value: { tag: 0x0d05, kind: 'str' },
  PositioningType: { tag: 0x0d06, kind: 'enum8', values: list('auto', 'angle', 'offset', 'absolute') },
  PositioningAngle: { tag: 0x0d07, kind: 'deg65536' },
  PositioningOffset: { tag: 0x0d08, kind: 'pt2' },
  // pictures: the picture data, as raw bytes in CDX and in hexadecimal in CDXML
  Edition: { tag: 0x0a60, kind: 'hex' },
  EditionAlias: { tag: 0x0a61, kind: 'hex' },
  MacPICT: { tag: 0x0a62, kind: 'hex' },
  WindowsMetafile: { tag: 0x0a63, kind: 'hex' },
  OLEObject: { tag: 0x0a64, kind: 'hex' },
  EnhancedMetafile: { tag: 0x0a65, kind: 'hex' },
  // zlib streams, for big pictures, each with its size unpacked (the names from ChemDraw's own CDXML; OLE's by its place between them)
  CompressedMacPICT: { tag: 0x0a66, kind: 'hex' },
  CompressedWindowsMetafile: { tag: 0x0a67, kind: 'hex' },
  CompressedOLEObject: { tag: 0x0a68, kind: 'hex' },
  CompressedEnhancedMetafile: { tag: 0x0a69, kind: 'hex' },
  UncompressedMacPICTSize: { tag: 0x0a6a, kind: 'u32' },
  UncompressedWindowsMetafileSize: { tag: 0x0a6b, kind: 'u32' },
  UncompressedOLEObjectSize: { tag: 0x0a6c, kind: 'u32' },
  UncompressedEnhancedMetafileSize: { tag: 0x0a6d, kind: 'u32' },
  GIF: { tag: 0x0a6e, kind: 'hex' },
  TIFF: { tag: 0x0a6f, kind: 'hex' },
  PNG: { tag: 0x0a70, kind: 'hex' },
  JPEG: { tag: 0x0a71, kind: 'hex' },
  BMP: { tag: 0x0a72, kind: 'hex' },
  BasisObjects: { tag: 0x0b82, kind: 'ids' },
  // print settings: the system's print records, kept byte for byte (the paper size and its
  // orientation are read from MacPrintInfo)
  MacPrintInfo: { tag: 0x0800, kind: 'hex' },
  WinPrintInfo: { tag: 0x0801, kind: 'hex' },
  ChemicalPropertyType: { tag: 0x0bb0, kind: 'u32', values: list('Unspecified', 'ChemicalName') },
  ChemicalPropertyDisplayID: { tag: 0x0bb1, kind: 'id' },
  ChemicalPropertyIsActive: { tag: 0x0bb2, kind: 'implied' }, // no data in ChemDraw 25's files
  // query and reaction settings of atoms and bonds, with their numbers, from the CDX specification
  RingBondCount: { tag: 0x0425, kind: 'i8', values: { Unspecified: -1, NoRingBonds: 0, AsDrawn: 1, SimpleRing: 2, Fusion: 3, SpiroOrHigher: 4 } },
  UnsaturatedBonds: { tag: 0x0426, kind: 'i8', values: list('Unspecified', 'MustBeAbsent', 'MustBePresent') },
  RxnStereo: { tag: 0x0428, kind: 'i8', values: list('Unspecified', 'Inversion', 'Retention') },
  Translation: { tag: 0x0438, kind: 'i8', values: list('Equal', 'Broad', 'Narrow', 'Any') },
  IsotopicAbundance: { tag: 0x043f, kind: 'i8', values: list('Unspecified', 'Any', 'Natural', 'Enriched', 'Deficient', 'Nonnatural') },
  Topology: { tag: 0x0606, kind: 'i8', values: list('Unspecified', 'Ring', 'Chain', 'RingOrChain') },
  RxnParticipation: { tag: 0x0607, kind: 'i8', values: list('Unspecified', 'ReactionCenter', 'MakeOrBreak', 'ChangeType', 'MakeAndChange', 'NotReactionCenter', 'NoChange', 'Unmapped') },
  // a node's or a fragment's formula (a fragment's has its own number; see writeAttributes)
  Formula: { tag: 0x0404, kind: 'str' },
  // spectra
  XSpacing: { tag: 0x0a80, kind: 'f64' },
  XLow: { tag: 0x0a81, kind: 'f64' },
  XType: { tag: 0x0a82, kind: 'i16', values: list('Unknown', 'Wavenumbers', 'Microns', 'Hertz', 'MassUnits', 'PartsPerMillion', 'Other') },
  YType: { tag: 0x0a83, kind: 'i16', values: list('Unknown', 'Absorbance', 'Transmittance', 'PercentTransmittance', 'Other', 'ArbitraryUnits') },
  XAxisLabel: { tag: 0x0a84, kind: 'str' },
  YAxisLabel: { tag: 0x0a85, kind: 'str' },
  Class: { tag: 0x0a87, kind: 'i16', values: list('Unknown', 'Chromatogram', 'Infrared', 'UVVis', 'XRayDiffraction', 'MassSpectrum', 'NMR', 'Raman', 'Fluorescence', 'Atomic') },
  YLow: { tag: 0x0a88, kind: 'f64' },
  YScale: { tag: 0x0a89, kind: 'f64' },
  // TLC plates and spots
  OriginFraction: { tag: 0x0aa0, kind: 'f64' },
  SolventFrontFraction: { tag: 0x0aa1, kind: 'f64' },
  // (the documentation says CDXBoolean; ChemDraw 25 writes these with no data, and won't open a file with a byte here)
  ShowOrigin: { tag: 0x0aa2, kind: 'implied' },
  ShowSolventFront: { tag: 0x0aa3, kind: 'implied' },
  ShowBorders: { tag: 0x0aa4, kind: 'implied' },
  ShowSideTicks: { tag: 0x0aa5, kind: 'implied' },
  Rf: { tag: 0x0ab0, kind: 'f64' },
  Tail: { tag: 0x0ab1, kind: 'coord' },
  ShowRf: { tag: 0x0ab2, kind: 'implied' },
  // named alternative groups
  TextFrame: { tag: 0x0b00, kind: 'rect' },
  GroupFrame: { tag: 0x0b01, kind: 'rect' },
  Valence: { tag: 0x0b02, kind: 'i16' },
  // 3D query geometry and constraints
  GeometricFeature: { tag: 0x0b80, kind: 'i8', values: list('Undefined', 'PointFromPointPointDistance', 'PointFromPointPointPercentage', 'PointFromPointNormalDistance', 'LineFromPoints', 'PlaneFromPoints', 'PlaneFromPointLine', 'CentroidFromPoints', 'NormalFromPointPlane') },
  // FLOAT64 in ChemDraw 25's files (1.5, 50), not the documentation's INT8
  RelationValue: { tag: 0x0b81, kind: 'f64' },
  ConstraintType: { tag: 0x0b83, kind: 'i8', values: list('Undefined', 'Distance', 'Angle', 'ExclusionSphere') },
  ConstraintMin: { tag: 0x0b84, kind: 'f64' },
  ConstraintMax: { tag: 0x0b85, kind: 'f64' },
  IgnoreUnconnectedAtoms: { tag: 0x0b86, kind: 'implied' },
  DihedralIsChiral: { tag: 0x0b87, kind: 'implied' },
  PointIsDirected: { tag: 0x0b88, kind: 'implied' },
  // object tags
  Tracking: { tag: 0x0d03, kind: 'bool' },
  Persistent: { tag: 0x0d04, kind: 'bool' },
  // sequences and cross-references
  SequenceIdentifier: { tag: 0x0e00, kind: 'str' },
  CrossReferenceContainer: { tag: 0x0f00, kind: 'str' },
  CrossReferenceDocument: { tag: 0x0f01, kind: 'str' },
  CrossReferenceIdentifier: { tag: 0x0f02, kind: 'str' },
  CrossReferenceSequence: { tag: 0x0f03, kind: 'str' },
  // annotations: a keyword and its content, as texts (Revvity's ChemDraw library, CDXAnnotation.cpp)
  Keyword: { tag: 0x1500, kind: 'str' },
  Content: { tag: 0x1501, kind: 'str' },
  // template grids, groups and page layouts
  // a plain number in CDX as in CDXML, not a coordinate: ChemDraw's code reads both sides as an
  // integer with no scaling (CDXTemplateGrid.cpp in Revvity's ChemDraw library)
  PaneHeight: { tag: 0x1000, kind: 'i32' },
  NumRows: { tag: 0x1001, kind: 'i16' },
  NumColumns: { tag: 0x1002, kind: 'i16' },
  Integral: { tag: 0x1100, kind: 'bool' },
  PageDefinition: { tag: 0x1ff1, kind: 'enum8', values: list('Undefined', 'Center', 'TL4', 'IDTerm', 'FlushLeft', 'FlushRight', 'Reaction1', 'Reaction2', 'MulticolumnTL4', 'MulticolumnNonTL4', 'UserDefined') },
};
/** A fragment's formula, under a number of its own (an atom's is P.Formula's). */
const TAG_MOLE_FORMULA = 0x0503;
/** A spectrum's Y values (its text in CDXML): FLOAT64s, one after another. */
const TAG_SPECTRUM_DATA = 0x0a86;
/**
 * Properties an object of one kind keeps in its own units: a TLC spot's size and tail are CDX's
 * integers (1/65536 pt) in CDXML too, as ChemDraw 25 writes them (Width="39321" for a 0.6 pt spot).
 */
const OWN_KIND: Record<string, Record<string, Kind>> = {
  tlcspot: { Width: 'i32', Height: 'i32', Tail: 'i32' },
  // a table cell's border keeps its color and line type in one byte each
  border: { color: 'u8', LineType: 'bits8' },
  // a bracket's usage is one byte on its graphic, two on its bracketed group
  graphic: { BracketUsage: 'enum8' },
  // and so are its repeat pattern and flip type (ChemDraw's file library writes them as INT16 on a
  // bracketed group, INT8 on a graphic: CDXBracketedGroup.cpp, CDXGraphic.cpp)
  bracketedgroup: { PolymerRepeatPattern: 'enum16', PolymerFlipType: 'enum16' },
};
const kindFor = (el: string, name: string, p: Prop): Prop => { const k = OWN_KIND[el]?.[name]; return k ? { ...p, kind: k } : p; };
const BY_TAG = new Map(Object.entries(P).map(([name, p]) => [p.tag, [name, p] as const]));
BY_TAG.set(TAG_MOLE_FORMULA, ['Formula', P.Formula]);

const TAG_TEXT = 0x0700;
// The same text in UTF-8, which ChemDraw 25 writes after the single-byte text (not in the
// documentation). Its style runs start at byte offsets, and LineStarts count its bytes.
const TAG_UTF8_TEXT = 0x0709;
const TAG_FONTTABLE = 0x0100;
const TAG_COLORTABLE = 0x0300;
const TAG_REPRESENT = 0x000e;
const TAG_LABELSTYLE = 0x080a;
const TAG_CAPTIONSTYLE = 0x080b;
// The header as ChemDraw writes it: "VjCD0100", 04 03 02 01, ten zero bytes, and the document
// object's tag (0x8000) and id (0), which the documentation counts as reserved bytes.
const HEADER = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x80, 0, 0, 0, 0];

// Font character sets: Windows code page ↔ CDXML name.
const CHARSETS: Record<string, number> = {
  Unknown: 0, 'iso-8859-1': 1252, 'x-mac-roman': 10000, 'shift_jis': 932, 'gb2312': 936, 'ks_c_5601-1987': 949, 'big5': 950,
  'windows-1250': 1250, 'windows-1251': 1251, 'windows-1253': 1253, 'windows-1254': 1254, 'windows-1255': 1255,
  'windows-1256': 1256, 'windows-1257': 1257, 'windows-1258': 1258, 'utf-16': 1200,
};
const CHARSET_NAMES = new Map(Object.entries(CHARSETS).map(([k, v]) => [v, k]));

// ---------------------------------------------------------------- text encoding

// CDX text is single-byte (Windows code page 1252, ChemDraw's Western-language encoding).
const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

function encode1252(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c === 0x0a) out.push(0x0d); // CDX ends lines with a carriage return
    else if (c < 0x80 || (c >= 0xa0 && c < 0x100)) out.push(c);
    else {
      const i = CP1252_HIGH.indexOf(ch);
      out.push(i >= 0 ? 0x80 + i : 0x3f); // '?' for characters CDX cannot hold
    }
  }
  return Uint8Array.from(out);
}

function decode1252(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b === 0x0d ? '\n' : b >= 0x80 && b < 0xa0 ? CP1252_HIGH[b - 0x80] : String.fromCharCode(b);
  return s;
}

/** Character offsets (as older CDX counts LineStarts) → UTF-8 byte offsets (as CDXML does). */
function charsToUtf8(text: string, offsets: number[]): number[] {
  const ends: number[] = [0];
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    ends.push(bytes);
  }
  return offsets.map((o) => ends[Math.min(o, ends.length - 1)]);
}

// ---------------------------------------------------------------- numbers

// Hex text for pictures and other data kept as bytes, a table look-up a byte at a time and joined
// in pieces (a picture inside a ChemDraw file can be megabytes; review F537).
const HEX_PAIRS = Array.from({ length: 256 }, (_, x) => x.toString(16).padStart(2, '0').toUpperCase());
const HEX_DIGIT = (() => {
  const t = new Int8Array(128).fill(-1);
  for (let i = 0; i < 10; i++) t[48 + i] = i;
  for (let i = 0; i < 6; i++) { t[65 + i] = 10 + i; t[97 + i] = 10 + i; }
  return t;
})();
export function hexText(d: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < d.length; i += 8192) {
    let s = '';
    for (let j = i, end = Math.min(d.length, i + 8192); j < end; j++) s += HEX_PAIRS[d[j]];
    parts.push(s);
  }
  return parts.join('');
}
/** Bytes from hex text, two digits each, as parseInt reads a pair (a bad first digit gives 0, a bad second the first alone). */
export function hexBytes(v: string): Uint8Array {
  const out = new Uint8Array(v.length >> 1);
  const digit = (c: number) => (c < 128 ? HEX_DIGIT[c] : -1);
  for (let i = 0; i < out.length; i++) {
    const hi = digit(v.charCodeAt(2 * i)), lo = digit(v.charCodeAt(2 * i + 1));
    out[i] = hi < 0 ? 0 : lo < 0 ? hi : hi * 16 + lo;
  }
  return out;
}

const nums = (v: string) => v.trim().split(/[\s,]+/).filter(Boolean).map(Number);
/** How many positions (an atom's, a text's, a point of a curve or arrow) of the CDX being written had to stop at the edge of what CDX can hold (see fix). */
let clamped = 0;
/** Whether a number fix stopped at the edge since this was last cleared (so a point of two or three numbers is counted once). */
let edged = false;
/**
 * A number as CDX keeps a coordinate, in 65536ths of a point in a signed 32-bit whole number, so
 * from -32768 to just under 32768 points. One further out stops at the edge (and sets `edged`)
 * rather than wrapping round to the other side of the page.
 */
const fix = (x: number) => {
  const r = Math.round(x * 65536);
  if (r > 2147483647) { edged = true; return 2147483647; }
  if (r < -2147483648) { edged = true; return -2147483648; }
  return r;
};
/** The numbers of one position written with fix, the position counted in `clamped` when any of them stopped at the edge. */
const position = (b: Bytes, ...xs: number[]) => {
  edged = false;
  for (const x of xs) b.i32(fix(x));
  if (edged) clamped++;
  edged = false;
};
/** An angle in degrees as CDX keeps one (65536ths of a degree): a turn of more than a whole circle is the same angle less whole turns, never a position stopped at the edge. */
const angle = (deg: number) => Math.round((deg % 360) * 65536);
/** A number as CDXML writes it: up to two decimals, no trailing zeros. */
const fmt = (x: number) => {
  const s = (Math.round(x * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

class Bytes {
  private buf: Uint8Array;
  private view: DataView;
  len = 0;
  /** `size` the room to start with: small for one value, which is most often a few bytes (review F536). */
  constructor(size = 64) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }
  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.len));
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  u8(v: number): void { this.room(1); this.view.setUint8(this.len, v & 0xff); this.len += 1; }
  u16(v: number): void { this.room(2); this.view.setUint16(this.len, v & 0xffff, true); this.len += 2; }
  i32(v: number): void { this.room(4); this.view.setInt32(this.len, v | 0, true); this.len += 4; }
  u32(v: number): void { this.room(4); this.view.setUint32(this.len, v >>> 0, true); this.len += 4; }
  f64(v: number): void { this.room(8); this.view.setFloat64(this.len, v, true); this.len += 8; }
  bytes(b: ArrayLike<number>): void { this.room(b.length); this.buf.set(b, this.len); this.len += b.length; }
  done(): Uint8Array { return this.buf.slice(0, this.len); }
}

// ---------------------------------------------------------------- CDXML → CDX

/** The data of one property, from its CDXML attribute value; null when it cannot be written. */
function encodeValue(p: Prop, v: string): Uint8Array | null {
  const b = new Bytes();
  // (numbers only for the kinds made of them: a picture's hex text can be millions long)
  const n = p.kind === 'hex' || p.kind === 'str' ? [] : nums(v);
  const int = (x: number) => Math.round(x);
  const named = p.values?.[v];
  switch (p.kind) {
    case 'i8': case 'u8': {
      if (named !== undefined) { b.u8(named); break; }
      // a number that does not fit in one byte is left out rather than wrapped round
      const x = Number.isFinite(n[0]) ? int(n[0]) : NaN;
      if (!(x >= (p.kind === 'i8' ? -128 : 0) && x <= (p.kind === 'i8' ? 127 : 255))) return null;
      b.u8(x & 0xff);
      break;
    }
    case 'i16': case 'u16':
      if (named !== undefined) b.u16(named);
      else if (Number.isFinite(n[0])) b.u16(int(n[0]));
      else return null;
      break;
    case 'i32': case 'u32': if (named !== undefined) b.i32(named); else if (Number.isFinite(n[0])) b.i32(int(n[0])); else return null; break;
    case 'f64': if (!Number.isFinite(n[0])) return null; b.f64(n[0]); break;
    case 'x10': if (!Number.isFinite(n[0])) return null; b.u16(int(n[0] * 10)); break;
    case 'x20':
      // ChemDraw 25 saves a 17.25 pt line height as 345
      if (named !== undefined) b.u16(named);
      else if (Number.isFinite(n[0])) b.u16(Math.max(2, int(n[0] * 20)));
      else return null;
      break;
    case 'deg65536': if (!Number.isFinite(n[0])) return null; b.i32(angle(n[0])); break;
    // (a length or a box stops at the edge too, but only positions are counted: a box round a far structure is that structure's,
    // said once by its atoms; one that is all the place a graphic, picture or table has is counted by writeAttributes)
    case 'coord': if (!Number.isFinite(n[0])) return null; b.i32(fix(n[0])); edged = false; break;
    case 'pt2': if (n.length < 2) return null; position(b, n[1], n[0]); break;
    // unlike 2D points, ChemDraw stores 3D points x first (the documentation says z first)
    case 'pt3': if (n.length < 2) return null; position(b, n[0], n[1], n[2] ?? 0); break;
    case 'rect': if (n.length < 4) return null; b.i32(fix(n[1])); b.i32(fix(n[0])); b.i32(fix(n[3])); b.i32(fix(n[2])); edged = false; break;
    case 'str': b.u16(0); b.bytes(encode1252(v)); break;
    case 'id': if (!Number.isFinite(n[0])) return null; b.u32(n[0]); break;
    case 'ids': for (const x of n) b.u32(x); break;
    case 'idsCounted': b.u16(n.length); for (const x of n) b.u32(x); break;
    case 'i16list': b.u16(n.length); for (const x of n) b.u16(x); break;
    case 'curvepts': b.u16(n.length >> 1); for (let i = 0; i + 1 < n.length; i += 2) position(b, n[i + 1], n[i]); break;
    case 'bool': case 'boolImplied': if (v !== 'yes' && v !== 'no') return null; b.u8(v === 'yes' ? 1 : 0); break;
    case 'implied': if (v !== 'yes') return null; break;
    case 'hex': b.bytes(hexBytes(v)); break;
    // a count (negative for a NOT list), then the atomic numbers, or the names each as a text
    case 'elemlist': case 'genlist': {
      const words = v.trim().split(/\s+/).filter(Boolean);
      const not = words[0] === 'NOT';
      const items = not ? words.slice(1) : words;
      if (!items.length) return null;
      b.u16((not ? -items.length : items.length) & 0xffff);
      for (const w of items) {
        if (p.kind === 'elemlist') {
          if (!/^\d+$/.test(w)) return null;
          b.u16(Number(w));
        } else {
          const t = encode1252(w);
          b.u16(t.length + 2); b.u16(0); b.bytes(t);
        }
      }
      break;
    }
    // (a value with no name here, written as its number, goes back as that number)
    case 'enum8': if (named !== undefined) b.u8(named); else if (/^\d+$/.test(v)) b.u8(int(n[0])); else return null; break;
    case 'enum16': if (named !== undefined) b.u16(named); else if (/^\d+$/.test(v)) b.u16(int(n[0])); else return null; break;
    case 'side': {
      const i = SIDES.indexOf(v);
      if (i < 0) return null;
      b.u16(USER_SIDE | i);
      break;
    }
    case 'bits16': case 'bits8': {
      let bits = 0, plain = false;
      const words = v.trim().split(/\s+/).filter(Boolean);
      // (no words, an empty or blank value, is no value: not 0, which would be an order of 0 or a solid line)
      if (!words.length) return null;
      for (const word of words) {
        const x = p.values![word];
        // "Plain" beside other words ("Plain Dashed" in an OvalType, "Plain Bold" in a LineType) adds
        // no bit where the property has no name for it: the other words are kept, and "Plain" alone
        // is still written as nothing. Not in a bond's Order, where "Plain" is no value and the whole
        // order is left out
        if (x === undefined && word === 'Plain' && p !== P.Order) { plain = true; continue; }
        if (x === undefined) return null;
        bits |= x;
      }
      if (plain && !bits) return null;
      if (p.kind === 'bits8') b.u8(bits); else b.u16(bits);
      break;
    }
  }
  return b.done();
}

/**
 * A CDXML colour-table channel (0 to 1) as CDX's 16-bit number. One written to four decimals or
 * fewer, which cannot hold 16 bits (older Chemweave builds wrote 0.4980 for 127), goes as the 8-bit
 * value it is nearest, x 257 (127 is 0x7F7F), when it is within 0.015 of one (0.00005 x 255 is
 * under that), so ChemDraw reads the same shade; one written to more decimals keeps its 16 bits
 * (0.498039 is 0x7F7F, 0.498055 is 0x7F80).
 */
function channel16(text: string): number {
  const x = Number(text);
  const v = Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
  const decimals = /\.(\d*)/.exec(text.trim())?.[1].length ?? 0;
  const k = Math.round(v * 255);
  return decimals <= 4 && Math.abs(v * 255 - k) <= 0.015 ? k * 257 : Math.round(v * 65535);
}

function writeProp(out: Bytes, tag: number, data: ArrayLike<number>): void {
  out.u16(tag);
  if (data.length > 0xfffe) { out.u16(0xffff); out.u32(data.length); }
  else out.u16(data.length);
  out.bytes(data);
}

const kids = (e: Element) => {
  const out: Element[] = [];
  for (let c = e.firstElementChild; c; c = c.nextElementSibling) out.push(c);
  return out;
};

/** Give an element's references to other objects (every property that holds object ids: an id, a list, a counted list) their new ids. */
export function renameObjectRefs(e: Element, renamed: ReadonlyMap<string, string>): void {
  for (const a of Array.from(e.attributes)) {
    const kind = Object.hasOwn(P, a.name) ? P[a.name].kind : undefined;
    if (kind !== 'id' && kind !== 'ids' && kind !== 'idsCounted' && !(e.nodeName === 'represent' && a.name === 'object')) continue;
    a.value = a.value.trim().split(/\s+/).map((x) => renamed.get(x) ?? x).join(' ');
  }
}

/** A font style: font id, face bits, size in twentieths of a point, colour index. */
function fontStyle(font: string | null, face: string | null, size: string | null, color: string | null): Uint8Array {
  const b = new Bytes();
  const num = (v: string | null, k = 1) => (v === null || !Number.isFinite(Number(v)) ? 0xffff : Math.round(Number(v) * k));
  b.u16(num(font));
  b.u16(num(face));
  b.u16(num(size, 20));
  b.u16(color === null ? 3 : num(color));
  return b.done();
}

/** Objects a BoundingBox places by itself: a graphic (a box, a line, a bracket), a picture, a table, a TLC plate, a spectrum. */
const BOX_PLACED = new Set(['graphic', 'embeddedobject', 'table', 'tlcplate', 'spectrum']);

/** The properties of one CDXML element. */
function writeAttributes(out: Bytes, e: Element, skip: Set<string> = new Set()): void {
  const before = clamped;
  for (const a of Array.from(e.attributes)) {
    if (a.name === 'id' || skip.has(a.name)) continue;
    const kept = KEEP_RE.exec(a.name);
    if (kept && /^(?:[0-9A-F]{2})*$/.test(a.value)) {
      const bytes = new Uint8Array(a.value.length >> 1);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(a.value.slice(2 * i, 2 * i + 2), 16);
      writeProp(out, parseInt(kept[1], 16), bytes);
      continue;
    }
    const p0 = P[a.name];
    if (!p0) continue;
    const p = kindFor(e.nodeName, a.name, p0);
    let v = a.value;
    if (a.name === 'LineStarts') continue; // written with the text, in CDX's character offsets
    if (a.name === 'Charge' && !Number.isFinite(Number(v))) continue;
    // (a whole number in CDX: never narrower than the text box, or a line that just fits would wrap; see wrapTag)
    if (a.name === 'WordWrapWidth' && Number.isFinite(Number(v))) v = String(wholeWidth(Number(v)));
    // ChemDraw stores an object tag's name, and a chemical property's name, as plain text, without
    // the style-run count (CDXObjectTag.cpp and CDXChemicalProperty.cpp in Revvity's ChemDraw
    // library read them plain)
    const tagType = e.nodeName === 'objecttag' && a.name === 'Value' ? e.getAttribute('TagType') : null;
    const plain = p.kind === 'str' && ((e.nodeName === 'objecttag' && a.name !== 'Value') || (e.nodeName === 'chemicalproperty' && a.name === 'Name'));
    const data = tagNumber(tagType) ? encodeValue({ ...p, kind: tagType === 'Double' ? 'f64' : 'i32' }, v)
      : plain ? encode1252(v) : encodeValue(p, v);
    // (a number whose tag shows the same text is read back from the tag: exactAgain)
    if ((a.name === 'AtomNumber' && numberText(e) !== v) || a.name === 'SRULabel') { if (loses(v)) lostText++; }
    // (a nickname, a comment, an annotation or the value of an object tag; the file's own name, the program's and people's, and a page's header are nothing drawn)
    else if (((p.kind === 'str' && a.name !== 'AtomNumber' && !/^(?:Creation|Modification)/.test(a.name) && (a.name === 'Comment' || !/^(?:CDXML|page)$/.test(e.nodeName)) && !tagNumber(tagType)) || p.kind === 'genlist') && loses(v)) lostNotes++;
    if (data) writeProp(out, a.name === 'Formula' && e.nodeName === 'fragment' ? TAG_MOLE_FORMULA : p.tag, data);
  }
  // (once for the object: not again where another position of its own, a circle's center, stopped too,
  // nor for the copy of an arrow kept for older ChemDraw versions, whose arrow says it)
  if (clamped === before && BOX_PLACED.has(e.nodeName) && !e.hasAttribute('SupersededBy')) {
    edged = false;
    const bb = nums(e.getAttribute('BoundingBox') ?? '');
    if (bb.length >= 4) for (const x of bb.slice(0, 4)) fix(x);
    if (edged) clamped++;
    edged = false;
  }
}

/** How many atom numbers and bracket labels of the CDX being written lost characters (see cdxmlToCdx). */
let lostText = 0;
/** How many of its other texts did: nicknames, comments, annotations and object tags. */
let lostNotes = 0;
const tagNumber = (type: string | null): boolean => type === 'Double' || type === 'Long';
/** Whether a text has characters a CDX property can't hold (they are written as ?). */
const loses = (v: string): boolean => decode1252(encode1252(v)) !== v.replace(/\r/g, '\n');

/** The text of an atom's number as its number tag shows it (as UTF-8 in CDX, where AtomNumber holds Windows-1252 only). */
function numberText(n: Element): string {
  const tag = kids(n).find((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === 'number');
  const t = tag && kids(tag).find((k) => k.nodeName === 't');
  return t ? kids(t).filter((k) => k.nodeName === 's').map((k) => k.textContent ?? '').join('') : '';
}

/** A text box's exact width, in a CDX file: its WordWrapWidth is a whole number there. */
const WRAP_TAG = 'ChemIllustratorWrapWidth';
/** A text box's width as CDX holds it: whole points, never narrower, up to the most its 16 bits hold. */
const wholeWidth = (w: number): number => Math.min(32767, Math.ceil(w - 1e-6));
function wrapTag(t: Element): Element | null {
  const w = t.nodeName === 't' ? Number(t.getAttribute('WordWrapWidth')) : 0;
  if (!(w > 0) || !Number.isFinite(w) || wholeWidth(w) === w) return null;
  const tag = t.ownerDocument.createElement('objecttag');
  for (const [k, v] of Object.entries({ TagType: 'String', Name: WRAP_TAG, Value: String(w), Visible: 'no' })) tag.setAttribute(k, v);
  return tag;
}

/** Puts back what CDX's own properties could not hold, from the tags beside them, while the two still agree. */
function exactAgain(node: Node): void {
  const get = (n: Node, k: string) => n.attrs.find(([name]) => name === k)?.[1];
  const put = (k: string, v: string) => { node.attrs[node.attrs.findIndex(([name]) => name === k)] = [k, v]; };
  if (node.name === 't') {
    const i = node.children.findIndex((c) => c.name === 'objecttag' && get(c, 'Name') === WRAP_TAG);
    if (i < 0) return;
    const w = Number(get(node.children[i], 'Value'));
    node.children.splice(i, 1);
    if (w > 0 && get(node, 'WordWrapWidth') === String(wholeWidth(w))) put('WordWrapWidth', String(w));
  } else if (node.name === 'n' && get(node, 'AtomNumber') !== undefined) {
    const tag = node.children.find((c) => c.name === 'objecttag' && get(c, 'Name') === 'number');
    const text = (tag?.children.find((c) => c.name === 't')?.children ?? []).filter((c) => c.name === 's').map((c) => c.text ?? '').join('');
    if (text && loses(text) && decode1252(encode1252(text)) === get(node, 'AtomNumber')) put('AtomNumber', text);
  }
}

const utf8 = new TextEncoder();

/** A text's runs and characters, as single-byte text and again as UTF-8, as ChemDraw 25 does. */
function writeText(out: Bytes, t: Element): void {
  const runs = kids(t).filter((s) => s.nodeName === 's');
  const styles = runs.map((s) => fontStyle(s.getAttribute('font'), s.getAttribute('face') ?? '0', s.getAttribute('size'), s.getAttribute('color')));
  const parts = runs.map((s) => s.textContent ?? '');
  const text = parts.join('');
  for (const wide of [false, true]) {
    const b = new Bytes();
    // a run's start is a 16-bit offset (CDX SDK, Text: "UINT16 starting offset"): a run starting past
    // 65,535 can't be placed, so it joins the run before it rather than start at a wrapped offset
    const starts: number[] = [];
    let at = 0;
    for (const part of parts) {
      if (!starts.length || at <= 0xffff) starts.push(at);
      at += wide ? utf8.encode(part).length : encode1252(part).length;
    }
    b.u16(starts.length);
    starts.forEach((start, i) => { b.u16(start); b.bytes(styles[i]); });
    b.bytes(wide ? utf8.encode(text.replace(/\n/g, '\r')) : encode1252(text));
    writeProp(out, wide ? TAG_UTF8_TEXT : TAG_TEXT, b.done());
  }
  // LineStarts count UTF-8 bytes, as in CDXML
  const ls = t.getAttribute('LineStarts');
  if (ls) {
    const l = new Bytes();
    const ends = nums(ls);
    l.u16(ends.length);
    for (const x of ends) l.u16(x);
    writeProp(out, P.LineStarts.tag, l.done());
  }
}

/** Elements that are no object of their own in CDX: written with the object they belong to, or as its properties. */
const NOT_OBJECTS = new Set(['colortable', 'fonttable', 'color', 'font', 's', 'represent']);
/** The objects of the CDX being written that this program can't write, by their CDXML names (see cdxmlToCdx). */
let unwritten: Record<string, number> = {};

/** Whether these bytes are CDX properties, each whole: a tag, a length and that many bytes. */
function wholeProperties(d: Uint8Array): boolean {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let at = 0;
  while (at < d.length) { // bounded: each step is at least 4 bytes on
    if (at + 4 > d.length) return false;
    const tag = v.getUint16(at, true);
    let len = v.getUint16(at + 2, true);
    at += 4;
    if (len === 0xffff) {
      if (at + 4 > d.length) return false;
      len = v.getUint32(at, true);
      at += 4;
    }
    if (tag === 0 || tag & 0x8000) return false;
    at += len;
  }
  return at === d.length;
}

function writeObject(out: Bytes, e: Element, depth: number): void {
  // (its tag one of the objects known here, in a file changed by hand, would be read as that object with whatever it holds)
  const ownTag = e.nodeName === CDX_OBJECT && /^[89A-F][0-9A-F]{3}$/.test(e.getAttribute('CdxTag') ?? '') ? parseInt(e.getAttribute('CdxTag')!, 16) : 0;
  const own = ownTag && !OBJECT_NAMES.has(ownTag) ? hexBytes(e.getAttribute('CdxData') ?? '') : null;
  // (one whose properties don't add up, from a file changed by hand, would make the whole CDX unreadable)
  const kept = own && wholeProperties(own) ? own : null;
  const tag = kept ? ownTag : OBJECTS[e.nodeName];
  if (tag === undefined) { // not part of the drawing's objects (or unknown to CDX)
    if (!NOT_OBJECTS.has(e.nodeName)) addCount(unwritten, e.nodeName, 1);
    // (what a kept object held is written without it)
    if (e.nodeName === CDX_OBJECT) for (const c of kids(e)) writeObject(out, c, depth);
    return;
  }
  // (objects inside objects are written by calling this again: a drawing nested thousands deep would overflow the stack)
  if (depth > MAX_CDX_DEPTH) throw new Error('The drawing has objects nested too deeply to save as a ChemDraw file.');
  out.u16(tag);
  out.u32(Number(e.getAttribute('id')) || 0);
  if (kept) {
    out.bytes(kept);
    for (const c of kids(e)) writeObject(out, c, depth + 1);
    out.u16(0);
    return;
  }
  writeAttributes(out, e);
  // an atom's, bond's or text's own label style, and a text's, graphic's or arrow's own caption style
  // (ChemDraw keeps these on the object, as CDXML does)
  // A face or size left out is written as 0, which ChemDraw's code reads as not set
  // (CDXGraphicObject.cpp in Revvity's ChemDraw library); 0xFFFF would be every face bit, and a
  // 3276.75 pt label.
  const at = (k: string) => e.getAttribute(k);
  const face = (k: string) => at(k) ?? '0';
  if (['n', 'b', 't'].includes(e.nodeName) && (at('LabelFont') || at('LabelSize') || at('LabelFace'))) writeProp(out, TAG_LABELSTYLE, fontStyle(at('LabelFont'), face('LabelFace'), at('LabelSize') ?? '0', null));
  if (['t', 'graphic', 'arrow'].includes(e.nodeName) && (at('CaptionFont') || at('CaptionSize') || at('CaptionFace'))) writeProp(out, TAG_CAPTIONSTYLE, fontStyle(at('CaptionFont'), face('CaptionFace'), at('CaptionSize') ?? '0', null));
  if (e.nodeName === 't') writeText(out, e);
  if (e.nodeName === 'spectrum') {
    const ys = Array.from(e.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent ?? '').join(' ');
    const vals = nums(ys).filter(Number.isFinite);
    if (vals.length) { const b = new Bytes(); for (const y of vals) b.f64(y); writeProp(out, TAG_SPECTRUM_DATA, b.done()); }
  }
  for (const c of kids(e)) {
    if (c.nodeName === 'represent') {
      const p = P[c.getAttribute('attribute') ?? ''];
      const id = Number(c.getAttribute('object'));
      if (!p || !Number.isFinite(id)) continue;
      const b = new Bytes();
      b.u32(id);
      b.u16(p.tag);
      writeProp(out, TAG_REPRESENT, b.done());
    } else writeObject(out, c, depth + 1);
  }
  const wrap = wrapTag(e);
  if (wrap && depth < MAX_CDX_DEPTH) writeObject(out, wrap, depth + 1);
  out.u16(0);
}

/** The most levels of objects inside objects a CDX file is read or written with: as many as a CDXML file is read with (MAX_NESTING), so a drawing that opens can be saved as CDX. */
export const MAX_CDX_DEPTH = MAX_NESTING;

/**
 * Give each object whose id is past MAX_OBJECT_ID (a CDX id is a UINT32: a larger one would wrap round
 * to another object's) a free one, with everything in the document that names it; the other ids stay.
 * Returns what was changed, old id to new, for the caller's own lists.
 */
export function fitObjectIds(root: Element): Map<string, string> {
  const used = new Set<number>();
  const large = new Set<string>();
  const holders: Attr[] = [];
  const todo = [root];
  for (let e = todo.pop(); e; e = todo.pop()) {
    for (const k of kids(e)) todo.push(k);
    for (const a of Array.from(e.attributes)) {
      const own = a.name === 'id' && e.nodeName !== 'font';
      const kind = Object.hasOwn(P, a.name) ? P[a.name].kind : undefined;
      if (!own && kind !== 'id' && kind !== 'ids' && kind !== 'idsCounted' && !(e.nodeName === 'represent' && a.name === 'object')) continue;
      holders.push(a);
      for (const t of a.value.split(/[\s,]+/)) {
        if (!/^\d+$/.test(t)) continue;
        if (Number(t) <= MAX_OBJECT_ID) used.add(Number(t));
        else if (own) large.add(t);
      }
    }
  }
  const renamed = new Map<string, string>();
  let next = 1;
  for (const t of large) {
    while (used.has(next)) next++;
    renamed.set(t, String(next++));
  }
  if (renamed.size) for (const a of holders) if (/\d{10}/.test(a.value)) a.value = a.value.replace(/\d+/g, (t) => renamed.get(t) ?? t);
  return renamed;
}

/** A CDXML document as CDX. With `notes`, what had to be changed to fit CDX is said in it. */
export function cdxmlToCdx(xml: string, notes?: string[]): Uint8Array {
  clamped = 0;
  unwritten = {};
  lostText = lostNotes = 0;
  const root = new DOMParser().parseFromString(withoutDoctype(xml), 'application/xml').documentElement;
  if (!root || root.nodeName !== 'CDXML') throw new Error('not a CDXML document');
  if (/\d{10}/.test(xml)) fitObjectIds(root);
  const out = new Bytes(1 << 16);
  out.bytes(HEADER);
  // the document's own properties follow the header directly
  const styles = ['LabelFont', 'LabelSize', 'LabelFace', 'CaptionFont', 'CaptionSize', 'CaptionFace'];
  writeAttributes(out, root, new Set(styles));
  const at = (k: string) => root.getAttribute(k);
  // (a size left out as 0, not set: see writeObject)
  if (at('LabelFont') || at('LabelSize') || at('LabelFace')) writeProp(out, TAG_LABELSTYLE, fontStyle(at('LabelFont'), at('LabelFace') ?? '0', at('LabelSize') ?? '0', null));
  if (at('CaptionFont') || at('CaptionSize') || at('CaptionFace')) writeProp(out, TAG_CAPTIONSTYLE, fontStyle(at('CaptionFont'), at('CaptionFace') ?? '0', at('CaptionSize') ?? '0', null));
  for (const c of kids(root)) {
    if (c.nodeName === 'colortable') {
      const colors = kids(c).filter((k) => k.nodeName === 'color');
      const b = new Bytes();
      b.u16(colors.length);
      for (const k of colors) for (const ch of ['r', 'g', 'b']) b.u16(channel16(k.getAttribute(ch) ?? '0'));
      writeProp(out, TAG_COLORTABLE, b.done());
    } else if (c.nodeName === 'fonttable') {
      const fonts = kids(c).filter((k) => k.nodeName === 'font');
      const b = new Bytes();
      b.u16(0); // as ChemDraw for Windows writes it
      b.u16(fonts.length);
      for (const f of fonts) {
        const name = encode1252(f.getAttribute('name') ?? '');
        b.u16(Number(f.getAttribute('id')) || 0);
        b.u16(CHARSETS[f.getAttribute('charset') ?? ''] ?? 0);
        b.u16(name.length);
        b.bytes(name);
      }
      writeProp(out, TAG_FONTTABLE, b.done());
    }
  }
  for (const c of kids(root)) writeObject(out, c, 1);
  out.u16(0);
  if (clamped) notes?.push(`${clamped === 1 ? 'a position' : `${clamped} positions`} more than 32,767 points from the page's origin ${clamped === 1 ? 'was' : 'were'} stopped at that distance (a ChemDraw file cannot hold more): move the drawing nearer the origin`);
  if (lostText) notes?.push(`${lostText === 1 ? 'an atom number or bracket label has' : `${lostText} atom numbers or bracket labels have`} characters a CDX file can't hold, saved as ? (a CDXML file keeps them)`);
  if (lostNotes) notes?.push(`${lostNotes === 1 ? 'a nickname, comment or tag has' : `${lostNotes} nicknames, comments or tags have`} characters a CDX file can't hold, saved as ? (a CDXML file keeps them)`);
  const left = skippedText(unwritten);
  if (left) notes?.push(`${left} left out, as Chemweave can't write ${/^1 [^,]*$/.test(left) ? 'it' : 'them'} in a CDX file (a CDXML file keeps ${/^1 [^,]*$/.test(left) ? 'it' : 'them'})`);
  return out.done();
}

// ---------------------------------------------------------------- CDX → CDXML

interface Node { name: string; attrs: [string, string][]; children: Node[]; text?: string; /** The properties of an object of a kind not known here, as they are, in hex. */ raw?: string }

class Reader {
  private v: DataView;
  at = 0;
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  get left(): number { return this.b.length - this.at; }
  u16(): number { this.need(2); const x = this.v.getUint16(this.at, true); this.at += 2; return x; }
  u32(): number { this.need(4); const x = this.v.getUint32(this.at, true); this.at += 4; return x; }
  take(n: number): Uint8Array { this.need(n); this.at += n; return this.b.subarray(this.at - n, this.at); }
  private need(n: number): void { if (this.at + n > this.b.length) throw new Error('The ChemDraw data is cut short'); }
}

/** A property's value as CDXML writes it; null to leave it out. */
function decodeValue(p: Prop, d: Uint8Array): string | null {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const len = d.length;
  // documented quirk: some integers were written with the wrong size, so read by length
  const int = (signed: boolean) => (len >= 4 ? (signed ? v.getInt32(0, true) : v.getUint32(0, true)) : len >= 2 ? (signed ? v.getInt16(0, true) : v.getUint16(0, true)) : len >= 1 ? (signed ? v.getInt8(0) : v.getUint8(0)) : null);
  const name = (x: number | null) => {
    if (x === null) return null;
    for (const [k, n] of Object.entries(p.values ?? {})) if (n === x) return k;
    return null;
  };
  const i32 = (k: number) => v.getInt32(k * 4, true) / 65536;
  switch (p.kind) {
    case 'i8': case 'i16': case 'i32': {
      // ChemDraw 8 saved charges in four bytes, with the charge in the top byte
      const x = p.tag === 0x0421 && len === 4 ? v.getInt32(0, true) >> 24 : int(true);
      return x === null ? null : name(x) ?? String(x);
    }
    case 'u8': case 'u16': case 'u32': {
      const x = int(false);
      return x === null ? null : name(x) ?? String(x);
    }
    case 'f64': return len >= 8 ? String(v.getFloat64(0, true)) : null;
    case 'x10': { const x = int(true); return x === null ? null : fmt(x / 10); }
    case 'x20': { const x = int(false); return x === null ? null : name(x) ?? fmt(x / 20); }
    // (a line width to four decimals where two aren't it, as the writer has it: a scaled bond's scale is read from two of them)
    case 'deg65536': case 'coord': return len < 4 ? null : p.tag === LINE_WIDTH && Math.abs(Number(fmt(i32(0))) - i32(0)) >= 5e-5 ? i32(0).toFixed(4) : fmt(i32(0));
    case 'pt2': return len >= 8 ? `${fmt(i32(1))} ${fmt(i32(0))}` : null;
    case 'curvepts': {
      const count = len >= 2 ? v.getUint16(0, true) : 0;
      const out: string[] = [];
      for (let i = 0; i < count && 2 + 8 * i + 8 <= len; i++) {
        const at = (k: number) => v.getInt32(2 + 8 * i + 4 * k, true) / 65536;
        out.push(`${fmt(at(1))} ${fmt(at(0))}`);
      }
      return out.length ? out.join(' ') : null;
    }
    case 'pt3': return len >= 12 ? `${fmt(i32(0))} ${fmt(i32(1))} ${fmt(i32(2))}` : null;
    case 'rect': return len >= 16 ? `${fmt(i32(1))} ${fmt(i32(0))} ${fmt(i32(3))} ${fmt(i32(2))}` : null;
    case 'str': {
      const runs = len >= 2 ? v.getUint16(0, true) : 0;
      // an object tag's name has no style-run count in front (as ChemDraw writes it)
      if (len < 2 || 2 + runs * 10 > len) return decode1252(d);
      return decode1252(d.subarray(2 + runs * 10));
    }
    case 'id': return len >= 4 ? String(v.getUint32(0, true)) : null;
    case 'ids': return Array.from({ length: len >> 2 }, (_, i) => v.getUint32(i * 4, true)).join(' ');
    case 'idsCounted': {
      if (len < 2) return null;
      const n = Math.min(v.getUint16(0, true), (len - 2) >> 2);
      return Array.from({ length: n }, (_, i) => v.getUint32(2 + i * 4, true)).join(' ');
    }
    case 'i16list': {
      if (len < 2) return null;
      const n = Math.min(v.getUint16(0, true), (len - 2) >> 1);
      return Array.from({ length: n }, (_, i) => v.getUint16(2 + i * 2, true)).join(' ');
    }
    case 'bool': return len ? (d[0] ? 'yes' : 'no') : null;
    case 'boolImplied': return len && !d[0] ? 'no' : 'yes';
    // present means yes, unless ChemDraw wrote a yes/no byte
    case 'implied': return len && !d[0] ? 'no' : 'yes';
    case 'hex': return hexText(d);
    case 'elemlist': case 'genlist': {
      if (len < 2) return null;
      const count = v.getInt16(0, true), items: string[] = [];
      let at = 2;
      // budget: each one read moves on by 2 bytes or more, so there are no more than the property's bytes hold
      for (let i = 0; i < Math.abs(count) && at < len; i++) {
        if (p.kind === 'elemlist') { if (at + 2 > len) break; items.push(String(v.getUint16(at, true))); at += 2; continue; }
        // each name: its length, then a text (a style-run count and the characters)
        if (at + 2 > len) break;
        const l = v.getUint16(at, true), end = Math.min(len, at + 2 + l);
        const runs = l >= 2 ? v.getUint16(at + 2, true) : 0;
        items.push(decode1252(d.subarray(Math.min(end, at + 4 + runs * 10), end)));
        at = end;
      }
      return items.length ? (count < 0 ? 'NOT ' : '') + items.join(' ') : null;
    }
    case 'enum8': case 'enum16': {
      // a value with no name here is kept as its number, so it goes back to ChemDraw unchanged
      // by the length given, so a one-byte value where two are written (older Chemweave files) still reads
      const x = len >= 2 && p.kind === 'enum16' ? v.getUint16(0, true) : len >= 1 ? v.getUint8(0) : null;
      return x === null ? null : name(x) ?? (name(int(true)) ?? String(x));
    }
    case 'side': {
      const x = int(false);
      return x !== null && x & USER_SIDE ? SIDES[x & 0xff] ?? null : null;
    }
    case 'bits16': case 'bits8': {
      const x = int(false);
      if (x === null || x === 0xffff) return null;
      const vals = Object.entries(p.values!);
      if (x === 0) return vals.find(([, n]) => n === 0)?.[0] ?? null;
      const words = vals.filter(([, n]) => n && (x & n) === n).map(([k]) => k);
      return words.length ? words.join(' ') : null;
    }
  }
}

function readFontStyle(d: Uint8Array): { font: number; face: number; size: number; color: number } | null {
  if (d.length < 8) return null;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return { font: v.getUint16(0, true), face: v.getUint16(2, true), size: v.getUint16(4, true), color: v.getUint16(6, true) };
}

/** What a whole CDX file's objects share while it is read: its fonts' character sets, by font id. */
interface ReadContext { charsets: Map<number, number> }

/** The TextDecoder label for a CDX character set that isn't Windows-1252 (null: read as Windows-1252). */
const DECODER_LABELS: Record<number, string> = {
  10000: 'macintosh', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251',
  1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258',
};
function decodeIn(bytes: Uint8Array, charset: number | undefined): string {
  const label = charset === undefined ? undefined : DECODER_LABELS[charset];
  if (label) {
    try { return new TextDecoder(label).decode(bytes).replace(/\r/g, '\n'); } catch { /* not known to this browser: as Windows-1252 */ }
  }
  return decode1252(bytes);
}

/** The objects whose children the CDXML reader takes whatever they are in (its walk). */
const HOLDERS = new Set(['CDXML', 'page', 'group', 'altgroup', CDX_OBJECT]);

function readObject(r: Reader, name: string, id: number, ctx: ReadContext = { charsets: new Map() }, depth = 0): Node {
  // (an object inside an object is read by calling this again: about 10,000 nested group headers would overflow the stack)
  if (depth > MAX_CDX_DEPTH) throw new Error('This ChemDraw file cannot be read: it has objects nested too deeply.');
  const node: Node = { name, attrs: id ? [['id', String(id)]] : [], children: [] };
  // a property given twice is one attribute (the later one), as XML allows each name once
  // (each found by its name: an object can have tens of thousands of kinds not known here)
  const places = new Map<string, number>(node.attrs.map(([k], i) => [k, i]));
  const set = (k: string, v: string) => { const i = places.get(k); if (i !== undefined) node.attrs[i] = [k, v]; else { places.set(k, node.attrs.length); node.attrs.push([k, v]); } };
  // an object tag's value is read once its type is known, whichever order the two come in
  let tagValue: { prop: Prop; d: Uint8Array } | null = null;
  // an object of a kind not known here: its properties as they are
  const raw = name === CDX_OBJECT ? new Bytes() : null;
  let lineStarts: number[] | null = null;
  let single: Uint8Array | null = null, wide: Uint8Array | null = null;
  for (;;) {
    const tag = r.u16();
    if (tag === 0) break;
    if (tag & 0x8000) {
      const childId = r.u32();
      const child = readObject(r, OBJECT_NAMES.get(tag) ?? CDX_OBJECT, childId, ctx, depth + 1);
      node.children.push(child);
      // an object of a kind not known here is kept as it is, with what it holds (on a page or in a group;
      // in a structure or a text, what it holds is put beside it, where the reader looks for it)
      if (child.name === CDX_OBJECT) {
        child.attrs.push(['CdxTag', tag.toString(16).toUpperCase()], ['CdxData', child.raw ?? '']);
        if (!HOLDERS.has(name)) pushAll(node.children, child.children.splice(0));
      }
      continue;
    }
    let len = r.u16();
    if (len === 0xffff) len = r.u32();
    const d = r.take(len);
    if (raw) { writeProp(raw, tag, d); continue; }
    if (tag === TAG_TEXT && len >= 2) { single = d; continue; }
    if (tag === TAG_UTF8_TEXT && len >= 2) { wide = d; continue; }
    if (tag === P.LineStarts.tag) {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const n = len >= 2 ? Math.min(v.getUint16(0, true), (len - 2) >> 1) : 0;
      lineStarts = Array.from({ length: n }, (_, i) => v.getUint16(2 + i * 2, true));
      continue;
    }
    if (tag === TAG_LABELSTYLE || tag === TAG_CAPTIONSTYLE) {
      const s = readFontStyle(d);
      const pre = tag === TAG_LABELSTYLE ? 'Label' : 'Caption';
      if (s) {
        if (s.font !== 0xffff) set(pre + 'Font', String(s.font));
        // a size of 0 is not set, and so is an object's face of 0, as ChemDraw's code reads them
        // (see writeObject); the document's face 0 is kept, as it differs from none in cdxml.ts
        const own = name !== 'CDXML';
        if (s.size !== 0xffff && s.size !== 0) set(pre + 'Size', fmt(s.size / 20));
        if (s.face !== 0xffff && !(own && s.face === 0)) set(pre + 'Face', String(s.face));
      }
      continue;
    }
    if (tag === TAG_REPRESENT && len >= 6) {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const prop = BY_TAG.get(v.getUint16(4, true));
      if (prop) node.children.push({ name: 'represent', attrs: [['attribute', prop[0]], ['object', String(v.getUint32(0, true))]], children: [] });
      continue;
    }
    if (tag === TAG_COLORTABLE && len >= 2) {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const n = Math.min(v.getUint16(0, true), Math.floor((len - 2) / 6));
      const table: Node = { name: 'colortable', attrs: [], children: [] };
      for (let i = 0; i < n; i++) {
        // six decimals, rounded up: ChemDraw's code reads a channel as value x 255 rounded down
        // (CDXMLParser.cpp in Revvity's ChemDraw library), so 0.498 for 127 would come back as 126
        // (six decimals, trailing zeros kept: CDX → CDXML → CDX tells a 16-bit channel from an older
        // four-decimal entry by its decimals, so 4109 is 0.062700, not 0.0627; 0 and 1 stay as they are)
        const c = (k: number) => { const x = Math.ceil((v.getUint16(2 + i * 6 + k * 2, true) / 65535) * 1e6) / 1e6; return x === 0 || x === 1 ? String(x) : x.toFixed(6); };
        table.children.push({ name: 'color', attrs: [['r', c(0)], ['g', c(1)], ['b', c(2)]], children: [] });
      }
      node.children.unshift(table);
      continue;
    }
    if (tag === TAG_FONTTABLE && len >= 4) {
      const fr = new Reader(d);
      fr.u16(); // Mac or Windows names
      const n = fr.u16();
      const table: Node = { name: 'fonttable', attrs: [], children: [] };
      // budget: each one takes 6 bytes or more, so there are no more than the table's bytes hold
      for (let i = 0; i < n && fr.left >= 6; i++) {
        const fid = fr.u16(), cs = fr.u16(), nl = fr.u16();
        ctx.charsets.set(fid, cs);
        const fname = decode1252(fr.take(Math.min(nl, fr.left)));
        table.children.push({ name: 'font', attrs: [['id', String(fid)], ['charset', CHARSET_NAMES.get(cs) ?? 'iso-8859-1'], ['name', fname]], children: [] });
      }
      node.children.splice(node.children[0]?.name === 'colortable' ? 1 : 0, 0, table);
      continue;
    }
    if (tag === TAG_SPECTRUM_DATA && name === 'spectrum') {
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      node.text = Array.from({ length: len >> 3 }, (_, i) => String(v.getFloat64(i * 8, true))).join(' ');
      continue;
    }
    const known = BY_TAG.get(tag);
    if (!known) {
      // kept as it is, to be written back to CDX (G1-08)
      set(CDX_KEEP + tag.toString(16).toUpperCase().padStart(4, '0'), hexText(d));
      continue;
    }
    const prop = kindFor(name, known[0], known[1]);
    if (known[0] === 'Value' && name === 'objecttag') { tagValue = { prop, d }; continue; }
    const value = decodeValue(prop, d);
    if (value !== null) set(known[0], value);
  }
  if (raw) node.raw = hexText(raw.done());
  if (tagValue) {
    const type = node.attrs.find(([k]) => k === 'TagType')?.[1];
    const prop = type === 'Double' || type === 'Long' ? { ...tagValue.prop, kind: type === 'Double' ? 'f64' as const : 'i32' as const } : tagValue.prop;
    const value = decodeValue(prop, tagValue.d);
    if (value !== null) set('Value', value);
  }
  // the text and its style runs become <s> children; the UTF-8 copy keeps every character
  const d = wide ?? single;
  if (d) {
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const n = Math.min(v.getUint16(0, true), Math.floor((d.length - 2) / 10));
    const body = d.subarray(2 + n * 10);
    const runs = Array.from({ length: n }, (_, i) => ({ start: v.getUint16(2 + i * 10, true), style: readFontStyle(d.subarray(4 + i * 10, 12 + i * 10))! }));
    // (a damaged file's that go back: each goes on from the one before, so the text is read once and not again for each run)
    let from = 0;
    for (const run of runs) run.start = from = Math.max(from, run.start);
    if (!runs.length) runs.push({ start: 0, style: { font: 0xffff, face: 0, size: 0xffff, color: 0xffff } });
    // single-byte runs start at character offsets (one byte each), UTF-8 runs at byte offsets
    // (a single-byte text is in its font's character set: Cyrillic in a Windows-1251 font)
    const piece = (a: number, b: number, font: number) => (wide ? new TextDecoder().decode(body.subarray(a, b)).replace(/\r/g, '\n') : decodeIn(body.subarray(a, b), ctx.charsets.get(font)));
    let text = '';
    runs.forEach((run, i) => {
      const s = run.style;
      const attrs: [string, string][] = [];
      if (s.font !== 0xffff) attrs.push(['font', String(s.font)]);
      if (s.size !== 0xffff) attrs.push(['size', fmt(s.size / 20)]);
      if (s.color !== 0xffff) attrs.push(['color', String(s.color)]);
      if (s.face !== 0xffff) attrs.push(['face', String(s.face)]);
      const part = piece(Math.min(run.start, body.length), i + 1 < runs.length ? Math.min(runs[i + 1].start, body.length) : body.length, s.font);
      node.children.push({ name: 's', attrs, children: [], text: part });
      text += part;
    });
    // LineStarts count UTF-8 bytes in CDXML; older CDX without the UTF-8 copy counts characters
    if (lineStarts) set('LineStarts', (wide ? lineStarts : charsToUtf8(text, lineStarts)).join(' '));
  }
  exactAgain(node);
  return node;
}

// characters XML 1.0 can't hold would stop the whole drawing opening: Word's line break (U+000B)
// becomes a line break, and the rest are dropped (as cdxml-write.ts does)
const esc = (s: string) => s.replace(/\u000B/g, '\n').replace(/[\u0000-\u0008\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escAttr = (s: string) => esc(s).replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');

function toXml(n: Node, out: string[]): void {
  out.push('<', n.name);
  for (const [k, v] of n.attrs) out.push(' ', k, '="', escAttr(v), '"');
  if (!n.children.length && n.name !== 's' && n.text === undefined) { out.push('/>'); return; }
  out.push('>');
  if (n.name === 's' || n.text !== undefined) out.push(esc(n.text ?? ''));
  for (const c of n.children) toXml(c, out);
  out.push('</', n.name, '>');
}

/** True when the bytes look like CDX (with or without the file header). */
export function isCdx(b: Uint8Array): boolean {
  return b.length >= 8 && HEADER.slice(0, 8).every((x, i) => b[i] === x);
}

/** CDX data (a file, or ChemDraw's clipboard data) as a CDXML document. */
export function cdxToCdxml(data: Uint8Array): string {
  const r = new Reader(data);
  if (isCdx(data)) r.take(HEADER.length);
  // the documentation allows the document object's own tag and id after the header
  if (r.left >= 6 && new DataView(data.buffer, data.byteOffset + r.at, 2).getUint16(0, true) === 0x8000) { r.u16(); r.u32(); }
  const root = readObject(r, 'CDXML', 0);
  const out = ['<?xml version="1.0" encoding="UTF-8" ?>\n'];
  toXml(root, out);
  return out.join('');
}

/** A .cdx or .cdxml file's CDXML text, whichever of the two it holds (a file can be named as the other), as opening it reads it. */
export function chemDrawText(bytes: Uint8Array, ext: string): string {
  if (isCdx(bytes)) return cdxToCdxml(bytes);
  const text = new TextDecoder().decode(bytes);
  // (CDX without its header, as on the clipboard, only under its own name)
  return ext !== 'cdx' || /^\s*</.test(text) ? text : cdxToCdxml(bytes);
}
