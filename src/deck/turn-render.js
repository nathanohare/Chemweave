// Drawing a structure turned in 3-D for the slide show's Turn in 3-D and its Key Views window:
// copies of a drawing, each with its structures turned to a view (wedges and crossings follow
// the depth, as with the Perspective tools).
import { Doc } from '../model';
import { sheetTurn } from '../editor/perspective';
import { isSameView } from './turn3d';
export class Turner {
    base;
    turn;
    /** The middle the structures turn about, and how far their atoms reach from it (points): the room a turn can take. */
    centre;
    reach;
    constructor(base) {
        this.base = base;
        this.turn = sheetTurn(base, base.atoms.keys());
        const [cx, cy, cz] = this.turn.centre;
        this.centre = { x: cx, y: cy };
        let r = 0;
        for (const a of base.atoms.values())
            r = Math.max(r, Math.hypot(a.x - cx, a.y - cy, (a.depth ?? 0) - cz));
        this.reach = r;
    }
    /** Whether there is anything to turn. */
    get empty() { return !this.turn.pieces.length; }
    /** A copy of the drawing with its structures turned to `view`. */
    at(view) {
        const d = new Doc();
        d.style = this.base.style;
        d.background = this.base.background;
        d.textStyles = this.base.textStyles;
        d.restoreContents(this.base.contents());
        if (!isSameView(view) && !this.empty)
            d.edit('3-D Rotation', () => { this.turn.apply(d, view); });
        return d;
    }
}
