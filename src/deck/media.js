// Video and sound from files on slides (Insert > Slides > Video, Insert > Slides > Audio), as PowerPoint has them:
// trimmed at either end, faded in and out, started by themselves or by a click, looped,
// rewound, at a volume, a sound's icon hidden in the show or the sound carried on across slides.
// The rules here are pure (no screen), so they can be tested; the slide show plays them with the
// browser's own video and audio players (deck/playback.ts).
/** The files Insert > Slides > Video takes, by extension, with their types. */
export const VIDEO_TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
/** The files Insert > Slides > Audio takes. */
export const AUDIO_TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg' };
/** A video or sound file's type from its name, or null when it isn't one we take. */
export function mediaMime(name) {
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
    if (Object.hasOwn(VIDEO_TYPES, ext))
        return { mime: VIDEO_TYPES[ext], audio: false };
    if (Object.hasOwn(AUDIO_TYPES, ext))
        return { mime: AUDIO_TYPES[ext], audio: true };
    return null;
}
/** The extension a media type is saved with in a PowerPoint file. */
export const MEDIA_EXT = {
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
    'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'audio/ogg': 'ogg',
};
/** The part of the file that plays: from `start` to `end` seconds (end Infinity while its length isn't known). */
export function playWindow(m, length = m.length) {
    const start = Math.max(0, m.trimStart ?? 0);
    const end = length !== undefined && Number.isFinite(length) ? Math.max(start, length - Math.max(0, m.trimEnd ?? 0)) : Infinity;
    return { start, end };
}
/** The volume at `t` seconds into the file: its own volume, faded in after the start and out before the end. */
export function volumeAt(m, t, length = m.length) {
    if (m.mute)
        return 0;
    const v = Math.max(0, Math.min(1, m.vol ?? 1));
    const w = playWindow(m, length);
    let k = 1;
    if (m.fadeIn && m.fadeIn > 0)
        k = Math.min(k, Math.max(0, (t - w.start) / m.fadeIn));
    if (m.fadeOut && m.fadeOut > 0 && Number.isFinite(w.end))
        k = Math.min(k, Math.max(0, (w.end - t) / m.fadeOut));
    return v * Math.max(0, Math.min(1, k));
}
/** Named volumes, as PowerPoint's Volume menu. */
export const VOLUMES = [
    { name: 'Low', vol: 0.33 }, { name: 'Medium', vol: 0.66 }, { name: 'High', vol: 1 }, { name: 'Mute', vol: 1, mute: true },
];
/** A length as a clock with tenths: 75.25 → "1:15.3". */
export function mediaTime(s) {
    if (!Number.isFinite(s))
        return '–';
    // rounded to the tenth first, so 59.96 s is 1:00.0 and not 0:60.0
    const t = Math.round(Math.max(0, s) * 10) / 10;
    const m = Math.floor(t / 60);
    const r = t - m * 60;
    return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}
// ---------------------------------------------------------------- pictures for them (in the app)
/** A loudspeaker, as the picture a sound shows on the slide (PNG, 128 pixels). */
export function speakerPng() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    if (!g)
        return '';
    g.fillStyle = '#4a5562';
    g.beginPath();
    g.moveTo(18, 48);
    g.lineTo(42, 48);
    g.lineTo(72, 20);
    g.lineTo(72, 108);
    g.lineTo(42, 80);
    g.lineTo(18, 80);
    g.closePath();
    g.fill();
    g.strokeStyle = '#4a5562';
    g.lineWidth = 8;
    g.lineCap = 'round';
    for (const r of [20, 36]) {
        g.beginPath();
        g.arc(72, 64, r, -Math.PI / 4, Math.PI / 4);
        g.stroke();
    }
    try {
        return c.toDataURL('image/png');
    }
    catch {
        return '';
    }
}
/**
 * A video or sound kept as a data: URL, as a blob: URL for a player (`done` lets it go): a player
 * reads a blob as a file, where a data: URL of tens of megabytes is slow and some players stall
 * on it at 0:00. Anything else is given back as it is.
 */
