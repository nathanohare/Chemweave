// What a problem report says of errors: other people read it, and an error's message can repeat what
// a person typed or opened. So a message is not searched for what to take out: what is quoted and what
// names a file goes whole, and of the rest only what is known to be the program's own is let through (the
// words below, the kinds of error, places in the program); everything else becomes "…". A name, a file, a structure or a sentence from a document can't get
// through in any form, whatever quotes or slashes are round it. The log on the person's own computer
// keeps the whole message (src/diagnostics.ts), without their user name.

/** The words errors are written in: the program's own messages, the browsers' and the system's. None says what a document is about. */
const WORDS = new Set(`
  a about above absent access across action active add added adding adds after again against all allocate allocated allocation allow allowed already also always an and animate
  another answer answered answering answers any anything app application apply are argument arguments around array arrange arrow arrows as ask asked at atom atoms attached
  attachment attempt autosave available away axis
  back backup bad be became because been before began behind being below between big binary blank block blocked blocks body bond bonds book both box boxes bracket brackets
  broken browser buffer build builder busy but button buttons by bytes
  cache calculate calculated call called can cancel canceled cancelled cannot cant canvas caption cell cells chain change changed changes character characters chart charge check
  checked chemweave child choose circular class clean clear click client clipboard clone close closed closing code collection color column columns command commands comment
  comments compile complete compound compounds compute computer config connect connected connection constructor contain contains content contents context convert converted
  converting copied copy copying corrupt could couldnt count crash crashed create created creating current cursor cut cycle
  damaged data database date decode decoded deep default define defined delete deleted denied depth descriptor design desktop destroyed detached device did didnt different
  directory disconnected disk display do document documents does doesnt done dont down download drag draw drawing drawings drawn drive driver dropped due during
  each early edge edit edited edits element elements else empty encode encoded encoding end ended ends engine enough enter entry equation error errors event every exceed
  exceeded exceeds exception exist existing exists exit expand expected export exported exporting expression extension extra
  fail failed failing fails failure fatal fault feature fetch few field fields figure file files fill find finish finished first fit folder folders follows font fonts footer for
  form format formula formulas forbidden found frame free from full function functions
  gave general generate get give given gives go goes gone got graphics group groups grow
  had handle handler has have header heading height help here hidden hold holds host how
  icon id idle if ignored image images import imported importing in incorrect index infinite info initialize initialized initializing input insert inserted inside install
  installed installing instance instead integer internal interrupted into invalid invoke is isnt it item items iterable its itself
  json just
  keep keeps kept key keys kind
  label labels large last later layer layout least left length less level library like limit line lines link linked links list listed listing lists little live load loaded
  loader loading local locate location lock locked log long longer look looked looking loop lost low
  made main make makes many map marker match matches matrix max maximum may me measure memory menu merge merged message messages method might minimum missing mode model module
  molecule molecules molfile more most move moved moving much must mutable
  name named names native need needed needs negative nested network never new next no node none nor not note notes nothing now null number numbers
  object objects of off offline offscreen offset often old on once one ones online only onto open opened opening opens operation option options or order origin original other
  out outside over overflow own
  package page pages paint panel panicked paragraph parameter parent parse parsed parser parsing part partially parts password past paste pasted path pattern pending permission
  permitted picture pictures pipe place placed plain please point pointer points policy port position possible powerpoint present presentation press prevented preview previous
  print printed printing problem process program project projects promise property properties protected protocol prototype provided put
  query quit quota
  range ranges read reader readable reading reads ready reason received recovered recovery recursion redo reference references refresh refused register registered rejected
  relative release reload reloaded remove removed render rendered rendering repair repeated replace replaced report request requested required requires reset resize resolve
  resource response restart restore restored result results resumed retry return returned right ring room row rows run running runs runtime
  same save saved saves saving say says scheme scope script scroll search second section sections security see seems select selected selection send sent serialize server session
  set setting settings several shape shapes share shared sheet sheets short should show showing shown shows side since single size skipped slide slides small smiles so some
  something sort source space spectra spectrum split spreadsheet stack stale start started starting starts state status stay still stop stopped stops storage store stored stream
  string structure structures style styles such support supported suspended sync syntax system
  tab table tables tabs take taken takes target task template templates temporary terminated text than that the their them then there these they thing this thread three through
  time timed timeout times title to together token tokens too tool toolbox took top total transaction transfer transform tree tried tries trigger true truncated try trying turn
  turned two type types typed typing
  unable unavailable uncaught undefined under undo unexpected unhandled unknown unless unread unreadable unreachable unsaved unsupported until up update updated updates url
  usage use used user using
  valid value values variable version versions very via view visible
  wait waited waiting want warning warnings was wasnt wasm way web webgl webview were what when where whether which while whole why width will window windows with within without
  wont word work workbook worked worker working works workspace would write writing written wrong wrote
  xml yes yet you your zero zip zoom
`.trim().split(/\s+/));

