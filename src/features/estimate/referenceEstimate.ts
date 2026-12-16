export const referenceParts = {
  middleDoorLeaf: '중문 문',
  middleDoorFrame: '중문 문틀',
  middleDoor: '중문 문+문틀 세트',
  doorLeaf: '문',
  doorFrame: '문틀',
  door: '문+문틀 세트',
  entry: '현관문 실내측',
  window: '샷시 내부',
  kitchenUpper: '싱크대 상부장',
  kitchenLower: '싱크대 하부장',
  kitchen: '싱크대 상부장+하부장 세트',
  storage: '냉장고장·수납장',
  trim: '몰딩·걸레받이',
} as const;

export const shapeFactors = { '평판': 1, '알판': 1.25, '깊은 굴곡': 1.75, '루버·간살': 2.75 } as const;
/**
 * 싱크대 배치 형태별 작업량 배율. 코너장·코너 마감·끝판이 늘어나는 만큼 가산한다.
 * 일자 = 1, ㄱ자 = 코너 1곳, ㄷ자 = 코너 2곳.
 */
export const kitchenLayoutFactors = { '일자': 1, 'ㄱ자': 1.15, 'ㄷ자': 1.3 } as const;
export type KitchenLayout = keyof typeof kitchenLayoutFactors;
export function isKitchenReference(part: string | undefined) {
  return part === 'kitchen' || part === 'kitchenUpper' || part === 'kitchenLower';
}
/** 시공 부위 이름이 싱크대(상·하부장)인지 */
export function isKitchenPartName(name: string | undefined) {
  return !!name && /싱크대|상부장|하부장/.test(name);
}
export const preparationRates = { '없음': 0, '가벼움': 3_000, '보통': 6_000, '높음': 10_000 } as const;
export type PreparationDifficulty = keyof typeof preparationRates;
export const recessedCeilingRatePerM2 = 10_000;
export const filmLossFactors = { '단색': 0.1, '일반 우드': 0.15, '대형 패턴': 0.2 } as const;
export type ReferencePart = keyof typeof referenceParts;
export const quickReferenceParts = ['middleDoorLeaf', 'middleDoorFrame', 'middleDoor', 'doorLeaf', 'doorFrame', 'door', 'kitchenUpper', 'kitchenLower', 'kitchen'] as const;
export function isLinearReference(part: ReferencePart) {
  return part === 'kitchen' || part === 'kitchenUpper' || part === 'kitchenLower' || part === 'trim';
}

export type ReferenceShape = keyof typeof shapeFactors;
export type FilmPattern = keyof typeof filmLossFactors;

/** Attachment parameters. Quantity is the subgroup total in sets, or measured metres for linear parts. */
export function referenceWork(part: ReferencePart, quantity: number) {
  switch (part) {
    case 'middleDoorLeaf': return { units: 0.4 * quantity };
    case 'middleDoorFrame': return { units: 0.25 * quantity };
    case 'middleDoor': return { units: 0.65 * quantity };
    case 'doorLeaf': return { materialM: 4 * quantity, units: 0.3 * quantity };
    case 'doorFrame': return { materialM: 3 * quantity, units: 0.2 * quantity };
    case 'door': return { materialM: 7 * quantity, units: 0.5 * quantity };
    case 'entry': return { materialM: 3.5 * quantity, units: 0.4 * quantity };
    case 'window': return { materialM: 6.5 * quantity, units: 0.5 * quantity };
    // 싱크대(가로폭 m당): 일자 2.5m 상·하부장 민자 문짝 = 1일(1품) 시공 기준 → 0.4품/m.
    // 하부장(서랍·걸레받이·상판 하부 마감) 0.22품, 상부장 0.18품으로 나눈다.
    case 'kitchenUpper': return { materialM: 1.1 * quantity, units: 0.18 * quantity };
    case 'kitchenLower': return { materialM: 1.4 * quantity, units: 0.22 * quantity };
    case 'kitchen': return { materialM: 2.5 * quantity, units: 0.4 * quantity };
    case 'storage': return { materialM: 14 * quantity, units: 0.9 * quantity };
    case 'trim': return { materialM: quantity / 3, units: quantity * 0.01 };
  }
}

export function referenceAreaLength(areaM2: number, pattern: FilmPattern) {
  return areaM2 / 1.22 * (1 + filmLossFactors[pattern]);
}
