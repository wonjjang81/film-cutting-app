import { buildDetailedFilmEstimate } from './detailedFilmEstimate';
import { referenceAreaLength } from './referenceEstimate';
import { describe, expect, it } from 'vitest';
import { calculateProjectEstimate } from './calculateProjectEstimate';
import type { SavedCuttingJob } from '../library/models';

const job = (id: string, length: number): SavedCuttingJob => ({ id, name: id, brand: '영림', productNumber: '', createdAt: '2026-08-22T00:00:00.000Z', updatedAt: '2026-08-22T00:00:00.000Z', input: { rollWidthMm: 1220, pieceWidthMm: 500, pieceLengthMm: 500, quantity: 20, gapMm: 0, sideMarginMm: 5, startEndMarginMm: 5, allowRotation: true }, remnantIds: [], remnantSummary: [], result: { newRollLengthMm: length, producedQuantity: 20, overproduction: 0, utilizationPercent: 80, wastePercent: 20, optimizationStatus: 'exact' } });

describe('calculateProjectEstimate', () => {
  it('prices recessed ceiling by fitted area and separates preparation from shape labor', () => {
    const base = job('ceiling', 2000);
    const ceiling = { ...base, groupId: 'g1', subgroupName: '천장 우물', difficulty: 'high' as const,
      input: { ...base.input, pieceWidthMm: 100, pieceLengthMm: 2000, quantity: 1 } };
    const result = calculateProjectEstimate([ceiling], 9_000, 15_000, 0, [], {
      netInstallationArea: true, placementAreaBilling: true, installationMode: 'whole',
      installationWorkloads: { 'g1::천장 우물': { enabled: false, sheets: '', finishingM: '', details: '', shape: '알판', preparationDifficulty: '보통' } },
    });
    expect(result.constructionCost).toBe(2500);
    expect(result.constructionCostRange).toEqual({ min: 2500, max: 2500 });
    expect(result.discount).toBe(0);
    expect(buildDetailedFilmEstimate(result, []).preparation).toBe(1200);
  });

  it('prices middle door automatically per site and offers independent panel and frame prices', () => {
    const source = { ...job('door', 2000), groupId: 'g1', subgroupName: '중문', siteCount: 2 };
    const options = { netInstallationArea: true, placementAreaBilling: true, installationMode: 'whole' as const };
    expect(calculateProjectEstimate([source], 9_000, 15_000, 0, [], options).constructionCost).toBe(325_000);
    const price = (referencePart: 'middleDoorLeaf' | 'middleDoorFrame') =>
      calculateProjectEstimate([source], 9_000, 15_000, 0, [], { ...options, installationWorkloads: {
        'g1::중문': { enabled: true, sheets: '', finishingM: '', details: '', referencePart, quantity: '1' },
      } }).constructionCost;
    expect(price('middleDoorLeaf')).toBe(100_000);
    expect(price('middleDoorFrame')).toBe(62_500);
  });

  it('bills a narrow placed piece by occupied film area and fitted labor area', () => {
    const base = job('strip', 2010);
    const strip = { ...base, installationPart: '몰딩', constructionCostPerM: 18_000,
      input: { ...base.input, pieceWidthMm: 122, pieceLengthMm: 2000, sourcePieceWidthMm: 100, sourcePieceLengthMm: 1980, cutAllowanceMm: 22, quantity: 1 } };
    const options = { netInstallationArea: true, placementAreaBilling: true, installationMode: 'whole' as const };
    const result = calculateProjectEstimate([strip], 9_000, 15_000, 0, [], options);
    expect(result.materialLengthM).toBeCloseTo(0.2);
    expect(result.materialAreaM2).toBeCloseTo(0.244);
    expect(result.materialCost).toBe(1800);
    expect(result.constructionCost).toBe(2921);
    const leftover = { ...strip, result: { ...strip.result, newRollLengthMm: 0 } };
    expect(calculateProjectEstimate([leftover], 9_000, 15_000, 0, [], options)).toMatchObject({ materialCost: 0, constructionCost: 2921 });
    expect(calculateProjectEstimate([strip], 9_000, 15_000, 0, [], { ...options, installationMode: 'standalone' }).constructionCost).toBe(125_000);
  });

  it('charges merged placements by the actual area assigned to each source', () => {
    const base = job('a', 2000);
    const jobs = [base, { ...base, id: 'b', materialCostPerM: 18_000 }];
    const merged = { id: 'm', name: '혼합', mergeGroupId: 'auto', groupNames: ['그룹'], sourceJobIds: ['a', 'b'], sourceIds: ['one', 'two'],
      createdAt: base.createdAt, updatedAt: base.updatedAt, rollWidthMm: 1220, usedLengthMm: 2000, producedQuantity: 2, utilizationPercent: 30, wastePercent: 70,
      placements: [
        { id: 1, sourceId: 'one', instanceIndex: 0, x: 0, y: 0, width: 122, height: 2000, rotated: false },
        { id: 2, sourceId: 'two', instanceIndex: 0, x: 122, y: 0, width: 244, height: 2000, rotated: false },
      ] };
    const result = calculateProjectEstimate(jobs, 9_000, 15_000, 0, [merged], { placementAreaBilling: true });
    expect(result.materialLengthM).toBeCloseTo(0.6);
    expect(result.materialCost).toBe(9_000);
    expect(result.mergedJobs[0]?.sourceDetails?.map(source => source.estimate.materialCost)).toEqual([1800, 7200]);
  });

  it('prices individual door and kitchen units, sets and difficulty without changing film cost', () => {
    const source = { ...job('part', 7_000), groupId: 'g1', subgroupName: '대상' };
    const price = (referencePart: 'doorLeaf' | 'doorFrame' | 'door' | 'kitchenUpper' | 'kitchenLower' | 'kitchen', quantity: string, kitchenLayout?: '일자' | 'ㄱ자' | 'ㄷ자') =>
      calculateProjectEstimate([source], 9_000, 15_000, 0, [], { installationMode: 'whole',
        installationWorkloads: { 'g1::대상': { enabled: true, referencePart, quantity, shape: '알판', kitchenLayout, sheets: '', finishingM: '', details: '' } },
      });
    expect(price('doorLeaf', '1').constructionCost).toBe(93_750);
    expect(price('doorFrame', '1').constructionCost).toBe(62_500);
    expect(price('door', '1').constructionCost).toBe(156_250);
    // 일자 2.5m 상·하부장 = 1품 기준(0.4품/m), 알판 ×1.25
    expect(price('kitchenUpper', '2.5').constructionCost).toBe(140_625);
    expect(price('kitchenLower', '2.5').constructionCost).toBe(171_875);
    expect(price('kitchen', '2.5').constructionCost).toBe(312_500);
    expect(price('kitchen', '2.5', '일자').constructionCost).toBe(312_500);
    expect(price('kitchen', '2.5', 'ㄱ자').constructionCost).toBe(359_375);
    expect(price('kitchen', '2.5', 'ㄷ자').constructionCost).toBe(406_250);
    expect(price('door', '1', 'ㄷ자').constructionCost).toBe(156_250); // 싱크대가 아니면 배치 배율 없음
    expect(price('kitchen', '2.5').materialCost).toBe(63_000);
  });

  it('applies reference units and shape once while charging actual roll and separate preparation', () => {
    const source = { ...job('door', 6_000), groupId: 'g1', subgroupName: '방문' };
    const result = calculateProjectEstimate([source], 9_000, 15_000, 0, [], {
      installationMode: 'whole',
      installationWorkloads: { 'g1::방문': {
        enabled: true, sheets: '', finishingM: '', details: '', referencePart: 'door',
        quantity: '2', shape: '알판', prepUnits: '0.2',
      } },
    });
    expect(result.constructionCost).toBe(312_500);
    expect(result.materialCost).toBe(54_000);
    expect(result.installationLaborLines?.[0]?.referenceMaterialM).toBe(14);
    const detailed = buildDetailedFilmEstimate(result, []);
    expect(detailed.preparation).toBe(50_000);
    expect(detailed.constructionCost).toBe(362_500);
    expect(referenceAreaLength(12.2, '대형 패턴')).toBeCloseTo(12);
  });

  it('prices equal fitted areas by their actual workload and applies the solo floor once', () => {
    const base = job('plate', 12_000);
    const flat = { ...base, groupId: 'group-1', subgroupName: '평판', input: { ...base.input, quantity: 40 } };
    const complex = { ...flat, id: 'complex', subgroupName: '세부 마감' };
    const installationWorkloads = {
      'group-1::평판': { enabled: true, sheets: '4', finishingM: '8', details: '0' },
      'group-1::세부 마감': { enabled: true, sheets: '12', finishingM: '20', details: '8' },
    };
    const options = { netInstallationArea: true, installationMode: 'whole' as const, installationWorkloads };
    const result = calculateProjectEstimate([flat, complex], 9_000, 15_000, 0, [], options);
    expect(result.installationLaborLines?.map(line => [line.workloadMinutes, line.constructionCost])).toEqual([[168, 87_500], [288, 150_000]]);
    expect(result.materialCost).toBe(216_000);
    expect(result.constructionCostRange).toEqual({ min: 237_500, max: 237_500 });
    expect(calculateProjectEstimate([flat], 9_000, 15_000, 0, [], { ...options, installationMode: 'standalone' }).constructionCost).toBe(125_000);
    expect(calculateProjectEstimate([flat, complex], 9_000, 15_000, 0, [], { ...options, installationMode: 'standalone' }).constructionCost).toBe(237_500);
    expect(calculateProjectEstimate([flat], 9_000, 15_000, 0, [], { ...options, rateMode: 'global' }).constructionCost).toBe(150_000);
  });

  it('keeps existing labor on incomplete workload input and counts a merged subgroup only once', () => {
    const base = job('a', 6000);
    const first = { ...base, subgroupName: '평판', groupId: 'group-1' };
    const second = { ...first, id: 'b' };
    const merged = {
      id: 'merged', name: '롤', mergeGroupId: 'auto', groupNames: ['그룹 1'], sourceJobIds: ['a', 'b'],
      createdAt: base.createdAt, updatedAt: base.updatedAt, rollWidthMm: 1220, usedLengthMm: 10_000,
      producedQuantity: 40, utilizationPercent: 80, wastePercent: 20, placements: [],
    };
    const workload = { enabled: true, sheets: '4', finishingM: '8', details: '0' };
    const calculate = (details: string) => calculateProjectEstimate([first, second], 9_000, 15_000, 0, [merged], {
      netInstallationArea: true, installationMode: 'whole',
      installationWorkloads: { 'group-1::평판': { ...workload, details } },
    });
    expect(calculate('').constructionCost).toBe(150_000);
    const result = calculate('0');
    expect(result.constructionCost).toBe(87_500);
    expect(result.materialCost).toBe(90_000);
    expect(result.mergedJobs[0]?.sourceDetails?.map(line => line.estimate.constructionCost)).toEqual([43_750, 43_750]);
  });

  it('excludes deferred pieces from the quoted quantities and material', () => {
    const active = job('active', 1000);
    const deferred = job('deferred', 3000);
    const result = calculateProjectEstimate([active, { ...deferred, input: { ...deferred.input, placementDeferred: true } }]);
    expect(result.inputPieceCount).toBe(active.input.quantity);
    expect(result.materialLengthM).toBe(1);
    expect(result.materialCost).toBe(9_000);
  });

  it('uses net fitted area and the standard film rate when no rate is saved', () => {
    const base = job('panel', 2000);
    const panel = { ...base, subgroupName: '패널', difficulty: 'medium' as const,
      input: { ...base.input, sourcePieceWidthMm: 200, sourcePieceLengthMm: 300, cutAllowanceMm: 50, quantity: 2 } };
    const estimate = calculateProjectEstimate([panel], undefined, 15_000, 0, [], { netInstallationArea: true });
    expect(estimate.materialCost).toBe(18_000);
    expect(estimate.constructionCost).toBe(1_800);
    expect(estimate.constructionCostRange).toEqual({ min: 1_020, max: 3_000 });
    expect(calculateProjectEstimate([{ ...panel, materialCostPerM: 17_000 }]).materialCost).toBe(34_000);
  });

  it('uses catalog rates for matching parts and preserves a same-part subgroup override', () => {
    const source = { ...job('molding', 1000), groupId: 'group-1', subgroupName: '천장 몰딩2' };
    const options = { installationMode: 'whole' as const, installationPartRates: [
      { name: '몰딩', costPerM: 18_000 }, { name: '중문', costPerM: 17_000 },
    ] };
    expect(calculateProjectEstimate([source], undefined, undefined, 0, [], options).constructionCost).toBe(18_000);
    const saved = { ...source, installationPart: '몰딩', constructionCostPerM: 16_000 };
    expect(calculateProjectEstimate([saved], undefined, undefined, 0, [], options).constructionCost).toBe(16_000);
    expect(calculateProjectEstimate([saved], undefined, undefined, 0, [], {
      ...options, installationPartsBySubgroupId: { 'group-1::천장 몰딩2': '중문' },
    }).constructionCost).toBe(17_000);
  });

  it('applies the standalone half-unit minimum to all subgroup labor combined exactly once', () => {
    const sources = [
      { ...job('a', 1000), groupId: 'group-1', subgroupName: '책장', installationPart: '책장' },
      { ...job('b', 1000), groupId: 'group-1', subgroupName: '화장대', installationPart: '화장대' },
    ];
    const original = JSON.stringify(sources);
    const whole = calculateProjectEstimate(sources, 10000, 15000, 0, [], { installationMode: 'whole' });
    expect(whole.constructionCost).toBe(27500 + Math.floor(68750 / 3.13));
    const solo = calculateProjectEstimate(sources, 10000, 15000, 0, [], { installationMode: 'standalone' });
    expect(solo.constructionCost).toBe(125000);
    expect(solo.jobs.reduce((sum, line) => sum + line.estimate.constructionCost, 0)).toBe(125000);
    expect(solo.installationLaborLines?.reduce((sum, line) => sum + line.constructionCost, 0)).toBe(125000);
    expect(solo.installationLaborLines?.every((line) => line.calculation?.billedUnits !== 0.5)).toBe(true);
    expect(solo.total).toBe(solo.materialCost + 125000);
    expect(JSON.stringify(sources)).toBe(original);
  });

  it('keeps the same whole-project rates when the standalone sum exceeds half a unit', () => {
    const source = { ...job('a', 6000), subgroupName: '책장' };
    const result = calculateProjectEstimate([source], 10000, 15000, 0, [], { installationMode: 'standalone' });
    expect(result.constructionCost).toBe(165000);
    expect(result.installationLaborLines?.[0]?.minimumSupplement).toBeUndefined();
  });

  it('does not duplicate minimum labor for a subgroup spanning multiple physical rolls', () => {
    const sources = [
      { ...job('a', 1000), groupId: 'group-1', subgroupName: '책장' },
      { ...job('b', 1000), groupId: 'group-1', subgroupName: '책장' },
    ];
    const merged = sources.map((source, index) => ({ id: `merged-${index}`, name: '롤', mergeGroupId: 'auto', groupNames: ['그룹 1'], sourceJobIds: [source.id], createdAt: source.createdAt, updatedAt: source.updatedAt, rollWidthMm: 1220, usedLengthMm: 1000, producedQuantity: 20, utilizationPercent: 80, wastePercent: 20, placements: [] }));
    const result = calculateProjectEstimate(sources, 10000, 15000, 0, merged, { installationMode: 'standalone' });
    expect(result.constructionCost).toBe(125000);
    expect(result.installationLaborLines).toHaveLength(1);
    expect(result.mergedJobs.reduce((sum, line) => sum + line.estimate.constructionCost, 0)).toBe(125000);
    expect(result.constructionCostRange).toEqual({ min: 125000, max: 125000 });
  });

  it('selects a part in the estimate without changing saved data and honors deselection/global override', () => {
    const source = { ...job('a', 1000), groupId: 'group-1', subgroupName: 'A', installationPart: '책장', constructionCostPerM: 27500 };
    const result = calculateProjectEstimate([source], 10000, 15000, 0, [], { installationMode: 'whole', installationPartsBySubgroupId: { 'group-1::A': '화장대' } });
    expect(result.constructionCost).toBe(Math.floor(68750 / 3.13));
    const cleared = calculateProjectEstimate([source], 10000, 15000, 0, [], { installationMode: 'whole', installationPartsBySubgroupId: { 'group-1::A': '' } });
    expect(cleared.constructionCost).toBe(30500);
    const global = calculateProjectEstimate([source], 10000, 15000, 0, [], { rateMode: 'global', installationMode: 'standalone' });
    expect(global.constructionCost).toBe(18300);
    expect(global.installationLaborLines).toBeUndefined();
  });
  it('prices selected parts per metre, truncates fractional won and keeps legacy rates unchanged', () => {
    const selected = { ...job('part', 1234), installationPart: '화장대', constructionCostPerM: 21960, difficulty: 'high' as const };
    const result = calculateProjectEstimate([selected, job('legacy', 1000)], 10000, 15000, 0);
    expect(result.jobs[0]?.estimate.constructionCost).toBe(Math.floor(1.234 * 21960));
    expect(result.jobs[1]?.estimate.constructionCost).toBe(18300);
    const global = calculateProjectEstimate([selected], 10000, 15000, 0, [], { rateMode: 'global' });
    expect(global.constructionCost).toBe(Math.round(1.234 * 1.22 * 15000));
    expect(global.jobs[0]?.rates.constructionCostPerM).toBeUndefined();
    expect(calculateProjectEstimate([{ ...selected, constructionCostPerM: 0 }], 10000, 15000, 0).constructionCost).toBe(0);
  });

  it('allocates the physical merged length to each part instead of billing source lengths twice', () => {
    const sources = [
      { ...job('a', 8000), installationPart: '책장', constructionCostPerM: 27500 },
      { ...job('b', 8000), installationPart: '신발장', constructionCostPerM: 14950 },
    ];
    const merged = { id: 'merged-parts', name: '롤', mergeGroupId: 'auto', groupNames: ['그룹 1'], sourceJobIds: ['a', 'b'],
      createdAt: sources[0]!.createdAt, updatedAt: sources[0]!.updatedAt, rollWidthMm: 1220, usedLengthMm: 2000,
      producedQuantity: 40, utilizationPercent: 80, wastePercent: 20, placements: [] };
    const result = calculateProjectEstimate(sources, 10000, 15000, 0, [merged]);
    expect(result.jobs).toHaveLength(0);
    expect(result.materialLengthM).toBe(2);
    expect(result.constructionCost).toBe(42450);
    expect(result.constructionCostRange).toEqual({ min: 42450, max: 42450 });
    expect(result.mergedJobs[0]?.sourceDetails?.map((source) => source.estimate.constructionCost)).toEqual([27500, 14950]);
  });
  it('sums jobs and applies one project discount', () => {
    const result = calculateProjectEstimate([job('a', 1000), job('b', 2000)], 10000, 15000);
    expect(result.jobCount).toBe(2);
    expect(result.inputPieceCount).toBe(40);
    expect(result.materialLengthM).toBe(3);
    expect(result.materialAreaM2).toBeCloseTo(3.66, 5);
    expect(result.subtotal).toBe(84_900);
    expect(result.discountRate).toBe(0.05);
    expect(result.total).toBe(80_655);
    expect(result.totalRange).toEqual({ min: 58_055, max: 115_425 });
  });

  it('uses one physical merged-roll length instead of summing source jobs', () => {
    const sources = [job('source-a', 510), job('source-b', 310)];
    const [merged] = [{
      id: 'merged-1', name: '병합 1', mergeGroupId: 'auto', groupNames: ['그룹 1', '그룹 2'], sourceJobIds: ['source-a', 'source-b'],
      createdAt: '2026-08-22T00:00:00.000Z', updatedAt: '2026-08-22T00:00:00.000Z', rollWidthMm: 1220, usedLengthMm: 710,
      producedQuantity: 2, utilizationPercent: 54.3, wastePercent: 45.7, placements: [],
    }];
    const result = calculateProjectEstimate(sources, 10_000, 15_000, undefined, [merged]);
    expect(result.jobCount).toBe(1);
    expect(result.inputPieceCount).toBe(40);
    expect(result.jobs).toHaveLength(0);
    expect(result.mergedJobs).toHaveLength(1);
    expect(result.materialLengthM).toBe(0.71);
    expect(result.materialCost).toBe(7_100);
    expect(result.productAreaM2).toBe(10);
  });

  it('uses each job rate independently unless global overwrite is enabled', () => {
    const first = { ...job('first', 1000), materialCostPerM: 10_000, constructionCostPerM2: 10_000 };
    const second = { ...job('second', 2000), materialCostPerM: 20_000, constructionCostPerM2: 20_000 };
    const grouped = calculateProjectEstimate([first, second], 10_000, 15_000, 0);
    expect(grouped.jobs.map((line) => line.rates.materialCostPerM)).toEqual([10_000, 20_000]);
    expect(grouped.materialCost).toBe(50_000);
    expect(grouped.constructionCost).toBe(61_000);
    const global = calculateProjectEstimate([first, second], 10_000, 15_000, 0, [], { rateMode: 'global' });
    expect(global.jobs.every((line) => line.rates.materialCostPerM === 10_000)).toBe(true);
    expect(global.materialCost).toBe(30_000);
    expect(global.constructionCost).toBe(54_900);
  });

  it('uses the subgroup difficulty rate when no explicit construction rate is saved', () => {
    const difficult = { ...job('difficult', 1000), difficulty: 'high' as const };
    const result = calculateProjectEstimate([difficult], 10_000, 15_000, 0);
    expect(result.jobs[0]?.rates.constructionCostPerM2).toBe(35_000);
    expect(result.constructionCost).toBe(42_700);
  });

  it('applies independent material rates per major group', () => {
    const first = { ...job('group-one-piece', 1000), groupId: 'group-1' };
    const second = { ...job('group-two-piece', 1000), groupId: 'group-2' };
    const result = calculateProjectEstimate([first, second], 10_000, 15_000, 0, [], {
      materialRatesByGroupId: { 'group-1': 12_000, 'group-2': 28_000 },
    });
    expect(result.jobs.map((line) => line.rates.materialCostPerM)).toEqual([12_000, 28_000]);
    expect(result.materialCost).toBe(40_000);
  });

  it('keeps a piece-level material override above its major-group rate', () => {
    const piece = { ...job('piece-override', 1000), groupId: 'group-1' };
    const result = calculateProjectEstimate([piece], 10_000, 15_000, 0, [], {
      materialRatesByGroupId: { 'group-1': 20_000 },
      materialRatesByJobId: { 'piece-override': 35_000 },
    });
    expect(result.jobs[0]?.rates.materialCostPerM).toBe(35_000);
  });

  it('allocates a mixed merged roll to each source group rate', () => {
    const first = { ...job('source-a', 510), materialCostPerM: 10_000, constructionCostPerM2: 10_000 };
    const second = { ...job('source-b', 310), materialCostPerM: 20_000, constructionCostPerM2: 20_000 };
    const merged = {
      id: 'merged-mixed', name: '병합 혼합', mergeGroupId: 'auto', groupNames: ['그룹 1', '그룹 2'], sourceJobIds: ['source-a', 'source-b'], sourceIds: ['g1-p1', 'g2-p1'],
      createdAt: '2026-08-22T00:00:00.000Z', updatedAt: '2026-08-22T00:00:00.000Z', rollWidthMm: 1220, usedLengthMm: 710,
      producedQuantity: 2, utilizationPercent: 54.3, wastePercent: 45.7,
      placements: [
        { id: 1, sourceId: 'g1-p1', instanceIndex: 0, x: 5, y: 5, width: 500, height: 500, rotated: false },
        { id: 2, sourceId: 'g2-p1', instanceIndex: 0, x: 510, y: 5, width: 300, height: 500, rotated: false },
      ],
    };
    const result = calculateProjectEstimate([first, second], 10_000, 15_000, 0, [merged]);
    const detail = result.mergedJobs[0]!;
    expect(detail.rates.mixed).toBe(true);
    expect(detail.sourceDetails?.map((line) => line.rates.materialCostPerM)).toEqual([10_000, 20_000]);
    expect(detail.estimate.materialLengthM).toBeCloseTo(0.71, 8);
    expect(detail.sourceDetails?.reduce((sum, line) => sum + line.estimate.materialLengthM, 0)).toBeCloseTo(0.71, 8);
  });
});
