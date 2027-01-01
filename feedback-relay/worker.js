// Chemweave feedback relay: a Cloudflare Worker that takes a report from Help ▸ Send Feedback
// and files it as a GitHub issue for the sender, so testers need no GitHub account.
//
// The sender picks who can read it: "private" files it in PRIVATE_REPO (only the team can read
// it), "public" files it in PUBLIC_REPO (the project's public issues). An email address left for a
// reply never appears on a public issue: it goes into a private note in PRIVATE_REPO that links to
// the public one. Pictures for private reports are committed to PRIVATE_REPO; pictures for public
// reports are kept here (in the FEEDBACK_KV store) and served from /img/<id>, so the public repo
// doesn't grow.
//
// Settings (wrangler.toml / Cloudflare dashboard):
//   GITHUB_TOKEN  secret: fine-grained token, both repos, Issues + Contents read and write
//   PUBLIC_REPO   e.g. nathanohare/Chemweave
//   PRIVATE_REPO  e.g. nathanohare/Chemweave-feedback
//   PAUSED        "1" turns sending off (the app then offers Copy Text and GitHub instead)
//   PER_HOUR      most reports one computer may send in an hour (default 5)
//   APP_ORIGINS   other web addresses Chemweave is served from, with commas (default none)
//   FEEDBACK_KV   KV namespace binding: rate counts and public pictures

const LIMITS = { title: 200, body: 30000, email: 200, picture: 3_000_000 /* bytes after decoding */ };
const KINDS = new Set(['idea', 'problem', 'comment']);
// (a Map, so a type such as "toString" or "constructor" is not found on the way up an object's prototype)
const PICTURE_TYPES = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'], ['image/webp', 'webp']]);
/** The most a request may carry: a picture (as base64), the text, and some room for the rest. */
const MAX_REQUEST = LIMITS.picture * 1.4 + LIMITS.body * 4 + 10_000;
const CUT_NOTE = `\n\n[The rest of this report was cut: it was longer than ${LIMITS.body.toLocaleString('en-US')} characters.]`;

const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Chemweave',
  'Access-Control-Max-Age': '86400',
};

const APP_ORIGINS = new Set([
  'http://localhost:5173',
  'https://nathanohare.github.io',
  'tauri://localhost',
  'http://tauri.localhost',
]);

function cors(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = allowedOrigin(origin, env);
  return { ...CORS_HEADERS, 'Vary': 'Origin', ...(allowed && origin ? { 'Access-Control-Allow-Origin': origin } : {}) };
}

function allowedOrigin(origin, env) {
  if (!origin) return true;
  // (typed by hand: a browser's Origin is in lower case and has no slash at the end)
  const extra = String(env.APP_ORIGINS ?? '').split(',').map((x) => x.trim().toLowerCase().replace(/\/$/, '')).filter(Boolean);
  return APP_ORIGINS.has(origin) || extra.includes(origin);
}

function reply(request, env, status, data, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(request, env), ...headers } });
}
const refuse = (request, env, status, error) => reply(request, env, status, { error });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
    if (request.method === 'GET' && url.pathname.startsWith('/img/')) return picture(url.pathname.slice(5), env);
    if (request.method === 'GET' && url.pathname === '/') return reply(request, env, 200, { ok: true, paused: env.PAUSED === '1' });
    if (request.method !== 'POST' || url.pathname !== '/feedback') return refuse(request, env, 404, 'Not found.');
    try {
      return await feedback(request, env);
    } catch (e) {
      // the failing step (e.g. "GitHub 401: Bad credentials") goes to the Worker's log
      // (Cloudflare dashboard ▸ Workers ▸ Logs, or `wrangler tail`), never back to the sender
      console.error(e);
      return refuse(request, env, 502, 'The report couldn’t be filed just now. Try again later, or use Copy Text.');
    }
  },
};

