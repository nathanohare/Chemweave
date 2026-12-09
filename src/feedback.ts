// Help > Send Feedback: a comment, idea or problem written in the program. Send passes it to the
// feedback relay (feedback-relay/worker.js), which files it as an issue for the sender, so no GitHub
// account is needed; the sender picks whether only the Chemweave team or everyone can read it.
// It can also be opened as a new issue on GitHub (the person's own browser, to check and submit),
// put in an email, or copied as plain text.

export const REPO_URL = 'https://github.com/nathanohare/Chemweave';
/**
 * The feedback relay's address (a Cloudflare Worker, see feedback-relay/README.md). Empty turns
 * Send off: the window then offers Open on GitHub as its main button, as before. A build can point
 * it elsewhere with VITE_FEEDBACK_RELAY.
 */
export const RELAY_URL: string = (import.meta.env?.VITE_FEEDBACK_RELAY as string | undefined) ?? 'https://chemweave-feedback.chemweave.workers.dev';
/** Where Email… addresses the message; empty leaves the To line for the person to fill in. */
export const FEEDBACK_EMAIL = '';
/** The user guide on the web: the GitHub wiki, built from docs/ (scripts/build-wiki.mjs). */
export const GUIDE_URL = `${REPO_URL}/wiki`;

export type FeedbackKind = 'idea' | 'problem' | 'comment';

export const KIND_NAMES: Record<FeedbackKind, string> = {
  idea: 'Feature request',
  problem: 'Problem (bug)',
  comment: 'Comment or question',
};

/** What a title starts with, so the kinds sort themselves on GitHub. */
const KIND_TAG: Record<FeedbackKind, string> = { idea: 'Feature', problem: 'Bug', comment: 'Feedback' };

export interface Feedback {
  kind: FeedbackKind;
  title: string;
  details: string;
  /** For a problem: what was done, step by step, so it can be made to happen again. */
  steps?: string;
  /** The program's version, the computer and the mode, when the person leaves them in. */
  about?: Record<string, string>;
  /** What the program wrote down about an error (src/diagnostics.ts), when the person leaves it in. */
  extra?: string;
}

export interface Issue { title: string; body: string }

