/** 원형 돋보기는 웹에서만 제공합니다. (앱은 기기 확대 기능 사용) */
export function ScreenMagnifier() {
  return null
}

export function lensPosition(point: { x: number; y: number }, size: number, width: number, height: number) {
  const r = size / 2 + 4
  return { x: Math.max(r, Math.min(width - r, point.x)), y: Math.max(r, Math.min(height - r, point.y)) }
}