async function feedback(request, env) {
  if (!allowedOrigin(request.headers.get('Origin'), env)) return refuse(request, env, 403, 'Reports can only be sent from Chemweave.');
  if (env.PAUSED === '1') return refuse(request, env, 503, 'Sending from the app is turned off for now. Use Copy Text or Open on GitHub instead.');
  // set-up problems, said plainly so whoever set it up can see what is missing
  const missing = ['GITHUB_TOKEN', 'PUBLIC_REPO', 'PRIVATE_REPO', 'FEEDBACK_KV'].filter((k) => !env[k]);
  if (missing.length) return reply(request, env, 503, { error: 'The feedback service isn’t fully set up yet. Use Copy Text or Open on GitHub for now.', setup: `missing: ${missing.join(', ')}` });
  if (request.headers.get('X-Chemweave') !== '1') return refuse(request, env, 400, 'Reports can only be sent from Chemweave.');
  const read = await readBody(request, MAX_REQUEST);
  if (read.tooLarge) return refuse(request, env, 413, 'This report is too large. Try a smaller picture.');
  let r;
  try { r = JSON.parse(read.text); } catch { return refuse(request, env, 400, 'The report couldn’t be read.'); }
  const v = check(r);
  if (typeof v === 'string') return refuse(request, env, 400, v);
  if (v.trap) return reply(request, env, 200, { number: 0, visibility: v.visibility }); // filled-in hidden field: quietly drop it

  // a few reports per computer per hour
  const perHour = Number(env.PER_HOUR ?? 5);
  if (!(await takeTurn(env.FEEDBACK_KV, request.headers.get('CF-Connecting-IP') ?? 'unknown', perHour))) {
    return refuse(request, env, 429, `That’s ${perHour} reports from this computer in the last hour. Please wait a while and send again.`);
  }

  const gh = github(env.GITHUB_TOKEN);
  const isPublic = v.visibility === 'public';
  // (a public picture keeps only what it shows)
  const shown = v.picture && isPublic ? pixelsOnly(fromBase64(v.picture.data)) : null;
  if (v.picture && isPublic && !shown) return refuse(request, env, 400, 'The picture couldn’t be read.');
  const repo = isPublic ? env.PUBLIC_REPO : env.PRIVATE_REPO;
  const id = crypto.randomUUID();

  let body = v.body;
  if (v.picture) {
    const link = isPublic ? await keepPublicPicture(env, id, v.picture.type, shown, new URL(request.url).origin)
      : await commitPicture(gh, env.PRIVATE_REPO, id, v.picture);
    body += `\n\n**Picture**\n\n![Picture](${link})`;
  }
  if (!isPublic && v.email) body += `\n\n**Reply to:** ${v.email}`;

  const issue = await gh.issue(repo, v.title, body, ['from-app', LABEL[v.kind]]);
  let contact = true;
  if (isPublic && v.email) {
    // The public issue exists now, so a failure here must not fail the request: the sender would
    // send again and the report would be filed twice. It goes to the Worker's log instead.
    try {
      await gh.issue(env.PRIVATE_REPO, `Contact for ${repo}#${issue.number}`,
        `The sender of ${issue.html_url} left an email for a reply: ${v.email}\n\n(Kept here so it isn’t shown publicly.)`, ['contact']);
    } catch (e) {
      console.error(e);
      contact = false;
    }
  }
  return reply(request, env, 200, { number: issue.number, visibility: v.visibility, url: isPublic ? issue.html_url : undefined, ...(contact ? {} : { contact: false }), ...(v.cut ? { cut: true } : {}) });
}

/**
 * The request's text, read in pieces so that a request with no Content-Length (chunked) can't get
 * past the size limit: reading stops, and the request is refused, once `max` bytes are passed.
 */
export async function readBody(request, max) {
  const said = request.headers.get('Content-Length');
  if (said !== null && Number(said) > max) return { tooLarge: true, text: '' };
  if (!request.body) return { tooLarge: false, text: '' };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => {}); return { tooLarge: true, text: '' }; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return { tooLarge: false, text: new TextDecoder().decode(all) };
}

/**
 * Whether this computer may send another report this hour. Workers KV can't add to a count in one
 * step, so reading a count and writing it back lets requests that arrive together all pass. Each
 * request instead writes a claim of its own (the keys sort by time), lists the claims and goes
 * ahead only if its own is among the first `perHour`; otherwise it takes its claim back. A count
 * kept beside them only turns away the senders who are plainly over, cheaply, so refused requests
 * don't use up KV writes. (KV lists can lag by up to a minute between Cloudflare's data centres:
 * when a request's own claim is not listed and fewer claims than the limit are, the list is read
 * once more after a short wait, so claims written at the same moment are seen before the
 * decision. A list that still lags then lets the request through, so a lone first report is
 * never refused; requests from one address landing in different data centres at once can
 * still exceed the limit by a few, and a hard limit needs a Durable Object.) `wait` is the
 * pause (milliseconds), replaced in tests.
 */
