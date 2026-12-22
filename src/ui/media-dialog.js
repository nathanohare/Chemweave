// The Playback window for a video or sound on a slide (double-click it, or Playback… in the
// right-hand panel), as PowerPoint's Playback tab: trim it (type the times, or play it and set
// the start or end where it is), fade it in and out, its volume, when it starts in the show, and
// whether it loops, rewinds, fills the screen, hides its icon or plays on across slides.
import { VOLUMES, mediaTime, playWindow, playableUrl } from '../deck/media';
import { addInfo } from './info-tip';
/** Resolves with the media's new settings, or null when cancelled. */
export function editMedia(m) {
    return new Promise((resolve) => {
        const d = document.createElement('dialog');
        d.className = 'ask media-dialog';
        d.setAttribute('aria-label', m.audio ? 'Audio Playback' : 'Video Playback');
        const h = document.createElement('h2');
        h.textContent = m.audio ? 'Audio Playback' : 'Video Playback';
        const player = document.createElement(m.audio ? 'audio' : 'video');
        player.controls = true;
        player.preload = 'auto';
        // (a blob: URL: a long video kept as a data: URL stayed black at 0:00)
        const file = playableUrl(m.src);
        player.src = file.url;
        player.className = 'md-player';
        const length = () => (Number.isFinite(player.duration) && player.duration > 0 ? player.duration : m.length ?? 0);
        const row = (label, control, help, extra) => {
            const r = document.createElement('label');
            r.className = 'ask-row';
            const span = document.createElement('span');
            span.textContent = label;
            r.append(span, control);
            if (extra)
                r.append(extra);
            if (help)
                r.title = help;
            return r;
        };
        const num = (v, step = 0.1) => {
            const i = document.createElement('input');
            i.type = 'number';
            i.min = '0';
            i.step = String(step);
            i.value = String(+(v ?? 0).toFixed(2));
            i.style.width = '6em';
            return i;
        };
        const check = (label, on, help) => {
            const r = document.createElement('label');
            r.className = 'ask-row ask-check';
            const i = document.createElement('input');
            i.type = 'checkbox';
            i.checked = on;
            r.append(i, document.createTextNode(label));
            r.title = help;
            return { r, i };
        };
        const here = (label, act) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.addEventListener('click', act);
            return b;
        };
        const trimStart = num(m.trimStart), trimEnd = num(m.trimEnd);
        const plays = document.createElement('p');
        plays.className = 'muted small';
        const say = () => {
            const len = length();
            plays.hidden = !len;
            if (!len) {
                plays.textContent = '';
                return;
            }
            const w = playWindow({ ...m, trimStart: Number(trimStart.value) || 0, trimEnd: Number(trimEnd.value) || 0 }, len);
            plays.textContent = `Plays ${mediaTime(w.start)} to ${mediaTime(w.end)} of ${mediaTime(len)} (${mediaTime(Math.max(0, w.end - w.start))} long).`;
        };
        trimStart.addEventListener('input', say);
        trimEnd.addEventListener('input', say);
        player.addEventListener('loadedmetadata', say);
        const setStart = here('Start Here', () => { trimStart.value = player.currentTime.toFixed(2); say(); });
        const setEnd = here('End Here', () => { if (length())
            trimEnd.value = Math.max(0, length() - player.currentTime).toFixed(2); say(); });
        setStart.title = 'Play or move the player to where it should start, then click';
        setEnd.title = 'Play or move the player to where it should stop, then click';
        const fadeIn = num(m.fadeIn), fadeOut = num(m.fadeOut);
        const vol = document.createElement('select');
        for (const v of VOLUMES)
            vol.add(new Option(v.name, v.name));
        vol.value = m.mute ? 'Mute' : (VOLUMES.filter((v) => !v.mute).reduce((a, b) => (Math.abs(b.vol - (m.vol ?? 1)) < Math.abs(a.vol - (m.vol ?? 1)) ? b : a)).name);
        const start = document.createElement('select');
        start.add(new Option('Automatically, as the slide comes in', 'auto'));
        start.add(new Option('When Clicked On', 'click'));
        start.value = m.start ?? 'auto';
        const loop = check('Loop until Stopped', !m.once, 'Repeat continuously until the slide changes or playback is clicked');
        const rewind = check('Rewind after Playing', !!m.rewind, 'Return to the beginning after playback finishes');
        const full = check('Play Full Screen', !!m.full, 'Fill the screen while it plays');
        const hide = check('Hide During Show', !!m.hide, 'The loudspeaker isn\'t shown in the slide show (the sound still plays)');
        const across = check('Play Across Slides', !!m.across, 'Continue playing as background audio across subsequent slides');
        const buttons = document.createElement('p');
        buttons.className = 'ask-buttons';
        const cancel = here('Cancel', () => d.close());
        let result = null;
        const ok = here('Apply', () => {
            const v = VOLUMES.find((x) => x.name === vol.value);
            const n = (i) => Math.max(0, Number(i.value) || 0);
            // start from the media as it is (so what this window doesn't edit, such as narration, stays), then set what it does
            const next = { ...m };
            const mine = ['trimStart', 'trimEnd', 'fadeIn', 'fadeOut', 'start', 'vol', 'mute', 'once', 'rewind', ...(m.audio ? ['hide', 'across'] : ['full'])];
            for (const k of mine)
                delete next[k];
            if (length())
                next.length = +length().toFixed(3);
            if (n(trimStart))
                next.trimStart = n(trimStart);
            if (n(trimEnd))
                next.trimEnd = n(trimEnd);
            if (n(fadeIn))
                next.fadeIn = n(fadeIn);
            if (n(fadeOut))
                next.fadeOut = n(fadeOut);
            if (start.value === 'click')
                next.start = 'click';
            if (v.mute)
                next.mute = true;
            else if (v.vol !== 1)
                next.vol = v.vol;
            if (!loop.i.checked)
                next.once = true;
            if (rewind.i.checked)
                next.rewind = true;
            if (!m.audio && full.i.checked)
                next.full = true;
            if (m.audio && hide.i.checked)
                next.hide = true;
            if (m.audio && across.i.checked)
                next.across = true;
            result = next;
            d.close();
        });
        ok.className = 'primary';
        buttons.append(cancel, ok);
        const pair = document.createElement('span');
        pair.append(setStart, ' ', setEnd);
        const trimStartRow = row('Trim start (s)', trimStart, 'Seconds cut off the start');
        addInfo(trimStartRow.querySelector('span'), 'Trim removes seconds from the start and end.');
        d.append(h, player, trimStartRow, row('Trim end (s)', trimEnd, 'Seconds cut off the end', pair), plays, row('Fade in (s)', fadeIn, 'Seconds the sound takes to come up at the start'), row('Fade out (s)', fadeOut, 'Seconds the sound takes to die away at the end'), row('Volume', vol), row('Start', start, 'When it starts in the slide show: automatically, or when you click it (a click on it pauses it too)'), loop.r, rewind.r, ...(m.audio ? [hide.r, across.r] : [full.r]), buttons);
        d.addEventListener('close', () => { player.pause(); player.removeAttribute('src'); player.load(); file.done(); d.remove(); resolve(result); });
        document.body.append(d);
        say();
        d.showModal();
    });
}
