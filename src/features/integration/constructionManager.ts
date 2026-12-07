export const CONSTRUCTION_MANAGER_CONTEXT_KEY = 'film-construction-manager-context-v1';
/** 건설매니저에서 막 열렸을 때만 프로젝트 연결을 확인하도록 남기는 표시 (건설매니저 프로젝트 ID). */
export const CONSTRUCTION_MANAGER_LINK_PENDING_KEY = 'film-construction-manager-link-pending-v1';

export type ConstructionManagerContext = { canonicalProjectId: string; projectName: string; externalEntityId?: string };

export function parseConstructionManagerContext(value: Partial<ConstructionManagerContext>): ConstructionManagerContext | null {
  const canonicalProjectId = value.canonicalProjectId?.trim() ?? '';
  if (!canonicalProjectId) return null;
  return { canonicalProjectId, projectName: value.projectName?.trim() ?? '', ...(value.externalEntityId?.trim() ? { externalEntityId: value.externalEntityId.trim() } : {}) };
}

/** 건설매니저 자동 견적서용 수량 (원단 사용 m, 시공 면적 ㎡) */
export type FilmEstimateQuantities = { materialLengthM: number; materialAreaM2: number };

const roundOne = (value: number) => Math.round(value * 10) / 10;

type FilmCosts = { materialCost: number; constructionCost: number; discount: number; quantities?: FilmEstimateQuantities; auxiliaryCost?: number; preparationCost?: number; miscCost?: number; expenseCost?: number };

export function buildFilmBreakdown(input: FilmCosts) {
  const { auxiliaryCost = 0, preparationCost = 0, miscCost = 0, expenseCost = 0 } = input;
  if (!input.quantities && !auxiliaryCost && !preparationCost && !miscCost && !expenseCost) return [{ name: '필름 원단', amount: input.materialCost }, { name: '필름 시공', amount: input.constructionCost }];
  const { materialLengthM = 0, materialAreaM2 = 0 } = input.quantities ?? {};
  const attachment = input.constructionCost - preparationCost;
  const film = input.materialCost - auxiliaryCost;
  const rows: { name: string; amount: number; kind: string; spec?: string; unit?: string; quantity?: number }[] = [];
  if (attachment > 0) rows.push({ name: '필름 시공', amount: attachment, kind: 'labor', spec: '필름 시공', ...(materialAreaM2 > 0 ? { unit: '㎡', quantity: roundOne(materialAreaM2) } : {}) });
  if (preparationCost > 0) rows.push({ name: '기초작업', amount: preparationCost, kind: 'labor' });
  if (film > 0) rows.push({ name: '필름 원단', amount: film, kind: 'mainMaterial', spec: '인테리어 필름', ...(materialLengthM > 0 ? { unit: 'm', quantity: roundOne(materialLengthM) } : {}) });
  if (auxiliaryCost > 0) rows.push({ name: '부자재비', amount: auxiliaryCost, kind: 'subMaterial' });
  if (miscCost > 0) rows.push({ name: '기타잡비', amount: miscCost, kind: 'misc' });
  if (expenseCost > 0) rows.push({ name: '경비', amount: expenseCost, kind: 'expense' });
  if (input.discount > 0) rows.push({ name: '할인', amount: -input.discount, kind: 'discount' });
  return rows;
}

export function buildFilmEstimateSubmission(input: FilmCosts & { context: ConstructionManagerContext; externalEntityId: string; sourceUpdatedAt: string; total: number }) {
  const externalEntityId = (input.context.externalEntityId ?? input.externalEntityId).trim();
  if (!externalEntityId) throw new Error('건설매니저에 연결할 필름 프로젝트 ID가 없습니다.');
  const timestamp = Date.parse(input.sourceUpdatedAt);
  const revision = Number.isFinite(timestamp) && timestamp > 0 ? Math.floor(timestamp) : Date.now();
  const { auxiliaryCost = 0, preparationCost = 0, miscCost = 0, expenseCost = 0 } = input;
  const otherCost = miscCost + expenseCost;
  if (![auxiliaryCost, preparationCost, miscCost, expenseCost].every(value => Number.isSafeInteger(value) && value >= 0)
    || auxiliaryCost > input.materialCost || preparationCost > input.constructionCost
    || Math.abs(input.materialCost + input.constructionCost + otherCost - input.discount - input.total) > 1) throw new Error('필름 견적 합계가 일치하지 않습니다.');
  return {
    schema: 'film-estimate/v1' as const, canonicalProjectId: input.context.canonicalProjectId, externalEntityId, revision,
    idempotencyKey: `film-${revision}`, sourceUpdatedAt: new Date(revision).toISOString(), currency: 'KRW' as const,
    summary: { materialCost: input.materialCost, laborCost: input.constructionCost, otherCost, discount: input.discount, tax: 0, total: input.total },
    breakdown: buildFilmBreakdown(input),
  };
}

type LinkableProject = { id: string; name: string; updatedAt: string; constructionManagerProjectId?: string };

export type ConstructionManagerProjectMatch<T extends LinkableProject> =
  | { kind: 'linked'; project: T }
  | { kind: 'unlinked'; suggested?: T; candidates: T[] };

/** 건설매니저에서 연 프로젝트에 연결된 필름 프로젝트를 찾습니다. 없으면 같은 이름의 프로젝트를 추천합니다. */
export function resolveConstructionManagerProject<T extends LinkableProject>(projects: readonly T[], context: ConstructionManagerContext): ConstructionManagerProjectMatch<T> {
  const linked = projects.find((project) => project.constructionManagerProjectId === context.canonicalProjectId);
  if (linked) return { kind: 'linked', project: linked };
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
  const wanted = normalize(context.projectName);
  const candidates = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const suggested = wanted ? candidates.find((project) => !project.constructionManagerProjectId && normalize(project.name) === wanted) : undefined;
  return { kind: 'unlinked', ...(suggested ? { suggested } : {}), candidates };
}

/** 새 필름 프로젝트 이름: 건설매니저 현장명을 쓰고, 이미 있으면 (2), (3)… 을 붙입니다. */
export function uniqueProjectName(base: string, existingNames: readonly string[]): string {
  const name = base.trim() || '건설매니저 프로젝트';
  const taken = new Set(existingNames.map((value) => value.trim().toLocaleLowerCase('ko-KR')));
  if (!taken.has(name.toLocaleLowerCase('ko-KR'))) return name;
  for (let index = 2; ; index += 1) {
    const candidate = `${name} (${index})`;
    if (!taken.has(candidate.toLocaleLowerCase('ko-KR'))) return candidate;
  }
}