export async function takeTurn(kv, ip, perHour, wait = (ms) => new Promise((done) => setTimeout(done, ms))) {
  const hour = Math.floor(Date.now() / 3_600_000);
  const count = `rate:${ip}:${hour}`;
  const used = Number((await kv.get(count)) ?? 0);
  if (used >= perHour) return false;
  const prefix = `claim:${ip}:${hour}:`;
  const mine = `${prefix}${String(Date.now()).padStart(15, '0')}:${crypto.randomUUID()}`;
  await kv.put(mine, '1', { expirationTtl: 3700 });
  let { keys } = await kv.list({ prefix, limit: perHour });
  // (a list can lag behind a write, so this request's own claim may be missing from it: the claims
  // before it then still decide, and it goes ahead when they are fewer than the limit; with room
  // left, the list is read once more first, for claims made at the same moment)
  let listed = keys.some((k) => k.name === mine);
  if (!listed && keys.length < perHour) {
    await wait(300);
    ({ keys } = await kv.list({ prefix, limit: perHour }));
    listed = keys.some((k) => k.name === mine);
  }
  if (!listed && keys.length >= perHour) {
    await kv.delete(mine);
    return false;
  }
  // (never fewer than the count read plus this one: the list may have left out a claim)
  await kv.put(count, String(Math.max(used + 1, keys.length + (listed ? 0 : 1))), { expirationTtl: 3700 });
  return true;
}

const LABEL = { idea: 'enhancement', problem: 'bug', comment: 'question' };

/** The report, checked and tidied, or what is wrong with it. */
export function check(r) {
  if (!r || typeof r !== 'object') return 'The report is empty.';
  const str = (x) => (typeof x === 'string' ? x : '');
  const kind = KINDS.has(r.kind) ? r.kind : 'comment';
  const visibility = r.visibility === 'public' ? 'public' : 'private';
  const flat = str(r.title).replace(/\s+/g, ' ').trim();
  const title = flat.length > LIMITS.title ? `${flat.slice(0, LIMITS.title - 1).trimEnd()}…` : flat;
  // text past the limit is cut, and the issue says so (never a silent cut)
  const cut = str(r.body).length > LIMITS.body;
  const body = cut ? str(r.body).slice(0, LIMITS.body - CUT_NOTE.length) + CUT_NOTE : str(r.body);
  if (!title && !body.trim()) return 'Write a title or a few words first.';
  let email = str(r.email).trim();
  if (email.length > LIMITS.email || (email && !/^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(email))) return 'That email address doesn’t look right.';
  let picture = null;
  if (r.picture) {
    const type = str(r.picture.type);
    const data = str(r.picture.data);
    if (!PICTURE_TYPES.has(type)) return 'Pictures can be PNG, JPEG, GIF or WebP.';
    // (size first: a long string is not tested; then whole base64, groups of four with the last padded, by a check that takes time in step with the length; else atob throws after the report counted against the hour's limit)
    if (data.length * 0.75 > LIMITS.picture) return 'The picture is too large (3 MB at most).';
    if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return 'The picture couldn’t be read.';
    // (the name a copy of the app sends with it is not used: it can say whose it is)
    picture = { type, data };
  }
  return { kind, visibility, title: title || 'Feedback from the app', body, email, picture, cut, trap: !!str(r.website) };
}

function github(token) {
  const call = async (method, path, data) => {
    const res = await fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'chemweave-feedback-relay',
        'Content-Type': 'application/json',
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const out = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, out };
  };
  return {
    async issue(repo, title, body, labels) {
      let r = await call('POST', `/repos/${repo}/issues`, { title, body, labels });
      // labels the token may not create: file it without them rather than lose the report
      if (!r.ok && r.status === 422) r = await call('POST', `/repos/${repo}/issues`, { title, body });
      if (!r.ok) throw new Error(`GitHub ${r.status} filing an issue in ${repo}: ${r.out?.message ?? ''}`);
      return r.out;
    },
    async put(repo, path, base64, message) {
      const r = await call('PUT', `/repos/${repo}/contents/${path}`, { message, content: base64 });
      if (!r.ok) throw new Error(`GitHub ${r.status} saving the picture in ${repo}: ${r.out?.message ?? ''}`);
      return r.out;
    },
  };
}

async function commitPicture(gh, repo, id, p) {
  const month = new Date().toISOString().slice(0, 7);
  const path = `pictures/${month}/${id}.${PICTURE_TYPES.get(p.type)}`;
  const out = await gh.put(repo, path, p.data, `Picture for a report from the app`);
  // the file's page with ?raw=true shows the picture to anyone signed in who can read the repo
  return `${out.content?.html_url ?? `https://github.com/${repo}/blob/main/${path}`}?raw=true`;
}

async function keepPublicPicture(env, id, type, bytes, origin) {
  await env.FEEDBACK_KV.put(`img:${id}`, bytes, { metadata: { type } });
  return `${origin}/img/${id}`;
}