/** The kinds of error a browser and WebAssembly throw. */
const KINDS = /^(?:(?:Type|Range|Reference|Syntax|URI|Eval|Internal|Aggregate|DOM|Compile|Link|Runtime|Abort|Constraint|DataClone|Data|Encoding|HierarchyRequest|IndexSize|InvalidAccess|InvalidCharacter|InvalidModification|InvalidState|Network|NotAllowed|NotFound|NotReadable|NotSupported|Operation|QuotaExceeded|ReadOnly|Security|Timeout|TransactionInactive|Unknown|Version|WrongDocument)?Error|(?:DOM)?Exception|OOM|RSS|GPU|CORS|HTTP|URL|IPC|I\/O)$/;
/** The files people open and save: which kind it was may be said, never its name. */
const ENDINGS = new Set(('cdx cdxml chemsi chemws doc docx docm dotx ppt pptx pptm potx xls xlsx xlsm xltx xlsb csv tsv odt ods odp rtf txt md pdf png jpg jpeg gif svg emf wmf eps tif tiff bmp webp '
  + 'mol mol2 sdf sd rxn rdf cml smi smiles cif pdb xyz json zip bib ris log out gjf com inp mnova jdx dx fid mp4 webm mp3 wav html tex xml mrv').split(' '));
/** What a number may follow: elsewhere it could be a compound's. */
const COUNTED = /(?:position|line|column|(?:exit|status|error) code|status|length|index|depth|HTTP|offset)[ :=]+$/i;
/** (A bare "code" is also what people number things with: only one as short as the system's own.) */
const CODE = /\bcode[ :=]+$/;
const isNumber = (word: string, before: string): boolean => /^\d{1,10}$/.test(word) && (COUNTED.test(before) || (word.length < 4 && CODE.test(before)));

