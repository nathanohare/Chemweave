// The Text Formatting toolbox (View > Toolboxes): the same bar that shows above text while it is
// typed (src/ui/text-bar.ts), so the two always match. It docks at any edge or floats like the
// other toolboxes, and works on the text being typed (its selection), or on the whole of each
// picked caption or text box, or in a document, as the ribbon's buttons do.
import { buildTextBar } from './text-bar';
/** The toolbox's contents, built into `body`. `vertical`: docked at a side, so it is narrow. */
export function buildTextToolbox(body, vertical, h) {
    body.classList.add('tt-box');
    body.classList.toggle('tt-vertical', vertical);
    body.setAttribute('role', 'toolbar');
    body.setAttribute('aria-label', 'Text formatting');
    // a click here keeps the text being typed open (the caption editor ends on a click anywhere else)
    body.dataset.keepsTyping = '';
    const bar = buildTextBar(body, {
        format: (f) => h.format(f),
        type: (ch) => h.type(ch),
        link: () => h.link(),
        state: () => h.look(),
        back: () => h.back(),
        nothing: () => h.say('Click into some text, or select a caption or text box, first.'),
        say: (msg) => h.say(msg),
    });
    return { refresh: bar.refresh };
}
