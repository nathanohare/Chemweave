// Text effects from the Font box (kerning off, no fill, see-through, an outline, a shadow): which
// a run has, and drawing letters with them on a canvas.
export const TEXT_FX_KEYS = ['noKern', 'noFill', 'transparency', 'outline', 'outlineW', 'shadow'];
/** A run's text effects, or undefined when it has none. */
export function textFx(r) {
    let fx;
    for (const k of TEXT_FX_KEYS)
        if (r[k] !== undefined && r[k] !== false && r[k] !== 0)
            (fx ??= {})[k] = r[k];
    return fx;
}
/** The outline's width when none is set, in points (PowerPoint's thinnest usual line). */
export const OUTLINE_W = 0.75;
/**
 * Set a canvas up to draw letters with these effects (call between save and restore); `size` is
 * the text size, which the shadow's offset and blur follow. Returns how to put one piece of text.
 */
export function withFx(ctx, fx, size) {
    const nativeShadow = 'shadowColor' in ctx;
    if (fx.transparency)
        ctx.globalAlpha *= Math.max(0, 1 - fx.transparency);
    if (fx.noKern && 'fontKerning' in ctx)
        ctx.fontKerning = 'none';
    if (fx.shadow && nativeShadow) {
        // shadows are in screen pixels, whatever the zoom: scale them by the canvas's own
        const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
        const k = m ? Math.hypot(m.a, m.b) || 1 : 1;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
        ctx.shadowOffsetX = ctx.shadowOffsetY = size * 0.06 * k;
        ctx.shadowBlur = size * 0.08 * k;
    }
    const stroke = !!fx.outline && typeof ctx.strokeText === 'function';
    if (stroke) {
        ctx.strokeStyle = fx.outline;
        ctx.lineWidth = fx.outlineW ?? OUTLINE_W;
        ctx.lineJoin = 'round';
    }
    // (where shadows can't be drawn, as in a picture for a PDF: a grey copy below and to the right, as
    // 40 % black on white looks, opaque so that PDF, EPS and EMF, whose text takes no transparency, draw it so)
    const copy = !!fx.shadow && !nativeShadow;
    return (text, x, y) => {
        if (copy) {
            const was = ctx.fillStyle;
            ctx.fillStyle = '#999999';
            ctx.fillText(text, x + size * 0.06, y + size * 0.06);
            ctx.fillStyle = was;
        }
        if (!fx.noFill)
            ctx.fillText(text, x, y);
        if (stroke) {
            // the fill's shadow is enough: the outline doesn't cast another
            // (and the next piece, drawn with the same settings, casts its own shadow again)
            const mute = !!fx.shadow && !fx.noFill && nativeShadow;
            const was = mute ? ctx.shadowColor : '';
            if (mute)
                ctx.shadowColor = 'transparent';
            ctx.strokeText(text, x, y);
            if (mute)
                ctx.shadowColor = was;
        }
    };
}