/** One piece of a message: a place in the program, a number of the system's, a file's ending, a word, a space or a mark. */
const PIECE = /([\w-]+\.(?:rs|m?js|ts):\d+(?::\d+)?)(?![\w.])|(0x[\dA-Fa-f]{4,16}|\(os error \d{1,5}\))(?!\w)|(\.[A-Za-z][A-Za-z\d]{1,5})(?![\p{L}\p{N}_.])|(I\/O|[\p{L}\p{M}\p{N}_$'’-]+)|(\s+)|([.,:;()!?…])|([^\s])/gu;

/**
 * The browser speaking of a name in the program's code, right after the kind of error: the name as the
 * code has it (only a line that starts so: anything else that looks like one could be a person's text).
 */
const SPOKEN = /^((?:Uncaught |\(in promise\) |[A-Za-z ]{1,40}: ){0,3}(?:Type|Reference)Error: )(?:([a-z_$][\w$.]{0,60})(?= is not (?:a function|defined|iterable|a constructor)(?![\w$]))|((?:undefined|null) is not (?:an object|a function) \()(evaluating '[a-z_$][\w$.]{0,60}')(?=\)))/;
/** The property it was reading or setting: that is the name as it was then, which can be one a person gave. */
const PROPERTY = /^((?:Uncaught |\(in promise\) |[A-Za-z ]{1,40}: ){0,3}TypeError: Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null) \((?:reading|setting) ')([^']{1,60})('\))/;

/** The start of a log's line: the time and the level, or a session's heading. */
const HEAD = /^(?:=== Started [\d: -]{19}(?:, (?:Version|Web version) [\w. ()-]{1,40})? ===$|=== [\d: -]{19}: (?:ended by Windows closing|last heard from before it stopped without closing) ===$|[\d: -]{19} (?:ERROR|WARNING|INFO|NOTE)(?: \(×\d+\))?(?: \(desktop app\))? )/;
/** A step of a stack trace, as Chromium and WebKit write them: the function, the program's file and the place in it. */
const STEP = /^\s*(?:at (?:async )?(?:new )?(?:([\w$.<>]{1,80}) (?:\[as [\w$]+\] )?)?\(?|([\w$.<>/]{0,80})@)(?:[^\s()]*\/)?([\w-]{1,60}(?:\.[\w-]{1,20})?\.(?:m?js|ts|wasm)):(\d+):(\d+)\)?$/;

const known = (word: string): boolean => KINDS.test(word) || WORDS.has(word.toLowerCase().replace(/['’]/g, ''));

/** The words let through, and "…" for the others. */
function pieces(text: string): string {
  let out = '';
  for (const m of text.matchAll(PIECE)) {
    const [all, place, system, ending, word, space, mark] = m;
    if (place || system) out += all;
    else if (ending && ENDINGS.has(ending.slice(1).toLowerCase())) out += `…${ending}`;
    else if (word && known(word)) out += word;
    else if (word && isNumber(word, out.slice(-20))) out += word;
    else if (space || mark) out += all;
    else out += '…';
  }
  return out;
}

const QUOTES: Record<string, string> = { '"': '"', '`': '`', '“': '”', '„': '“”', '«': '»', '‘': '’', "'": "'" };
/** Whether a quote that both opens and closes, or an apostrophe, is in the middle of a word. */
const inWord = (text: string, i: number): boolean => /[\p{L}\p{N}]/u.test(text[i - 1] ?? '') && /[\p{L}\p{N}]/u.test(text[i + 1] ?? '');

/**
 * What is between quotes goes whole: a name can be made of everyday words. `open`: the marks that end a
 * quote begun on an earlier line. A quote with no end takes the rest of the line, and one that isn't
 * an apostrophe the next lines too.
 */
function unquoted(text: string, open: string): { text: string; open: string } {
  let out = '', end = open;
  if (end) out = '…';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const apostrophe = (c === "'" || c === '’') && inWord(text, i);
    if (end) { if (end.includes(c) && !apostrophe) end = ''; }
    else if (QUOTES[c] && !apostrophe) { end = QUOTES[c]; out += '…'; }
    else out += c;
  }
  return { text: out, open: /['’]/.test(end) ? '' : end };
}

/** The words an error starts with before it names a file. */
const LEAD = new Set(("the a an this file files folder path image could couldn't couldn’t not cannot can't can’t can was wasn't wasn’t is isn't isn’t failed unable to while when error uncaught in promise thread panicked at "
  + 'open opened opening read reading save saved saving write writing written load loaded loading import importing export exporting convert converting parse parsing find found delete deleting copy copying move moving fetch from of for').split(' '));
const PLACE = /^[\w-]+\.(?:rs|m?js|ts):\d+(?::\d+)?$/;
/** Where a path starts by the look of it: a drive, a share, the home folder, an address, or a folder at the root. */
const ROOT = /(?:^|[\s(=])(?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\.{0,2}\/)|[A-Za-z][A-Za-z+.-]{1,20}:\/\//;
const FILE = new RegExp(`\\.(?:${[...ENDINGS].join('|')})(?![\\p{L}\\p{N}_.])`, 'giu');

/**
 * A file's name or a path goes whole, from where it can have started to its ending: its folders and it can
 * be made of everyday words with spaces between ("Process Design/Project Code 48217.chemsi"), so only the
 * words an error begins with are kept before it.
 */
function unnamed(text: string): string {
  // (the program's own files: the place stays, the folders before it go)
  const s = text.split(/(\s+)/).map((t) => {
    const at = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'));
    return at >= 0 && PLACE.test(t.slice(at + 1).replace(/[^\w]+$/, '')) ? `…${t.slice(at + 1)}` : t;
  }).join('');
  let from = -1, to = -1, ending = '';
  for (const m of s.matchAll(FILE)) { from = m.index; to = from + m[0].length; ending = m[0]; }
  const rest = s.slice(Math.max(to, 0)).replaceAll('I/O', 'I O');
  const slash = Math.max(rest.lastIndexOf('/'), rest.lastIndexOf('\\'));
  if (slash >= 0) {
    // (a path with no ending known: to the colon after it, or to the end)
    const colon = s.indexOf(': ', Math.max(to, 0) + slash);
    from = 0; to = colon < 0 ? s.length : colon; ending = '';
  }
  if (from < 0) return s;
  let start = 0;
  for (const m of s.slice(0, to).matchAll(/\S+\s*/g)) {
    const word = m[0].trim(), bare = word.replace(/^\(|[:,)]+$/g, '');
    if (!LEAD.has(bare.toLowerCase()) && !KINDS.test(bare) && !/^…?[\w-]+\.(?:rs|m?js|ts):\d+(?::\d+)?$/.test(bare)) break;
    start = m.index + m[0].length;
  }
  // (a path that shows its start, further on: the words before it are the error's)
  const root = ROOT.exec(s);
  if (root && !/[\\/]/.test(s.slice(0, root.index)) && s.slice(0, root.index).search(FILE) < 0) start = Math.max(start, root.index);
  const lead = s.slice(0, Math.min(start, to));
  return `${lead}${/\S$/.test(lead) ? ' ' : ''}…${ending}${s.slice(to)}`;
}
/** One line of a message as a report may carry it. */
function message(line: string, open: string): { text: string; open: string } {
  let kept = '', rest = line;
  const spoken = open ? null : SPOKEN.exec(line), property = open ? null : PROPERTY.exec(line);
  if (spoken) { kept = pieces(spoken[1]) + (spoken[2] ?? `${spoken[3]}${spoken[4]}`); rest = line.slice(spoken[0].length); }
  else if (property) {
    const own = property[2].split(/(?=[A-Z])|[_$.]/).every((w) => known(w));
    kept = `${pieces(property[1].slice(0, property[1].lastIndexOf('(')))}${property[1].slice(property[1].lastIndexOf('('))}${own ? property[2] : '…'}${property[3]}`;
    rest = line.slice(property[0].length);
  }
  const bare = unquoted(rest, open);
  // (what was left out is one "…", however many words it was)
  return { text: (kept + pieces(unnamed(bare.text))).replace(/…(?:[\s….,;()!?]*…)+/g, '…'), open: bare.open };
}

/** Text of the log as a report may carry it. */
export function forReport(s: string): string {
  let open = '';
  return s.split('\n').map((line) => {
    const head = HEAD.exec(line)?.[0] ?? '';
    if (head) open = '';
    const step = STEP.exec(line);
    // (a quote never closed ends where the steps of the trace begin)
    if (step) { open = ''; return `    at ${step[1] || step[2] || '(function)'} (${step[3]}:${step[4]}:${step[5]})`; }
    const said = message(line.slice(head.length), open);
    open = said.open;
    return head + said.text;
  }).join('\n');
}

/**
 * A command's id with nothing of the person's in it: what follows a ":" or a space (a label, a style's
 * name) and the ids of their own toolboxes are left off.
 */
export function commandWord(id: string): string {
  const word = id.replace(/[:\s][\s\S]*$/, '').replace(/^toolbox-own-[\s\S]*$/, 'toolbox-own');
  return /^[a-z][a-z0-9-]{0,59}$/.test(word) ? word : 'other';
}
