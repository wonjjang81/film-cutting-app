// 기본 제공 스타일의 "칸" 배치 → 모눈 형태 생성기.
// 이 함수는 도면 파일(construction-cabinets.html / construction-diagram.html)에 그대로 복사되어 실행되므로
// 외부 변수·import 없이 혼자 동작해야 합니다. (scripts/sync-builtin-styles.mjs 가 복사합니다)

/**
 * @param {object} layout 스타일 배치 정의
 * @param {Array<{kind:string,w:number}>} bays 칸 목록 (왼쪽부터)
 * @returns {{cols:number, rows:number, shapes:Array<{id:number,role:string,name:string,cells:number[]}>, bayOf:Record<number,number>}}
 */
export function buildStyleShapes(layout, bays) {
  const rows = layout.rows;
  const top = layout.top ? layout.top.h : 0;
  const bottom = layout.bottom ? layout.bottom.h : 0;
  const left = layout.left || [], right = layout.right || [];
  const span = list => list.reduce((sum, piece) => sum + piece.w + (piece.gap || 0), 0);
  let scale = 1;
  const raw = span(left) + bays.reduce((sum, bay) => sum + bay.w, 0) + span(right);
  while (raw * scale < 24) scale += 1; // 모눈 최소 폭 24칸
  const cols = raw * scale;
  const shapes = [], bayOf = {};
  let id = 1;
  const rect = (x0, x1, y0, y1) => { const cells = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(y * cols + x); return cells; };
  const add = (role, name, cells, bay) => { if (!cells.length) return; shapes.push({ id, role, name, cells }); if (bay !== undefined) bayOf[id] = bay; id += 1; };
  const prefix = layout.prefix ? layout.prefix + ' · ' : '';
  let x = 0;
  for (const piece of left) { add(piece.role, piece.name, rect(x, x + piece.w * scale - 1, 0, rows - 1)); x += (piece.w + (piece.gap || 0)) * scale; }
  const bodyStart = x;
  const bodyWidth = bays.reduce((sum, bay) => sum + bay.w, 0) * scale;
  if (top) add(layout.top.role, prefix + layout.top.name, rect(bodyStart, bodyStart + bodyWidth - 1, 0, top - 1));
  const y0 = top, y1 = rows - bottom - 1;
  bays.forEach((bay, index) => {
    const w = bay.w * scale, x0 = x, x1 = x + w - 1, label = prefix + '칸' + (index + 1) + ' · ';
    const drawers = /^drawer([1-3])$/.exec(bay.kind);
    if (bay.kind === 'single') add('single', label + '문짝', rect(x0, x1, y0, y1), index);
    else if (bay.kind === 'double') add('double', label + '양문(2쪽)', rect(x0, x1, y0, y1), index);
    else if (drawers) {
      const n = Number(drawers[1]), h = y1 - y0 + 1;
      let y = y0;
      for (let k = 0; k < n; k++) { const dh = Math.floor(h / n) + (k < h % n ? 1 : 0); add('drawer', label + '서랍 ' + (k + 1) + '단', rect(x0, x1, y, y + dh - 1), index); y += dh; }
    } else if (bay.kind === 'knee') {
      // 화장대 다리 공간: 위 서랍 2개 + 서랍 밑판 + 안쪽 좌우 옆판·뒷판
      const drawerH = Math.max(2, Math.round((y1 - y0 + 1) / 4)), half = Math.floor(w / 2), side = Math.max(1, Math.round(w / 7));
      add('drawer', label + '서랍 왼쪽', rect(x0, x0 + half - 1, y0, y0 + drawerH - 1), index);
      add('drawer', label + '서랍 오른쪽', rect(x0 + half, x1, y0, y0 + drawerH - 1), index);
      add('bottom', label + '서랍 밑판(하부 노출면)', rect(x0, x1, y0 + drawerH, y0 + drawerH), index);
      add('side', label + '하부 왼쪽 옆판', rect(x0, x0 + side - 1, y0 + drawerH + 1, y1), index);
      add('double', label + '하부 뒷판(2쪽)', rect(x0 + side, x1 - side, y0 + drawerH + 1, y1), index);
      add('side', label + '하부 오른쪽 옆판', rect(x1 - side + 1, x1, y0 + drawerH + 1, y1), index);
    } else add('empty', label + '빈 공간', rect(x0, x1, y0, y1), index);
    x += w;
  });
  if (bottom) add(layout.bottom.role, prefix + layout.bottom.name, rect(bodyStart, bodyStart + bodyWidth - 1, rows - bottom, rows - 1));
  for (const piece of right) { x += (piece.gap || 0) * scale; add(piece.role, piece.name, rect(x, x + piece.w * scale - 1, 0, rows - 1)); x += piece.w * scale; }
  return { cols, rows, shapes, bayOf };
}

/** 칸 형태 이름 */
export const BAY_KIND_LABELS = { single: '문짝 1짝', double: '양문(2쪽)', drawer1: '서랍 1단', drawer2: '서랍 2단', drawer3: '서랍 3단', knee: '서랍+다리 공간', empty: '빈 공간(시공 안 함)' };