export function playableUrl(src) {
    const m = /^data:([^;,]+)((?:;[^;,]*)*),/i.exec(src);
    if (!m || typeof URL.createObjectURL !== 'function')
        return { url: src, done: () => { } };
    try {
        const body = src.slice(m[0].length);
        // (a plain loop over the decoded text: many times quicker than Uint8Array.from with a
        // function for each byte, which took seconds for a video of tens of megabytes)
        let bytes;
        if (/;\s*base64\s*$/i.test(m[2])) {
            const bin = atob(body);
            bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++)
                bytes[i] = bin.charCodeAt(i);
        }
        else
            bytes = new TextEncoder().encode(decodeURIComponent(body));
        const url = URL.createObjectURL(new Blob([bytes], { type: m[1] }));
        return { url, done: () => URL.revokeObjectURL(url) };
    }
    catch {
        return { url: src, done: () => { } };
    }
}
/**
 * The picture a video shows on the slide when its first frame can't be read here (a format this
 * system can't play): a dark frame with a play mark, so it still looks like a video (PNG).
 */
export function filmPng(w = 640, h = 360) {
    const k = 160 / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.max(16, Math.round(w * k));
    c.height = Math.max(16, Math.round(h * k));
    const g = c.getContext('2d');
    if (!g)
        return '';
    g.fillStyle = '#20262e';
    g.fillRect(0, 0, c.width, c.height);
    const r = Math.min(c.width, c.height) * 0.22, cx = c.width / 2, cy = c.height / 2;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.moveTo(cx - r * 0.6, cy - r);
    g.lineTo(cx + r, cy);
    g.lineTo(cx - r * 0.6, cy + r);
    g.closePath();
    g.fill();
    try {
        return c.toDataURL('image/png');
    }
    catch {
        return '';
    }
}
/**
 * What a video file holds: its size in pixels, its length in seconds and a picture of its first
 * frame (PNG), from the browser's own player. Null when this system can't play it.
 */
export function probeVideo(src) {
    const { url, done: release } = playableUrl(src);
    return new Promise((resolve) => {
        const v = document.createElement('video');
        v.muted = true;
        v.preload = 'auto';
        v.playsInline = true;
        let done = false;
        const finish = (r) => { if (!done) {
            done = true;
            v.removeAttribute('src');
            v.load();
            resolve(r);
        } };
        const timer = window.setTimeout(() => finish(null), 15000);
        v.addEventListener('error', () => { clearTimeout(timer); finish(null); });
        // the first frame (a seek a little in, as some files show nothing at 0 exactly), once it is decoded
        v.addEventListener('loadeddata', () => { v.currentTime = Math.min(0.05, (v.duration || 0) / 2); });
        v.addEventListener('seeked', () => {
            clearTimeout(timer);
            const w = v.videoWidth || 640, h = v.videoHeight || 360;
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            let poster = '';
            try {
                c.getContext('2d')?.drawImage(v, 0, 0, w, h);
                poster = c.toDataURL('image/png');
            }
            catch { /* no picture: grey */ }
            finish({ w, h, length: Number.isFinite(v.duration) ? v.duration : 0, poster });
        });
        v.src = url;
    }).finally(release);
}
/** A sound file's length in seconds (0 when it can't be read here). */
export function probeAudio(src) {
    const { url, done: release } = playableUrl(src);
    return new Promise((resolve) => {
        const a = document.createElement('audio');
        a.preload = 'metadata';
        const timer = window.setTimeout(() => resolve(0), 10000);
        a.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(Number.isFinite(a.duration) ? a.duration : 0); });
        a.addEventListener('error', () => { clearTimeout(timer); resolve(0); });
        a.src = url;
    }).finally(release);
}
