import { describe, expect, it } from 'vitest';
import { diagramStorageKey, parseDiagramSelection, parseDiagramState, parseCabinetState } from './diagramState';
import { INSTALLATION_LABOR_REFERENCES } from '../estimate/installationLabor';
import { DIAGRAM_PARTS } from './diagramState';

const state = () => ({ version: 2, part: 'upper', next: 2, nextPreset: 1, selected: 1, sizes: { upper: { cols: 25, rows: 17 } }, drawings: { upper: [{ id: 1, role: 'top', name: '윗판', cells: [26, 27] }] }, presets: [] });
describe('construction diagram state boundary', () => {
  it('accepts repeated preset quantities and rejects unsafe values', () => {
    const target = { id: 'P1-G01', shapeKey: 'preset:P1:1', part: '싱크대 상부장', name: '반복장' };
    expect(parseDiagramSelection({ ...target, quantity: 6 })?.quantity).toBe(6);
    for (const quantity of [0, -1, 1.5, 32768 * 99 + 1, NaN, Infinity, '3']) {
      expect(parseDiagramSelection({ ...target, quantity })).toBeNull();
    }
  });
  it('preserves per-shape sites in drawings and presets with legacy default support', () => {
    const legacy = state();
    expect(parseDiagramState(legacy)).not.toBeNull();
    const updated = { ...legacy, drawings: { upper: legacy.drawings.upper.map(s => ({ ...s, sites: 3 })) } };
    expect(parseDiagramState(updated)?.drawings.upper?.[0]?.sites).toBe(3);
    for (const sites of [0, -1, 1.5, 100, NaN, '2']) {
      expect(parseDiagramState({ ...legacy, drawings: { upper: legacy.drawings.upper.map(s => ({ ...s, sites })) } })).toBeNull();
      expect(parseDiagramState({ ...legacy, presets: [{ id: 'P1', part: 'upper', name: '검증', shapes: legacy.drawings.upper.map(s => ({ ...s, sites })) }] })).toBeNull();
    }
  });
  it('accepts stable preset-specific IDs without colliding across presets', () => {
    const selection = { id: 'P1-G07', shapeKey: 'preset:P1:7', part: '화장대', name: '몰딩', quantity: 1 };
    expect(parseDiagramSelection(selection)).toEqual(selection);
    expect(parseDiagramSelection({ ...selection, id: 'P2-G07' })).toBeNull();
    expect(parseDiagramSelection({ ...selection, part: 'unknown' })).toBeNull();
  });
  it('retains one or two pieces for standard cabinet selections', () => {
    const selection = { id: 'U01', shapeKey: 'cabinet:U01', part: '싱크대 상부장', name: '양문장' };
    expect(parseDiagramSelection({ ...selection, quantity: 2 })?.quantity).toBe(2);
    expect(parseDiagramSelection({ ...selection, quantity: 1 })?.quantity).toBe(1);
    expect(parseDiagramSelection({ ...selection, quantity: 3 })).toBeNull();
    expect(parseDiagramSelection({ ...selection, quantity: '2' })).toBeNull();
  });
  it('accepts legacy cabinet and thin structural IDs independently of grid IDs', () => {
    expect(parseDiagramSelection({ id: 'U01', shapeKey: 'cabinet:U01', part: '싱크대 상부장', name: '양문장' })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'U-MT', shapeKey: 'cabinet:U-MT', part: '싱크대 상부장', name: '몰딩' })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'R01-BASE', shapeKey: 'cabinet:R01-BASE', part: '냉장고장', name: '밑판' })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'R01', shapeKey: 'cabinet:R01', part: '싱크대 상부장', name: 'wrong' })).toBeNull();
  });
  it('accepts selections from built-in style presets', () => {
    expect(parseDiagramSelection({ id: 'S1-G06', shapeKey: 'preset:S1:6', part: '화장대', name: '하부 공간 뒷판(2쪽)', quantity: 2 })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'S2-G04', shapeKey: 'preset:S2:4', part: '드레스룸', name: '왼쪽 문짝', quantity: 1 })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'S1-G07', shapeKey: 'preset:S1:6', part: '화장대', name: 'x' })).toBeNull();
  });
  it('keeps a valid per-style door count only', () => {
    const doc = { version: 4, parts: [], surfaces: [], view: 'shoe', next: { shoe: 1 }, selected: null, screen: 'diagram', query: '', queue: [] };
    const bays = [{ kind: 'single', w: 7 }, { kind: 'drawer3', w: 7 }];
    expect(parseCabinetState({ ...doc, presetLayouts: { S5: bays } })).toMatchObject({ presetLayouts: { S5: bays } });
    expect(parseCabinetState({ ...doc, presetLayouts: { S5: [] } })).toBeNull();
    expect(parseCabinetState({ ...doc, presetLayouts: { S5: [{ kind: 'rocket', w: 7 }] } })).toBeNull();
    expect(parseCabinetState({ ...doc, presetLayouts: { P1: bays } })).toBeNull();
  });
  it('validates cabinet save state and prevents duplicated IDs', () => {
    const cabinet = { id: 'U01', section: 'upper', kind: 'double', name: '상부장', width: 0, height: 0, qty: 2, a: 0, b: 0, allowance: 0, sites: 1 };
    const doc = { version: 4, parts: [cabinet], surfaces: [], view: 'upper', next: { upper: 2 }, selected: null, screen: 'diagram', query: '', queue: [] };
    expect(parseCabinetState(doc)).not.toBeNull();
    expect(parseCabinetState({ ...doc, illustrationGap: 8 })).not.toBeNull();
    expect(parseCabinetState({ ...doc, illustrationGap: -1 })).toBeNull();
    expect(parseCabinetState({ ...doc, illustrationGap: NaN })).toBeNull();
    expect(parseCabinetState({ ...doc, parts: [cabinet, cabinet] })).toBeNull();
    expect(parseCabinetState({ ...doc, parts: [{ ...cabinet, qty: NaN }] })).toBeNull();
  });
  it('accepts lower drawer cabinets with 1-3 drawers only', () => {
    const drawer = { id: 'L01', section: 'lower', kind: 'drawer', drawers: 3, name: '하부장', width: 0, height: 0, qty: 3, a: 0, b: 0, allowance: 0, sites: 1 };
    const doc = { version: 4, parts: [drawer], surfaces: [], view: 'lower', next: { lower: 2 }, selected: null, screen: 'diagram', query: '', queue: [] };
    expect(parseCabinetState(doc)).not.toBeNull();
    expect(parseCabinetState({ ...doc, parts: [{ ...drawer, drawers: 4 }] })).toBeNull();
    expect(parseCabinetState({ ...doc, parts: [{ ...drawer, kind: 'single' }] })).toBeNull();
  });
  it('accepts per-unit illustration surfaces for doors, sashes and furniture', () => {
    const suffixes = ['MT', 'ML', 'MR', 'TOP', 'SL', 'SR', 'BASE'];
    const door = { id: 'T01', section: 'bathdoor', kind: 'single', name: '화장실문/문틀1 문짝', width: 0, height: 0, qty: 1, a: 0, b: 0, allowance: 0, sites: 1 };
    const units = Array.from({ length: 12 }, (_, i) => ({ ...door, id: `T${String(i + 1).padStart(2, '0')}` }));
    const surfaces = units.flatMap(unit => suffixes.map(k => ({ ...door, id: `${unit.id}-${k}`, kind: 'surface', owner: unit.id, name: `${unit.id} ${k}` })));
    const doc = { version: 4, parts: units, surfaces, view: 'bathdoor', next: { bathdoor: 13 }, selected: null, screen: 'diagram', query: '', queue: [], seeded: ['bathdoor'] };
    expect(surfaces.length).toBe(84);
    expect(parseCabinetState(doc)).not.toBeNull();
    for (const k of suffixes) expect(parseDiagramSelection({ id: `T01-${k}`, shapeKey: `cabinet:T01-${k}`, part: '화장실문/문틀', name: '문틀', quantity: 1 })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'S01-ML', shapeKey: 'cabinet:S01-ML', part: '샷시 (내부)', name: '좌 문선', quantity: 1 })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'W01-BASE', shapeKey: 'cabinet:W01-BASE', part: '붙박이장', name: '걸레받이', quantity: 1 })).not.toBeNull();
    expect(parseCabinetState({ ...doc, surfaces: Array.from({ length: 201 }, (_, i) => ({ ...door, id: `T${String(i + 1).padStart(2, '0')}-SL`, kind: 'surface' })) })).toBeNull();
  });
  it('round-trips expanded grids and new board roles', () => { expect(parseDiagramState(state())).toEqual(state()); });
  it('accepts fine grids and front panels without changing legacy preset dimensions', () => {
    const legacyPreset = { id: 'P1', part: 'upper', name: '기존', shapes: [{ id: 7, role: 'side', name: '옆판', cells: [0,24] }] };
    const fine = { ...state(), sizes: { upper: { cols: 128, rows: 128 } }, drawings: { upper: [{ id: 1, role: 'front', name: '앞판', cells: [16383] }] }, presets: [legacyPreset] };
    expect(parseDiagramState(fine)).toEqual(fine);
    expect(parseDiagramState({ ...fine, sizes: { upper: { cols: 129, rows: 128 } } })).toBeNull();
  });
  it('allows overlapping members but rejects duplicate cells and unsafe inputs', () => {
    expect(parseDiagramState({ ...state(), drawings: { upper: [{ id: 1, role: 'top', name: '윗판', cells: [5000] }] } })).toBeNull();
    expect(parseDiagramState({ ...state(), drawings: { upper: [...state().drawings.upper, { id: 2, role: 'bottom', name: '밑판', cells: [26] }] } })).not.toBeNull();
    expect(parseDiagramState({ ...state(), drawings: { upper: [{ id: 1, role: 'top', name: '윗판', cells: [26,26] }] } })).toBeNull();
    expect(parseDiagramState({ ...state(), part: '__proto__' })).toBeNull();
    expect(parseDiagramState({ ...state(), sizes: { upper: { cols: 1000, rows: 16 } } })).toBeNull();
  });
  it('round-trips editable role catalogs and keeps preset roles independent', () => {
    const custom = { ...state(), version: 3, roles: { custom1: '선반' }, drawings: { upper: [{ id: 1, role: 'custom1', name: '선반', cells: [26,27] }] }, presets: [{ id: 'P1', part: 'shelf', name: '책장A', roles: { custom2: '앞판' }, shapes: [{ id: 9, role: 'custom2', name: '앞판', cells: [0] }] }] };
    expect(parseDiagramState(custom)).toEqual(custom);
    expect(parseDiagramState({ ...custom, roles: { custom1: '' } })).toBeNull();
    expect(parseDiagramState({ ...custom, roles: { '__proto__': 'unsafe' } })).toBeNull();
  });
  it('accepts legacy dimensions and validates each preset independently', () => {
    expect(parseDiagramState({ ...state(), version: 1, sizes: undefined })).not.toBeNull();
    expect(parseDiagramState({ ...state(), presets: [{ id: 'P1', part: 'upper', name: '형태', size: { cols: 25, rows: 17 }, shapes: state().drawings.upper }] })).not.toBeNull();
  });
  it('uses the labor part list and scopes local storage by account', () => {
    expect(Object.values(DIAGRAM_PARTS).sort()).toEqual(INSTALLATION_LABOR_REFERENCES.map(p => p.name).sort());
    expect(diagramStorageKey('a')).not.toBe(diagramStorageKey('b'));
  });
  it('accepts matching IDs and rejects mismatched/forged selections', () => {
    expect(parseDiagramSelection({ id: 'G01', shapeKey: 'upper:1', part: '싱크대 상부장', name: '상부장' })).not.toBeNull();
    expect(parseDiagramSelection({ id: 'G02', shapeKey: 'upper:1', part: '싱크대 상부장', name: '상부장' })).toBeNull();
    expect(parseDiagramSelection({ id: 'G01', shapeKey: 'upper:1', part: '냉장고장', name: '상부장' })).toBeNull();
  });
});
