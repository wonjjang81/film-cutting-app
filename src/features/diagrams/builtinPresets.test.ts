import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import builtins from './builtinPresets.json';
import { BUILTIN_STYLES } from './builtinStyles.mjs';
import { buildStyleShapes } from './builtinStyleLayout.mjs';
// @ts-expect-error 스크립트 모듈(타입 없음)
import { builtinPresets, inlineBlock } from '../../../scripts/sync-builtin-styles.mjs';
import { parseDiagramState } from './diagramState';

const asUserPresets = (presets: unknown[]) => ({ version: 3, part: 'vanity', next: 1, nextPreset: 1, selected: null, drawings: {},
  presets: presets.map((p, i) => ({ ...(p as object), id: `P${i + 1}` })) });

describe('built-in diagram style presets', () => {
  it('keeps the JSON and the inline copies in both diagram pages in sync with the generator', () => {
    expect(builtins).toEqual(builtinPresets());
    for (const file of ['construction-cabinets.html', 'construction-diagram.html'])
      expect(readFileSync(`public/${file}`, 'utf8')).toContain(inlineBlock());
  });
  it('uses S ids and valid grid shapes', () => {
    expect(builtins.map(p => `${p.part}:${p.name}:${p.id}`)).toEqual(['vanity:스타일1:S1', 'dress:스타일1:S2', 'island:스타일1:S3', 'island:스타일2:S4', 'shoe:스타일1:S5']);
    expect(parseDiagramState(asUserPresets(builtins))).not.toBeNull();
  });
  it('generates valid shapes for every allowed bay kind, added and removed bays', () => {
    for (const style of BUILTIN_STYLES) {
      const variants = [
        style.layout.kinds.map(kind => ({ kind, w: style.layout.bays[0]!.w })),
        [style.layout.bays[0]!],
        [...style.layout.bays, ...style.layout.bays],
      ];
      for (const bays of variants) {
        const g = buildStyleShapes(style.layout, bays);
        if (g.cols > 128) continue; // 화면에서 칸 추가를 막는 폭(128칸 초과)
        const cells = g.shapes.flatMap(s => s.cells);
        expect(new Set(cells).size).toBe(cells.length); // 겹침 없음
        expect(Math.max(...cells)).toBeLessThan(g.cols * g.rows);
        expect(new Set(Object.values(g.bayOf))).toEqual(new Set(bays.map((_, i) => i)));
        expect(parseDiagramState(asUserPresets([{ ...style, size: { cols: g.cols, rows: g.rows }, shapes: g.shapes }]))).not.toBeNull();
      }
    }
  });
});
