// File > Versions and Recovery > AutoSave and Recovery Options: how often unsaved work is copied, AutoSave, how many
// earlier versions are kept, and what happens with files in shared folders (OneDrive, a lab drive).
export const DEFAULT_KEEP = {
    recoveryMinutes: 2, recoveryDays: 7, autoSave: false, autoSaveSeconds: 30,
    versionsKeep: 30, versionsDays: 60, versionMinutes: 10,
    changedOnDisk: 'ask', lockFiles: true, warnOpenElsewhere: true,
};
const RANGES = {
    recoveryMinutes: [0, 120], recoveryDays: [1, 365], autoSaveSeconds: [2, 3600], versionsKeep: [0, 500], versionsDays: [0, 3650], versionMinutes: [0, 1440],
};
export function parseKeepPrefs(raw) {
    const p = { ...DEFAULT_KEEP };
    if (!raw || typeof raw !== 'object')
        return p;
    const r = raw;
    for (const [k, [lo, hi]] of Object.entries(RANGES)) {
        const v = r[k];
        if (typeof v === 'number' && isFinite(v))
            p[k] = Math.min(hi, Math.max(lo, Math.round(v)));
    }
    for (const k of ['autoSave', 'lockFiles', 'warnOpenElsewhere'])
        if (typeof r[k] === 'boolean')
            p[k] = r[k];
    if (r.changedOnDisk === 'ask' || r.changedOnDisk === 'reload' || r.changedOnDisk === 'ignore')
        p.changedOnDisk = r.changedOnDisk;
    return p;
}
