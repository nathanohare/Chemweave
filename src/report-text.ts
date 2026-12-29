// What a problem report says of errors: other people read it, and an error's message can repeat what
// a person typed or opened. So a message is not searched for what to take out: only what is known to be
// the program's own is let through (the words below, the kinds of error, places in the program), and
// everything else becomes "…". A name, a file, a structure or a sentence from a document can't get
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
const COUNTED = /(?:position|line|column|code|status|length|index|depth|HTTP|offset)[ :=]+$/i;

/** One piece of a message: a place in the program, a name in its code, a word, a number, or a mark. */
const PIECE = /([\w-]+\.(?:rs|m?js|ts):\d+(?::\d+)?)(?![\w.])|(0x[\dA-Fa-f]{4,16})(?!\w)|((?:reading|setting|evaluating) '[a-z_$][\w$.]{0,60}'|[a-z_$][\w$.]{0,60}(?= is not (?:a function|defined|iterable|a constructor)))|(\.[A-Za-z][A-Za-z\d]{1,5})(?![\p{L}\p{N}_.])|(I\/O|[\p{L}\p{M}\p{N}_$'’-]+)|(\s+)|([.,:;()!?…])|([^\s])/gu;

/** The start of a log's line: the time and the level, or a session's heading. */
const HEAD = /^(?:=== Started [\d: -]{19}(?:, Version [\w. ()-]{1,40})? ===$|=== [\d: -]{19}: (?:ended by Windows closing|last heard from before it stopped without closing) ===$|[\d: -]{19} (?:ERROR|WARNING|INFO|NOTE)(?: \(×\d+\))?(?: \(desktop app\))? )/;
/** A step of a stack trace, as Chromium and WebKit write them: the function, the program's file and the place in it. */
const STEP = /^\s*(?:at (?:async )?(?:new )?(?:([\w$.<>]{1,80}) (?:\[as [\w$]+\] )?)?\(?|([\w$.<>/]{0,80})@)(?:[^\s()]*\/)?([\w-]{1,60}(?:\.[\w-]{1,20})?\.(?:m?js|ts|wasm)):(\d+):(\d+)\)?$/;

function message(text: string): string {
  const own = /\b(?:Type|Reference)Error\b/.test(text);
  let out = '';
  for (const m of text.matchAll(PIECE)) {
    const [all, place, hex, code, ending, word, space, mark] = m;
    if (place || hex) out += all;
    // (a name in the program's code, where the browser is the one speaking of it)
    else if (code && own) out += code;
    else if (ending && ENDINGS.has(ending.slice(1).toLowerCase())) out += `…${ending}`;
    else if (word && (KINDS.test(word) || WORDS.has(word.toLowerCase().replace(/['’]/g, '')))) out += word;
    else if (word && /^\d{1,9}$/.test(word) && COUNTED.test(out)) out += word;
    else if (space || mark) out += all;
    else out += '…';
  }
  // (what was left out is one "…", however many words it was)
  return out.replace(/…(?:[\s….,;()!?]*…)+/g, '…');
}

/** Text of the log as a report may carry it. */
export function forReport(s: string): string {
  return s.split('\n').map((line) => {
    const step = STEP.exec(line);
    if (step) return `    at ${step[1] || step[2] || '(function)'} (${step[3]}:${step[4]}:${step[5]})`;
    const head = HEAD.exec(line)?.[0] ?? '';
    return head + message(line.slice(head.length));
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