/** The issue's title and text, in Markdown (GitHub shows it formatted; it reads fine as plain text too). */
export function feedbackIssue(f: Feedback): Issue {
  const title = `[${KIND_TAG[f.kind]}] ${f.title.trim() || firstWords(f.details) || KIND_NAMES[f.kind]}`;
  const parts: string[] = [];
  const details = f.details.trim();
  parts.push(`**${KIND_NAMES[f.kind]}**`, '', details || '_(no details given)_');
  if (f.kind === 'problem' && f.steps?.trim()) parts.push('', '**Steps to make it happen**', '', f.steps.trim());
  if (f.extra?.trim()) parts.push('', '**Error details**', '', '```', f.extra.trim().replace(/```/g, '``\u200b`'), '```');
  const about = Object.entries(f.about ?? {}).filter(([, v]) => v);
  if (about.length) parts.push('', '**About Chemweave**', '', ...about.map(([k, v]) => `- ${k}: ${v}`));
  parts.push('', '_Sent from Chemweave (Help ▸ Send Feedback)._');
  return { title, body: parts.join('\n') };
}

/** The first few words of the details, for a title when none was typed. */
function firstWords(s: string, max = 60): string {
  const line = s.trim().split(/\r?\n/)[0] ?? '';
  if (line.length <= max) return line;
  // (never between the two halves of a surrogate pair: the title goes into an address, and encodeURIComponent throws on half of one)
  const cut = cutAt(line, max);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 30 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

let graphemes: Intl.Segmenter | null | undefined;

/**
 * The first `n` UTF-16 code units of `s` or fewer, never cut in the middle of a character: where
 * the browser can tell (Intl.Segmenter), not inside a character made of several, such as a family
 * emoji joined with zero-width joiners or a letter with its accents; else not between the two
 * halves of a surrogate pair (encodeURIComponent throws on one).
 */
export function cutAt(s: string, n: number): string {
  if (s.length <= n) return s;
  const t = s.slice(0, n);
  const half = /[\uD800-\uDBFF]$/.test(t) ? t.slice(0, -1) : t;
  if (graphemes === undefined) graphemes = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const at = graphemes?.segment(s).containing(n)?.index;
  // (a single character longer than `n`: cut as before, between whole code points)
  return at === undefined || at === 0 ? half : s.slice(0, at);
}

/**
 * Text with each half of a surrogate pair standing alone replaced by U+FFFD, so it can be encoded
 * (String.prototype.toWellFormed where the browser has it; by hand on older ones, such as Safari 15).
 */
export function wholeChars(s: string): string {
  const own = (s as { toWellFormed?: () => string }).toWellFormed;
  if (typeof own === 'function') return own.call(s);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { out += s[i] + s[i + 1]; i++; } else out += '\uFFFD';
    } else if (c >= 0xdc00 && c <= 0xdfff) out += '\uFFFD';
    else out += s[i];
  }
  return out;
}

/**
 * The address of GitHub's New Issue page with the title and text filled in. Browsers and GitHub
 * refuse very long addresses, so text past `maxLength` characters is cut, with a note saying so
 * (`cut` is then true, and the window offers to copy the whole text to paste in instead).
 */
export function issueUrl(issue0: Issue, maxLength = 7000): { url: string; cut: boolean } {
  // (half of a surrogate pair anywhere, as pasted text can hold, would make encodeURIComponent throw)
  const issue = { title: wholeChars(issue0.title), body: wholeChars(issue0.body) };
  const base = `${REPO_URL}/issues/new?title=${encodeURIComponent(issue.title)}&body=`;
  const full = base + encodeURIComponent(issue.body);
  if (full.length <= maxLength) return { url: full, cut: false };
  const note = '\n\n_(The text was too long to send this way and was cut here: paste the full text from Chemweave over this.)_';
  const room = maxLength - base.length - encodeURIComponent(note).length;
  // cut by characters until the encoded text fits (encoding can make one character up to 12 long)
  let body = issue.body;
  let lo = 0, hi = body.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encodeURIComponent(cutAt(body, mid)).length <= room) lo = mid; else hi = mid - 1;
  }
  // (never between the two halves of a surrogate pair)
  body = cutAt(body, lo);
  return { url: base + encodeURIComponent(body + note), cut: true };
}

/** The feedback as plain text, to paste into an email or message. */
export function feedbackText(issue: Issue): string {
  return `${issue.title}\n\n${issue.body.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^_(.*)_$/gm, '$1')}\n`;
}

/**
 * The computer the program is running on, in a few words (from the browser's description of
 * itself). `touchPoints` is navigator.maxTouchPoints: an iPad asking for desktop websites (Safari's
 * default) describes itself as a Mac, and only its touch screen tells it apart.
 */
export function computerName(userAgent: string, touchPoints = 0): string {
  if (/Windows NT 10/.test(userAgent)) return 'Windows 10 or 11';
  if (/Windows/.test(userAgent)) return 'Windows';
  // (an iPhone or iPad says "like Mac OS X", so it is looked for before macOS)
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'iOS';
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return 'iOS';
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macOS';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Linux/.test(userAgent)) return 'Linux';
  return 'unknown';
}

/** Who can read a report sent through the relay. */
export type Visibility = 'private' | 'public';

export interface Picture { name: string; type: string; /** base64, without the data: prefix */ data: string }

/** What Send passes to the relay. */
export interface RelayReport {
  kind: FeedbackKind;
  visibility: Visibility;
  title: string;
  body: string;
  email?: string;
  picture?: Picture;
}

/** The largest picture the relay takes (bytes). */
export const PICTURE_LIMIT = 3_000_000;

/** A data: URL as a picture to send, or null when it isn't one the relay takes. */
export function pictureFromDataUrl(url: string, name: string): Picture | null {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(url);
  if (!m || m[2].length * 0.75 > PICTURE_LIMIT) return null;
  return { name, type: m[1], data: m[2] };
}

/** The report for the relay: the same title and text as the GitHub issue. */
export function relayReport(f: Feedback, visibility: Visibility, email?: string, picture?: Picture | null): RelayReport {
  const { title, body } = feedbackIssue(f);
  return { kind: f.kind, visibility, title, body, ...(email?.trim() ? { email: email.trim() } : {}), ...(picture ? { picture } : {}) };
}

/**
 * What the relay answered: the report's number, and its page when it is public. `contact: false`:
 * the report was filed but the email left for a reply could not be saved; `cut: true`: the text was
 * over the relay's limit and was shortened (the issue says so).
 */
export interface Sent { number: number; visibility: Visibility; url?: string; contact?: false; cut?: true }

/**
 * Send a report through the relay. Throws an Error whose message can be shown as it is (the relay's
 * own words when it refused the report, or a plain one when it couldn't be reached).
 */
export async function sendReport(report: RelayReport, relay = RELAY_URL, fetcher: typeof fetch = fetch, timeoutMs = 30000): Promise<Sent> {
  if (!relay) throw new Error('Sending from the app isn’t set up yet. Use Open on GitHub or Copy Text.');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  let res: Response;
  let out: Partial<Sent> & { error?: string } = {};
  try {
    res = await fetcher(`${relay.replace(/\/$/, '')}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chemweave': '1' },
      body: JSON.stringify(report),
      signal: stop.signal,
    });
    // (the time limit covers the answer's text too: one that stalls after its first bytes ends here)
    try { out = await res.json() as typeof out; } catch { if (stop.signal.aborted) throw new Error('timed out'); }
  } catch {
    throw new Error(stop.signal.aborted
      ? 'Couldn’t send (the feedback service didn’t answer in time). Your text is kept: try again, or Copy Text to send it another way.'
      : 'Couldn’t send (no internet connection?). Your text is kept: try again, or Copy Text to send it another way.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || typeof out.number !== 'number') throw new Error(out.error || `Couldn’t send (the feedback service answered ${res.status}). Your text is kept: try again later, or Copy Text.`);
  return { number: out.number, visibility: out.visibility === 'public' ? 'public' : 'private', url: out.url, ...(out.contact === false ? { contact: false as const } : {}), ...(out.cut === true ? { cut: true as const } : {}) };
}

/** A mailto: address with the feedback filled in (long text is cut, as mail programs refuse very long addresses). */
export function mailUrl(issue0: Issue, to = FEEDBACK_EMAIL, maxLength = 1800): string {
  const issue = { title: wholeChars(issue0.title), body: wholeChars(issue0.body) };
  const text = feedbackText(issue).split('\n').slice(2).join('\n');
  const base = `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(issue.title)}&body=`;
  let body = text;
  while (body && (base + encodeURIComponent(body)).length > maxLength) body = cutAt(body, Math.floor(body.length * 0.9));
  if (body.length < text.length) body = `${body.trimEnd()}\n\n(cut short: use Copy Text in Chemweave for the rest)`;
  return base + encodeURIComponent(body);
}

/** The largest side, in pixels, of the page picture a report can carry. */
export const PAGE_PICTURE_SIDE = 2000;

/**
 * The resolution to make the page picture at, for a drawing whose larger side is `side` points:
 * up to 144 dpi, and never more than PAGE_PICTURE_SIDE pixels a side, however big the drawing.
 */
export function pagePictureDpi(side: number): number {
  // (a pixel short, so rounding the canvas size up never passes the limit)
  return side > 0 ? Math.min(144, ((PAGE_PICTURE_SIDE - 1) / side) * 72) : 96;
}
