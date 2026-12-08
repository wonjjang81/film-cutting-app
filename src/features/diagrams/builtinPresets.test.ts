import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import builtins from './builtinPresets.json';
import { parseDiagramState } from './diagramState';

const inlineOf = (file: string) => {
  const html = readFileSync(`public/${file}`, 'utf8');
  const match = html.match(/<script data-builtin-presets>[^<]*?window\.BUILTIN_DIAGRAM_PRESETS=(\[.*?\]);<\/script>/);
  if (!match) throw new Error(`${file}: 기본 스타일 블록 없음`);
  return JSON.parse(match[1]!);
};

describe('built-in diagram style presets', () => {
  it('keeps the inline copies in both diagram pages identical to the source', () => {
    expect(inlineOf('construction-cabinets.html')).toEqual(builtins);
    expect(inlineOf('construction-diagram.html')).toEqual(builtins);
  });
  it('uses S ids and valid grid shapes', () => {
    expect(builtins.map(p => `${p.part}:${p.name}:${p.id}`)).toEqual(['vanity:스타일1:S1', 'dress:스타일1:S2', 'island:스타일1:S3', 'island:스타일2:S4', 'shoe:스타일1:S5']);
    // 사용자 프리셋과 같은 검사(ID 형식만 P로 바꿔 확인)
    const state = { version: 3, part: 'vanity', next: 1, nextPreset: 1, selected: null, drawings: {}, presets: builtins.map((p, i) => ({ ...p, id: `P${i + 1}` })) };
    expect(parseDiagramState(state)).not.toBeNull();
  });
});
