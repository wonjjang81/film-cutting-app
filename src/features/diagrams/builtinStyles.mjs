// 기본 제공 시공부위 스타일 정의 (모든 계정 공통). ID는 S로 시작해 사용자 프리셋(P…)과 겹치지 않습니다.
// 칸(bays)은 시공부위 도면에서 형태 변경·추가·삭제할 수 있습니다. 수정 후 `node scripts/sync-builtin-styles.mjs` 실행.
const ALL = ['single', 'double', 'drawer1', 'drawer2', 'drawer3', 'empty'];
export const BUILTIN_STYLES = [
  { id: 'S1', part: 'vanity', name: '스타일1', layout: { rows: 16, kinds: [...ALL, 'knee'],
    left: [{ name: '왼쪽 끝판', role: 'side', w: 1 }], right: [{ name: '오른쪽 끝판', role: 'side', w: 1 }],
    bays: [{ kind: 'single', w: 8 }, { kind: 'knee', w: 14 }, { kind: 'single', w: 8 }] } },
  { id: 'S2', part: 'dress', name: '스타일1', layout: { rows: 52, kinds: ['single', 'double', 'empty'],
    left: [{ name: '왼쪽 문틀', role: 'side', w: 2 }], right: [{ name: '오른쪽 문틀', role: 'side', w: 2 }], top: { name: '상부 문틀', role: 'top', h: 2 },
    bays: [{ kind: 'single', w: 10 }, { kind: 'single', w: 10 }] } },
  { id: 'S3', part: 'island', name: '스타일1', layout: { rows: 33, prefix: '앞', kinds: ALL,
    left: [{ name: '옆판 왼쪽', role: 'side', w: 3, gap: 1 }], right: [{ name: '옆판 오른쪽', role: 'side', w: 3, gap: 1 }], bottom: { name: '걸레받이', role: 'plinth', h: 4 },
    bays: [{ kind: 'drawer2', w: 29 }, { kind: 'drawer2', w: 29 }] } },
  { id: 'S4', part: 'island', name: '스타일2', layout: { rows: 33, prefix: '뒤', kinds: ALL,
    left: [{ name: '옆판 왼쪽', role: 'side', w: 3, gap: 1 }], right: [{ name: '옆판 오른쪽', role: 'side', w: 3, gap: 1 }], bottom: { name: '걸레받이', role: 'plinth', h: 4 },
    bays: [{ kind: 'single', w: 29 }, { kind: 'single', w: 29 }] } },
  { id: 'S5', part: 'shoe', name: '스타일1', layout: { rows: 46, kinds: ['single', 'double', 'drawer1', 'drawer2', 'drawer3', 'empty'],
    left: [{ name: '왼쪽 옆판(노출 측면)', role: 'side', w: 1, gap: 1 }], right: [{ name: '오른쪽 프레임', role: 'side', w: 1 }], top: { name: '상부 프레임', role: 'top', h: 2 },
    bays: [{ kind: 'single', w: 7 }, { kind: 'single', w: 7 }, { kind: 'single', w: 7 }] } },
];
