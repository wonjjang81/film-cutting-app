import type { ProjectCutSettings } from './projectCutSettings';
import type { ConstructionDifficulty } from '../estimate/difficultyPricing';
import type { SubgroupOverallDimensions } from '../estimate/subgroupRoughEstimate';

/** A reusable cutting specification for one branded film product. */
export type FilmPreset = {
  id: string;
  brand: string;
  productNumber: string;
  rollWidthMm: number;
  pieceWidthMm: number;
  pieceLengthMm: number;
  sourcePieceWidthMm?: number;
  sourcePieceLengthMm?: number;
  cutAllowanceMm?: number;
  gapMm: number;
  sideMarginMm: number;
  startEndMarginMm: number;
  allowRotation: boolean;
  createdAt: string;
  updatedAt: string;
};

/** A physically distinct, rectangular piece of film inventory. */
export type FilmRemnant = {
  id: string;
  brand: string;
  productNumber: string;
  widthMm: number;
  lengthMm: number;
  quantity: number;
  createdAt: string;
  updatedAt: string;
  note?: string;
};

export type SavedContinuousRollInput = {
  placementDeferred?: boolean;
  rollWidthMm: number;
  pieceWidthMm: number;
  pieceLengthMm: number;
  sourcePieceWidthMm?: number;
  sourcePieceLengthMm?: number;
  cutAllowanceMm?: number;
  quantity: number;
  gapMm: number;
  sideMarginMm: number;
  startEndMarginMm: number;
  allowRotation: boolean;
  maxLengthMm?: number;
};

export type SavedRemnantSummary = {
  id: string;
  widthMm: number;
  lengthMm: number;
  quantity: number;
};

export type SavedCuttingResultSummary = {
  newRollLengthMm: number;
  producedQuantity: number;
  overproduction: number;
  utilizationPercent: number;
  wastePercent: number;
  optimizationStatus: 'exact' | 'certified' | 'approximate';
};

/** A stable, storage-safe record used by history reloads and exports. */
export type SavedCuttingJob = {
  id: string;
  name: string;
  /** Stable input-screen group identifier used for group-level pricing. */
  groupId?: string;
  brand: string;
  productNumber: string;
  filmName?: string;
  subgroupName?: string;
  cutGroupOrder?: number;
  /** Number of physical installation locations represented by this subgroup. */
  siteCount?: number;
  difficulty?: ConstructionDifficulty;
  /** Optional overall measurements used only for the non-binding rough estimate. */
  subgroupOverallDimensions?: SubgroupOverallDimensions;
  diagramShapeKey?: string;
  installationPart?: string;
  constructionCostPerM?: number;
  materialCostPerM?: number;
  constructionCostPerM2?: number;
  createdAt: string;
  updatedAt: string;
  input: SavedContinuousRollInput;
  remnantIds: string[];
  remnantSummary: SavedRemnantSummary[];
  result: SavedCuttingResultSummary;
  /** Physical cutting completion is tracked separately from inventory confirmation. */
  isCuttingComplete?: boolean;
  cuttingCompletedAt?: string;
  completedPlacementIds?: number[];
  /** Inventory confirmation is separate from physical cutting completion. */
  isInventoryConfirmed?: boolean;
  inventoryConfirmedAt?: string;
};

/** One mixed-size roll layout, persisted as a single production unit. */
export type SavedMergedPlacement = {
  id: number;
  sourceId: string;
  instanceIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
};

export type SavedMergedCuttingJob = {
  id: string;
  name: string;
  mergeGroupId: string;
  groupNames: string[];
  sourceJobIds: string[];
  /** Source group/piece keys in the same order as sourceJobIds. Added for per-group estimate allocation. */
  sourceIds?: string[];
  createdAt: string;
  updatedAt: string;
  rollWidthMm: number;
  usedLengthMm: number;
  producedQuantity: number;
  utilizationPercent: number;
  wastePercent: number;
  placements: SavedMergedPlacement[];
  /** Physical remnants reserved by this mixed-roll plan, if any. */
  remnantIds?: string[];
  remnantSummary?: SavedRemnantSummary[];
  isCuttingComplete?: boolean;
  cuttingCompletedAt?: string;
  completedPlacementIds?: number[];
  isInventoryConfirmed?: boolean;
  inventoryConfirmedAt?: string;
};

/** A legacy-style project header that groups the saved piece jobs into one work item. */
export type SavedProject = {
  cutSettings?: ProjectCutSettings;
  id: string;
  name: string;
  jobIds: string[];
  mergedJobIds: string[];
  materialCostPerM: number;
  constructionCostPerM2: number;
  createdAt: string;
  updatedAt: string;
  /** User-adjusted physical roll layouts, restored only when source geometry still matches. */
  manualLayouts?: SavedManualMergedLayout[];
  /** 건설매니저 프로젝트 ID. 건설매니저에서 열었을 때 이 필름 프로젝트로 연결합니다. */
  constructionManagerProjectId?: string;
};

export type SavedManualMergedLayout = {
  planIndex: number;
  geometrySignature: string;
  rolls: { placements: (Pick<SavedMergedPlacement, 'id' | 'instanceIndex' | 'x' | 'y' | 'width' | 'height' | 'rotated'> & { sourceIndex: number; cutGroup?: number })[] }[];
};

export type LibraryDocument = {
  version: 1;
  presets: FilmPreset[];
  jobs: SavedCuttingJob[];
  remnants: FilmRemnant[];
  mergedJobs: SavedMergedCuttingJob[];
  projects?: SavedProject[];
};

export type LibraryLoadResult = {
  document: LibraryDocument;
  warnings: string[];
};
