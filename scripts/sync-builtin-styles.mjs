// 기본 스타일 정의(builtinStyles.mjs)와 생성기(builtinStyleLayout.mjs)를 두 도면 파일에 인라인으로 넣습니다.
// 도면 파일은 보안 정책(CSP)상 외부 스크립트를 불러올 수 없습니다. --check 이면 변경 없이 일치 여부만 확인합니다.
import { readFileSync, writeFileSync } from 'node:fs';
import { BUILTIN_STYLES } from '../src/features/diagrams/builtinStyles.mjs';
import { buildStyleShapes, BAY_KIND_LABELS } from '../src/features/diagrams/builtinStyleLayout.mjs';

export function builtinPresets() {
  return BUILTIN_STYLES.map(style => {
    const { cols, rows, shapes } = buildStyleShapes(style.layout, style.layout.bays);
    return { ...style, size: { cols, rows }, shapes };
  });
}
export function inlineBlock() {
  return '<script data-builtin-presets>/* 자동 생성: scripts/sync-builtin-styles.mjs */window.BUILTIN_DIAGRAM_PRESETS='
    + JSON.stringify(builtinPresets()) + ';window.BAY_KIND_LABELS=' + JSON.stringify(BAY_KIND_LABELS) + ';window.buildStyleShapes=' + buildStyleShapes.toString() + ';</script>';
}
const FILES = ['public/construction-cabinets.html', 'public/construction-diagram.html'];
const pattern = /<script data-builtin-presets>[\s\S]*?<\/script>/;
if (process.argv[1]?.endsWith('sync-builtin-styles.mjs')) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const file of FILES) {
    const html = readFileSync(file, 'utf8');
    if (!pattern.test(html)) throw new Error(`${file}: data-builtin-presets 블록이 없습니다.`);
    const next = html.replace(pattern, () => inlineBlock());
    if (next !== html) { stale = true; if (!check) writeFileSync(file, next); }
  }
  writeFileSync('src/features/diagrams/builtinPresets.json', JSON.stringify(builtinPresets(), null, 1) + '\n');
  if (check && stale) { console.error('도면 파일의 기본 스타일이 최신이 아닙니다. node scripts/sync-builtin-styles.mjs 를 실행하세요.'); process.exit(1); }
  console.log(check ? '기본 스타일 일치' : '기본 스타일 동기화 완료');
}
