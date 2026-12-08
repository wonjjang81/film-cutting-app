export type Bay = { kind: string; w: number };
export type StyleLayout = { rows: number; kinds: string[]; prefix?: string; left?: { name: string; role: string; w: number; gap?: number }[]; right?: { name: string; role: string; w: number; gap?: number }[]; top?: { name: string; role: string; h: number }; bottom?: { name: string; role: string; h: number }; bays: Bay[] };
export function buildStyleShapes(layout: StyleLayout, bays: Bay[]): { cols: number; rows: number; shapes: { id: number; role: string; name: string; cells: number[] }[]; bayOf: Record<number, number> };
export const BAY_KIND_LABELS: Record<string, string>;