function fromBase64(data) {
  const text = atob(data), out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** The chunks of a PNG that say how it looks: all others (text, dates, Exif) are left out. */
const PNG_KEPT = new Set(['IHDR', 'PLTE', 'IDAT', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
/** The most pieces a picture may be in (a file made of tiny ones would only cost time). */
const MAX_PIECES = 20_000;
const named = (b, at, name) => [...name].every((c, i) => b[at + i] === c.charCodeAt(0));

/** How a photo was held (1 to 8), from the Exif between two places of a JPEG; 1 (upright) when it doesn't say. */
function heldAs(b, from, to) {
  const tiff = from + 10;
  if (!named(b, from + 4, 'Exif') || tiff + 8 > to) return 1;
  const v = new DataView(b.buffer, b.byteOffset + tiff, to - tiff), little = b[tiff] === 0x49;
  const list = v.getUint32(4, little);
  if (list + 2 > v.byteLength) return 1;
  for (let i = 0, at = list + 2; i < v.getUint16(list, little) && at + 12 <= v.byteLength; i++, at += 12) {
    if (v.getUint16(at, little) === 0x0112) { const n = v.getUint16(at + 8, little); return n >= 1 && n <= 8 ? n : 1; }
  }
  return 1;
}

/**
 * A JPEG or PNG with only what it takes to show it, written anew: no Exif (but for how a photo was held), text,
 * comment, small copy of itself or anything after its end. Null when it is no picture. The app draws a picture again
 * before sending it; this is for copies of the app from before it did. A GIF or WebP is kept as it is.
 */
export function pixelsOnly(b) {
  // (never longer than it was, but for an end it lacked and the 36 bytes of how it was held)
  const out = new Uint8Array(b.length + 64);
  let size = 0, pieces = 0;
  const write = (bytes) => { out.set(bytes, size); size += bytes.length; };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 8 && view.getUint32(0) === 0x89504e47) {
    write(b.subarray(0, 8));
    for (let at = 8; at + 12 <= b.length;) {
      const end = at + 12 + view.getUint32(at), name = String.fromCharCode(...b.subarray(at + 4, at + 8));
      if (end > b.length || name === 'IEND') break;
      if (++pieces > MAX_PIECES) return null;
      if (PNG_KEPT.has(name)) write(b.subarray(at, end));
      at = end;
    }
    write(PNG_END);
    return out.slice(0, size);
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    write([0xff, 0xd8]);
    let held = 1;
    for (let at = b.indexOf(0xff, 2); at >= 0 && at + 4 <= b.length;) {
      const m = b[at + 1];
      if (m === 0xd9) break;
      // (padding, and marks with nothing after them)
      if (m === 0xff || m <= 1 || (m >= 0xd0 && m <= 0xd8)) { at = b.indexOf(0xff, at + 1); continue; }
      const after = at + 2 + view.getUint16(at + 2);
      if (after > b.length) break;
      if (++pieces > MAX_PIECES) return null;
      let end = after;
      // (the picture's data follows the start of a scan, up to the next marker)
      if (m === 0xda) {
        for (end = b.indexOf(0xff, after); end >= 0 && (b[end + 1] === 0 || b[end + 1] === 0xff || (b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7)); end = b.indexOf(0xff, end + 1));
        if (end < 0) end = b.length;
      }
      if (m === 0xe0 && named(b, at + 4, 'JFIF') && after >= at + 18) write([0xff, 0xe0, 0, 16, ...b.subarray(at + 4, at + 16), 0, 0]);
      else if (m === 0xe1 && held === 1) {
        held = heldAs(b, at, after);
        if (held !== 1) write([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, held, 0, 0, 0, 0, 0, 0]);
      } else if ((m >= 0xc0 && m <= 0xcf) || (m >= 0xda && m <= 0xdd) || (m === 0xee && named(b, at + 4, 'Adobe'))) write(b.subarray(at, end));
      at = b.indexOf(0xff, end);
    }
    write([0xff, 0xd9]);
    return out.slice(0, size);
  }
  return named(b, 0, 'GIF8') || named(b, 8, 'WEBP') ? b : null;
}

async function picture(id, env) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const { value, metadata } = await env.FEEDBACK_KV.getWithMetadata(`img:${id}`, { type: 'arrayBuffer' });
  // (cleaned here too: some were kept as they came, before the relay cleaned them)
  const shown = value && pixelsOnly(new Uint8Array(value));
  if (!shown) return new Response('Not found', { status: 404 });
  return new Response(shown, { headers: { 'Content-Type': metadata?.type ?? 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
