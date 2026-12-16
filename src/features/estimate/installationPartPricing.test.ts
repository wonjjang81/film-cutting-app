import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTALLATION_PARTS, installationPartOptions, parseInstallationParts, upgradeLegacyPartRate } from './installationPartPricing';

describe('installation part price catalog', () => {
  it('preloads the reference rates and additional installation parts', () => {
    expect(DEFAULT_INSTALLATION_PARTS.map((part) => [part.name, part.costPerM])).toEqual([
      ['책장', 26500], ['화장대', 20000], ['샷시 (내부)', 16500], ['화장실문/문틀', 15000],
      ['싱크대 하부장', 32000], ['냉장고장', 14000], ['신발장', 13000], ['방문/문틀', 11500],
      ['싱크대 상부장', 36000], ['붙박이장', 10750], ['아일랜드식탁', 11750],
      ['아트월', 15000], ['우물', 12200], ['중문', 17000], ['몰딩', 18000], ['걸레받이', 15000],
      ['등박스', 18000], ['현관문 안쪽', 15000], ['드레스룸', 11500],
    ]);
    expect(DEFAULT_INSTALLATION_PARTS).toHaveLength(19);
    expect(DEFAULT_INSTALLATION_PARTS.find((part) => part.name === '드레스룸')?.reference).toContain('단독불가');
    expect(DEFAULT_INSTALLATION_PARTS.find((part) => part.name === '샷시 (내부)')?.reference).toContain('재코킹 비용 별도');
  });
  it('preserves zero, trims names, deduplicates and rejects invalid saved entries', () => {
    const custom = parseInstallationParts(JSON.stringify([{ name: ' 벽체 ', costPerM: 12000 }, { name: '벽체', costPerM: 0 }, { name: '', costPerM: 100 }, { name: '잘못된 단가', costPerM: -1 }]));
    expect(custom).toEqual([{ name: '벽체', costPerM: 0 }]);
    expect(installationPartOptions(custom)).toHaveLength(20);
    expect(parseInstallationParts('{broken')).toEqual([]);
  });
  it('allows a saved custom default to override a preset without duplicate options', () => {
    const parts = installationPartOptions([{ name: '책장', costPerM: 30000 }]);
    expect(parts).toHaveLength(19);
    expect(parts.find((part) => part.name === '책장')?.costPerM).toBe(30000);
    expect(parts.find((part) => part.name === '책장')?.reference).toContain('25,000~28,000');
  });
  it('upgrades kitchen rates saved with the old defaults only', () => {
    expect(upgradeLegacyPartRate('싱크대 하부장', 14_500)).toBe(32_000);
    expect(upgradeLegacyPartRate('싱크대 상부장', 11_750)).toBe(36_000);
    expect(upgradeLegacyPartRate('싱크대 하부장', 20_000)).toBe(20_000);
    expect(upgradeLegacyPartRate('책장', 14_500)).toBe(14_500);
  });
});
