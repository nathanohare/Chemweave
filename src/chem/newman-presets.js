// Textbook molecules for Newman/sawhorse projections and torsional energy charts when starting
// without a single bond selected on the canvas: builds a clean standalone Doc and V2000 molblock
// with explicit front/back atom IDs so conformer searches and relaxed torsion scans run directly.
import { Doc } from '../model';
import { toMolfile } from './molfile';
function makeChain(L, buildFn) {
    const d = new Doc();
    d.style = { ...d.style, bondLength: L };
    const dx = L * Math.cos(Math.PI / 6);
    const dy = L * Math.sin(Math.PI / 6);
    let frontId = 0;
    let backId = 0;
    d.bulk(() => {
        const ends = buildFn(d, dx, dy);
        frontId = ends.frontId;
        backId = ends.backId;
    });
    const molblock = toMolfile(d, d.atoms.keys(), '').molblock;
    return { doc: d, frontId, backId, molblock };
}
export const NEWMAN_PRESETS = [
    {
        id: 'butane',
        name: 'n-Butane (C2–C3)',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const c1 = d.addAtom(0, dy, 6);
            const c2 = d.addAtom(dx, 0, 6);
            const c3 = d.addAtom(2 * dx, dy, 6);
            const c4 = d.addAtom(3 * dx, 0, 6);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, c3.id, 1);
            d.addBond(c3.id, c4.id, 1);
            return { frontId: c2.id, backId: c3.id };
        }),
    },
    {
        id: 'ethane',
        name: 'Ethane',
        build: (L = 14.4) => makeChain(L, (d) => {
            const c1 = d.addAtom(0, 0, 6);
            const c2 = d.addAtom(L, 0, 6);
            d.addBond(c1.id, c2.id, 1);
            return { frontId: c1.id, backId: c2.id };
        }),
    },
    {
        id: 'dichloroethane',
        name: '1,2-Dichloroethane',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const cl1 = d.addAtom(0, dy, 17);
            const c1 = d.addAtom(dx, 0, 6);
            const c2 = d.addAtom(2 * dx, dy, 6);
            const cl2 = d.addAtom(3 * dx, 0, 17);
            d.addBond(cl1.id, c1.id, 1);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, cl2.id, 1);
            return { frontId: c1.id, backId: c2.id };
        }),
    },
    {
        id: 'difluoroethane',
        name: '1,2-Difluoroethane',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const f1 = d.addAtom(0, dy, 9);
            const c1 = d.addAtom(dx, 0, 6);
            const c2 = d.addAtom(2 * dx, dy, 6);
            const f2 = d.addAtom(3 * dx, 0, 9);
            d.addBond(f1.id, c1.id, 1);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, f2.id, 1);
            return { frontId: c1.id, backId: c2.id };
        }),
    },
    {
        id: 'propanal',
        name: 'Propanal (C1–C2)',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const o = d.addAtom(dx, -L, 8);
            const c1 = d.addAtom(dx, 0, 6);
            const c2 = d.addAtom(2 * dx, dy, 6);
            const c3 = d.addAtom(3 * dx, 0, 6);
            d.addBond(o.id, c1.id, 2);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, c3.id, 1);
            return { frontId: c1.id, backId: c2.id };
        }),
    },
    {
        id: 'chloropropanal',
        name: '(2R)-2-Chloropropanal (C1–C2)',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const o = d.addAtom(dx, -L, 8);
            const c1 = d.addAtom(dx, 0, 6);
            const c2 = d.addAtom(2 * dx, dy, 6);
            const c3 = d.addAtom(3 * dx, 0, 6);
            const cl = d.addAtom(2 * dx, dy + L, 17);
            d.addBond(o.id, c1.id, 2);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, c3.id, 1);
            d.addBond(c2.id, cl.id, 1, 'wedge');
            return { frontId: c1.id, backId: c2.id };
        }),
    },
    {
        id: 'butanediol',
        name: '(2R,3R)-2,3-Butanediol (C2–C3)',
        build: (L = 14.4) => makeChain(L, (d, dx, dy) => {
            const c1 = d.addAtom(0, dy, 6);
            const c2 = d.addAtom(dx, 0, 6);
            const c3 = d.addAtom(2 * dx, dy, 6);
            const c4 = d.addAtom(3 * dx, 0, 6);
            const o2 = d.addAtom(dx, -L, 8);
            const o3 = d.addAtom(2 * dx, dy + L, 8);
            d.addBond(c1.id, c2.id, 1);
            d.addBond(c2.id, c3.id, 1);
            d.addBond(c3.id, c4.id, 1);
            d.addBond(c2.id, o2.id, 1, 'wedge');
            d.addBond(c3.id, o3.id, 1, 'wedge');
            return { frontId: c2.id, backId: c3.id };
        }),
    },
];
export const newmanPreset = (id) => NEWMAN_PRESETS.find((p) => p.id === id);
