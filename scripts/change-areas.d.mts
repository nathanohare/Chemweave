/** The areas What's New groups changes by (scripts/change-areas.mjs). */
export declare const NO_AREA: string;
export declare const AREAS: { name: string; also: string[] }[];
export declare function areaOf(text: string): { area: string; part: string; text: string };
