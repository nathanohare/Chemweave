import { PAPER } from '../model';
/**
 * Page Setup displays paper dimensions in inches, including its half-inch margins. `paper` is the
 * Paper choice the window opens with. Choosing Custom Size puts back the size last typed for it, or
 * else the last real size (so the boxes are never left blank after No page).
 */
export function pageSizeFields(width, height, paper) {
    const inches = (points) => String(Math.round((points + 72) / 72 * 100) / 100);
    const dimension = (name, label, value) => {
        let last = inches(value);
        let custom;
        let prev = paper;
        return {
            name, label, value: inches(value), type: 'number', unit: 'in',
            disabledWhen: (v) => v.paper !== 'custom',
            follow: (v, changed) => {
                if (changed !== 'paper' && changed !== 'way')
                    return undefined;
                if (changed === 'paper') {
                    if (prev === 'custom' && v[name] !== '')
                        custom = v[name];
                    prev = v.paper;
                }
                if (v[name] !== '')
                    last = v[name];
                if (v.paper === 'none')
                    return '';
                if (v.paper === 'custom')
                    return changed === 'paper' ? custom ?? (v[name] === '' ? last : undefined) : undefined;
                const size = PAPER.find((p) => p.name === v.paper);
                if (!size)
                    return undefined;
                const landscape = v.way === 'landscape';
                const w = landscape ? Math.max(size.w, size.h) : Math.min(size.w, size.h);
                const h = landscape ? Math.min(size.w, size.h) : Math.max(size.w, size.h);
                return inches(name === 'w' ? w : h);
            },
        };
    };
    return [dimension('w', 'Width', width), dimension('h', 'Height', height)];
}
