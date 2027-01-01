// What a problem report says of errors: other people read it, and an error's message can repeat what
// a person typed or opened. So a message is not searched for what to take out. It is read from its start,
// and only for as long as it is known to be the program's own (the words below, in small letters after the
// first, and the kinds of error): the first thing that isn't, and all that follows to the end of the
// message, is one "…". So a name can't get through by what it is made of or what comes after it. A line
// with a quote, a file or a folder in it keeps still less, only the words errors begin with, as a name of
// everyday words in small letters could come before the part that shows. What went wrong is told as much by
// the place in the program, which is kept. The log on the person's own computer keeps the whole message
// (src/diagnostics.ts), without their user name.

/** The words errors are written in: the program's own messages, the browsers' and the system's. None says what a document is about. */
const WORDS = new Set(`
  a aborted about above absent access across action active add added adding adds after again against all allocate allocated allocation allow allowed already also always an and animate
  another answer answered answering answers any anything app application apply are argument arguments around array arrange arrow arrows as ask asked at atom atoms attached
  attachment attempt autosave available away axis
  back backup bad be became because been before began behind being below between big binary blank block blocked blocks body bond bonds book both bounds box boxes bracket brackets
  broken browser buffer build builder busy but button buttons by bytes
  cache calculate calculated call called can cancel canceled cancelled cannot cant canvas caption cell cells chain change changed changes character characters chart charge check chemistry
  checked chemweave child choose circular class clean clear click client clipboard clone close closed closing code collection color column columns command commands comment
  comments compile complete compound compounds compute computer config connect connected connection constructor contain contains content contents context convert converted
  converting copied copy copying corrupt could couldnt count crash crashed create created creating current cursor cut cycle
  damaged data database date decode decoded deep default define defined delete deleted denied depth descriptor design desktop destroyed detached device did didnt different
  directory disconnected disk display do document documents does doesnt done dont down download drag draw drawing drawings drawn drive driver dropped due during
  each early edge edit edited edits element elements else empty encode encoded encoding end ended ends engine enough enter entry equation error errors event every exceed
  exceeded exceeds exception exist existing exists exit expand expected export exported exporting expression extension extra
  fail failed failing fails failure fatal fault feature fetch few field fields figure file files fill find finish finished first fit folder folders follows font fonts footer for
  form format formula formulas forbidden found frame free from full function functions
  gave general generate geometry get give given gives go goes gone got graphics group groups grow
  had handle handler has have header heading height help here hidden hold holds host how
  icon id idle if ignored image images import imported importing in incorrect index infinite info initialize initialized initializing input insert inserted inside install
  installed installing insecure instance instead integer internal interrupted into invalid invoke is isnt it item items iterable its itself
  json just
  keep keeps kept key keys kind
  label labels large last later layer len layout least left length less level library like limit line lines link linked links list listed listing lists little live load loaded
  loader loading local locate location lock locked log long longer look looked looking loop lost low
  made main make makes many map marker match matches matrix max maximum may me measure measured memory menu merge merged message messages method might minimum missing mode model module
  molecule molecules molfile more most move moved moving much must mutable
  name named names native need needed needs negative nested network never new next no node none nor not note notes nothing now null number numbers
  object objects of off offline offscreen offset often old on once one ones online only onto open opened opening opens operation option options or order origin original other
  out outside over overflow own
  package page pages paint panel panicked paragraph parameter parent parse parsed parser parsing part partially parts password past paste pasted path pattern pending permission
  permitted picture pictures pipe place placed plain please point pointer points policy port position possible powerpoint prediction prepared present presentation press prevented preview previous
  print printed printing problem process program project projects promise property properties protected protocol prototype provided put
  query quit quota
  range ranges reaction read reader readable reading reads ready reason received recovered recovery recursion redo reference references refresh refused register registered rejected
  relative release reload reloaded remove removed render rendered rendering repair repeated replace replaced report request requested required requires reset resize resolve
  resource response restart restore restored result results resumed retry return returned right ring room row rows run running runs runtime
  same save saved saves saving say says scheme scope script scroll search second section sections security see seems select selected selection send sent serialize server session
  set setting settings several shape shapes share shared sheet sheets short should show showing shown shows side simulation since single size skipped slide slides small smiles so some
  something sort source space spectra spectrum split spreadsheet stack stale start started starting starts state status stay still stop stopped stops storage store stored stream
  string structure structures style styles such support supported suspended sync syntax system
  tab table tables tabs take taken takes target task template templates temporary terminated text than that the their them then there these they thing this thread three through
  time timed timeout times title to together token tokens too tool toolbox took top total transaction transfer transform tree tried tries trigger true truncated try trying turn
  turned two type types typed typing
  unable unavailable uncaught undefined under undo unexpected unexpectedly unhandled unknown unless unread unreadable unreachable unsaved unsupported until up update updated updates url
  usable usage use used user using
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
/** Written with capitals, wherever they are in a message. */
const CAPITALS = /^(?:JSON|SMILES|XML|HTML|HTTP|URL|ID|ZIP|PDF|SVG|Parse|CPU|GPU|I|Chemweave|Err|Ok|Some|None|AI|SI|NMR|RXN|RTF|WOFF|CIF|MOL|CDXML|ChemDraw|Office|Word|Excel|PowerPoint|LibreOffice|OpenDocument|OpenType|PubMed|Zotero|Edit|Settings|WebGL|WebAssembly|Clipboard)$/;
/**
 * Messages of the browsers, the system and the desktop side known whole: they hold nothing of the person's.
 * (The code and place of a fault, and the library it was in, say whose fault it was: src-tauri/src/stopped.rs.)
 */
const FIXED = [
  /^app fault: 0x[\dA-F]{8} in (?:the app|unknown|[\w-]{1,40}(?:\.[\w-]{1,20})?\.(?:dll|drv|ocx|ax|cpl))\+0x[\dA-F]{1,16}$/i,
  /^called `(?:Option|Result)::(?:unwrap|expect)\(\)` on an? `(?:None|Err)` value(?=$|:)/,
  /^(?:already (?:mutably )?borrowed|attempt to (?:add|subtract|multiply|negate|divide|shift left|shift right) (?:with overflow|by zero)|index out of bounds: the len is \d{1,10} but the index is \d{1,10}|range (?:start|end) index \d{1,10} out of range for slice of length \d{1,10}|slice index starts at \d{1,10} but ends at \d{1,10})$/,
  /^A requested file or directory could not be found at the time an operation was processed\.$/,
  /^The request is not allowed by the user agent or the platform in the current context\b/,
  /^(?:The (?:operation was aborted|user aborted a request|quota has been exceeded|object can not be found here)|JSON Parse error: Unexpected (?:EOF|end of (?:JSON )?input))\.?$/,
  /^Failed to execute '[A-Za-z]{1,40}' on '[A-Z][A-Za-z\d]{1,40}': /,
];
/** The words an error begins with before it comes to a name: all that is kept of a line with a name in it. */
const LEAD = new Set(("a the an this file files folder path image could couldn't couldn’t not cannot can't can’t can was wasn't wasn’t is isn't isn’t failed unable to while when error uncaught in promise "
  + 'open opened opening read reading save saved saving write writing written load loaded loading import importing export exporting convert converting parse parsing find found delete deleting copy copying move moving fetch from of for '
  + 'unexpected invalid unknown missing no such token string number property directory').split(' '));

/**
 * The line a log keeps under an error thrown with `said` (src/error-text.ts), and what it starts with: the
 * same message with a "…" in place of each value put into it. A report carries that line's text in place of the message above it,
 * which is the one place a message is known to hold nothing of the person's. The log writes this line
 * itself, and a message that holds one of its own has it taken out first (src/diagnostics.ts), so a name
 * can't bring one with it.
 */
export const REPORTED_LINE = '    (a report says) ';
const REPORTED = /^ {4}\(a report says\) (.*)$/;

/** The start of a log's line: the time and the level, or a session's heading. */
const HEAD = /^(?:=== Started [\d: -]{19}(?:, (?:Version|Web version)(?: [\d.]{1,20})?(?: \(?(?:alpha|beta|stable|release)\)?)?(?: \(portable\))?)? ===$|=== [\d: -]{19}: (?:ended by Windows closing|last heard from before it stopped without closing) ===$|[\d: -]{19} (?:ERROR|WARNING|INFO|NOTE)(?: \(×\d+\))?(?: \(desktop app\))? )/;
/** A step of a stack trace, as Chromium and WebKit write them: the function, the program's file and the place in it. */
const STEP = /^\s*(?:at (?:async )?(?:new )?(?:([\w$.<>]{1,80}) (?:\[as [\w$]+\] )?)?\(?|([\w$.<>/]{0,80})@(?=\w{2,10}:\/\/))(?:[^\s()]*\/)?([\w-]{1,60}(?:\.[\w-]{1,20})?\.(?:m?js|ts|wasm)):(\d+):(\d+)\)?$/;
/** A panic of the desktop side: the place, whatever folder it was built in. Its message is the next line. */
const PANIC = /^(?:Version [\d.]{1,20}, )?(?:thread '[^']*' )?panicked at (?:.*[\\/])?([\w-]{1,60}\.rs:\d+:\d+):?$/;
/** The kind of error a message starts with, after what the program put before it. */
const KIND = /^((?:Uncaught |\(in promise\) )*)((?:[A-Za-z]{1,30})?(?:Error|Exception): )/;
/**
 * The browser speaking of a name in the program's code, right after the kind of error: the name as the code
 * has it. (Only there: anywhere else, what looks like one could be a person's text.)
 */
const SPOKEN = /^(?:([a-z_$][\w$.]{0,60} is not (?:a function|defined|iterable|a constructor))(?![\w$])|((?:undefined|null) is not (?:an object|a function) \(evaluating '[a-z_$][\w$.]{0,60}'\)))/;
/** The property it was reading or setting: that is the name as it was then, which can be one a person gave. */
const PROPERTY = /^(Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null) \((?:reading|setting) ')([^']{1,60})('\))/;
/** The commonest of the program's own, which say nothing if they are a person's. */
const PROPERTIES = new Set('0 1 2 id x y z w h r width height length size type kind value get set has map keys values push style classList dataset children parentElement atoms bonds cells rows columns items pages slides shapes doc target next then'.split(' '));
/** What comes after one of these is a name. */
const CALLS = /^(?:called|named)$/i;
/** The end of a message that says why, in fixed words. */
const WHY = /(?:: (?:(?:access|permission)(?: is)? denied|no such file or directory)\.?| is not valid JSON| \(os error \d{1,5}\))$/i;

/** A quote of any kind (not an apostrophe in a word), a slash, or an ending: there is a name in the line. */
const NAMED = /["`“”„‟«»‹›‘‚‛「」『』＂＇\\/]|(?:^|[^\p{L}\p{N}])['’]|['’](?![\p{L}\p{N}])|\S\.[\p{L}\p{N}]/u;
const ENDING = /\.([\p{L}\p{N}]{2,8})(?![\p{L}\p{N}])/gu;
/** One piece of a message at a time, from where the last one ended. */
const PIECE = /(\(?0x[\dA-Fa-f]{4,16}\)?(?!\w))|(I\/O|and\/or|read\/write)(?![\p{L}\p{N}\\/])|([\p{L}\p{M}\p{N}_$'’-]+)|([\s.,:;()!?…]+)/uy;

/** What is kept of a message from its start: whole, or up to the first thing that could be a person's. */
function lead(text: string, first = true): string {
  for (const f of FIXED) {
    const known = f.exec(text)?.[0];
    if (known) return known.length === text.length ? text : known + unnamed(text.slice(known.length), false);
  }
  return unnamed(text, first);
}

/** `first`: its first word may have a capital, as a sentence begins with one. */
function unnamed(text: string, first: boolean): string {
  const named = NAMED.test(text.replace(/\b(?:I\/O|and\/or|read\/write)\b/g, ''));
  let at = 0;
  PIECE.lastIndex = 0;
  for (let m = PIECE.exec(text); m; m = PIECE.exec(text)) {
    const word = m[3];
    if (word) {
      const plain = word.toLowerCase().replace(/['’]/g, '');
      const mine = /^\d+$/.test(word) ? word.length <= 10 && COUNTED.test(text.slice(Math.max(0, m.index - 20), m.index))
        : KINDS.test(word) || (CAPITALS.test(word) && (!named || /^(?:JSON|SMILES|Parse|I)$/.test(word))) || ((first || word === word.toLowerCase()) && (named ? LEAD.has(word.toLowerCase()) : WORDS.has(plain)));
      if (!mine) break;
      first = false;
      if (CALLS.test(word)) { at = PIECE.lastIndex; break; }
    }
    at = PIECE.lastIndex;
  }
  if (at >= text.length) return text;
  // (why it failed, and what kind of file it was, are said in words of their own)
  const why = WHY.exec(text)?.[0] ?? '';
  at = Math.min(at, text.length - why.length);
  if (why && at + why.length === text.length) return text;
  let ending = '';
  for (const m of text.slice(at).matchAll(ENDING)) if (ENDINGS.has(m[1].toLowerCase())) ending = m[0].toLowerCase();
  const kept = text.slice(0, at).replace(/[\s….,:;(!?]{1,200}$/, (end) => (/^[:(]/.test(end) ? end.trimEnd() : ''));
  return `${kept}${kept ? ' ' : ''}…${ending}${why}`;
}

/** One line of a message as a report may carry it. */
function message(line: string, first = true): string {
  const panic = PANIC.exec(line);
  if (panic) return `panicked at ${panic[1]}:`;
  // (what the program put before a browser's error: "open files: TypeError: …")
  const said = /^([a-z][a-z -]{0,40}: )(?=(?:Uncaught |\(in promise\) )*[A-Za-z]{0,30}(?:Error|Exception): )/i.exec(line)?.[1] ?? '';
  const from = !said ? '' : (NAMED.test(line.slice(said.length)) ? said.toLowerCase().match(/[a-z-]+/g)!.every((w) => LEAD.has(w)) : lead(said) === said) ? said : '… ';
  const kind = KIND.exec(line.slice(said.length));
  if (!kind || !kind[2].split(':')[0].match(KINDS)) return lead(line, first);
  const before = from + kind[0], rest = line.slice(said.length + kind[0].length);
  if (/^(?:Type|Reference)/.test(kind[2])) {
    const spoken = SPOKEN.exec(rest);
    if (spoken) return `${before}${spoken[0]}${rest.length > spoken[0].length ? ' …' : ''}`;
    const property = PROPERTY.exec(rest);
    if (property) {
      const own = PROPERTIES.has(property[2]);
      return `${before}${property[1]}${own ? property[2] : '…'}${property[3]}${rest.length > property[0].length ? ' …' : ''}`;
    }
  }
  return before + lead(rest);
}

/**
 * Text of the log, or a message, as a report may carry it. Clean it first and cut it after: a message cut at
 * its start no longer shows what its rest is part of. A message's later lines go, but for the steps of a trace.
 */
export function forReport(s: string): string {
  const lines = s.split('\n'), log = lines.some((l) => HEAD.test(l));
  const out: string[] = [];
  // (a log cut at its start: what comes before its first whole entry is the rest of one)
  let starts = !log, panicked = false;
  // (where the entry's own head line is in `out`, and how long its time and level are: the line under it
  // may say what the report carries in place of its message)
  let headAt = -1, headLen = 0;
  for (const line of lines) {
    const head = HEAD.exec(line)?.[0] ?? '', step = head ? null : STEP.exec(line);
    const reported = head || headAt < 0 ? null : REPORTED.exec(line);
    if (reported) {
      out[headAt] = out[headAt].slice(0, headLen) + reported[1];
      headAt = -1;
      continue;
    }
    if (step) { out.push(`    at ${step[1] || step[2] || '(function)'} (${step[3]}:${step[4]}:${step[5]})`); starts = false; headAt = -1; continue; }
    if (head || starts) {
      const kept = message(line.slice(head.length), !panicked);
      headAt = head ? out.length : -1;
      headLen = head.length;
      out.push(head + kept);
      // (a panic's message is on the line after its place)
      starts = panicked = /^panicked at \S+:$/.test(kept);
    } else if (line.trim() && !/^\s*…$/.test(out[out.length - 1] ?? '')) { out.push('    …'); headAt = -1; }
    else if (!line.trim()) { out.push(''); headAt = -1; }
  }
  return out.join('\n');
}

/**
 * A command's id with nothing of the person's in it: what follows a ":" or a space (a label, a style's
 * name) and the ids of their own toolboxes are left off.
 */
export function commandWord(id: string): string {
  const word = id.replace(/[:\s][\s\S]*$/, '').replace(/^toolbox-own-[\s\S]*$/, 'toolbox-own');
  return /^[a-z][a-z0-9-]{0,59}$/.test(word) ? word : 'other';
}
