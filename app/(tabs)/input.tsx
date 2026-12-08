import { projectCutSettings, projectSubgroupKey } from '../../src/features/library/projectCutSettings';
import { DEFAULT_MATERIAL_COST_PER_M } from '../../src/features/estimate/calculateEstimate';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConstructionDiagram } from '../../src/features/diagrams/ConstructionDiagram';
import { DIAGRAM_PARTS, type DiagramSelection } from '../../src/features/diagrams/diagramState';
import { diagramInputTarget, nextDiagramSubgroupName } from '../../src/features/diagrams/diagramInput';
import { deleteSubgroupDraft } from '../../src/features/library/deleteSubgroup';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { Alert, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { compareContinuousRollCandidates, type ContinuousRollCandidateComparison, type Placement } from '../../src/features/cutting/optimizeContinuousRollLayout';
import { createLayoutSvgMarkup } from '../../src/features/cutting/createLayoutSvgMarkup';
import { createCsv } from '../../src/features/export/createCsv';
import { createWorkOrderHtml } from '../../src/features/export/createWorkOrderHtml';
import { LibraryDrawer } from '../../src/features/library/LibraryDrawer';
import { createAppLibraryRepository } from '../../src/features/library/libraryRepositoryFactory';
import type { InventoryDelta } from '../../src/features/library/libraryRepository';
import type { FilmPreset, FilmRemnant, LibraryDocument, SavedCuttingJob, SavedMergedCuttingJob, SavedProject } from '../../src/features/library/models';
import { composePieceId, composeSubgroupPieceId, defaultPieceId, nextPieceId, pieceNamePart, validatePieceId } from '../../src/features/library/pieceIds';
import { compactBrandSelectWidth, DEFAULT_BRANDS, isDefaultBrand, normalizeBrandList } from '../../src/features/library/brandOptions';
import { normalizeGroupDisplayId, validateGroupDisplayId } from '../../src/features/library/groupIdentifiers';
import { updateGroupIdentity } from '../../src/features/library/groupIdentity';
import { AUTO_SAVE_HISTORY_STORAGE_KEY, parseAutoSaveHistory } from '../../src/features/library/autoSaveHistory';
import { buildSavedCuttingJob, createUniqueUiId, type CuttingFormState, toRemnantPlanRequest } from '../../src/features/library/uiWorkflowHelpers';
import { planWithRemnants, type RemnantPlan, type RemnantPlanRequest } from '../../src/features/remnants/planWithRemnants';
import { AUTO_MERGE_GROUP_ID, DISABLED_MERGE_GROUP_ID, planGroupedPieces, planMergedGroups, PLACEMENT_PRIORITIES, DEFAULT_PLACEMENT_PREFERENCE, materialOptimization, parsePlacementPreference, type PlacementPreference, type PlacementPriority, type GroupedPiecePlan, type GroupedPieceRequest, type MergedGroupPlan } from '../../src/features/remnants/planGroupedPieces';
import { RemnantInventoryPanel, type PlannedRemnantSummary, type RemnantDraft } from '../../src/features/remnants/RemnantInventoryPanel';
import { cutGroupId } from '../../src/features/cutting/cutGroupLayout';
import { createCurrentEstimateSnapshot, CURRENT_GROUP_ESTIMATE_STORAGE_KEY } from '../../src/features/estimate/currentGroupEstimate';
import { PIECE_INPUT_UNIT_HINT, commitSubgroupName, compactFieldAffixes, compactFieldLayout, flattenSubgroupCards, hasAssignedSubgroups, multiplyPieceQuantityBySiteCount, normalizeSubgroupNameDraft, normalizeSubgroupSiteCount, renameSubgroupPieceDrafts, subgroupCardStackIndex, subgroupGroupSelectLabel, subgroupPieceDisplayName, subgroupPieceNamePart, subgroupTotalPieceQuantity, toggleAllSubgroupCards } from '../../src/features/library/subgroupCards';
import { InstallationPartInput } from '../../src/features/estimate/InstallationPartInput';
import { DEFAULT_DIFFICULTY, normalizeDifficulty, type ConstructionDifficulty } from '../../src/features/estimate/difficultyPricing';
import { calculateSubgroupRoughEstimate, normalizeSubgroupOverallDimensions, type SubgroupOverallDimensions } from '../../src/features/estimate/subgroupRoughEstimate';
import { applyPatternFixed } from '../../src/features/library/groupSettings';
import { DEFAULT_CUT_ALLOWANCE_MM, inheritCutAllowance, normalizeCutAllowance, restoreCutAllowanceDimensions, summarizeCutAllowances } from '../../src/features/cutting/cutAllowance';
import { applyFixedProductionDefaults, DEFAULT_GAP_MM, DEFAULT_SIDE_MARGIN_MM, DEFAULT_START_END_MARGIN_MM, FIXED_ROLL_WIDTH_MM, normalizeProductionMargin } from '../../src/features/cutting/productionConditions';
import { CURRENT_PROJECT_CONTEXT_STORAGE_KEY, serializeCurrentProjectContext } from '../../src/features/library/currentProjectContext';
import { useAuthSession } from '../../src/features/auth/AuthSession';
import type { InputDraftBackup } from '../../src/features/library/inputDraftBackup';
import { loadInputDraft, saveInputDraft, startInputBackup } from '../../src/features/library/inputDraftStorage';
import { installInputReloadGuard } from '../../src/features/library/inputReloadGuard';

const repository = createAppLibraryRepository();
const emptyLibrary: LibraryDocument = { version: 1, presets: [], jobs: [], remnants: [], mergedJobs: [] };
const BRANDS_STORAGE_KEY = 'film-cutting-brand-options-v1';
const initialForm: CuttingFormState = {
  brand: DEFAULT_BRANDS[0], productNumber: '', rollWidth: String(FIXED_ROLL_WIDTH_MM), pieceWidth: '0', pieceLength: '0',
  cutAllowance: String(DEFAULT_CUT_ALLOWANCE_MM), quantity: '1', gap: String(DEFAULT_GAP_MM), sideMargin: String(DEFAULT_SIDE_MARGIN_MM), startEndMargin: String(DEFAULT_START_END_MARGIN_MM), allowRotation: true,
};
type CuttingPieceDraft = { id: string; name: string; form: CuttingFormState };
type EditableSubgroupOverallDimensions = { widthMm: string; heightMm: string; depthMm: string; doorCount: string };
type CuttingSubgroupDraft = { id: string; name: string; pieceIds: string[]; expanded: boolean; difficulty: ConstructionDifficulty; siteCount: string; overallDimensions: EditableSubgroupOverallDimensions; diagramShapeKey?: string; installationPart?: string; constructionCostPerM?: number; cutGroupOrder?: number };
type CuttingGroupDraft = { id: string; displayId: string; name: string; form: CuttingFormState; pieces: CuttingPieceDraft[]; subgroups: CuttingSubgroupDraft[]; mergeGroupId?: string; filmName: string; materialCostPerM: string; constructionCostPerM2: string; patternFixed: boolean };
type PendingBatchSave = { jobs: SavedCuttingJob[]; mergedJobs: SavedMergedCuttingJob[] };
type SavedPiecePlanView = {
  plan: RemnantPlan | null;
  planRequest: RemnantPlanRequest | null;
  draftJob: SavedCuttingJob | null;
  manualPlacements: Placement[] | null;
  checkedPlacementIds: number[];
  candidateComparison: ContinuousRollCandidateComparison[];
  confirmed: boolean;
  cuttingComplete: boolean;
};
type SavedGroupPlanView = {
  pieces: Record<string, SavedPiecePlanView>;
  batchPlans: GroupedPiecePlan[] | null;
  mergedGroupPlans: MergedGroupPlan[];
  pendingBatchSave: PendingBatchSave | null;
};
function newPieceDraft(groupName: string, index: number): CuttingPieceDraft {
  const id = defaultPieceId(groupName, index);
  return { id, name: id, form: { ...initialForm } };
}
function subgroupNameForIndex(index: number): string {
  let value = Math.max(0, index);
  let name = '';
  do { name = String.fromCharCode(65 + (value % 26)) + name; value = Math.floor(value / 26) - 1; } while (value >= 0);
  return name;
}
function emptySubgroupOverallDimensions(): EditableSubgroupOverallDimensions {
  return { widthMm: '0', heightMm: '0', depthMm: '0', doorCount: '0' };
}
function editableSubgroupOverallDimensions(value: SubgroupOverallDimensions | undefined): EditableSubgroupOverallDimensions {
  const normalized = normalizeSubgroupOverallDimensions(value);
  return { widthMm: String(normalized.widthMm), heightMm: String(normalized.heightMm), depthMm: String(normalized.depthMm), doorCount: String(normalized.doorCount) };
}
function storedSubgroupOverallDimensions(value: { [K in keyof EditableSubgroupOverallDimensions]: string | number }): SubgroupOverallDimensions {
  return normalizeSubgroupOverallDimensions({ widthMm: Number(value.widthMm), heightMm: Number(value.heightMm), depthMm: Number(value.depthMm), doorCount: Number(value.doorCount) });
}
const placementPreferenceKey = 'film-cutting-placement-preference-v1';
const placementLabels: Record<PlacementPriority, string> = { basic: '기본', subgroup: '소그룹별', length: '길이별' };

function newGroupDraft(index: number, withInitialPieces = true): CuttingGroupDraft {
  // The legacy app opened each group with three editable piece rows. Keep
  // those rows available while allowing untouched 0×0 rows to be ignored by
  // calculation, just as the legacy group estimator did.
  const groupName = `그룹 ${index}`;
  const pieces = withInitialPieces ? [1, 2, 3].map((pieceIndex) => newPieceDraft(groupName, pieceIndex)) : [];
  return { id: index === 1 ? 'group-1' : `group-${Date.now()}-${index}`, displayId: String(index), name: groupName, form: pieces[0]?.form ?? { ...initialForm }, pieces, subgroups: pieces.length > 0 ? [{ id: `${groupName}-subgroup-A`, name: 'A', pieceIds: pieces.map((piece) => piece.id), expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() }] : [], mergeGroupId: AUTO_MERGE_GROUP_ID, filmName: '', materialCostPerM: '', constructionCostPerM2: '', patternFixed: false };
}
const statusCopy = {
  exact: { title: '완전 최적', detail: '안전 예산 안에서 전체 우선순위를 정확히 계산했습니다.', tone: '#047857', bg: '#ecfdf5' },
  certified: { title: '하한 인증', detail: '원단 절약 경로가 물리적 최소 길이에 도달했습니다.', tone: '#0369a1', bg: '#e0f2fe' },
  approximate: { title: '원단 절약 계산', detail: '브라우저 안전 경로의 결과이며 전역 최적을 보장하지 않습니다.', tone: '#b45309', bg: '#fffbeb' },
} as const;

export default function FilmCutInputScreen() {
  const auth = useAuthSession();
  const pageScroll = useRef<ScrollView>(null);
  const pageViewport = useRef<View>(null);
  const subgroupAnchor = useRef<View>(null);
  const illustrationAnchor = useRef<View>(null);
  const pageScrollY = useRef(0);
  const [illustrationFocusRequest, setIllustrationFocusRequest] = useState(0);
  const showIllustration = () => setIllustrationFocusRequest(value => value + 1);
  const centerIllustration = (centerY: number) => requestAnimationFrame(() => illustrationAnchor.current?.measureInWindow((_x, y) => {
    pageViewport.current?.measureInWindow((_sx, top, _width, height) => pageScroll.current?.scrollTo({ y: Math.max(0, pageScrollY.current + y + 14 + centerY - top - height / 2), animated: true }));
  }));
  const showSubgroupInputs = () => requestAnimationFrame(() => subgroupAnchor.current?.measureInWindow((_x, y) => {
    pageViewport.current?.measureInWindow((_sx, top) => pageScroll.current?.scrollTo({ y: Math.max(0, pageScrollY.current + y - top - 16), animated: true }));
  }));
  const { jobId: routeJobId, projectId: routeProjectId, newProject: routeNewProject } = useLocalSearchParams<{ jobId?: string; projectId?: string; newProject?: string }>();
  const routedJobRef = useRef<string | null>(null);
  const routedProjectRef = useRef<string | null>(null);
  // 목록에 없는 프로젝트로 이동했을 때 저장소를 한 번만 다시 읽기 위한 표시
  const refreshedForProjectRef = useRef<string | null>(null);
  const { width } = useWindowDimensions();
  const libraryWide = width >= 1160;
  const [form, setForm] = useState<CuttingFormState>(initialForm);
  const [groups, setGroups] = useState<CuttingGroupDraft[]>(() => [newGroupDraft(1)]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('새 프로젝트');
  const [activeGroupId, setActiveGroupId] = useState('group-1');
  const [activePieceId, setActivePieceId] = useState('piece-1');
  const [diagramPart, setDiagramPart] = useState('싱크대 상부장');
  const [diagramTargets, setDiagramTargets] = useState<Record<string, string>>({});
  const [library, setLibrary] = useState<LibraryDocument>(emptyLibrary);
  const [plan, setPlan] = useState<RemnantPlan | null>(null);
  const [planRequest, setPlanRequest] = useState<RemnantPlanRequest | null>(null);
  const [draftJob, setDraftJob] = useState<SavedCuttingJob | null>(null);
  const [useRemnants, setUseRemnants] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [cuttingComplete, setCuttingComplete] = useState(false);
  const [manualPlacements, setManualPlacements] = useState<Placement[] | null>(null);
  const [checkedPlacementIds, setCheckedPlacementIds] = useState<number[]>([]);
  const [candidateComparison, setCandidateComparison] = useState<ContinuousRollCandidateComparison[]>([]);
  const [batchPlans, setBatchPlans] = useState<GroupedPiecePlan[] | null>(null);
  const restoredPlacementPreference = useRef(false);
  const [placementPreference, setPlacementPreference] = useState(DEFAULT_PLACEMENT_PREFERENCE);
  const [placementComparisons, setPlacementComparisons] = useState<{ signature: string; rows: { priority: PlacementPriority; length: number; utilization: number }[] }>();
  const placementSignature = useMemo(() => JSON.stringify([groups, useRemnants, placementPreference.saveMaterial, placementPreference.optimization]), [groups, useRemnants, placementPreference.saveMaterial, placementPreference.optimization]);
  const orderedPriority = placementPreference.priority === 'basic' ? undefined : placementPreference.priority;
  const currentOptimization = orderedPriority ? materialOptimization(placementPreference, orderedPriority) : undefined;
  const [mergedGroupPlans, setMergedGroupPlans] = useState<MergedGroupPlan[]>([]);
  const [autoSaveHistory, setAutoSaveHistory] = useState(false);
  const [pendingBatchSave, setPendingBatchSave] = useState<PendingBatchSave | null>(null);
  const [savedGroupPlanViews, setSavedGroupPlanViews] = useState<Record<string, SavedGroupPlanView>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const draftOwner = auth.state === 'local' ? 'local' : auth.user?.id ?? null;
  const requestedProject = Array.isArray(routeProjectId) ? routeProjectId[0] : routeProjectId;
  const requestedJob = Array.isArray(routeJobId) ? routeJobId[0] : routeJobId;
  const draftRoute = JSON.stringify([draftOwner, requestedProject, requestedJob, routeNewProject]);
  const [hydratedDraftRoute, setHydratedDraftRoute] = useState<string | null>(null);
  const initializedDraft = useRef(false);
  const previousDraftOwner = useRef<string | null>(null);
  const latestDraft = useRef<InputDraftBackup | null>(null);
  const inputReady = draftOwner !== null && hydratedDraftRoute === draftRoute
    && (!requestedProject || routedProjectRef.current === requestedProject)
    && (!requestedJob || routedJobRef.current === requestedJob)
    && (routeNewProject !== '1' || routedProjectRef.current === 'new');
  const draftToSave = useMemo<InputDraftBackup | null>(() => !inputReady || !draftOwner ? null : ({
    version: 1, ownerId: draftOwner, updatedAt: new Date().toISOString(), projectId, projectName,
    groups, activeGroupId, activePieceId, useRemnants, diagramPart, diagramTargets, placementPreference,
  }), [inputReady, draftOwner, projectId, projectName, groups, activeGroupId, activePieceId, useRemnants, diagramPart, diagramTargets, placementPreference]);
  latestDraft.current = draftToSave;
  const identifiersReady = form.brand.trim().length > 0;
  const activeSourceId = `${activeGroupId}-${activePieceId}`;
  const activeMergedPlan = useMemo(
    () => mergedGroupPlans.find((item) => item.sourceIds.includes(activeSourceId)) ?? null,
    [activeSourceId, mergedGroupPlans],
  );
  const activeMergedJob = useMemo(
    () => activeMergedPlan
      ? [...library.mergedJobs, ...(pendingBatchSave?.mergedJobs ?? [])].find((job) => job.mergeGroupId === activeMergedPlan.mergeGroupId && job.sourceJobIds.includes(draftJob?.id ?? ''))
      : undefined,
    [activeMergedPlan, draftJob?.id, library.mergedJobs, pendingBatchSave],
  );
  const saveActivePlanView = useCallback(() => {
    if (!plan && !planRequest && !draftJob && !batchPlans && mergedGroupPlans.length === 0) return;
    setSavedGroupPlanViews((current) => {
      const groupView = current[activeGroupId];
      return {
        ...current,
        [activeGroupId]: {
          pieces: {
            ...(groupView?.pieces ?? {}),
            [activePieceId]: { plan, planRequest, draftJob, manualPlacements, checkedPlacementIds: [...checkedPlacementIds], candidateComparison: [...candidateComparison], confirmed, cuttingComplete },
          },
          batchPlans,
          mergedGroupPlans,
          pendingBatchSave,
        },
      };
    });
  }, [activeGroupId, activePieceId, batchPlans, candidateComparison, checkedPlacementIds, confirmed, cuttingComplete, draftJob, manualPlacements, mergedGroupPlans, pendingBatchSave, plan, planRequest]);

  const restorePlanView = useCallback((groupId: string, pieceId: string) => {
    const groupView = savedGroupPlanViews[groupId];
    const pieceView = groupView?.pieces[pieceId];
    setPlan(pieceView?.plan ?? null);
    setPlanRequest(pieceView?.planRequest ?? null);
    setDraftJob(pieceView?.draftJob ?? null);
    setManualPlacements(pieceView?.manualPlacements ?? null);
    setCheckedPlacementIds(pieceView?.checkedPlacementIds ?? []);
    setCandidateComparison(pieceView?.candidateComparison ?? []);
    setConfirmed(pieceView?.confirmed ?? false);
    setCuttingComplete(pieceView?.cuttingComplete ?? false);
    setBatchPlans(groupView?.batchPlans ?? null);
    setMergedGroupPlans(groupView?.mergedGroupPlans ?? []);
    setPendingBatchSave(groupView?.pendingBatchSave ?? null);
  }, [savedGroupPlanViews]);

  const refreshLibrary = useCallback(async (): Promise<LibraryDocument> => {
    const loaded = await repository.load();
    setLibrary(loaded.document);
    if (loaded.warnings.length > 0) setNotice(loaded.warnings.join(' '));
    return loaded.document;
  }, []);

  const restoreProject = useCallback((project: SavedProject, document: LibraryDocument) => {
    if (project.cutSettings) {
      restoredPlacementPreference.current = true;
      setPlacementPreference(project.cutSettings.preference);
    }
    const savedJobs = project.jobIds
      .map((id) => document.jobs.find((job) => job.id === id))
      .filter((job): job is SavedCuttingJob => Boolean(job));
    if (!project.cutSettings && savedJobs.some(job => (job.cutGroupOrder ?? 1) > 1)) {
      restoredPlacementPreference.current = true;
      setPlacementPreference(DEFAULT_PLACEMENT_PREFERENCE);
    }
    if (savedJobs.length === 0) {
      // Projects can now be created from the project tab before the first
      // cutting calculation. Keep the persisted project identity while
      // opening a fresh editable group for the first piece.
      const fresh = newGroupDraft(1);
      setProjectId(project.id); setProjectName(project.name); setGroups([fresh]); setActiveGroupId(fresh.id); setActivePieceId(fresh.pieces[0]!.id); setForm(fresh.form);
      setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setCandidateComparison([]); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]);
      return;
    }
    const mergeGroupByName = new Map<string, string>();
    project.mergedJobIds.forEach((id) => {
      const merged = document.mergedJobs.find((job) => job.id === id);
      merged?.groupNames.forEach((name) => mergeGroupByName.set(name, merged.mergeGroupId));
    });
    const restoredGroups: CuttingGroupDraft[] = [];
    const groupsByName = new Map<string, CuttingGroupDraft>();
    const subgroupByGroupName = new Map<string, Map<string, { pieceIds: string[]; cutGroupOrder?: number; difficulty: ConstructionDifficulty; siteCount: string; overallDimensions: EditableSubgroupOverallDimensions; diagramShapeKey?: string; installationPart?: string; constructionCostPerM?: number }>>();
    savedJobs.forEach((job, index) => {
      const [groupLabel, ...pieceLabel] = job.name.split(' · ');
      const groupName = groupLabel?.trim() || `그룹 ${index + 1}`;
      const pieceName = pieceLabel.join(' · ').replace(/ 작업$/, '').trim() || `조각 ${index + 1}`;
      let group = groupsByName.get(groupName);
      if (!group) {
        group = { id: `${project.id}-group-${restoredGroups.length + 1}`, displayId: String(restoredGroups.length + 1), name: groupName, form: formFromSavedJob(job), pieces: [], subgroups: [], mergeGroupId: mergeGroupByName.get(groupName) ?? AUTO_MERGE_GROUP_ID, filmName: job.filmName ?? '', materialCostPerM: job.materialCostPerM === undefined ? '' : String(job.materialCostPerM), constructionCostPerM2: job.constructionCostPerM2 === undefined ? '' : String(job.constructionCostPerM2), patternFixed: false };
        groupsByName.set(groupName, group); restoredGroups.push(group);
      }
      // Saved jobs use a generated storage ID, while the legacy UI exposes
      // the human-readable piece ID in the job name. Restore that ID so the
      // batch list and the next calculation keep the same source identity.
      const restoredPieceId = composePieceId(groupName, pieceNamePart(groupName, pieceName || defaultPieceId(groupName, group.pieces.length + 1)));
      const uniquePieceId = group.pieces.some((piece) => piece.id === restoredPieceId)
        ? `${restoredPieceId}-${group.pieces.length + 1}`
        : restoredPieceId;
      group.pieces.push({ id: uniquePieceId, name: uniquePieceId, form: formFromSavedJob(job) });
      const subgroupName = job.subgroupName?.trim() || 'A';
      const subgroups = subgroupByGroupName.get(groupName) ?? new Map<string, { pieceIds: string[]; cutGroupOrder?: number; difficulty: ConstructionDifficulty; siteCount: string; overallDimensions: EditableSubgroupOverallDimensions; diagramShapeKey?: string; installationPart?: string; constructionCostPerM?: number }>();
      const subgroup = subgroups.get(subgroupName) ?? { pieceIds: [], cutGroupOrder: project.cutSettings?.orders[projectSubgroupKey(groupName, subgroupName)] ?? job.cutGroupOrder, difficulty: normalizeDifficulty(job.difficulty), siteCount: String(normalizeSubgroupSiteCount(job.siteCount)), overallDimensions: editableSubgroupOverallDimensions(job.subgroupOverallDimensions), diagramShapeKey: job.diagramShapeKey, installationPart: job.installationPart, constructionCostPerM: job.constructionCostPerM };
      subgroup.pieceIds.push(uniquePieceId);
      subgroup.difficulty = normalizeDifficulty(job.difficulty ?? subgroup.difficulty);
      subgroups.set(subgroupName, subgroup);
      subgroupByGroupName.set(groupName, subgroups);
      group.form = group.pieces[0]!.form;
    });
    restoredGroups.forEach((group) => {
      group.patternFixed = group.pieces.length > 0 && group.pieces.every((piece) => !piece.form.allowRotation);
      const savedSubgroups = subgroupByGroupName.get(group.name);
      group.subgroups = savedSubgroups
        ? [...savedSubgroups.entries()].map(([name, value]) => ({ id: `${group.id}-subgroup-${name}`, name, pieceIds: value.pieceIds, cutGroupOrder: value.cutGroupOrder, expanded: true, difficulty: value.difficulty, siteCount: value.siteCount, overallDimensions: value.overallDimensions, diagramShapeKey: value.diagramShapeKey, installationPart: value.installationPart, constructionCostPerM: value.constructionCostPerM }))
        : [{ id: `${group.id}-subgroup-A`, name: 'A', pieceIds: group.pieces.map((piece) => piece.id), expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() }];
    });
    const firstGroup = restoredGroups[0]!;
    const firstPiece = firstGroup.pieces[0]!;
    setProjectId(project.id); setProjectName(project.name); setGroups(restoredGroups); setActiveGroupId(firstGroup.id); setActivePieceId(firstPiece.id); setForm(firstPiece.form);
    setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setCandidateComparison([]); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]);
  }, []);

  const updateActiveForm: React.Dispatch<React.SetStateAction<CuttingFormState>> = (updater) => {
    setForm((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      const identityChanged = next.brand !== current.brand || next.productNumber !== current.productNumber;
      setGroups((items) => {
        const activeGroup = items.find((group) => group.id === activeGroupId);
        const mergeGroupId = activeGroup?.mergeGroupId;
        const shareIdentity = (group: CuttingGroupDraft) => group.id === activeGroupId
          || (identityChanged && mergeGroupId !== undefined && mergeGroupId !== DISABLED_MERGE_GROUP_ID && group.mergeGroupId === mergeGroupId);
        return items.map((group) => {
          if (!shareIdentity(group)) return group.id === activeGroupId
            ? { ...group, form: next, pieces: group.pieces.map((piece) => piece.id === activePieceId ? { ...piece, form: next } : piece) }
            : group;
          const pieces = group.pieces.map((piece) => {
            const pieceForm = group.id === activeGroupId && piece.id === activePieceId ? next : piece.form;
            return identityChanged
              ? { ...piece, form: { ...pieceForm, brand: next.brand, productNumber: next.productNumber } }
              : group.id === activeGroupId && piece.id === activePieceId ? { ...piece, form: next } : piece;
          });
          const groupForm = group.id === activeGroupId
            ? next
            : { ...group.form, brand: next.brand, productNumber: next.productNumber };
          return { ...group, form: groupForm, pieces };
        });
      });
      return next;
    });
  };
  const updateGroupIdentityFor = (groupId: string, patch: Partial<Pick<CuttingFormState, 'brand' | 'productNumber'>>) => {
    // Identity is entered per big-group row. Explicit merge actions still
    // synchronize identities through changeMergeGroup, but editing a row must
    // never overwrite another big group's product number.
    setGroups((items) => updateGroupIdentity(items, groupId, patch, DISABLED_MERGE_GROUP_ID, false));
    if (groupId === activeGroupId) setForm((current) => ({ ...current, ...patch }));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const updateGroupPatternFixed = (groupId: string, patternFixed: boolean) => {
    setGroups((items) => items.map((group) => {
      if (group.id !== groupId) return group;
      const pieces = applyPatternFixed(group.pieces, patternFixed);
      return { ...group, patternFixed, form: { ...group.form, allowRotation: !patternFixed }, pieces };
    }));
    if (groupId === activeGroupId) setForm((current) => ({ ...current, allowRotation: !patternFixed }));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
    setError(null); setNotice(patternFixed ? '무늬고정을 적용했습니다. 해당 대그룹은 회전 없이 배치됩니다.' : '무늬고정을 해제했습니다. 해당 대그룹은 회전 배치가 허용됩니다.');
  };
  const updatePieceForm = (groupId: string, pieceId: string, updater: React.SetStateAction<CuttingFormState>) => {
    setGroups((items) => items.map((group) => {
      if (group.id !== groupId) return group;
      const piece = group.pieces.find((item) => item.id === pieceId);
      if (!piece) return group;
      const next = typeof updater === 'function' ? updater(piece.form) : updater;
      return { ...group, form: pieceId === activePieceId ? next : group.form, pieces: group.pieces.map((item) => item.id === pieceId ? { ...item, form: next } : item) };
    }));
    if (groupId === activeGroupId && pieceId === activePieceId) setForm((current) => typeof updater === 'function' ? updater(current) : updater);
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const updateProductionMargin = (field: 'sideMargin' | 'startEndMargin', value: string) => {
    setGroups((items) => items.map((group) => ({
      ...group,
      form: { ...group.form, [field]: value },
      pieces: group.pieces.map((piece) => ({ ...piece, form: { ...piece.form, [field]: value } })),
    })));
    setForm((current) => ({ ...current, [field]: value }));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const clearCalculatedAllowanceResults = () => {
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const applyAllCutAllowance = (value: string) => {
    const normalized = String(normalizeCutAllowance(value));
    setGroups((items) => items.map((group) => ({
      ...group,
      form: { ...group.form, cutAllowance: normalized },
      pieces: group.pieces.map((piece) => ({ ...piece, form: { ...piece.form, cutAllowance: normalized } })),
    })));
    setForm((current) => ({ ...current, cutAllowance: normalized }));
    clearCalculatedAllowanceResults();
    setError(null); setNotice(`전체 조각의 재단 여유치를 ${normalized}mm로 변경했습니다.`);
  };
  const applySubgroupCutAllowance = (groupId: string, subgroupId: string, value: string) => {
    const normalized = String(normalizeCutAllowance(value));
    const subgroup = groups.find((group) => group.id === groupId)?.subgroups.find((item) => item.id === subgroupId);
    if (!subgroup) return;
    const pieceIds = new Set(subgroup.pieceIds);
    setGroups((items) => items.map((group) => group.id !== groupId ? group : {
      ...group,
      form: pieceIds.has(activePieceId) ? { ...group.form, cutAllowance: normalized } : group.form,
      pieces: group.pieces.map((piece) => pieceIds.has(piece.id) ? { ...piece, form: { ...piece.form, cutAllowance: normalized } } : piece),
    }));
    if (groupId === activeGroupId && pieceIds.has(activePieceId)) setForm((current) => ({ ...current, cutAllowance: normalized }));
    clearCalculatedAllowanceResults();
    setError(null); setNotice(`소그룹 ${subgroup.name}의 재단 여유치를 ${normalized}mm로 변경했습니다.`);
  };
  const selectGroup = (group: CuttingGroupDraft) => {
    saveActivePlanView();
    const piece = group.pieces[0];
    setActiveGroupId(group.id); setActivePieceId(piece?.id ?? ''); setForm(piece?.form ?? group.form); if (piece) restorePlanView(group.id, piece.id); else { setPlan(null); setPlanRequest(null); setDraftJob(null); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]); }
  };
  const selectPiece = (piece: CuttingPieceDraft, groupId = activeGroupId) => {
    saveActivePlanView();
    setActiveGroupId(groupId); setActivePieceId(piece.id); setForm(piece.form); setGroups((items) => items.map((item) => item.id === groupId ? { ...item, form: piece.form } : item)); restorePlanView(groupId, piece.id);
  };
  const addPiece = (subgroupId?: string, groupId = activeGroupId, overallAllowance: unknown = DEFAULT_CUT_ALLOWANCE_MM) => {
    const group = groups.find((item) => item.id === groupId); if (!group) return;
    const targetSubgroup = group.subgroups.find((subgroup) => subgroup.id === subgroupId)
      ?? group.subgroups.find((subgroup) => subgroup.pieceIds.includes(activePieceId))
      ?? group.subgroups[0];
    if (!targetSubgroup) { addSubgroup(overallAllowance); return; }
    const next = newPieceDraft(`${group.name}_${targetSubgroup.name}`, targetSubgroup.pieceIds.length + 1);
    next.form = { ...inheritCutAllowance(next.form, overallAllowance), brand: group.form.brand, productNumber: group.form.productNumber, sideMargin: form.sideMargin, startEndMargin: form.startEndMargin };
    if (group.patternFixed) next.form = { ...next.form, allowRotation: false };
    next.id = nextPieceId(group.pieces, `${group.name}_${targetSubgroup.name}`);
    next.name = next.id;
    setGroups((items) => items.map((item) => item.id === groupId ? { ...item, form: next.form, pieces: [...item.pieces, next], subgroups: item.subgroups.map((subgroup) => subgroup.id === targetSubgroup.id ? { ...subgroup, pieceIds: [...subgroup.pieceIds, next.id], expanded: true } : subgroup) } : item));
    setActiveGroupId(groupId); setActivePieceId(next.id); setForm(next.form); setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]);
  };
  const selectDiagramShape = (selection: DiagramSelection) => {
    const group = groups.find(g => g.id === activeGroupId);
    if (!group) return;
    setDiagramPart(selection.part);
    const target = diagramInputTarget(group.name, selection, group.subgroups, diagramTargets[`${group.id}:${selection.part}`]);
    // Preserve legacy links without deleting or merging already entered measurements.
    const existing = !target.subgroupId ? group.subgroups.find(subgroup => subgroup.diagramShapeKey === selection.shapeKey) : undefined;
    if (existing) {
      const piece = group.pieces.find(p => existing.pieceIds.includes(p.id));
      if (piece) selectPiece(piece, group.id);
      showSubgroupInputs();
      setNotice(`도면 ${selection.id}: 기존 소그룹 ${existing.name}을 선택했습니다.`);
      return;
    }
    if (target.existingPieceId) {
      const piece = group.pieces.find(p => p.id === target.existingPieceId);
      if (piece) selectPiece(piece, group.id);
      showSubgroupInputs();
      setNotice(`도면 ${selection.id}: 기존 조각을 선택했습니다.`);
      return;
    }
    const name = target.name;
    const subgroupId = target.subgroupId ?? createUniqueUiId('diagram-subgroup', Date.now(), group.subgroups.map(s => s.id));
    const piece = newPieceDraft(`${group.name}_${name}_${selection.id}`, 1);
    const pieces = [{ ...piece, form: { ...inheritCutAllowance(piece.form, form.cutAllowance), brand: group.form.brand, productNumber: group.form.productNumber, quantity: String(selection.quantity ?? 1), sideMargin: form.sideMargin, startEndMargin: form.startEndMargin, allowRotation: !group.patternFixed } }];
    if (group.pieces.some(p => pieces.some(next => next.id === p.id))) { setError('같은 도면 이름의 조각이 있습니다. 도면 이름을 변경해 주세요.'); return; }
    setGroups(items => items.map(g => g.id === group.id ? { ...g, pieces: [...g.pieces, ...pieces], subgroups: target.subgroupId
      ? g.subgroups.map(s => s.id === subgroupId ? { ...s, pieceIds: [...s.pieceIds, piece.id], installationPart: selection.part, expanded: true } : s)
      : [...g.subgroups, { id: subgroupId, name, pieceIds: [piece.id], installationPart: selection.part, expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() }] } : g));
    setActivePieceId(pieces[0]!.id); setForm(pieces[0]!.form);
    setDiagramTargets(current => ({ ...current, [`${group.id}:${selection.part}`]: subgroupId }));
    clearCalculatedAllowanceResults();
    setNotice(`도면 ${selection.id}를 소그룹에 연결했습니다. 실제 폭·길이를 아래에서 입력해 주세요.`);
    showSubgroupInputs();
  };
  // 도면 입력 대상 소그룹마다 일러스트를 따로 저장합니다.
  const diagramScopeCandidate = diagramTargets[`${activeGroupId}:${diagramPart}`];
  const diagramScope = groups.find(g => g.id === activeGroupId)?.subgroups.some(s => s.id === diagramScopeCandidate && s.installationPart === diagramPart) ? diagramScopeCandidate : undefined;
  const diagramViewKey = (Object.keys(DIAGRAM_PARTS) as Array<keyof typeof DIAGRAM_PARTS>).find(key => DIAGRAM_PARTS[key] === diagramPart);
  const addDiagramPartSubgroup = () => {
    const group = groups.find(g => g.id === activeGroupId);
    if (!group) return;
    const name = nextDiagramSubgroupName(diagramPart, group.subgroups.map(s => s.name));
    const id = createUniqueUiId('diagram-subgroup', Date.now(), group.subgroups.map(s => s.id));
    setGroups(items => items.map(g => g.id === group.id ? { ...g, subgroups: [...g.subgroups, { id, name, installationPart: diagramPart, pieceIds: [], expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() }] } : g));
    setDiagramTargets(current => ({ ...current, [`${group.id}:${diagramPart}`]: id }));
    setNotice(`${name}을 추가했습니다. 도면에서 장을 선택하고 치수 입력을 누르세요.`);
  };
  const addSubgroup = (overallAllowance: unknown = DEFAULT_CUT_ALLOWANCE_MM) => {
    const group = groups.find((item) => item.id === activeGroupId); if (!group) return;
    const subgroupName = subgroupNameForIndex(group.subgroups.length);
    const subgroupId = `${group.id}-subgroup-${subgroupName}`;
    const pieces = [1, 2, 3].map((index) => {
      const piece = newPieceDraft(`${group.name}_${subgroupName}`, index);
      return { ...piece, form: { ...inheritCutAllowance(piece.form, overallAllowance), brand: group.form.brand, productNumber: group.form.productNumber, sideMargin: form.sideMargin, startEndMargin: form.startEndMargin } };
    });
    const patternPieces = group.patternFixed ? applyPatternFixed(pieces, true) : pieces;
    const usedIds = new Set(group.pieces.map((piece) => piece.id));
    const uniquePieces = patternPieces.map((piece, index) => {
      const id = usedIds.has(piece.id) ? `${piece.id}-${index + 1}` : piece.id;
      usedIds.add(id);
      return { ...piece, id, name: id };
    });
    setGroups((items) => items.map((item) => item.id === activeGroupId ? { ...item, form: uniquePieces[0]!.form, pieces: [...item.pieces, ...uniquePieces], subgroups: [...item.subgroups, { id: subgroupId, name: subgroupName, pieceIds: uniquePieces.map((piece) => piece.id), expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() }] } : item));
    setActivePieceId(uniquePieces[0]!.id); setForm(uniquePieces[0]!.form); setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setNotice(`소그룹 ${subgroupName}과 기본 조각 3개를 추가했습니다.`);
  };
  const renameSubgroup = (groupId: string, subgroupId: string, value: string) => {
    const nextName = value.trim().replace(/\s+/g, ' ');
    if (!nextName) return;
    const group = groups.find((item) => item.id === groupId);
    const subgroup = group?.subgroups.find((item) => item.id === subgroupId);
    if (!group || !subgroup || subgroup.name === nextName) return;
    if (group.subgroups.some((item) => item.id !== subgroupId && item.name === nextName)) {
      setError('같은 대그룹 안에서는 소그룹 이름을 중복 사용할 수 없습니다.');
      return;
    }
    const targetPieces = group.pieces.filter((piece) => subgroup.pieceIds.includes(piece.id));
    const renamedPieces = renameSubgroupPieceDrafts(group.name, subgroup.name, nextName, targetPieces);
    const activePieceIndex = targetPieces.findIndex((piece) => piece.id === activePieceId);
    if (activePieceIndex >= 0) setActivePieceId(renamedPieces[activePieceIndex]!.id);
    setGroups((items) => items.map((item) => {
      if (item.id !== groupId) return item;
      const renamedById = new Map(targetPieces.map((piece, index) => [piece.id, renamedPieces[index]!] as const));
      return {
        ...item,
        pieces: item.pieces.map((piece) => renamedById.get(piece.id) ?? piece),
        subgroups: item.subgroups.map((itemSubgroup) => itemSubgroup.id === subgroupId
          ? { ...itemSubgroup, name: nextName, pieceIds: renamedPieces.map((piece) => piece.id) }
          : itemSubgroup),
      };
    }));
    setError(null);
    setNotice(`소그룹 이름을 ${nextName}(으)로 변경했습니다. 조각 표시에도 반영되었습니다. 배치 계산을 다시 실행해 주세요.`);
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const updateSubgroupInstallationPart = (groupId: string, subgroupId: string, installationPart: string | undefined, constructionCostPerM: number | undefined) => {
    const subgroupName = groups.find((group) => group.id === groupId)?.subgroups.find((subgroup) => subgroup.id === subgroupId)?.name;
    if (subgroupName === undefined) return;
    const pricing = { installationPart, constructionCostPerM };
    const updateJob = (job: SavedCuttingJob) => job.groupId === groupId && job.subgroupName === subgroupName ? { ...job, ...pricing } : job;
    setGroups((items) => items.map((group) => group.id === groupId
      ? { ...group, subgroups: group.subgroups.map((subgroup) => subgroup.id === subgroupId ? { ...subgroup, ...pricing } : subgroup) }
      : group));
    // Pricing-only edits must not discard saved/manual geometry or completion marks.
    setDraftJob((job) => job ? updateJob(job) : job);
    setBatchPlans((items) => items?.map((entry) => entry.groupId === groupId && entry.subgroupName === subgroupName ? { ...entry, ...pricing } : entry) ?? null);
    setPendingBatchSave((pending) => pending ? { ...pending, jobs: pending.jobs.map(updateJob) } : pending);
    setNotice(installationPart ? `${subgroupName}: ${installationPart} 인건비 ${constructionCostPerM?.toLocaleString('ko-KR')}원/m를 설정했습니다. 프로젝트 저장 시 유지됩니다.` : `${subgroupName}: 기존 난이도별 인건비를 적용합니다.`);
  };
  const updateSubgroupDifficulty = (groupId: string, subgroupId: string, difficulty: ConstructionDifficulty) => {
    setGroups((items) => items.map((group) => group.id === groupId
      ? { ...group, subgroups: group.subgroups.map((subgroup) => subgroup.id === subgroupId ? { ...subgroup, difficulty } : subgroup) }
      : group));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
    setNotice(`소그룹 난이도를 ${difficulty === 'low' ? '하' : difficulty === 'high' ? '상' : '중'}로 설정했습니다. 견적에 반영됩니다.`);
  };
  const updateSubgroupSiteCount = (groupId: string, subgroupId: string, value: string) => {
    const normalized = value.replace(/[^0-9]/g, '');
    setGroups((items) => items.map((group) => group.id === groupId
      ? { ...group, subgroups: group.subgroups.map((subgroup) => subgroup.id === subgroupId ? { ...subgroup, siteCount: normalized } : subgroup) }
      : group));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const updateSubgroupOverallDimensions = (groupId: string, subgroupId: string, field: keyof EditableSubgroupOverallDimensions, value: string) => {
    const normalized = value.replace(/[^0-9.]/g, '');
    setGroups((items) => items.map((group) => group.id === groupId
      ? { ...group, subgroups: group.subgroups.map((subgroup) => subgroup.id === subgroupId ? { ...subgroup, overallDimensions: { ...subgroup.overallDimensions, [field]: normalized } } : subgroup) }
      : group));
  };
  const moveSubgroupToGroup = (sourceGroupId: string, subgroupId: string, targetGroupId: string) => {
    if (sourceGroupId === targetGroupId) return;
    const source = groups.find((group) => group.id === sourceGroupId);
    const target = groups.find((group) => group.id === targetGroupId);
    const subgroup = source?.subgroups.find((item) => item.id === subgroupId);
    if (!source || !target || !subgroup) return;
    const sourcePieces = subgroup.pieceIds.map((id) => source.pieces.find((piece) => piece.id === id)).filter((piece): piece is CuttingPieceDraft => Boolean(piece));
    if (sourcePieces.length === 0) return;
    const usedIds = new Set(target.pieces.map((piece) => piece.id));
    const renamedPieces = sourcePieces.map((piece, index) => {
      const suffix = pieceNamePart(source.name, piece.id);
      let nextId = composePieceId(target.name, suffix);
      if (usedIds.has(nextId)) nextId = `${nextId}-${index + 1}`;
      usedIds.add(nextId);
      return { ...piece, id: nextId, name: nextId, form: { ...piece.form, brand: target.form.brand, productNumber: target.form.productNumber, allowRotation: target.patternFixed ? false : piece.form.allowRotation } };
    });
    const renamedById = new Map(sourcePieces.map((piece, index) => [piece.id, renamedPieces[index]!.id]));
    const subgroupIdBase = `${target.id}-subgroup-${subgroup.name}`;
    let nextSubgroupId = subgroupIdBase;
    let suffix = 2;
    while (target.subgroups.some((item) => item.id === nextSubgroupId)) { nextSubgroupId = `${subgroupIdBase}-${suffix}`; suffix += 1; }
    const movedSubgroup = { ...subgroup, id: nextSubgroupId, pieceIds: renamedPieces.map((piece) => piece.id) };
    setGroups((items) => items.map((group) => {
      if (group.id === source.id) {
        const pieces = group.pieces.filter((piece) => !renamedById.has(piece.id));
        return { ...group, pieces, form: pieces[0]?.form ?? group.form, subgroups: group.subgroups.filter((item) => item.id !== subgroup.id) };
      }
      if (group.id === target.id) return { ...group, pieces: [...group.pieces, ...renamedPieces], subgroups: [...group.subgroups, movedSubgroup] };
      return group;
    }));
    if (activeGroupId === source.id && renamedById.has(activePieceId)) {
      const moved = renamedPieces.find((piece) => piece.id === renamedById.get(activePieceId));
      if (moved) { setActiveGroupId(target.id); setActivePieceId(moved.id); setForm(moved.form); }
    }
    setError(null); setNotice(`소그룹 ${subgroup.name}을 대그룹 ID ${target.displayId}로 이동했습니다. 배치 계산을 다시 실행해 주세요.`);
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const deletePiece = (id: string, groupId = activeGroupId) => {
    const group = groups.find((item) => item.id === groupId); if (!group || group.pieces.length <= 1) return;
    const remaining = group.pieces.filter((piece) => piece.id !== id);
    const subgroups = group.subgroups.map((subgroup) => ({ ...subgroup, pieceIds: subgroup.pieceIds.filter((pieceId) => pieceId !== id) })).filter((subgroup) => subgroup.pieceIds.length > 0);
    setGroups((items) => items.map((item) => item.id === groupId ? { ...item, pieces: remaining, form: remaining[0]!.form, subgroups } : item));
    if (groupId === activeGroupId && id === activePieceId) { const nextPiece = remaining[0]; if (nextPiece) selectPiece(nextPiece, activeGroupId); else { setActivePieceId(''); setForm(group.form); } }
  };
  const deleteSubgroup = (groupId: string, subgroupId: string) => {
    const group = groups.find(g => g.id === groupId);
    const subgroup = group?.subgroups.find(s => s.id === subgroupId);
    if (!group || !subgroup) return;
    const remove = () => {
      const next = deleteSubgroupDraft(group, subgroupId);
      setGroups(items => items.map(g => g.id === groupId ? deleteSubgroupDraft(g, subgroupId) : g));
      if (groupId === activeGroupId && subgroup.pieceIds.includes(activePieceId)) {
        setActivePieceId(next.pieces[0]?.id ?? '');
        setForm(next.pieces[0]?.form ?? group.form);
      }
      setDiagramTargets(current => Object.fromEntries(Object.entries(current).filter(([, id]) => id !== subgroupId)));
      clearCalculatedAllowanceResults();
      setError(null); setNotice(`${subgroup.name} 소그룹과 조각 ${subgroup.pieceIds.length}개를 삭제했습니다. 프로젝트 저장 시 반영됩니다.`);
    };
    const message = `${subgroup.name} 소그룹과 포함된 조각 ${subgroup.pieceIds.length}개를 삭제할까요? 다른 소그룹과 도면은 유지됩니다.`;
    if (Platform.OS === 'web') { if (window.confirm(message)) remove(); }
    else Alert.alert('소그룹 삭제', message, [{ text: '취소', style: 'cancel' }, { text: '삭제', style: 'destructive', onPress: remove }]);
  };
  const addGroup = () => {
    const next = newGroupDraft(groups.length + 1, false);
    next.form = { ...next.form, sideMargin: form.sideMargin, startEndMargin: form.startEndMargin };
    setGroups((items) => [...items, next]); setActiveGroupId(next.id); setActivePieceId(''); setForm(next.form); setPlan(null); setDraftJob(null); setPlanRequest(null); setMergedGroupPlans([]);
  };
  const renameGroupDisplayId = (id: string, value: string) => {
    const nextId = value.replace(/[^0-9]/g, '');
    const current = groups.find((group) => group.id === id);
    if (!current || nextId === current.displayId) return;
    const validation = validateGroupDisplayId(nextId, groups.filter((group) => group.id !== id).map((group) => group.displayId));
    if (validation) { setError(validation); return; }
    setError(null); setNotice('대그룹 ID가 변경되었습니다.');
    setGroups((items) => items.map((group) => group.id === id ? { ...group, displayId: nextId } : group));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const movePieceToGroup = (sourceGroupId: string, pieceId: string, targetDisplayId: string) => {
    const source = groups.find((group) => group.id === sourceGroupId);
    const target = groups.find((group) => group.displayId === targetDisplayId);
    if (!source || !target || source.id === target.id) return;
    if (source.pieces.length <= 1) { setError('대그룹에는 최소 1개의 조각이 필요합니다.'); return; }
    const sourcePiece = source.pieces.find((piece) => piece.id === pieceId);
    if (!sourcePiece) return;
    const targetSubgroup = target.subgroups[0] ?? { id: `${target.id}-subgroup-A`, name: 'A', pieceIds: [], expanded: true, difficulty: DEFAULT_DIFFICULTY, siteCount: '1', overallDimensions: emptySubgroupOverallDimensions() };
    const nextPieceIdValue = composePieceId(target.name, pieceNamePart(source.name, sourcePiece.id));
    if (target.pieces.some((piece) => piece.id === nextPieceIdValue)) { setError('대상 대그룹에 같은 조각 이름이 이미 있습니다.'); return; }
    const movedPiece = { ...sourcePiece, id: nextPieceIdValue, name: nextPieceIdValue, form: { ...sourcePiece.form, brand: target.form.brand, productNumber: target.form.productNumber, allowRotation: target.patternFixed ? false : sourcePiece.form.allowRotation } };
    setGroups((items) => items.map((group) => {
      if (group.id === source.id) { const pieces = group.pieces.filter((piece) => piece.id !== pieceId); const subgroups = group.subgroups.map((subgroup) => ({ ...subgroup, pieceIds: subgroup.pieceIds.filter((id) => id !== pieceId) })).filter((subgroup) => subgroup.pieceIds.length > 0); return { ...group, pieces, form: pieces[0]!.form, subgroups }; }
      if (group.id === target.id) return { ...group, pieces: [...group.pieces, movedPiece], subgroups: group.subgroups.length > 0 ? group.subgroups.map((subgroup, index) => index === 0 ? { ...subgroup, pieceIds: [...subgroup.pieceIds, movedPiece.id] } : subgroup) : [{ ...targetSubgroup, pieceIds: [movedPiece.id] }] };
      return group;
    }));
    if (activeGroupId === source.id && activePieceId === pieceId) { setActiveGroupId(target.id); setActivePieceId(nextPieceIdValue); setForm(movedPiece.form); }
    setError(null); setNotice(`${sourcePiece.id} 조각을 대그룹 ${target.displayId}로 이동했습니다. 배치 계산을 다시 실행해 주세요.`);
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  const renamePieceId = (groupId: string, pieceId: string, value: string) => {
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    const subgroup = group.subgroups.find(item => item.pieceIds.includes(pieceId));
    const nextId = composeSubgroupPieceId(group.name, subgroup?.name, value);
    const validation = validatePieceId(group.pieces, pieceId, nextId);
    if (validation) { setError(validation); return; }
    if (nextId === pieceId) return;
    setError(null);
    setNotice('조각 이름이 변경되었습니다. 배치 계산을 다시 실행해 주세요.');
    setGroups((items) => items.map((item) => item.id === groupId
      ? { ...item, pieces: item.pieces.map((piece) => piece.id === pieceId ? { ...piece, id: nextId, name: nextId } : piece), subgroups: item.subgroups.map((subgroup) => ({ ...subgroup, pieceIds: subgroup.pieceIds.map((id) => id === pieceId ? nextId : id) })) }
      : item));
    // A source ID is part of every calculated plan. Clear stale results so a
    // renamed piece can never be confirmed under the previous ID.
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
    if (activeGroupId === groupId && activePieceId === pieceId) setActivePieceId(nextId);
  };
  const renameGroup = (id: string, name: string) => {
    const nextName = name.trim();
    if (!nextName) return;
    const currentGroup = groups.find((group) => group.id === id);
    if (!currentGroup) return;
    setGroups((items) => items.map((group) => group.id === id ? {
      ...group,
      name: nextName,
      pieces: group.pieces.map((piece) => {
        // Group is the immutable prefix of every displayed piece name. Keep
        // the editable suffix while applying the new group name.
        const nextId = composePieceId(nextName, pieceNamePart(currentGroup.name, piece.id));
        return { ...piece, id: nextId, name: nextId };
      }),
    } : group));
    setSavedGroupPlanViews((views) => {
      const next = { ...views };
      delete next[id];
      return next;
    });
    if (id === activeGroupId) {
      const activePiece = currentGroup.pieces.find((piece) => piece.id === activePieceId);
      if (activePiece) setActivePieceId(composePieceId(nextName, pieceNamePart(currentGroup.name, activePiece.id)));
      setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({});
    }
  };
  const deleteGroup = (id: string) => {
    if (groups.length <= 1) return;
    if (hasAssignedSubgroups(groups, id)) { setError('소그룹이 연결된 대그룹은 삭제할 수 없습니다. 소그룹의 대그룹 ID를 먼저 변경해 주세요.'); return; }
    const remaining = groups.filter((group) => group.id !== id);
    setGroups(remaining);
    if (id === activeGroupId) selectGroup(remaining[0]!);
  };
  const changeMergeGroup = (id: string, mergeGroupId: string | undefined) => {
    const source = groups.find((group) => group.id === id);
    if (!source) return;
    setGroups((items) => items.map((group) => {
      const linked = group.id === id || (mergeGroupId !== undefined && mergeGroupId !== DISABLED_MERGE_GROUP_ID && group.mergeGroupId === mergeGroupId);
      if (!linked) return group;
      const pieces = group.pieces.map((piece) => ({ ...piece, form: { ...piece.form, brand: source.form.brand, productNumber: source.form.productNumber } }));
      return { ...group, mergeGroupId: group.id === id ? mergeGroupId : group.mergeGroupId, form: { ...group.form, brand: source.form.brand, productNumber: source.form.productNumber }, pieces };
    }));
    setForm((current) => ({ ...current, brand: source.form.brand, productNumber: source.form.productNumber }));
    setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false);
  };
  useEffect(() => { void refreshLibrary().catch((caught) => setError(messageOf(caught))); }, [refreshLibrary]);
  useEffect(() => {
    if (!draftOwner) return;
    let active = true;
    routedProjectRef.current = null;
    routedJobRef.current = null;
    const firstOpen = !initializedDraft.current;
    initializedDraft.current = true;
    if (previousDraftOwner.current && previousDraftOwner.current !== draftOwner) {
      const fresh = newGroupDraft(1);
      setProjectId(null); setProjectName('새 프로젝트'); setGroups([fresh]); setActiveGroupId(fresh.id); setActivePieceId(fresh.pieces[0]!.id); setForm(fresh.form);
      setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setDiagramTargets({}); setUseRemnants(false);
    }
    previousDraftOwner.current = draftOwner;
    void (async () => {
      try {
        const reload = Platform.OS === 'web' && typeof performance !== 'undefined'
          && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';
        const skipDraft = !!requestedJob || (routeNewProject === '1' && (!firstOpen || !reload));
        const restored = skipDraft ? { draft: null, recovered: false } : await loadInputDraft(draftOwner, requestedProject ?? (routeNewProject === '1' ? null : undefined));
        if (!active) return;
        const draft = restored.draft;
        if (draft) {
          const preference = draft.placementPreference ??
            (draft.groups.some(group => group.subgroups.some(subgroup => (subgroup.cutGroupOrder ?? 1) > 1)) ? DEFAULT_PLACEMENT_PREFERENCE : undefined);
          if (preference) {
            restoredPlacementPreference.current = true;
            setPlacementPreference(preference);
          }
          const group = draft.groups.find(item => item.id === draft.activeGroupId) ?? draft.groups[0]!;
          const piece = group.pieces.find(item => item.id === draft.activePieceId) ?? group.pieces[0];
          setProjectId(draft.projectId); setProjectName(draft.projectName); setGroups(draft.groups);
          setActiveGroupId(group.id); setActivePieceId(piece?.id ?? ''); setForm(piece?.form ?? group.form);
          setUseRemnants(draft.useRemnants); setDiagramPart(draft.diagramPart); setDiagramTargets(draft.diagramTargets);
          setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setCandidateComparison([]); setConfirmed(false); setCuttingComplete(false);
          if (requestedProject) routedProjectRef.current = requestedProject;
          if (routeNewProject === '1') routedProjectRef.current = 'new';
          setNotice(restored.recovered ? '최근 1분 자동 백업에서 입력을 복구했습니다. 배치는 다시 계산해 주세요.' : '임시저장된 입력을 복원했습니다. 배치는 다시 계산해 주세요.');
        }
        setHydratedDraftRoute(draftRoute);
      } catch (caught) { if (active) setError(messageOf(caught)); }
    })();
    return () => { active = false; };
  }, [draftOwner, draftRoute, requestedProject, requestedJob, routeNewProject]);
  useEffect(() => {
    if (!draftToSave || busy) return;
    void saveInputDraft(draftToSave).catch(caught => setError(`입력 임시저장 실패: ${messageOf(caught)} 새로고침 전에 프로젝트를 저장해 주세요.`));
  }, [draftToSave, busy]);
  useEffect(() => startInputBackup(() => latestDraft.current, caught => setError(`1분 로컬 백업 실패: ${messageOf(caught)}`)), []);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') return installInputReloadGuard(window);
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const flush = () => {
      if (latestDraft.current) void saveInputDraft(latestDraft.current).catch(caught => setError(`입력 백업 실패: ${messageOf(caught)}`));
    };
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', hide);
    return () => { window.removeEventListener('pagehide', flush); window.removeEventListener('beforeunload', flush); document.removeEventListener('visibilitychange', hide); };
  }, []);
  useEffect(() => {
    if (hydratedDraftRoute !== draftRoute) return;
    const id = Array.isArray(routeProjectId) ? routeProjectId[0] : routeProjectId;
    if (!id || routedProjectRef.current === id) return;
    // The input tab stays mounted while switching tabs. A project created
    // from the projects tab may therefore require one fresh library read
    // before its route can be restored.
    if (library.projects === undefined) {
      void refreshLibrary().catch((caught) => setError(messageOf(caught)));
      return;
    }
    const project = library.projects.find((item) => item.id === id);
    if (!project) {
      // 건설매니저 연결 창 등 다른 화면에서 방금 만든 프로젝트는 이 화면의 목록에 아직 없습니다.
      // 한 번 다시 읽고, 그래도 없으면 멈추지 않도록 현재 입력으로 엽니다.
      if (refreshedForProjectRef.current !== id) {
        refreshedForProjectRef.current = id;
        void refreshLibrary().catch((caught) => setError(messageOf(caught)));
        return;
      }
      routedProjectRef.current = id;
      setNotice('요청한 프로젝트를 찾을 수 없어 현재 입력을 열었습니다.');
      return;
    }
    routedProjectRef.current = id;
    restoreProject(project, library);
  }, [library, refreshLibrary, restoreProject, routeProjectId, hydratedDraftRoute, draftRoute]);
  useEffect(() => {
    if (hydratedDraftRoute !== draftRoute) return;
    if (routeNewProject !== '1' || routedProjectRef.current === 'new') return;
    routedProjectRef.current = 'new';
    const fresh = newGroupDraft(1);
    setProjectId(null); setProjectName('새 프로젝트'); setGroups([fresh]); setActiveGroupId(fresh.id); setActivePieceId(fresh.pieces[0]!.id); setForm(fresh.form); setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setCandidateComparison([]); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]);
  }, [routeNewProject, hydratedDraftRoute, draftRoute]);
  useEffect(() => {
    if (!inputReady || busy) return;
    void AsyncStorage.setItem(CURRENT_GROUP_ESTIMATE_STORAGE_KEY, JSON.stringify(createCurrentEstimateSnapshot(groups, projectId, placementPreference))).catch(caught => setError(`견적 입력 백업 실패: ${messageOf(caught)}`));
  }, [groups, projectId, inputReady, busy, placementPreference]);
  useEffect(() => {
    if (!inputReady || !projectId || !projectName.trim()) return;
    void AsyncStorage.setItem(
      CURRENT_PROJECT_CONTEXT_STORAGE_KEY,
      serializeCurrentProjectContext({ id: projectId, name: projectName }),
    );
  }, [projectId, projectName, inputReady]);
  useEffect(() => {
    void AsyncStorage.getItem(AUTO_SAVE_HISTORY_STORAGE_KEY).then((stored) => setAutoSaveHistory(parseAutoSaveHistory(stored))).catch(() => setAutoSaveHistory(false));
  }, []);
  // Persist the active calculated view in memory while the operator moves
  // between groups and pieces; this does not write to project history.
  useEffect(() => {
    saveActivePlanView();
  }, [saveActivePlanView]);
  const toggleAutoSaveHistory = (value: boolean) => {
    setAutoSaveHistory(value);
    void AsyncStorage.setItem(AUTO_SAVE_HISTORY_STORAGE_KEY, String(value));
  };

  const computeAgainst = useCallback((nextForm: CuttingFormState, inventory: LibraryDocument, timestampMs = Date.now(), remnants = inventory.remnants, completed = false, completedIds: number[] = [], preferredJobId?: string) => {
    const activeGroup = groups.find((group) => group.id === activeGroupId);
    const normalizedForm = withProductionDefaults({ ...nextForm, allowRotation: activeGroup?.patternFixed ? false : nextForm.allowRotation });
    const activeSubgroup = activeGroup?.subgroups.find((subgroup) => subgroup.pieceIds.includes(activePieceId));
    const baseRequest = toRemnantPlanRequest(normalizedForm, remnants);
    const request = { ...baseRequest, quantity: multiplyPieceQuantityBySiteCount(baseRequest.quantity, activeSubgroup?.siteCount) };
    const nextPlan = planWithRemnants(request);
    setCandidateComparison(nextPlan.newRollResult?.optimizationStatus === 'approximate' ? compareContinuousRollCandidates(request) : []);
    const createdAt = new Date(timestampMs).toISOString();
    const nextJob = buildSavedCuttingJob({
      id: preferredJobId ?? createUniqueUiId('job', timestampMs, inventory.jobs.map((job) => job.id)),
      name: request.productNumber ? `${request.brand} ${request.productNumber} 작업` : `${request.brand} 작업`, createdAt, request, plan: nextPlan, inventory: inventory.remnants,
      groupId: activeGroup?.id,
      filmName: activeGroup?.filmName,
      subgroupName: activeSubgroup?.name,
      cutGroupOrder: activeSubgroup?.cutGroupOrder,
      siteCount: normalizeSubgroupSiteCount(activeSubgroup?.siteCount),
      difficulty: activeSubgroup?.difficulty,
      diagramShapeKey: activeSubgroup?.diagramShapeKey, installationPart: activeSubgroup?.installationPart,
      constructionCostPerM: activeSubgroup?.constructionCostPerM,
      subgroupOverallDimensions: activeSubgroup ? storedSubgroupOverallDimensions(activeSubgroup.overallDimensions) : undefined,
      materialCostPerM: optionalCost(activeGroup?.materialCostPerM),
      constructionCostPerM2: optionalCost(activeGroup?.constructionCostPerM2),
    });
    const completedAt = completed ? new Date(timestampMs).toISOString() : undefined;
    const existing = preferredJobId ? inventory.jobs.find((job) => job.id === preferredJobId) : undefined;
    const jobWithStatus = { ...nextJob, isCuttingComplete: completed, ...(completedAt ? { cuttingCompletedAt: completedAt } : {}), completedPlacementIds: [...completedIds], ...(existing?.isInventoryConfirmed ? { isInventoryConfirmed: true, inventoryConfirmedAt: existing.inventoryConfirmedAt } : {}) };
    setForm(normalizedForm); setGroups((items) => items.map((group) => group.id === activeGroupId ? { ...group, form: normalizedForm, pieces: group.pieces.map((piece) => piece.id === activePieceId ? { ...piece, form: normalizedForm } : piece) } : group)); setPlanRequest(request); setPlan(nextPlan); setDraftJob(jobWithStatus); setBatchPlans(null); setConfirmed(false); setCuttingComplete(completed); setManualPlacements(null); setCheckedPlacementIds(completedIds);
    return { request, nextPlan, nextJob: jobWithStatus };
  }, [activeGroupId, activePieceId, groups]);

  const calculate = useCallback(async (nextForm = form, nextUseRemnants = useRemnants, completed = false, completedIds: number[] = [], preferredJobId?: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const latest = await refreshLibrary();
      const computed = computeAgainst(nextForm, latest, Date.now(), nextUseRemnants ? latest.remnants : [], completed, completedIds, preferredJobId);
      setPendingBatchSave(null);
      if (autoSaveHistory) {
        await repository.saveJob(computed.nextJob);
        await refreshLibrary();
        setNotice('계산 결과를 작업 이력에 자동 저장했습니다. 작업 확정 전까지 재고는 변경되지 않습니다.');
      } else {
        setNotice('계산이 완료되었습니다. 작업 이력에는 저장하지 않았습니다. 필요하면 프로젝트 저장을 눌러 주세요.');
      }
    } catch (caught) {
      setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]); setError(messageOf(caught));
    } finally { setBusy(false); }
  }, [autoSaveHistory, computeAgainst, form, refreshLibrary, useRemnants]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(placementPreferenceKey).then(raw => {
      if (active && raw && !restoredPlacementPreference.current) setPlacementPreference(parsePlacementPreference(JSON.parse(raw)));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const changePlacementPreference = (next: PlacementPreference) => {
    setPlacementPreference(next);
    void AsyncStorage.setItem(placementPreferenceKey, JSON.stringify(next)).catch(() => setError('배치 우선순위를 저장하지 못했습니다.'));
    setPendingBatchSave(null); setMergedGroupPlans([]); setBatchPlans(null); setSavedGroupPlanViews({});
    setDraftJob(null); setPlan(null); setPlanRequest(null); setManualPlacements(null); setCheckedPlacementIds([]);
    setConfirmed(false); setCuttingComplete(false);
    setNotice('우선순위를 변경했습니다. 현재 조각 배치를 다시 실행해 주세요.');
  };

  const activateStrictSubgroupPlacement = () => changePlacementPreference({
    ...placementPreference,
    priority: 'subgroup',
    optimization: {
      ...placementPreference.optimization,
      subgroup: { ...materialOptimization(placementPreference, 'subgroup'), enabled: false },
    },
  });

  const separateSubgroupsForCutting = () => {
    if (busy) return;
    let order = 0;
    setGroups(groups.map(group => group.mergeGroupId === DISABLED_MERGE_GROUP_ID ? group : {
      ...group,
      subgroups: group.subgroups.map(subgroup => subgroup.pieceIds.length
        ? { ...subgroup, cutGroupOrder: ++order }
        : subgroup),
    }));
    activateStrictSubgroupPlacement();
    setNotice('소그룹마다 별도 그룹화 ID를 지정했습니다. 현재 조각 배치를 실행해 주세요.');
  };

  const openCurrentPlanning = async () => {
    try {
      await AsyncStorage.setItem(CURRENT_GROUP_ESTIMATE_STORAGE_KEY,
        JSON.stringify(createCurrentEstimateSnapshot(groups, projectId, placementPreference)));
      router.push('/planning');
    } catch (caught) {
      setError(`배치 설정을 저장하지 못했습니다: ${messageOf(caught)}`);
    }
  };

  const calculateGroup = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const latest = await refreshLibrary();
      // Compatible major groups share physical rolls during this calculation.
      const targetGroups = groups;
      const requests: GroupedPieceRequest[] = targetGroups.flatMap((group) => group.pieces.map((piece) => {
        const normalized = withProductionDefaults({ ...piece.form, allowRotation: group.patternFixed ? false : piece.form.allowRotation });
        const subgroup = group.subgroups.find((item) => item.pieceIds.includes(piece.id));
        const baseRequest = toRemnantPlanRequest(normalized, []);
        return { groupId: group.id, groupName: group.name, pieceId: piece.id, pieceName: piece.id, mergeGroupId: group.mergeGroupId, subgroupName: subgroup?.name, cutGroupOrder: subgroup ? subgroup.cutGroupOrder ?? 1 : undefined, siteCount: normalizeSubgroupSiteCount(subgroup?.siteCount), difficulty: subgroup?.difficulty, diagramShapeKey: subgroup?.diagramShapeKey, installationPart: subgroup?.installationPart, constructionCostPerM: subgroup?.constructionCostPerM, subgroupOverallDimensions: subgroup ? storedSubgroupOverallDimensions(subgroup.overallDimensions) : undefined, request: { ...baseRequest, quantity: multiplyPieceQuantityBySiteCount(baseRequest.quantity, subgroup?.siteCount) }, filmName: group.filmName, materialCostPerM: optionalCost(group.materialCostPerM), constructionCostPerM2: optionalCost(group.constructionCostPerM2) };
      })).filter(({ request }) => Number.isFinite(request.pieceWidthMm) && request.pieceWidthMm > 0
        && Number.isFinite(request.pieceLengthMm) && request.pieceLengthMm > 0
        && Number.isInteger(request.quantity) && request.quantity > 0);
      if (requests.length === 0) throw new Error('재단 폭·길이·수량이 입력된 조각이 없습니다.');
      const inventory = nextInventory(latest, useRemnants);
      const independentCache = new Map<string, GroupedPiecePlan[]>();
      const comparisons = PLACEMENT_PRIORITIES.map(priority => {
        const merged = planMergedGroups(requests, FIXED_ROLL_WIDTH_MM, inventory, useRemnants, { ...placementPreference, priority });
        const mergedSourceIds = new Set(merged.flatMap(entry => entry.sourceIds));
        const consumed = new Set(merged.flatMap(entry => entry.inventoryDelta.removeIds));
        const independentKey = JSON.stringify([[...mergedSourceIds].sort(), [...consumed].sort()]);
        let independent = independentCache.get(independentKey);
        if (!independent) {
          independent = planGroupedPieces(requests.filter(entry => !mergedSourceIds.has(`${entry.groupId}-${entry.pieceId}`)), inventory.filter(item => !consumed.has(item.id)));
          independentCache.set(independentKey, independent);
        }
        const rolls = [...merged.map(entry => ({ result: entry.result, width: FIXED_ROLL_WIDTH_MM })),
          ...independent.flatMap(entry => entry.plan.newRollResult ? [{ result: entry.plan.newRollResult, width: entry.request.rollWidthMm }] : [])];
        const length = rolls.reduce((sum, roll) => sum + roll.result.usedLengthMm, 0);
        const filmArea = rolls.reduce((sum, roll) => sum + roll.width * roll.result.usedLengthMm, 0);
        const pieceArea = rolls.reduce((sum, roll) => sum + roll.result.placements.reduce((area, piece) => area + piece.width * piece.height, 0), 0);
        return { priority, merged, mergedSourceIds, independent, length, utilization: filmArea ? 100 * pieceArea / filmArea : 0 };
      });
      const { merged, mergedSourceIds, independent: independentPlans } = comparisons.find(row => row.priority === placementPreference.priority)!;
      setPlacementComparisons({ signature: placementSignature, rows: comparisons.map(({ priority, length, utilization }) => ({ priority, length, utilization })) });
      // A merged source is saved as a normal job for history/estimates, but its
      // inventory is reserved by the merged-roll plan, never by the per-piece
      // confirmation transaction.
      const mergedSourceRequests = requests.filter((entry) => mergedSourceIds.has(`${entry.groupId}-${entry.pieceId}`));
      const mergedSourcePlans = planGroupedPieces(mergedSourceRequests, []);
      const plansBySourceId = new Map([...independentPlans, ...mergedSourcePlans].map((entry) => [`${entry.groupId}-${entry.pieceId}`, entry]));
      const planned = requests.map((entry) => plansBySourceId.get(`${entry.groupId}-${entry.pieceId}`)).filter((entry): entry is GroupedPiecePlan => entry !== undefined);
      const confirmablePlans = planned.filter((entry) => !mergedSourceIds.has(`${entry.groupId}-${entry.pieceId}`));
      const generatedIds = latest.jobs.map((job) => job.id);
      const generatedMergedIds = latest.mergedJobs.map((job) => job.id);
      const sourceJobIds = new Map<string, string>();
      const savedJobIds: string[] = [];
      const timestamp = Date.now();
      const jobsToSave: SavedCuttingJob[] = [];
      for (const [index, entry] of planned.entries()) {
        const id = createUniqueUiId('job', timestamp + index, generatedIds);
        generatedIds.push(id);
        savedJobIds.push(id);
        sourceJobIds.set(`${entry.groupId}-${entry.pieceId}`, id);
        const job = buildSavedCuttingJob({ id, name: `${entry.groupName} · ${entry.pieceName} 작업`, groupId: entry.groupId, createdAt: new Date(timestamp + index).toISOString(), request: entry.request, plan: entry.plan, inventory: entry.inventoryBefore, filmName: entry.filmName, subgroupName: entry.subgroupName, cutGroupOrder: entry.cutGroupOrder, siteCount: entry.siteCount, difficulty: entry.difficulty, diagramShapeKey: entry.diagramShapeKey, installationPart: entry.installationPart, constructionCostPerM: entry.constructionCostPerM, subgroupOverallDimensions: entry.subgroupOverallDimensions, materialCostPerM: entry.materialCostPerM, constructionCostPerM2: entry.constructionCostPerM2 });
        jobsToSave.push(job);
      }
      const plannedWithIds = planned.map((entry, index) => ({ ...entry, savedJobId: savedJobIds[index] }));
      const mergedJobsToSave: SavedMergedCuttingJob[] = [];
      for (const [index, entry] of merged.entries()) {
        const mergedJob: SavedMergedCuttingJob = {
          id: createUniqueUiId('merged-job', timestamp + 1000 + index, generatedMergedIds),
          name: `병합 ${entry.mergeGroupId} · ${entry.groupNames.join(' + ')}`,
          mergeGroupId: entry.mergeGroupId,
          groupNames: [...entry.groupNames],
          sourceJobIds: entry.sourceIds
            .map((sourceId) => sourceJobIds.get(sourceId))
            .filter((id): id is string => id !== undefined),
          sourceIds: [...entry.sourceIds],
          createdAt: new Date(timestamp + 1000 + index).toISOString(),
          updatedAt: new Date(timestamp + 1000 + index).toISOString(),
          rollWidthMm: FIXED_ROLL_WIDTH_MM,
          usedLengthMm: entry.result.usedLengthMm,
          producedQuantity: entry.producedQuantity,
          utilizationPercent: entry.result.utilizationPercent,
          wastePercent: entry.result.wastePercent,
          placements: entry.result.placements.map((placement) => ({ ...placement })),
          remnantIds: entry.remnantUses.map((use) => use.remnantId),
          remnantSummary: entry.remnantUses.map((use) => ({ id: use.remnantId, widthMm: use.widthMm, lengthMm: use.lengthMm, quantity: 1 })),
        };
        generatedMergedIds.push(mergedJob.id);
        mergedJobsToSave.push(mergedJob);
      }
      if (autoSaveHistory) {
        await repository.saveBatchJobs(jobsToSave, mergedJobsToSave);
        setPendingBatchSave(null);
      } else {
        setPendingBatchSave({ jobs: jobsToSave, mergedJobs: mergedJobsToSave });
      }
      const nextBatchPlans = confirmablePlans.map((entry) => ({ ...entry, savedJobId: savedJobIds[planned.indexOf(entry)] }));
      setBatchPlans(nextBatchPlans);
      setMergedGroupPlans(merged);
      // Restore the same shared-roll calculation from any participating group.
      setSavedGroupPlanViews((current) => ({
        ...current,
        ...Object.fromEntries(targetGroups.map((group) => [group.id, {
          pieces: Object.fromEntries(plannedWithIds.flatMap((entry, index) => entry.groupId === group.id ? [[entry.pieceId, {
            plan: entry.plan,
            planRequest: entry.request,
            draftJob: jobsToSave[index] ?? null,
            manualPlacements: null,
            checkedPlacementIds: [],
            candidateComparison: entry.plan.newRollResult?.optimizationStatus === 'approximate' ? compareContinuousRollCandidates(entry.request) : [],
            confirmed: false,
            cuttingComplete: false,
          }]] : [])),
          batchPlans: nextBatchPlans,
          mergedGroupPlans: merged,
          pendingBatchSave: autoSaveHistory ? null : { jobs: jobsToSave, mergedJobs: mergedJobsToSave },
        }])),
      }));
      const active = plannedWithIds.find((entry) => entry.groupId === activeGroupId && entry.pieceId === activePieceId) ?? plannedWithIds[0];
      if (active) activateBatchPlan(active);
      if (autoSaveHistory) await refreshLibrary();
      setNotice(`${planned.length}개 조각의 전체 배치 계산이 완료되었습니다.${autoSaveHistory ? ' 작업 이력에 자동 저장했습니다.' : ' 작업 이력에는 저장하지 않았습니다. 프로젝트 저장을 눌러 보관할 수 있습니다.'}${merged.some((entry) => entry.remnantUses.length > 0) ? ' 병합 롤 자투리 사용 계획도 반영했습니다.' : ''}`);
    } catch (caught) { setError(`전체 조각을 배치하지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };

  const activateBatchPlan = (entry: GroupedPiecePlan) => {
    const nextForm = formFromRequest(entry.request, entry.siteCount);
    const createdAt = new Date().toISOString();
    const nextJob = buildSavedCuttingJob({ id: entry.savedJobId ?? createUniqueUiId('job', Date.now(), library.jobs.map((job) => job.id)), name: `${entry.groupName} · ${entry.pieceName} 작업`, groupId: entry.groupId, createdAt, request: entry.request, plan: entry.plan, inventory: entry.inventoryBefore, filmName: entry.filmName, subgroupName: entry.subgroupName, cutGroupOrder: entry.cutGroupOrder, siteCount: entry.siteCount, difficulty: entry.difficulty, diagramShapeKey: entry.diagramShapeKey, installationPart: entry.installationPart, constructionCostPerM: entry.constructionCostPerM, subgroupOverallDimensions: entry.subgroupOverallDimensions, materialCostPerM: entry.materialCostPerM, constructionCostPerM2: entry.constructionCostPerM2 });
    setCandidateComparison(entry.plan.newRollResult?.optimizationStatus === 'approximate' ? compareContinuousRollCandidates(entry.request) : []);
    setActiveGroupId(entry.groupId); setActivePieceId(entry.pieceId); setForm(nextForm); setPlanRequest(entry.request); setPlan(entry.plan); setDraftJob(nextJob); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]);
  };

  const reset = () => {
    const fresh = newGroupDraft(1); setProjectId(null); setProjectName('새 프로젝트'); setGroups([fresh]); setActiveGroupId(fresh.id); setActivePieceId(fresh.pieces[0]!.id); setForm(fresh.form); setUseRemnants(false); setPlan(null); setPlanRequest(null); setDraftJob(null); setPendingBatchSave(null); setBatchPlans(null); setMergedGroupPlans([]); setSavedGroupPlanViews({}); setCandidateComparison([]); setConfirmed(false); setCuttingComplete(false); setManualPlacements(null); setCheckedPlacementIds([]); setError(null); setNotice(null);
  };

  const confirmJob = async () => {
    if (plan === null || planRequest === null || draftJob === null || confirmed) return;
    if (activeMergedPlan || activeMergedJob) {
      setError('이 조각은 병합 롤에 포함되어 있습니다. 개별 확정 대신 하단의 병합 롤 재고 확정을 사용해 주세요.');
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      await repository.confirmJob(draftJob, plan.inventoryDelta);
      const latest = await refreshLibrary();
      const confirmedAt = latest.jobs.find((job) => job.id === draftJob.id)?.inventoryConfirmedAt ?? new Date().toISOString();
      setLibrary(latest); setDraftJob({ ...draftJob, isInventoryConfirmed: true, inventoryConfirmedAt: confirmedAt }); setConfirmed(true);
      const residualCount = plan.inventoryDelta.add.filter((item) => !plan.inventoryDelta.removeIds.includes(item.id)).length;
      setNotice(`작업을 확정했습니다. 재고 반영 완료 · 저장된 잔여 자투리 ${residualCount}건`);
    } catch (caught) {
      setError(`재고가 변경되어 확정하지 못했습니다. 최신 재고로 다시 계산했습니다. ${messageOf(caught)}`);
      try { const latest = await refreshLibrary(); computeAgainst(form, latest, Date.now(), useRemnants ? latest.remnants : []); }
      catch (refreshError) { setPlan(null); setPlanRequest(null); setDraftJob(null); setError(`최신 재고를 불러오지 못했습니다. ${messageOf(refreshError)}`); }
    } finally { setBusy(false); }
  };

  const confirmBatch = async () => {
    if (!batchPlans || batchPlans.length === 0) return;
    const ids = batchPlans.map((entry) => entry.savedJobId).filter((id): id is string => Boolean(id));
    if (ids.length !== batchPlans.length) { setError('그룹 작업 ID가 없어 다시 계산해야 합니다.'); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      // 자동저장 OFF 상태에서는 계산 결과가 임시 상태이므로, 명시적인
      // 재고 확정 시점에만 저장한 뒤 동일한 최신 문서를 기준으로 검증한다.
      const source = pendingBatchSave ? await ensurePendingBatchSaved() : (await repository.load()).document;
      const merged = source.mergedJobs.find((job) => job.isCuttingComplete && job.sourceJobIds.some((id) => ids.includes(id)));
      if (merged) { setError(`병합 롤 ${merged.name}이 이미 완료되어 순차 자투리 배치를 함께 확정할 수 없습니다.`); return; }
      const jobs = ids.map((id) => source.jobs.find((job) => job.id === id));
      if (jobs.some((job) => job === undefined)) { setError('확정 대상 작업이 변경되어 다시 계산해야 합니다.'); return; }
      if (jobs.some((job) => job!.isInventoryConfirmed)) { setError('이미 재고 확정된 작업이 포함되어 있습니다.'); return; }
      const delta = aggregateInventoryDelta(batchPlans);
      await repository.confirmJobs(jobs as SavedCuttingJob[], delta);
      await refreshLibrary();
      const residualCount = delta.add.filter((item) => !delta.removeIds.includes(item.id)).length;
      setConfirmed(true);
      setNotice(`${batchPlans.length}개 조각을 하나의 재고 트랜잭션으로 확정했습니다. 저장된 잔여 자투리 ${residualCount}건`);
    } catch (caught) {
      setError(`그룹 작업을 함께 확정하지 못했습니다. ${messageOf(caught)}`);
      await refreshLibrary();
    } finally { setBusy(false); }
  };

  const savePreset = async () => {
    setBusy(true); setError(null);
    try {
      const request = toRemnantPlanRequest(form, []);
      const nowMs = Date.now(); const now = new Date(nowMs).toISOString();
      const preset: FilmPreset = {
        id: createUniqueUiId('preset', nowMs, library.presets.map((item) => item.id)),
        brand: request.brand, productNumber: request.productNumber, rollWidthMm: request.rollWidthMm,
        pieceWidthMm: request.pieceWidthMm, pieceLengthMm: request.pieceLengthMm, gapMm: request.gapMm,
        ...(request.sourcePieceWidthMm === undefined ? {} : { sourcePieceWidthMm: request.sourcePieceWidthMm }),
        ...(request.sourcePieceLengthMm === undefined ? {} : { sourcePieceLengthMm: request.sourcePieceLengthMm }),
        ...(request.cutAllowanceMm === undefined ? {} : { cutAllowanceMm: request.cutAllowanceMm }),
        sideMarginMm: request.sideMarginMm, startEndMarginMm: request.startEndMarginMm,
        allowRotation: request.allowRotation, createdAt: now, updatedAt: now,
      };
      await repository.savePreset(preset); await refreshLibrary(); setNotice('현재 규격을 프리셋으로 저장했습니다.');
    } catch (caught) { setError(messageOf(caught)); } finally { setBusy(false); }
  };

  const loadPreset = (preset: FilmPreset) => {
    const restored = restoreCutAllowanceDimensions(preset);
    return void calculate({
      brand: preset.brand, productNumber: preset.productNumber, rollWidth: String(FIXED_ROLL_WIDTH_MM),
      pieceWidth: String(restored.sourcePieceWidthMm), pieceLength: String(restored.sourcePieceLengthMm), cutAllowance: String(restored.cutAllowanceMm), quantity: form.quantity,
      gap: String(DEFAULT_GAP_MM), sideMargin: String(preset.sideMarginMm), startEndMargin: String(preset.startEndMarginMm), allowRotation: true,
    });
  };
  const loadJob = (job: SavedCuttingJob) => void calculate(formFromSavedJob(job), useRemnants, Boolean(job.isCuttingComplete), job.completedPlacementIds ?? [], job.id);
  useEffect(() => {
    if (hydratedDraftRoute !== draftRoute) return;
    const id = Array.isArray(routeJobId) ? routeJobId[0] : routeJobId;
    if (!id || routedJobRef.current === id) return;
    const job = library.jobs.find((item) => item.id === id);
    if (!job) return;
    routedJobRef.current = id;
    loadJob(job);
  }, [library.jobs, loadJob, routeJobId, hydratedDraftRoute, draftRoute]);
  const deletePreset = async (id: string) => withBusy(async () => { await repository.deletePreset(id); await refreshLibrary(); }, setBusy, setError);
  const ensurePendingBatchSaved = async (): Promise<LibraryDocument> => {
    if (!pendingBatchSave) return library;
    await repository.saveBatchJobs(pendingBatchSave.jobs, pendingBatchSave.mergedJobs);
    setPendingBatchSave(null);
    return refreshLibrary();
  };
  const saveProject = async () => {
    if (!draftJob && !pendingBatchSave) return;
    setBusy(true); setError(null);
    try {
      const latest = await repository.load();
      const name = projectName.trim() || '새 프로젝트';
      const existingByName = latest.document.projects?.find((project) => project.name.trim() === name);
      const nowMs = Date.now();
      const id = projectId ?? existingByName?.id ?? createUniqueUiId('project', nowMs, (latest.document.projects ?? []).map((project) => project.id));
      const existing = (latest.document.projects ?? []).find((project) => project.id === id);
      const jobs = pendingBatchSave?.jobs ?? (draftJob ? [draftJob] : []);
      const mergedJobs = pendingBatchSave?.mergedJobs ?? [];
      const preservedJobs = existing
        ? latest.document.jobs.filter((job) => existing.jobIds.includes(job.id) && !jobs.some((item) => item.id === job.id || item.name === job.name))
        : [];
      const preservedMergedJobs = existing
        ? latest.document.mergedJobs.filter((job) => existing.mergedJobIds.includes(job.id) && !mergedJobs.some((item) => item.id === job.id || item.name === job.name))
        : [];
      const allJobs = [...preservedJobs, ...jobs];
      const allMergedJobs = [...preservedMergedJobs, ...mergedJobs];
      const project: SavedProject = {
        cutSettings: projectCutSettings(groups, placementPreference),
        id, name, jobIds: allJobs.map((job) => job.id), mergedJobIds: allMergedJobs.map((job) => job.id),
        materialCostPerM: optionalCost(groups[0]?.materialCostPerM) ?? DEFAULT_MATERIAL_COST_PER_M,
        constructionCostPerM2: optionalCost(groups[0]?.constructionCostPerM2) ?? 15_000,
        createdAt: existing?.createdAt ?? new Date(nowMs).toISOString(), updatedAt: new Date(nowMs).toISOString(),
      };
      await repository.saveProjectBundle(project, allJobs, allMergedJobs);
      setProjectId(id); setProjectName(name); setPendingBatchSave(null);
      await refreshLibrary();
      setNotice(`"${name}" 프로젝트를 저장했습니다.`);
    }
    catch (caught) { setError(`프로젝트를 저장하지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };

  const exportLibrary = async () => {
    setBusy(true); setError(null);
    try {
      const raw = await repository.exportDocument();
      const filename = `film-cutting-library-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === 'web') {
        const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
      } else {
        const FileSystem = await import('expo-file-system/legacy');
        const uri = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, raw, { encoding: FileSystem.EncodingType.UTF8 });
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: '프로젝트 백업 공유' });
        else throw new Error('이 기기에서는 파일 공유를 사용할 수 없습니다.');
      }
      setNotice('프로젝트 라이브러리를 JSON 파일로 내보냈습니다.');
    } catch (caught) { setError(`프로젝트를 내보내지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };

  const importLibrary = async () => {
    setBusy(true); setError(null);
    try {
      let raw: string | null = null;
      if (Platform.OS === 'web') {
        raw = await new Promise<string | null>((resolve) => {
          const picker = document.createElement('input'); picker.type = 'file'; picker.accept = 'application/json,.json';
          picker.onchange = async () => { const file = picker.files?.[0]; resolve(file ? await file.text() : null); };
          picker.click();
        });
      } else {
        const picked = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
        if (!picked.canceled) {
          const FileSystem = await import('expo-file-system/legacy');
          raw = await FileSystem.readAsStringAsync(picked.assets[0]!.uri, { encoding: FileSystem.EncodingType.UTF8 });
        }
      }
      if (raw === null) return;
      await repository.importDocument(raw);
      await refreshLibrary();
      setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setConfirmed(false); setCuttingComplete(false); setCheckedPlacementIds([]);
      setNotice('프로젝트 라이브러리를 불러왔습니다.');
    } catch (caught) { setError(`프로젝트를 불러오지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };

  const markCuttingComplete = async () => {
    if (!draftJob) return;
    if (activeMergedPlan || activeMergedJob) {
      setError('이 조각은 병합 롤에 포함되어 있습니다. 하단의 병합 롤 전체 재단 완료를 사용해 주세요.');
      return;
    }
    setBusy(true); setError(null);
    try {
      const now = new Date().toISOString();
      const stored = library.jobs.find((job) => job.id === draftJob.id);
      const inventoryStatus = stored?.isInventoryConfirmed ? { isInventoryConfirmed: true, inventoryConfirmedAt: stored.inventoryConfirmedAt } : {};
      const next = cuttingComplete
        ? { ...draftJob, ...inventoryStatus, isCuttingComplete: false, updatedAt: now, cuttingCompletedAt: undefined, completedPlacementIds: [] }
        : { ...draftJob, ...inventoryStatus, isCuttingComplete: true, updatedAt: now, cuttingCompletedAt: now, completedPlacementIds: [...checkedPlacementIds].sort((a, b) => a - b) };
      await repository.saveJob(next);
      setDraftJob(next); setCuttingComplete(Boolean(next.isCuttingComplete));
      await refreshLibrary();
      setNotice(next.isCuttingComplete ? '재단 완료 상태를 저장했습니다.' : '재단 완료 상태를 해제했습니다.');
    } catch (caught) { setError(`재단 완료 상태를 저장하지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };
  const toggleMergedComplete = async (id: string) => {
    setBusy(true); setError(null);
    try {
      const source = pendingBatchSave ? await ensurePendingBatchSaved() : library;
      const current = source.mergedJobs.find((job) => job.id === id);
      if (!current) return;
      if (!current.isCuttingComplete && current.sourceJobIds.some((sourceId) => source.jobs.some((job) => job.id === sourceId && job.isInventoryConfirmed))) {
        setError('병합 롤의 원본 조각 중 이미 재고 확정된 작업이 있어 병합 롤을 완료 처리할 수 없습니다.');
        return;
      }
      const now = new Date().toISOString();
      const next = current.isCuttingComplete
        ? { ...current, isCuttingComplete: false, updatedAt: now, cuttingCompletedAt: undefined, completedPlacementIds: [] }
        : { ...current, isCuttingComplete: true, updatedAt: now, cuttingCompletedAt: now, completedPlacementIds: current.placements.map((placement) => placement.id) };
      await repository.saveMergedJob(next);
      await refreshLibrary();
      setNotice(next.isCuttingComplete ? '병합 롤 전체 재단 완료를 저장했습니다.' : '병합 롤 재단 완료를 해제했습니다.');
    } catch (caught) { setError(`병합 롤 완료 상태를 저장하지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };
  const toggleMergedPlacementComplete = async (jobId: string, placementId: number) => {
    setBusy(true); setError(null);
    try {
      const source = pendingBatchSave ? await ensurePendingBatchSaved() : library;
      const current = source.mergedJobs.find((job) => job.id === jobId);
      if (!current) return;
      const completedIds = new Set(current.completedPlacementIds ?? []);
      if (completedIds.has(placementId)) completedIds.delete(placementId);
      else completedIds.add(placementId);
      const nextCompletedPlacementIds = [...completedIds].sort((left, right) => left - right);
      const isComplete = current.placements.length > 0 && nextCompletedPlacementIds.length === current.placements.length;
      if (isComplete && !current.isCuttingComplete && current.sourceJobIds.some((sourceId) => source.jobs.some((job) => job.id === sourceId && job.isInventoryConfirmed))) {
        setError('병합 롤의 원본 조각 중 이미 재고 확정된 작업이 있어 병합 롤을 완료 처리할 수 없습니다.');
        return;
      }
      const now = new Date().toISOString();
      const next = { ...current, isCuttingComplete: isComplete, updatedAt: now, cuttingCompletedAt: isComplete ? now : undefined, completedPlacementIds: nextCompletedPlacementIds };
      await repository.saveMergedJob(next);
      await refreshLibrary();
      setNotice(isComplete ? '병합 롤의 모든 조각을 재단 완료로 저장했습니다.' : '병합 롤 배치 목록의 완료 상태를 저장했습니다.');
    } catch (caught) { setError(`병합 조각 완료 상태를 저장하지 못했습니다. ${messageOf(caught)}`); }
    finally { setBusy(false); }
  };
  const confirmMergedInventory = async (id: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const source = pendingBatchSave ? await ensurePendingBatchSaved() : library;
      const current = source.mergedJobs.find((job) => job.id === id);
      const planned = mergedGroupPlans.find((item) => item.mergeGroupId === current?.mergeGroupId && sameMergedSources(item.sourceIds, current.sourceIds));
      if (!current || !planned || current.isInventoryConfirmed) return;
      await repository.confirmMergedJob(current, planned.inventoryDelta);
      await refreshLibrary();
      setNotice(`병합 롤 재고를 확정했습니다. 자투리 ${planned.remnantUses.length}개를 반영했습니다.`);
    } catch (caught) {
      setError(`병합 롤 재고를 확정하지 못했습니다. ${messageOf(caught)}`);
      await refreshLibrary();
    } finally { setBusy(false); }
  };

  const saveRemnant = async (draft: RemnantDraft) => {
    const brand = form.brand.trim(); const productNumber = form.productNumber.trim();
    if (!brand) throw new Error('브랜드를 먼저 선택해 주세요.');
    setBusy(true);
    try {
      const nowMs = Date.now(); const now = new Date(nowMs).toISOString();
      const remnant: FilmRemnant = {
        id: createUniqueUiId('remnant', nowMs, library.remnants.map((item) => item.id)), brand, productNumber,
        widthMm: draft.widthMm, lengthMm: draft.lengthMm, quantity: draft.quantity, createdAt: now, updatedAt: now,
        ...(draft.note === undefined ? {} : { note: draft.note }),
      };
      await repository.saveRemnant(remnant);
      const latest = await refreshLibrary(); if (plan !== null) computeAgainst(form, latest, Date.now(), useRemnants ? latest.remnants : []);
      setNotice('자투리의 실제 크기를 저장했습니다.');
    } finally { setBusy(false); }
  };
  const deleteRemnant = async (id: string) => {
    setBusy(true); setError(null);
    try { await repository.deleteRemnant(id); const latest = await refreshLibrary(); if (plan !== null) computeAgainst(form, latest, Date.now(), useRemnants ? latest.remnants : []); setNotice('자투리 재고를 삭제했습니다.'); }
    catch (caught) { setError(messageOf(caught)); } finally { setBusy(false); }
  };

  const preview = useMemo(() => {
    if (plan?.newRollResult) return { result: plan.newRollResult, widthMm: planRequest?.rollWidthMm ?? 0, sideMarginMm: planRequest?.sideMarginMm ?? 0, startEndMarginMm: planRequest?.startEndMarginMm ?? 0, title: '새 연속 롤 배치' };
    const use = plan?.remnantUses[0]; const source = use && planRequest?.remnants.find((item) => item.id === use.remnantId);
    return use && source ? { result: use.result, widthMm: source.widthMm, sideMarginMm: planRequest?.sideMarginMm ?? 0, startEndMarginMm: planRequest?.startEndMarginMm ?? 0, title: '자투리 배치' } : null;
  }, [plan, planRequest]);
  const previewResult = preview ? { ...preview.result, placements: manualPlacements ?? preview.result.placements } : null;

  const exportCsv = async () => {
    if (!draftJob) return; setBusy(true); setError(null);
    try {
      const csv = createCsv(draftJob); const filename = `${safeFilename(draftJob.name)}.csv`;
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
      } else {
        const FileSystem = await import('expo-file-system/legacy'); const uri = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'CSV 작업지시서 공유' });
        else throw new Error('이 기기에서는 파일 공유를 사용할 수 없습니다.');
      }
      setNotice('CSV 작업지시서를 준비했습니다.');
    } catch (caught) { setError(`CSV를 내보내지 못했습니다. ${messageOf(caught)}`); } finally { setBusy(false); }
  };
  const exportPdf = async () => {
    if (!draftJob) return; setBusy(true); setError(null);
    try {
      const svg = previewResult && preview ? createLayoutSvgMarkup({ result: previewResult, rollWidthMm: preview.widthMm, displayLengthMm: previewResult.usedLengthMm, sideMarginMm: preview.sideMarginMm, startEndMarginMm: preview.startEndMarginMm }) : '';
      const html = createWorkOrderHtml(draftJob, svg);
      if (Platform.OS === 'web') await Print.printAsync({ html });
      else { const file = await Print.printToFileAsync({ html }); if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'PDF 작업지시서 공유' }); else throw new Error('이 기기에서는 파일 공유를 사용할 수 없습니다.'); }
      setNotice('인쇄용 작업지시서를 준비했습니다.');
    } catch (caught) { setError(`PDF를 내보내지 못했습니다. ${messageOf(caught)}`); } finally { setBusy(false); }
  };

  const plannedUses: PlannedRemnantSummary[] = plan?.remnantUses.map((use) => ({ remnantId: use.remnantId, producedQuantity: use.producedQuantity, savedNewRollLengthMm: use.savedNewRollLengthMm, optimizationStatus: use.result.optimizationStatus })) ?? [];
  if (!inputReady) return <View style={{ padding: 24 }}><Text accessibilityLiveRegion="polite">{error ?? '입력 백업을 확인하고 있습니다…'}</Text></View>;
  return (
    <View ref={pageViewport} style={{ flex: 1, ...(Platform.OS === 'web' ? { overscrollBehaviorY: 'none' } as object : {}) }} collapsable={false}><ScrollView ref={pageScroll} onScroll={e => { pageScrollY.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} style={styles.page} contentContainerStyle={[styles.pageContent, width < 420 && styles.pageContentSmall]} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      <View style={styles.header}>
        <View style={styles.headerCopy}><Text style={styles.eyebrow}>CONTINUOUS ROLL WORKSPACE</Text><Text style={styles.title} accessibilityRole="header">필름 재단 생산 계획</Text><Text style={styles.description}>자투리를 먼저 사용하고 부족한 수량만 새 연속 롤에서 계산합니다.</Text></View>
        <View style={styles.headerActions}><View style={styles.modeBadge}><Text style={styles.modeText}>원단 절약 우선</Text></View><TouchableOpacity accessibilityRole="button" onPress={reset} disabled={busy} style={[styles.resetButton, busy && styles.disabled]}><Text style={styles.resetText}>입력 초기화</Text></TouchableOpacity></View>
      </View>
      {(error || notice) && <View accessibilityLiveRegion="polite" style={[styles.message, error ? styles.messageError : styles.messageInfo]}><Text style={error ? styles.messageErrorText : styles.messageInfoText}>{error ?? notice}</Text></View>}

      <View style={styles.workspace}>
          <View style={styles.panel}>
          <PanelHeading step="01" title="생산 조건" subtitle="모든 치수 단위는 mm입니다." />
          <View style={styles.projectContext}><Text style={styles.projectContextLabel}>현재 프로젝트</Text><Text style={styles.projectContextName}>{projectName}</Text><Text style={styles.projectContextHint}>프로젝트 생성과 이름 변경은 프로젝트 탭에서 진행합니다.</Text></View>
          <GroupInputPanel groups={groups} activeGroupId={activeGroupId} onSelect={selectGroup} onAdd={addGroup} onRenameId={renameGroupDisplayId} onDelete={deleteGroup} onPatternFixedChange={updateGroupPatternFixed} onGroupBrandChange={(id, brand) => updateGroupIdentityFor(id, { brand })} onGroupProductNumberChange={(id, productNumber) => updateGroupIdentityFor(id, { productNumber })} />
<View style={{ marginTop: 14 }}><Text style={styles.projectContextLabel}>도면 입력 대상 소그룹</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{groups.find(g => g.id === activeGroupId)?.subgroups.filter(s => s.installationPart === diagramPart).map(s => <TouchableOpacity key={s.id} accessibilityRole="button" accessibilityLabel={`도면 입력 대상 ${s.name}`} accessibilityState={{ selected: diagramTargets[`${activeGroupId}:${diagramPart}`] === s.id }} onPress={() => setDiagramTargets(current => ({ ...current, [`${activeGroupId}:${diagramPart}`]: s.id }))} style={[styles.secondaryButton, diagramTargets[`${activeGroupId}:${diagramPart}`] === s.id && { borderColor: '#0f766e', backgroundColor: '#ccfbf1' }]}><Text style={styles.secondaryButtonText}>{s.name}</Text></TouchableOpacity>)}<TouchableOpacity accessibilityRole="button" accessibilityLabel="시공부위 소그룹 추가" onPress={addDiagramPartSubgroup} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>＋ 시공부위 추가</Text></TouchableOpacity></View><Text style={styles.projectContextHint}>선택 부위: {diagramPart} · 다른 위치는 소그룹을 추가한 뒤 선택해 입력하세요. 일러스트는 선택한 소그룹별로 따로 저장됩니다{diagramScope ? '' : ' (소그룹을 고르면 그 소그룹 전용 일러스트로 바뀝니다)'}.</Text></View>
<View ref={illustrationAnchor} collapsable={false}><ConstructionDiagram mode="cabinet" scope={diagramScope} viewKey={diagramViewKey} onSelect={selectDiagramShape} onPartChange={setDiagramPart} illustrationFocusRequest={illustrationFocusRequest} onIllustrationCenter={centerIllustration} /></View>
<View ref={subgroupAnchor} collapsable={false}><PieceInputPanel cutGroupingActive={placementPreference.priority === 'subgroup' && !materialOptimization(placementPreference, 'subgroup').enabled} onChangeCutGroup={(groupId, subgroupId, order) => {
  if (busy) return;
  setGroups(current => current.map(group => group.id === groupId ? { ...group, subgroups: group.subgroups.map(subgroup => subgroup.id === subgroupId ? { ...subgroup, cutGroupOrder: order } : subgroup) } : group));
  activateStrictSubgroupPlacement();
  setNotice('그룹화 ID ' + cutGroupId(order) + ' · 소그룹별 배치(원단절약 OFF) 적용. 현재 조각 배치를 실행해 주세요.');
}} onToggleDeferred={(groupId, piece) => { updatePieceForm(groupId, piece.id, current => ({ ...current, placementDeferred: !current.placementDeferred })); setPlan(null); setPlanRequest(null); setDraftJob(null); setBatchPlans(null); setMergedGroupPlans([]); setPendingBatchSave(null); setSavedGroupPlanViews({}); setManualPlacements(null); setCheckedPlacementIds([]); setConfirmed(false); setCuttingComplete(false); setNotice("배치 보류 상태가 변경되었습니다. 다시 배치하면 반영됩니다."); }} onShowIllustration={showIllustration} groups={groups} groupOptions={groups.map((group) => ({ id: group.id, displayId: group.displayId }))} activePieceId={activePieceId} onSelect={(groupId, piece) => selectPiece(piece, groupId)} onAdd={(groupId, subgroupId, overallAllowance) => addPiece(subgroupId, groupId, overallAllowance)} onAddSubgroup={(overallAllowance) => addSubgroup(overallAllowance)} onDelete={(groupId, pieceId) => deletePiece(pieceId, groupId)} onDeleteSubgroup={deleteSubgroup} onRename={(groupId, pieceId, nextId) => renamePieceId(groupId, pieceId, nextId)} onRenameSubgroup={(groupId, subgroupId, name) => renameSubgroup(groupId, subgroupId, name)} onChangeInstallationPart={updateSubgroupInstallationPart} onChangeDifficulty={updateSubgroupDifficulty} onChangeSiteCount={updateSubgroupSiteCount} onChangeOverallDimensions={updateSubgroupOverallDimensions} onMoveSubgroup={moveSubgroupToGroup} onChangeForm={(groupId, pieceId, updater) => updatePieceForm(groupId, pieceId, updater)} onApplyAllAllowance={applyAllCutAllowance} onApplySubgroupAllowance={applySubgroupCutAllowance} /></View>
          <ProductionSettingsCard sideMargin={form.sideMargin} startEndMargin={form.startEndMargin} useRemnants={useRemnants} autoSaveHistory={autoSaveHistory} busy={busy} onChangeSideMargin={(value) => updateProductionMargin('sideMargin', value)} onChangeStartEndMargin={(value) => updateProductionMargin('startEndMargin', value)} onToggleRemnants={(value) => { setUseRemnants(value); void calculate(form, value); }} onToggleHistory={toggleAutoSaveHistory} />
          <View style={styles.overallDimensionsBody}>
            <Text style={styles.overallDimensionsTitle}>배치 우선순위</Text>
            <View style={[styles.subgroupHeader, styles.subgroupHeaderWrap]}>
              {PLACEMENT_PRIORITIES.map(priority => {
                const selected = placementPreference.priority === priority;
                return <TouchableOpacity key={priority} accessibilityRole="button" accessibilityState={{ selected }} disabled={busy}
                  style={[styles.difficultyOption, selected && styles.difficultyOptionActive]}
                  onPress={() => !selected && changePlacementPreference({ ...placementPreference, priority })}>
                  <Text style={[styles.difficultyOptionText, selected && styles.difficultyOptionTextActive]}>{placementLabels[priority]}</Text>
                </TouchableOpacity>;
              })}
            </View>
            <Text style={styles.overallDimensionsHint}>같은 그룹화 ID는 함께 배치됩니다. 소그룹마다 구분하려면 아래 버튼으로 서로 다른 ID를 지정하세요.</Text>
            <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={separateSubgroupsForCutting} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>소그룹마다 별도 ID 지정</Text>
            </TouchableOpacity>
            <View style={[styles.subgroupHeader, styles.subgroupHeaderWrap]}>
              <Text style={styles.overallDimensionsTitle}>원단절약 우선</Text>
              <TouchableOpacity accessibilityRole="switch" accessibilityLabel="원단절약 우선"
                accessibilityState={{ checked: currentOptimization?.enabled ?? placementPreference.saveMaterial }} disabled={busy}
                style={styles.collapseButton} onPress={() => changePlacementPreference(orderedPriority && currentOptimization
                  ? { ...placementPreference, optimization: { ...placementPreference.optimization, [orderedPriority]: { ...currentOptimization, enabled: !currentOptimization.enabled } } }
                  : { ...placementPreference, saveMaterial: !placementPreference.saveMaterial })}>
                <Text style={styles.collapseButtonText}>{(currentOptimization?.enabled ?? placementPreference.saveMaterial) ? 'ON' : 'OFF'}</Text>
              </TouchableOpacity>
            </View>
            {orderedPriority && currentOptimization?.enabled ? <>
              <NumericField compact integer label="원단절약 최적화 비율" unit="%" min={0} value={String(currentOptimization.percent)}
                onChange={value => changePlacementPreference({ ...placementPreference, optimization: { ...placementPreference.optimization,
                  [orderedPriority]: { ...currentOptimization, percent: Math.min(100, Math.max(0, Number(value) || 0)) } } })} />
              <Text style={styles.overallDimensionsHint}>0%는 순서 유지, 100%는 원단 절약 우선입니다. 그룹이 섞인 절약 배치에서는 그룹별 점선이 생략됩니다.</Text>
            </> : !orderedPriority && <Text style={styles.overallDimensionsHint}>OFF는 입력 순서대로 배치합니다.</Text>}
            {placementComparisons?.signature === placementSignature && <>
              <Text style={styles.overallDimensionsTitle}>새 원단 사용길이 · 활용률</Text>
              {placementComparisons.rows.map(row => <Text key={row.priority} style={styles.overallDimensionsHint}>
                {placementLabels[row.priority]}{row.priority === placementPreference.priority ? ' (선택)' : ''} · {(row.length / 1000).toFixed(3)}m · {row.length > 0 ? row.utilization.toFixed(1) + '%' : '사용 없음'}
              </Text>)}
            </>}
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="현재 그룹의 모든 조각 자동 배치 계산" disabled={busy} onPress={() => void calculateGroup()} style={[styles.primaryButton, busy && styles.disabled]}><Text style={styles.primaryButtonText}>{busy ? '처리 중…' : '현재 조각 배치'}</Text><Text style={styles.arrow}>→</Text></TouchableOpacity>
        </View>
      </View>

      {plan && <View style={styles.resultMovedNotice}><Text style={styles.resultMovedTitle}>재단 결과가 배치계획으로 이동되었습니다.</Text><Text style={styles.resultMovedText}>통합 원단 사용 계획, 미리보기, 배치목록과 조각별 완료 체크를 배치계획 탭에서 관리합니다.</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="배치계획으로 이동" onPress={() => void openCurrentPlanning()} style={styles.resultMovedButton}><Text style={styles.resultMovedButtonText}>배치계획 열기 →</Text></TouchableOpacity></View>}
      {plan && draftJob && <View style={styles.workflowCard}><Text style={styles.workflowTitle}>작업 상태</Text><Text style={styles.workflowText}>재단 완료와 재고 확정은 현재 작업에서 계속 관리할 수 있습니다.</Text><View style={[styles.completeBar, cuttingComplete ? styles.completeBarDone : styles.completeBarPending]}><View style={styles.confirmCopy}><Text style={styles.confirmTitle}>{cuttingComplete ? '재단 완료 체크됨' : '재단 완료 체크'}</Text><Text style={styles.confirmMeta}>{cuttingComplete ? '현장 재단 완료 상태가 프로젝트에 저장되었습니다.' : '실제 재단이 끝난 뒤 체크하면 작업 이력에 상태가 남습니다.'}</Text></View><TouchableOpacity accessibilityRole="button" accessibilityLabel="재단 완료 상태 변경" disabled={busy} onPress={() => void markCuttingComplete()} style={[styles.completeButton, busy && styles.disabled]}><Text style={styles.completeButtonText}>{cuttingComplete ? '완료 해제' : '재단 완료'}</Text></TouchableOpacity></View><View style={[styles.confirmBar, confirmed ? styles.confirmedBar : styles.tentativeBar]}><View style={styles.confirmCopy}><Text style={styles.confirmTitle}>{confirmed ? '재고 반영 완료' : '재고 미반영'}</Text><Text style={styles.confirmMeta}>{confirmed ? '작업 이력과 잔여 자투리를 저장했습니다.' : '계산만 완료된 상태입니다. 확정 전에는 재고가 바뀌지 않습니다.'}</Text></View><TouchableOpacity accessibilityRole="button" accessibilityLabel="작업 확정 및 자투리 재고 반영" disabled={busy || confirmed} onPress={confirmJob} style={[styles.confirmButton, (busy || confirmed) && styles.disabled]}><Text style={styles.confirmButtonText}>{confirmed ? '확정 완료' : '작업 확정'}</Text></TouchableOpacity></View><View style={styles.exportRow}><TouchableOpacity accessibilityRole="button" accessibilityLabel="CSV 작업지시서 내보내기" disabled={busy} onPress={exportCsv} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryButtonText}>CSV 내보내기</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel="PDF 작업지시서 인쇄 또는 공유" disabled={busy} onPress={exportPdf} style={[styles.secondaryButton, busy && styles.disabled]}><Text style={styles.secondaryButtonText}>PDF·인쇄</Text></TouchableOpacity></View></View>}

      <View style={[styles.libraryGrid, libraryWide && styles.libraryGridWide]}>
        <RemnantInventoryPanel brand={form.brand} productNumber={form.productNumber} remnants={library.remnants} plannedUses={plannedUses} identifiersReady={identifiersReady} busy={busy} onSave={saveRemnant} onDelete={deleteRemnant} />
        <LibraryDrawer presets={library.presets} identifiersReady={identifiersReady} busy={busy} onSavePreset={() => void savePreset()} onLoadPreset={loadPreset} onDeletePreset={(id) => void deletePreset(id)} />
      </View>
    </ScrollView></View>
  );
}

function GroupInputPanel({ groups, activeGroupId, onSelect, onAdd, onRenameId, onDelete, onPatternFixedChange, onGroupBrandChange, onGroupProductNumberChange }: { groups: CuttingGroupDraft[]; activeGroupId: string; onSelect(group: CuttingGroupDraft): void; onAdd(): void; onRenameId(id: string, value: string): void; onDelete(id: string): void; onPatternFixedChange(id: string, value: boolean): void; onGroupBrandChange(id: string, value: string): void; onGroupProductNumberChange(id: string, value: string): void }) {
  const [openBrandGroupId, setOpenBrandGroupId] = useState<string | null>(null);
  return <View style={[styles.groupInputPanel, styles.overlayGroupPanel]}>
    <View style={[styles.groupInputHeader, styles.wrappingHeader]}><View style={styles.headerCopyFlexible}><Text style={styles.groupInputTitle}>대그룹 입력</Text><Text style={styles.groupInputHint}>대그룹은 배치계획용 브랜드·제품번호 단위이며 ID는 숫자로 관리합니다.</Text></View><TouchableOpacity accessibilityRole="button" accessibilityLabel="새 대그룹 추가" onPress={onAdd} style={styles.addGroupButton}><Text style={styles.addGroupButtonText}>＋ 대그룹 추가</Text></TouchableOpacity></View>
    <View style={styles.hierarchyRole}><Text style={styles.hierarchyBadge}>대그룹 정보</Text><Text style={styles.hierarchyRoleText}>각 대그룹 행에서 ID·브랜드·제품번호를 설정합니다.</Text></View>
    <View style={styles.groupRows}>{groups.map((group, index) => { const baseLayer = subgroupCardStackIndex(groups.length, index); const rowLayer = openBrandGroupId === group.id ? groups.length + 10 : baseLayer; return <View key={group.id} style={[styles.groupRow, styles.groupRowWrap, { zIndex: rowLayer, elevation: rowLayer }, group.id === activeGroupId && styles.groupRowActive]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${group.name} 선택`} accessibilityState={{ selected: group.id === activeGroupId }} onPress={() => onSelect(group)} style={[styles.groupRowSelect, styles.groupRowSelectFitted]}>
        <Text style={[styles.groupChipIndex, group.id === activeGroupId && styles.groupChipIndexActive]}>{group.displayId || index + 1}</Text>
        <View style={styles.groupChipCopy}><Text style={[styles.groupChipText, group.id === activeGroupId && styles.groupChipTextActive]} numberOfLines={1}>대그룹 ID {group.displayId || index + 1}</Text><Text style={styles.groupChipMeta} numberOfLines={1}>{group.form.brand || '브랜드 미입력'} · {group.form.productNumber || '제품번호 미입력'} · {group.pieces.length}개 조각</Text></View>
      </TouchableOpacity>
      <TextInput accessibilityLabel={`대그룹 ID ${group.displayId || index + 1}`} value={group.displayId} onChangeText={(value) => onRenameId(group.id, value)} onBlur={() => onRenameId(group.id, group.displayId)} keyboardType="numeric" style={styles.groupIdInput} />
      <BrandSelect compact value={group.form.brand} onChange={(value) => onGroupBrandChange(group.id, value)} onOpenChange={(open) => setOpenBrandGroupId(open ? group.id : null)} />
      <TextInput accessibilityLabel={`${group.name} 제품 번호`} autoCapitalize="none" value={group.form.productNumber} onChangeText={(value) => onGroupProductNumberChange(group.id, value)} placeholder="제품번호" placeholderTextColor="#94a3b8" style={[styles.groupProductInput, { width: Math.max(88, Math.min(180, 20 + Array.from(group.form.productNumber).reduce((sum, character) => sum + (/[\uAC00-\uD7A3]/.test(character) ? 12 : 7), 0))) }]} />
      <View style={styles.patternFixedControl}><Text style={styles.patternFixedLabel}>무늬고정</Text><Switch accessibilityLabel={`${group.name} 무늬고정`} value={group.patternFixed} onValueChange={(value) => onPatternFixedChange(group.id, value)} trackColor={{ false: '#cbd5e1', true: '#99f6e4' }} thumbColor={group.patternFixed ? '#0f766e' : '#f8fafc'} /></View>
      {groups.length > 1 && <TouchableOpacity accessibilityLabel={`${group.name} 삭제`} onPress={() => onDelete(group.id)} style={styles.groupRowAction}><Text style={styles.groupDeleteText}>×</Text></TouchableOpacity>}
    </View>; })}</View>
  </View>;
}
function PieceInputPanel({ cutGroupingActive, onChangeCutGroup, groups, groupOptions, activePieceId, onSelect, onAdd, onAddSubgroup, onDelete, onDeleteSubgroup, onRename, onRenameSubgroup, onChangeInstallationPart, onChangeDifficulty, onChangeSiteCount, onChangeOverallDimensions, onMoveSubgroup, onChangeForm, onApplyAllAllowance, onApplySubgroupAllowance, onShowIllustration, onToggleDeferred }: { cutGroupingActive: boolean; onChangeCutGroup(groupId: string, subgroupId: string, order: number): void; onToggleDeferred(groupId: string, piece: CuttingPieceDraft): void; onShowIllustration(): void; groups: CuttingGroupDraft[]; groupOptions: { id: string; displayId: string }[]; activePieceId: string; onSelect(groupId: string, piece: CuttingPieceDraft): void; onAdd(groupId: string, subgroupId: string | undefined, overallAllowance: string): void; onAddSubgroup(overallAllowance: string): void; onDelete(groupId: string, id: string): void; onDeleteSubgroup(groupId: string, subgroupId: string): void; onRename(groupId: string, pieceId: string, nextId: string): void; onRenameSubgroup(groupId: string, subgroupId: string, name: string): void; onChangeInstallationPart(groupId: string, subgroupId: string, part: string | undefined, rate: number | undefined): void; onChangeDifficulty(groupId: string, subgroupId: string, difficulty: ConstructionDifficulty): void; onChangeSiteCount(groupId: string, subgroupId: string, value: string): void; onChangeOverallDimensions(groupId: string, subgroupId: string, field: keyof EditableSubgroupOverallDimensions, value: string): void; onMoveSubgroup(sourceGroupId: string, subgroupId: string, targetGroupId: string): void; onChangeForm(groupId: string, pieceId: string, updater: React.SetStateAction<CuttingFormState>): void; onApplyAllAllowance(value: string): void; onApplySubgroupAllowance(groupId: string, subgroupId: string, value: string): void }) {
  const { width: screenWidth } = useWindowDimensions();
  const narrowInput = screenWidth < 600;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [editingError, setEditingError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [collapsedSubgroups, setCollapsedSubgroups] = useState<Record<string, boolean>>({});
  const [openSubgroupId, setOpenSubgroupId] = useState<string | null>(null);
  const [subgroupNameDrafts, setSubgroupNameDrafts] = useState<Record<string, string>>({});
  const [globalAllowance, setGlobalAllowance] = useState(String(DEFAULT_CUT_ALLOWANCE_MM));
  const [allowanceEditorId, setAllowanceEditorId] = useState<string | null>(null);
  const [allowanceDrafts, setAllowanceDrafts] = useState<Record<string, string>>({});
  const [expandedDimensionSubgroups, setExpandedDimensionSubgroups] = useState<Record<string, boolean>>({});
  const confirmApply = (message: string, action: () => void) => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(message)) action();
      return;
    }
    Alert.alert('재단 여유치 일괄 수정', message, [{ text: '취소', style: 'cancel' }, { text: '적용', style: 'destructive', onPress: action }]);
  };
  const finishRename = (groupId: string, pieceId: string) => {
    const nextId = editingValue.trim();
    if (!nextId) { setEditingError('조각 이름을 입력해 주세요.'); return; }
    onRename(groupId, pieceId, nextId);
    setEditingId(null); setEditingError(null);
  };
  const renderPiece = (group: CuttingGroupDraft, subgroupName: string, piece: CuttingPieceDraft, index: number) => <View key={piece.id} style={[styles.pieceRowCard, piece.id === activePieceId && styles.pieceRowCardActive]}>
    <View style={[styles.pieceRowContent, narrowInput && styles.pieceRowContentNarrow]}>
      {editingId === piece.id
        ? <View style={styles.pieceEditRow}><View style={styles.pieceEditPrefix}><Text style={styles.pieceEditPrefixText}>{group.name}_{subgroupName}_</Text></View><TextInput accessibilityLabel={`${piece.id} 조각 이름`} autoFocus value={editingValue} onChangeText={(value) => { setEditingValue(value.replace(/[\s_]+/g, '')); setEditingError(null); }} onSubmitEditing={() => finishRename(group.id, piece.id)} returnKeyType="done" style={styles.pieceIdInput} /><TouchableOpacity accessibilityLabel={`${piece.id} 조각 이름 저장`} onPress={() => finishRename(group.id, piece.id)} style={styles.pieceEditAction}><Text style={styles.pieceEditActionText}>저장</Text></TouchableOpacity><TouchableOpacity accessibilityLabel="조각 이름 변경 취소" onPress={() => { setEditingId(null); setEditingError(null); }} style={styles.pieceEditCancel}><Text style={styles.pieceEditCancelText}>취소</Text></TouchableOpacity></View>
         : <><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${piece.id} 선택`} accessibilityState={{ selected: piece.id === activePieceId }} onPress={() => onSelect(group.id, piece)} style={[styles.pieceRowMain, styles.compactPieceRowMain]}><Text style={[styles.pieceIndex, piece.id === activePieceId && styles.pieceIndexActive]}>{index + 1}</Text><View style={styles.pieceCopy}><Text style={[styles.pieceName, piece.id === activePieceId && styles.pieceNameActive]} numberOfLines={1}>{subgroupPieceDisplayName(group.name, subgroupName, piece.id)}</Text></View></TouchableOpacity><TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: piece.form.placementDeferred === true }} accessibilityLabel={`${piece.id} 배치 보류`} onPress={() => onToggleDeferred(group.id, piece)} style={[styles.subgroupToggle, piece.form.placementDeferred && { backgroundColor: '#fef3c7' }]}><Text style={styles.subgroupToggleText}>{piece.form.placementDeferred ? '☑ 보류' : '☐ 보류'}</Text></TouchableOpacity><TouchableOpacity accessibilityLabel={`${piece.id} 조각 이름 변경`} onPress={() => { setEditingId(piece.id); setEditingValue(subgroupPieceNamePart(group.name, subgroupName, piece.id)); setEditingError(null); }} style={styles.pieceEditButton}><Text style={styles.pieceEditButtonText}>✎</Text></TouchableOpacity><TouchableOpacity accessibilityLabel={`${piece.id} 재단 여유치 설정`} onPress={() => { setAllowanceEditorId((current) => current === piece.id ? null : piece.id); setAllowanceDrafts((current) => ({ ...current, [piece.id]: piece.form.cutAllowance ?? '0' })); }} style={styles.allowanceBadge}><Text style={styles.allowanceBadgeText}>+{piece.form.cutAllowance ?? '0'}</Text></TouchableOpacity>{group.pieces.length > 1 && <TouchableOpacity accessibilityLabel={`${piece.id} 삭제`} onPress={() => onDelete(group.id, piece.id)} style={styles.pieceDelete}><Text style={styles.pieceDeleteText}>×</Text></TouchableOpacity>}<View style={[styles.pieceCardFields, styles.expandedPieceCardFields, narrowInput && styles.pieceCardFieldsNarrow]}><NumericField compact label="재단 폭" unit="mm" value={piece.form.pieceWidth} step={50} min={0} onChange={(value) => onChangeForm(group.id, piece.id, (current) => ({ ...current, pieceWidth: value }))} /><NumericField compact label="재단 길이" unit="mm" value={piece.form.pieceLength} step={50} min={0} onChange={(value) => onChangeForm(group.id, piece.id, (current) => ({ ...current, pieceLength: value }))} /><NumericField compact label="필요 수량" unit="개" value={piece.form.quantity} integer step={1} min={1} onChange={(value) => onChangeForm(group.id, piece.id, (current) => ({ ...current, quantity: value }))} /></View></>}
    </View>
    {editingError && editingId === piece.id && <Text style={styles.pieceEditError}>{editingError}</Text>}
    {allowanceEditorId === piece.id && <View style={styles.allowanceEditor}><Text style={styles.allowanceEditorLabel}>조각 재단 여유치</Text><NumericField compact label="재단 여유치" unit="mm" value={allowanceDrafts[piece.id] ?? piece.form.cutAllowance ?? '0'} step={10} min={0} onChange={(value) => setAllowanceDrafts((current) => ({ ...current, [piece.id]: value }))} /><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${piece.id} 재단 여유치 저장`} onPress={() => { const value = String(normalizeCutAllowance(allowanceDrafts[piece.id] ?? piece.form.cutAllowance)); onChangeForm(group.id, piece.id, (current) => ({ ...current, cutAllowance: value })); setAllowanceEditorId(null); }} style={styles.allowanceApplyButton}><Text style={styles.allowanceApplyButtonText}>적용</Text></TouchableOpacity></View>}
  </View>;
  const subgroupCards = flattenSubgroupCards(groups);
  const subgroupIds = subgroupCards.map(({ subgroup }) => subgroup.id);
  const cutGroupOrders = [...new Set([1, ...groups.flatMap(group => group.subgroups.map(subgroup => subgroup.cutGroupOrder ?? 1))])].sort((a, b) => a - b);
  const nextCutGroupOrder = cutGroupOrders[cutGroupOrders.length - 1]! + 1;
  const allSubgroupsExpanded = subgroupIds.length > 0 && subgroupIds.every((id) => collapsedSubgroups[id] !== true);
  return <View style={[styles.pieceInputPanel, styles.overlayPiecePanel]}>
    <View style={[styles.pieceInputHeader, styles.wrappingHeader]}><View style={[styles.pieceHeaderCopy, styles.headerCopyFlexible]}><Text style={styles.pieceInputTitle}>소그룹 입력</Text><Text style={styles.pieceInputUnitHint}>{PIECE_INPUT_UNIT_HINT}</Text><Text style={styles.pieceInputHint}>소그룹 카드는 독립적으로 관리하며, 각 카드에서 대그룹 ID를 지정합니다.</Text></View><View style={[styles.pieceHeaderActions, styles.headerActionsWrap]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="새 소그룹 추가" onPress={() => onAddSubgroup(globalAllowance)} style={styles.addSubgroupButton}><Text style={styles.addSubgroupButtonText}>＋ 소그룹 추가</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel={subgroupIds.length === 0 ? '소그룹 없음' : allSubgroupsExpanded ? '소그룹 모두 접기' : '소그룹 모두 펼치기'} disabled={subgroupIds.length === 0} onPress={() => setCollapsedSubgroups((current) => toggleAllSubgroupCards(subgroupIds, current))} style={[styles.collapseButton, subgroupIds.length === 0 && styles.disabled]}><Text style={styles.collapseButtonText}>{allSubgroupsExpanded ? '모두 접기' : '모두 펼치기'}</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel={expanded ? '소그룹 입력 접기' : '소그룹 입력 펼치기'} onPress={() => setExpanded((current) => !current)} style={styles.collapseButton}><Text style={styles.collapseButtonText}>{expanded ? '접기' : '펼치기'}</Text></TouchableOpacity></View></View>
    <View style={[styles.globalAllowanceRow, styles.wrappingHeader]}><Text style={styles.allowanceEditorLabel}>전체 여유치</Text><NumericField compact label="재단 여유치" unit="mm" value={globalAllowance} step={10} min={0} onChange={setGlobalAllowance} /><TouchableOpacity accessibilityRole="button" accessibilityLabel="전체 조각 재단 여유치 적용" onPress={() => confirmApply(`현재 ${groups.reduce((sum, group) => sum + group.pieces.length, 0)}개 조각의 여유치를 ${globalAllowance || '0'}mm로 변경할까요?`, () => onApplyAllAllowance(globalAllowance))} style={styles.allowanceApplyButton}><Text style={styles.allowanceApplyButtonText}>전체 적용</Text></TouchableOpacity></View>
    {expanded && (subgroupCards.length === 0
      ? <View style={styles.emptySubgroup}><Text style={styles.emptySubgroupText}>소그룹이 없습니다. 위의 소그룹 추가 버튼으로 시작하세요.</Text></View>
      : subgroupCards.map(({ groupId, subgroup }, subgroupIndex) => {
        const group = groups.find((item) => item.id === groupId);
        if (!group) return null;
        const pieces = subgroup.pieceIds.map((id) => group.pieces.find((piece) => piece.id === id)).filter((piece): piece is CuttingPieceDraft => Boolean(piece));
        const isExpanded = collapsedSubgroups[subgroup.id] !== true;
        const cardLayer = openSubgroupId === subgroup.id ? subgroupCards.length + 10 : subgroupCardStackIndex(subgroupCards.length, subgroupIndex);
        const subgroupDraft = subgroupNameDrafts[subgroup.id];
        const subgroupInputValue = subgroupDraft ?? subgroup.name;
        const totalPieceQuantity = subgroupTotalPieceQuantity(pieces.map((piece) => piece.form.quantity), subgroup.siteCount);
        const commitSubgroupDraft = () => {
          if (subgroupDraft === undefined) return;
          onRenameSubgroup(groupId, subgroup.id, commitSubgroupName(subgroupDraft, subgroup.name));
          setSubgroupNameDrafts((current) => { const next = { ...current }; delete next[subgroup.id]; return next; });
        };
        const allowanceSummary = summarizeCutAllowances(pieces.map((piece) => piece.form.cutAllowance));
        const subgroupAllowance = allowanceDrafts[subgroup.id] ?? (allowanceSummary.kind === 'uniform' ? String(allowanceSummary.valueMm) : '');
        const overallDimensions = subgroup.overallDimensions ?? emptySubgroupOverallDimensions();
        const roughDimensions = storedSubgroupOverallDimensions(overallDimensions);
        const roughEstimate = calculateSubgroupRoughEstimate(roughDimensions, { siteCount: normalizeSubgroupSiteCount(subgroup.siteCount) });
        const dimensionsExpanded = expandedDimensionSubgroups[subgroup.id] === true;
        return <View key={subgroup.id} style={[styles.subgroupCard, { zIndex: cardLayer, elevation: cardLayer }]}>
          <View style={[styles.subgroupHeader, styles.subgroupHeaderWrap, styles.dropdownHeader]}>
            <SubgroupGroupSelect options={groupOptions} value={groupId} onChange={(targetGroupId) => onMoveSubgroup(groupId, subgroup.id, targetGroupId)} onOpenChange={(open) => setOpenSubgroupId(open ? subgroup.id : null)} />
            <TextInput accessibilityLabel={`${subgroup.name} 소그룹 이름`} value={subgroupInputValue} onChangeText={(value) => setSubgroupNameDrafts((current) => ({ ...current, [subgroup.id]: normalizeSubgroupNameDraft(value) }))} onBlur={commitSubgroupDraft} onSubmitEditing={commitSubgroupDraft} returnKeyType="done" multiline={false} style={[styles.subgroupNameInput, styles.subgroupNameInputFitted, { width: Math.min(screenWidth * 0.48, Math.max(52, 22 + Array.from(subgroupInputValue).reduce((sum, character) => sum + (/[\uAC00-\uD7A3]/.test(character) ? 12 : 7), 0))) }]} />
            {!subgroup.installationPart && <DifficultySelect value={subgroup.difficulty} onChange={(difficulty) => onChangeDifficulty(groupId, subgroup.id, difficulty)} />}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name} 재단 여유치 설정`} onPress={() => { setAllowanceEditorId((current) => current === subgroup.id ? null : subgroup.id); setAllowanceDrafts((current) => ({ ...current, [subgroup.id]: allowanceSummary.kind === 'uniform' ? String(allowanceSummary.valueMm) : '' })); }} style={styles.allowanceBadge}><Text style={styles.allowanceBadgeText}>{allowanceSummary.kind === 'mixed' ? '여유 혼합' : `+${allowanceSummary.valueMm}`}</Text></TouchableOpacity>
            <NumericField compact label="개소" unit="개소" value={subgroup.siteCount === undefined ? '1' : String(subgroup.siteCount)} integer step={1} min={1} onChange={(value) => onChangeSiteCount(groupId, subgroup.id, value)} />
            <View accessibilityLabel={`${subgroup.name} 조각 총수 ${totalPieceQuantity}개`} style={styles.subgroupTotalBadge}><Text numberOfLines={1} style={styles.subgroupTotalText}>조각 총수 {totalPieceQuantity.toLocaleString('ko-KR')}개</Text></View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={isExpanded ? `${subgroup.name} 접기` : `${subgroup.name} 펼치기`} onPress={() => setCollapsedSubgroups((current) => ({ ...current, [subgroup.id]: isExpanded }))} style={styles.subgroupToggle}><Text style={styles.subgroupToggleText}>{isExpanded ? '접기' : '펼치기'}</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name} 소그룹 삭제`} onPress={() => onDeleteSubgroup(groupId, subgroup.id)} style={[styles.subgroupToggle, { backgroundColor: '#fee2e2' }]}><Text style={[styles.subgroupToggleText, { color: '#b91c1c' }]}>삭제</Text></TouchableOpacity>
          </View>
          {group.mergeGroupId !== DISABLED_MERGE_GROUP_ID && <View style={[styles.subgroupHeader, styles.subgroupHeaderWrap]}>
            <Text style={styles.allowanceEditorLabel}>그룹화 ID</Text>
            {cutGroupOrders.map(order => {
              const selected = (subgroup.cutGroupOrder ?? 1) === order;
              return <TouchableOpacity key={order} accessibilityRole="button" accessibilityLabel={subgroup.name + ' 그룹화 ID ' + cutGroupId(order)}
                accessibilityState={{ selected }} onPress={() => (!selected || !cutGroupingActive) && onChangeCutGroup(groupId, subgroup.id, order)}
                style={[styles.difficultyOption, selected && styles.difficultyOptionActive]}>
                <Text style={[styles.difficultyOptionText, selected && styles.difficultyOptionTextActive]}>{cutGroupId(order)}</Text>
              </TouchableOpacity>;
            })}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={subgroup.name + ' 그룹화 ID 추가 ' + cutGroupId(nextCutGroupOrder)}
              onPress={() => onChangeCutGroup(groupId, subgroup.id, nextCutGroupOrder)} style={styles.collapseButton}>
              <Text style={styles.collapseButtonText}>＋ {cutGroupId(nextCutGroupOrder)} 추가</Text>
            </TouchableOpacity>
          </View>}
          <InstallationPartInput part={subgroup.installationPart} rate={subgroup.constructionCostPerM} onChange={(part, rate) => onChangeInstallationPart(groupId, subgroup.id, part, rate)} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name} 전체 치수 ${dimensionsExpanded ? '접기' : '펼치기'}`} accessibilityState={{ expanded: dimensionsExpanded }} onPress={() => setExpandedDimensionSubgroups((current) => ({ ...current, [subgroup.id]: !dimensionsExpanded }))} style={styles.overallDimensionsToggle}>
            <View><Text style={styles.overallDimensionsTitle}>전체 치수 · 개산견적</Text><Text style={styles.overallDimensionsSummary}>{roughEstimate.areaM2 > 0 ? `${roughEstimate.areaM2.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}m² · 문 ${roughDimensions.doorCount}개` : '가로·세로·깊이·문 개수 입력'}</Text></View><Text style={styles.overallDimensionsChevron}>{dimensionsExpanded ? '⌃' : '⌄'}</Text>
          </TouchableOpacity>
          {dimensionsExpanded && <View style={styles.overallDimensionsBody}>
            <OverallDimensionField label="가로" unit="mm" value={String(overallDimensions.widthMm)} onChange={(value) => onChangeOverallDimensions(groupId, subgroup.id, 'widthMm', value)} />
            <OverallDimensionField label="세로" unit="mm" value={String(overallDimensions.heightMm)} onChange={(value) => onChangeOverallDimensions(groupId, subgroup.id, 'heightMm', value)} />
            <OverallDimensionField label="깊이" unit="mm" value={String(overallDimensions.depthMm)} onChange={(value) => onChangeOverallDimensions(groupId, subgroup.id, 'depthMm', value)} />
            <OverallDimensionField label="문 개수" unit="개" value={String(overallDimensions.doorCount)} integer onChange={(value) => onChangeOverallDimensions(groupId, subgroup.id, 'doorCount', value)} />
            <Text style={styles.overallDimensionsHint}>개산 면적은 전면＋양측면＋상·하면 기준이며 개소 수를 반영합니다.</Text>
          </View>}
          {allowanceEditorId === subgroup.id && <View style={styles.allowanceEditor}><Text style={styles.allowanceEditorLabel}>소그룹 전체 여유치</Text><NumericField compact label="재단 여유치" unit="mm" value={subgroupAllowance} step={10} min={0} onChange={(value) => setAllowanceDrafts((current) => ({ ...current, [subgroup.id]: value }))} /><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name} 전체 재단 여유치 적용`} onPress={() => confirmApply(`${subgroup.name} 소그룹 ${pieces.length}개 조각의 여유치를 ${subgroupAllowance || '0'}mm로 변경할까요?`, () => { onApplySubgroupAllowance(groupId, subgroup.id, subgroupAllowance); setAllowanceEditorId(null); })} style={styles.allowanceApplyButton}><Text style={styles.allowanceApplyButtonText}>소그룹 적용</Text></TouchableOpacity></View>}
{isExpanded && <><View style={[styles.pieceRows, styles.dropdownRows]}>{pieces.map((piece, index) => renderPiece(group, subgroup.name, piece, index))}</View><View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 }}><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name} 조각 추가`} onPress={() => onAdd(groupId, subgroup.id, globalAllowance)} style={[styles.addPieceBottomButton, { flex: 1, marginTop: 0 }]}><Text style={styles.addPieceButtonText}>＋ 조각 추가</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${subgroup.name}에서 일러스트 위치로 이동`} onPress={onShowIllustration} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>↑ 일러스트로 이동</Text></TouchableOpacity></View></>}
        </View>;
      }))}
  </View>;
}
function SubgroupGroupSelect({ options, value, onChange, onOpenChange }: { options: { id: string; displayId: string }[]; value: string; onChange(value: string): void; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.id === value);
  return <View style={styles.subgroupGroupSelectWrap}><TouchableOpacity accessibilityRole="combobox" accessibilityLabel="소그룹 대그룹 ID 선택" accessibilityState={{ expanded: open }} onPress={() => setOpen((state) => { const next = !state; onOpenChange?.(next); return next; })} style={styles.subgroupGroupSelect}><Text style={styles.subgroupGroupSelectText}>{subgroupGroupSelectLabel(current?.displayId ?? '')}</Text><Text style={styles.subgroupGroupSelectChevron}>{open ? '⌃' : '⌄'}</Text></TouchableOpacity>{open && <View style={[styles.subgroupGroupOptions, styles.topmostDropdown]}>{options.map((option) => <TouchableOpacity key={option.id} accessibilityRole="button" accessibilityLabel={`대그룹 ID ${option.displayId} 선택`} onPress={() => { onChange(option.id); setOpen(false); onOpenChange?.(false); }} style={[styles.subgroupGroupOption, option.id === value && styles.subgroupGroupOptionActive]}><Text style={[styles.subgroupGroupOptionText, option.id === value && styles.subgroupGroupOptionTextActive]}>{subgroupGroupSelectLabel(option.displayId)}</Text></TouchableOpacity>)}</View>}</View>;
}
function DifficultySelect({ value, onChange }: { value?: ConstructionDifficulty; onChange(value: ConstructionDifficulty): void }) {
  const current = normalizeDifficulty(value);
  return <View style={styles.difficultySelect} accessibilityLabel="소그룹 시공 난이도 선택"><Text style={styles.difficultyLabel}>난이도</Text>{(['low', 'medium', 'high'] as const).map((difficulty) => <TouchableOpacity key={difficulty} accessibilityRole="button" accessibilityState={{ selected: current === difficulty }} accessibilityLabel={`난이도 ${difficulty === 'low' ? '하' : difficulty === 'high' ? '상' : '중'}`} onPress={() => onChange(difficulty)} style={[styles.difficultyOption, current === difficulty && styles.difficultyOptionActive]}><Text style={[styles.difficultyOptionText, current === difficulty && styles.difficultyOptionTextActive]}>{difficulty === 'low' ? '하' : difficulty === 'high' ? '상' : '중'}</Text></TouchableOpacity>)}</View>;
}
function OverallDimensionField({ label, unit, value, onChange, integer = false }: { label: string; unit: string; value: string; onChange(value: string): void; integer?: boolean }) {
  return <View style={styles.overallDimensionField}><Text style={styles.overallDimensionLabel}>{label}</Text><View style={styles.overallDimensionInputWrap}><TextInput accessibilityLabel={`소그룹 전체 ${label}`} inputMode="decimal" keyboardType="numeric" selectTextOnFocus value={value} onChangeText={(text) => onChange(text.replace(integer ? /[^0-9]/g : /[^0-9.]/g, ''))} style={styles.overallDimensionInput} /><Text style={styles.overallDimensionUnit}>{unit}</Text></View></View>;
}
function NumericField({ label, unit, value, onChange, integer = false, step = 1, min = 0, compact = false }: { label: string; unit: string; value: string; onChange(value: string): void; integer?: boolean; step?: number; min?: number; compact?: boolean }) {
  const adjust = (direction: -1 | 1) => { const current = Number(value); const base = Number.isFinite(current) ? current : min; onChange(String(Math.max(min, base + direction * step))); };
  if (compact) {
    const affixes = compactFieldAffixes(label, unit);
    const layout = compactFieldLayout(label);
    return <View style={[styles.compactField, layout?.field]}>{affixes.label ? <Text style={styles.compactFieldLabel}>{affixes.label}</Text> : null}<View style={[styles.compactInputWrap, layout?.inputWrap]}><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} ${step}${unit} 감소`} onPress={() => adjust(-1)} style={styles.compactStepperButton}><Text style={styles.compactStepperText}>−</Text></TouchableOpacity><TextInput accessibilityLabel={`${label} ${unit}`} inputMode="decimal" keyboardType="numeric" selectTextOnFocus style={[styles.compactInput, layout?.input]} value={value} onChangeText={(text) => onChange(text.replace(integer ? /[^0-9]/g : /[^0-9.]/g, ''))} /><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} ${step}${unit} 증가`} onPress={() => adjust(1)} style={styles.compactStepperButton}><Text style={styles.compactStepperText}>＋</Text></TouchableOpacity></View>{affixes.unit ? <Text style={styles.compactTrailingUnit}>{affixes.unit}</Text> : null}</View>;
  }
  return <View style={styles.field}><Text style={styles.label}>{label} <Text style={styles.stepHint}>({step}{unit} 단위)</Text></Text><View style={styles.inputWrap}><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} ${step}${unit} 감소`} onPress={() => adjust(-1)} style={styles.stepperButton}><Text style={styles.stepperText}>−</Text></TouchableOpacity><TextInput accessibilityLabel={`${label} ${unit}`} inputMode="decimal" keyboardType="numeric" selectTextOnFocus style={styles.input} value={value} onChangeText={(text) => onChange(text.replace(integer ? /[^0-9]/g : /[^0-9.]/g, ''))} /><Text style={styles.unit}>{unit}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} ${step}${unit} 증가`} onPress={() => adjust(1)} style={styles.stepperButton}><Text style={styles.stepperText}>＋</Text></TouchableOpacity></View></View>;
}
function TextField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) { return <View style={styles.textField}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} autoCapitalize="none" value={value} onChangeText={onChange} style={styles.textInput} placeholder={`${label} 입력`} placeholderTextColor="#94a3b8" /></View>; }
function BrandSelect({ value, onChange, compact = false, onOpenChange }: { value: string; onChange(value: string): void; compact?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<string[]>([...DEFAULT_BRANDS]);
  const [newBrand, setNewBrand] = useState('');
  const [brandError, setBrandError] = useState<string | null>(null);
  const compactWidth = compactBrandSelectWidth(value);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(BRANDS_STORAGE_KEY).then((raw) => {
      if (!active) return;
      try { setBrands(normalizeBrandList(raw ? JSON.parse(raw) : null, value)); }
      catch { setBrands(normalizeBrandList(null, value)); }
    });
    return () => { active = false; };
  }, []);

  const visibleBrands = brands.some((brand) => brand.toLocaleLowerCase('ko-KR') === value.trim().toLocaleLowerCase('ko-KR')) || !value.trim()
    ? brands
    : normalizeBrandList([...brands, value]);
  const persistBrands = (next: string[]) => { setBrands(next); void AsyncStorage.setItem(BRANDS_STORAGE_KEY, JSON.stringify(next)); };
  const addBrand = () => {
    const next = newBrand.trim().replace(/\s+/g, ' ');
    if (!next) { setBrandError('추가할 브랜드명을 입력해 주세요.'); return; }
    if (brands.some((brand) => brand.toLocaleLowerCase('ko-KR') === next.toLocaleLowerCase('ko-KR'))) { setBrandError('이미 등록된 브랜드입니다.'); return; }
    const nextBrands = [...brands, next];
    persistBrands(nextBrands); onChange(next); setNewBrand(''); setBrandError(null); setOpen(true);
  };
  const removeBrand = (brand: string) => {
    if (isDefaultBrand(brand)) return;
    const nextBrands = brands.filter((item) => item !== brand);
    persistBrands(nextBrands);
    if (value.toLocaleLowerCase('ko-KR') === brand.toLocaleLowerCase('ko-KR')) onChange(DEFAULT_BRANDS[0]);
  };
  return <View style={[styles.brandField, compact && styles.compactBrandField, compact && { width: compactWidth }]}>
    {!compact && <Text style={styles.label}>제품 브랜드</Text>}
    <TouchableOpacity accessibilityRole="combobox" accessibilityLabel="제품 브랜드" accessibilityState={{ expanded: open }} onPress={() => { setOpen((current) => { const next = !current; onOpenChange?.(next); return next; }); setBrandError(null); }} style={[styles.selectButton, compact && styles.compactSelectButton]}>
      <Text style={[styles.selectText, !value && styles.selectPlaceholder]}>{value || '브랜드 선택'}</Text><Text style={styles.selectChevron}>{open ? '⌃' : '⌄'}</Text>
    </TouchableOpacity>
    {open && <View style={[styles.optionList, compact && styles.compactOptionList]}>
      {visibleBrands.map((brand) => <View key={brand} style={styles.optionRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${brand} 브랜드 선택`} accessibilityState={{ selected: value === brand }} onPress={() => { onChange(brand); setOpen(false); onOpenChange?.(false); }} style={[styles.option, value === brand && styles.optionSelected]}><Text style={[styles.optionText, value === brand && styles.optionTextSelected]}>{brand}</Text></TouchableOpacity>
        {!isDefaultBrand(brand) && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${brand} 브랜드 삭제`} onPress={() => removeBrand(brand)} style={styles.brandDeleteButton}><Text style={styles.brandDeleteText}>×</Text></TouchableOpacity>}
      </View>)}
      <View style={styles.brandAddRow}><TextInput accessibilityLabel="새 브랜드명" value={newBrand} onChangeText={(text) => { setNewBrand(text); setBrandError(null); }} onSubmitEditing={addBrand} returnKeyType="done" placeholder="새 브랜드명" placeholderTextColor="#94a3b8" style={styles.brandAddInput} /><TouchableOpacity accessibilityRole="button" accessibilityLabel="브랜드 추가" onPress={addBrand} style={styles.brandAddButton}><Text style={styles.brandAddButtonText}>추가</Text></TouchableOpacity></View>
      {brandError && <Text style={styles.brandError}>{brandError}</Text>}
    </View>}
  </View>;
}
function EditableProductionConditions({ sideMargin, startEndMargin, disabled, onChangeSideMargin, onChangeStartEndMargin }: { sideMargin: string; startEndMargin: string; disabled: boolean; onChangeSideMargin(value: string): void; onChangeStartEndMargin(value: string): void }) {
  const updateNumeric = (value: string, onChange: (next: string) => void) => { if (/^\d*(?:\.\d*)?$/.test(value)) onChange(value); };
  const normalize = (value: string, onChange: (next: string) => void) => onChange(String(normalizeProductionMargin(value)));
  return <View style={styles.fixedConditions}>
    <View style={styles.fixedConditionHeader}><Text style={styles.groupTitle}>재단 조건</Text><Text style={styles.editableBadge}>설정 가능</Text></View>
    <Text style={styles.fixedConditionText}>원본 롤 폭 {FIXED_ROLL_WIDTH_MM.toLocaleString()} mm · 길이 제한 없음 · 간격 {DEFAULT_GAP_MM} mm</Text>
    <View style={styles.marginSettingsRow}>
      <View style={styles.marginSettingField}><Text style={styles.marginSettingLabel}>좌우 여백</Text><View style={styles.marginSettingInputWrap}><TextInput accessibilityLabel="좌우 여백 mm" value={sideMargin} editable={!disabled} selectTextOnFocus keyboardType="decimal-pad" onChangeText={(value) => updateNumeric(value, onChangeSideMargin)} onBlur={() => normalize(sideMargin, onChangeSideMargin)} style={styles.marginSettingInput} /><Text style={styles.marginSettingUnit}>mm</Text></View></View>
      <View style={styles.marginSettingField}><Text style={styles.marginSettingLabel}>상하 여백</Text><View style={styles.marginSettingInputWrap}><TextInput accessibilityLabel="상하 여백 mm" value={startEndMargin} editable={!disabled} selectTextOnFocus keyboardType="decimal-pad" onChangeText={(value) => updateNumeric(value, onChangeStartEndMargin)} onBlur={() => normalize(startEndMargin, onChangeStartEndMargin)} style={styles.marginSettingInput} /><Text style={styles.marginSettingUnit}>mm</Text></View></View>
    </View>
    <Text style={styles.marginSettingHint}>입력한 여백은 모든 조각의 배치와 원단 길이 계산에 적용됩니다.</Text>
  </View>;
}
function ProductionSettingsCard({ sideMargin, startEndMargin, useRemnants, autoSaveHistory, busy, onChangeSideMargin, onChangeStartEndMargin, onToggleRemnants, onToggleHistory }: { sideMargin: string; startEndMargin: string; useRemnants: boolean; autoSaveHistory: boolean; busy: boolean; onChangeSideMargin(value: string): void; onChangeStartEndMargin(value: string): void; onToggleRemnants(value: boolean): void; onToggleHistory(value: boolean): void }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.productionSettingsCard}><TouchableOpacity accessibilityRole="button" accessibilityLabel={expanded ? '생산 설정 접기' : '생산 설정 펼치기'} accessibilityState={{ expanded }} onPress={() => setExpanded((current) => !current)} style={styles.productionSettingsHeader}><View><Text style={styles.productionSettingsTitle}>생산 설정</Text><Text style={styles.productionSettingsHint}>재단 조건 · 자투리 사용 · 작업이력 자동저장</Text></View><Text style={styles.productionSettingsToggle}>{expanded ? '⌃' : '⌄'}</Text></TouchableOpacity>{expanded && <View style={styles.productionSettingsBody}><EditableProductionConditions sideMargin={sideMargin} startEndMargin={startEndMargin} disabled={busy} onChangeSideMargin={onChangeSideMargin} onChangeStartEndMargin={onChangeStartEndMargin} /><View style={styles.switchCard}><View style={styles.switchCopy}><Text style={styles.switchTitle}>자투리 사용</Text><Text style={styles.switchDescription}>{useRemnants ? '브랜드 기준으로 사용 가능한 자투리를 먼저 배치합니다.' : '새 원본 롤만 계산합니다. 필요할 때 켜 주세요.'}</Text></View><Switch accessibilityLabel="자투리 사용" value={useRemnants} disabled={busy} onValueChange={onToggleRemnants} trackColor={{ false: '#cbd5e1', true: '#99f6e4' }} thumbColor={useRemnants ? '#0f766e' : '#f8fafc'} /></View><View style={styles.historySwitchCard}><View style={styles.switchCopy}><Text style={styles.historySwitchTitle}>작업이력 자동저장</Text><Text style={styles.historySwitchDescription}>{autoSaveHistory ? '계산할 때마다 작업 이력에 자동 저장합니다.' : '기본 OFF: 계산 결과는 임시 상태로만 유지합니다. 프로젝트 저장을 눌러야 이력에 남습니다.'}</Text></View><Switch accessibilityLabel="작업이력 자동저장" value={autoSaveHistory} disabled={busy} onValueChange={onToggleHistory} trackColor={{ false: '#cbd5e1', true: '#c4b5fd' }} thumbColor={autoSaveHistory ? '#6d28d9' : '#f8fafc'} /></View></View>}</View>;
}
function PanelHeading({ step, title, subtitle, dark = false }: { step: string; title: string; subtitle: string; dark?: boolean }) { return <View style={styles.panelHeader}><View style={styles.panelHeaderCopy}><Text style={styles.panelTitle}>{title}</Text><Text style={styles.panelSubtitle}>{subtitle}</Text></View><View style={[styles.stepBadge, dark && styles.stepBadgeDark]}><Text style={[styles.stepText, dark && styles.stepTextLight]}>{step}</Text></View></View>; }
function Metric({ label, value, accent }: { label: string; value: string; accent: string }) { return <View style={styles.metric}><View style={[styles.metricAccent, { backgroundColor: accent }]} /><Text style={styles.metricLabel}>{label}</Text><Text style={styles.metricValue}>{value}</Text></View>; }
function BatchPlanSummary({ plans, mergedPlans, mergedJobs, busy, onConfirmBatch, onConfirmMergedInventory }: { plans: readonly GroupedPiecePlan[]; mergedPlans: readonly MergedGroupPlan[]; mergedJobs: readonly SavedMergedCuttingJob[]; busy: boolean; onConfirmBatch(): void; onConfirmMergedInventory(id: string): void }) {
  const produced = plans.reduce((sum, item) => sum + item.plan.remnantUses.reduce((inner, use) => inner + use.producedQuantity, 0) + (item.plan.newRollResult?.producedQuantity ?? 0), 0) + mergedPlans.reduce((sum, item) => sum + item.producedQuantity, 0);
  const newRollLength = plans.reduce((sum, item) => sum + (item.plan.newRollResult?.usedLengthMm ?? 0), 0) + mergedPlans.reduce((sum, item) => sum + item.result.usedLengthMm, 0);
  const pieceCount = plans.length + mergedPlans.reduce((sum, item) => sum + item.pieceCount, 0);
  return <View style={styles.batchSummary}><View style={styles.batchSummaryHeader}><View><Text style={styles.batchSummaryTitle}>그룹 통합 배치 결과</Text><Text style={styles.batchSummaryMeta}>{pieceCount}개 조각 · 생산 {produced}개 · 새 롤 {Math.round(newRollLength).toLocaleString()}mm</Text></View><TouchableOpacity accessibilityRole="button" accessibilityLabel="순차 그룹 재고 일괄 확정" disabled={busy || plans.length === 0} onPress={onConfirmBatch} style={[styles.batchConfirmButton, (busy || plans.length === 0) && styles.disabled]}><Text style={styles.batchConfirmButtonText}>{plans.length === 0 ? '개별 자투리 없음' : '순차 배치 일괄 확정'}</Text></TouchableOpacity></View>{plans.map((item) => <Text key={`${item.groupId}-${item.pieceId}`} style={styles.batchSummaryLine}>• {item.groupName} · {item.pieceName} · 자투리 {item.plan.remnantUses.length}개 · 새 롤 {item.plan.newRollQuantity}개</Text>)}{mergedPlans.length > 0 && <Text style={styles.batchWarning}>자동·번호 병합 롤은 상단 배치 미리보기에 한 번만 표시합니다. 도면에서 조각별 재단 완료를 체크하고, 아래에서 자투리 재고를 확정하세요.</Text>}{mergedPlans.map((item) => { const job = mergedJobs.find((candidate) => candidate.mergeGroupId === item.mergeGroupId && sameMergedSources(candidate.sourceIds, item.sourceIds)); const mergeLabel = item.mergeGroupId === AUTO_MERGE_GROUP_ID ? '자동 병합' : `병합 ${item.mergeGroupId}`; return <View key={`merged-${item.sourceIds.join('|')}`}><Text style={{ marginTop: 7, paddingTop: 7, borderTopWidth: 1, borderTopColor: '#99f6e4', fontSize: 10, lineHeight: 15, fontWeight: '800', color: '#0f766e' }}>{mergeLabel}: {item.groupNames.join(' + ')} · 자투리 {item.remnantUses.length}개 · 새 롤 {Math.round(item.result.usedLengthMm).toLocaleString()}mm · 총 생산 {item.producedQuantity}개 · 수율 {item.result.utilizationPercent}%</Text>{item.remnantUses.map((use) => <Text key={`${item.mergeGroupId}-${use.remnantId}`} style={styles.batchSummaryLine}>• 자투리 {use.remnantId} · {use.producedQuantity}개 · 새 롤 {Math.round(use.savedNewRollLengthMm).toLocaleString()}mm 절감</Text>)}<TouchableOpacity accessibilityRole="button" accessibilityLabel={`병합 ${item.mergeGroupId} 자투리 재고 확정`} disabled={busy || !job || job.isInventoryConfirmed} onPress={() => job && onConfirmMergedInventory(job.id)} style={[styles.batchConfirmButton, (busy || !job || job.isInventoryConfirmed) && styles.disabled]}><Text style={styles.batchConfirmButtonText}>{job?.isInventoryConfirmed ? '병합 재고 확정 완료' : '병합 롤 재고 확정'}</Text></TouchableOpacity></View>; })}</View>;
}
function sameMergedSources(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  return left !== undefined && right !== undefined && left.length === right.length && left.every((id) => right.includes(id));
}
function messageOf(value: unknown): string { return value instanceof Error ? value.message : '요청을 처리하지 못했습니다.'; }
function safeFilename(value: string): string { return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'film-cutting-work-order'; }
function withProductionDefaults(form: CuttingFormState): CuttingFormState {
  const brand = form.brand.trim() || DEFAULT_BRANDS[0];
  return applyFixedProductionDefaults({ ...form, brand });
}
function formFromRequest(request: RemnantPlanRequest, siteCount: unknown = 1): CuttingFormState {
  const locations = normalizeSubgroupSiteCount(siteCount);
  const restored = restoreCutAllowanceDimensions(request);
  return withProductionDefaults({ placementDeferred: request.placementDeferred, brand: request.brand, productNumber: request.productNumber, rollWidth: String(request.rollWidthMm), pieceWidth: String(restored.sourcePieceWidthMm), pieceLength: String(restored.sourcePieceLengthMm), cutAllowance: String(restored.cutAllowanceMm), quantity: String(request.quantity / locations), gap: String(request.gapMm), sideMargin: String(request.sideMarginMm), startEndMargin: String(request.startEndMarginMm), allowRotation: request.allowRotation });
}
function formFromSavedJob(job: SavedCuttingJob): CuttingFormState {
  return formFromRequest({ placementDeferred: job.input.placementDeferred, brand: job.brand, productNumber: job.productNumber, rollWidthMm: job.input.rollWidthMm, pieceWidthMm: job.input.pieceWidthMm, pieceLengthMm: job.input.pieceLengthMm, sourcePieceWidthMm: job.input.sourcePieceWidthMm, sourcePieceLengthMm: job.input.sourcePieceLengthMm, cutAllowanceMm: job.input.cutAllowanceMm, quantity: job.input.quantity, gapMm: job.input.gapMm, sideMarginMm: job.input.sideMarginMm, startEndMarginMm: job.input.startEndMarginMm, allowRotation: job.input.allowRotation, remnants: [] }, job.siteCount);
}
function nextInventory(library: LibraryDocument, useRemnants: boolean): FilmRemnant[] {
  return useRemnants ? library.remnants.map((item) => ({ ...item })) : [];
}
function sameRemnant(left: FilmRemnant, right: FilmRemnant): boolean {
  return left.id === right.id && left.brand === right.brand && left.productNumber === right.productNumber
    && left.widthMm === right.widthMm && left.lengthMm === right.lengthMm && left.quantity === right.quantity
    && left.createdAt === right.createdAt && left.updatedAt === right.updatedAt && left.note === right.note;
}
function aggregateInventoryDelta(plans: readonly GroupedPiecePlan[]): InventoryDelta {
  const initial = plans[0]?.inventoryBefore ?? [];
  const final = plans.at(-1)?.inventoryAfter ?? initial;
  const initialById = new Map(initial.map((item) => [item.id, item]));
  const finalById = new Map(final.map((item) => [item.id, item]));
  const removeIds: string[] = [];
  const add: FilmRemnant[] = [];
  const basedOnUpdatedAt: Record<string, string> = {};
  for (const source of initial) {
    const replacement = finalById.get(source.id);
    if (replacement && sameRemnant(source, replacement)) continue;
    removeIds.push(source.id);
    basedOnUpdatedAt[source.id] = source.updatedAt;
    if (replacement) add.push({ ...replacement });
  }
  for (const remnant of final) {
    if (!initialById.has(remnant.id)) add.push({ ...remnant });
  }
  return { removeIds, add, basedOnUpdatedAt };
}
function optionalCost(value: string | undefined): number | undefined {
  if (!value || value.trim().length === 0) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}
async function withBusy(operation: () => Promise<void>, setBusy: (value: boolean) => void, setError: (value: string | null) => void) { setBusy(true); setError(null); try { await operation(); } catch (caught) { setError(messageOf(caught)); } finally { setBusy(false); } }

const shadow = { shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 22, shadowOffset: { width: 0, height: 8 }, elevation: 3 } as const;
const styles = StyleSheet.create({
  productionSettingsCard: { marginTop: 18, borderRadius: 12, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#f8fbff', overflow: 'hidden' }, productionSettingsHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 }, productionSettingsTitle: { fontSize: 13, fontWeight: '900', color: '#1e3a8a' }, productionSettingsHint: { marginTop: 3, fontSize: 10, color: '#64748b' }, productionSettingsToggle: { fontSize: 20, color: '#6d28d9' }, productionSettingsBody: { paddingHorizontal: 10, paddingBottom: 10 },
  pieceHeaderCopy: { flex: 1, minWidth: 0 }, pieceHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 5 }, addSubgroupButton: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 7, backgroundColor: '#0f766e' }, addSubgroupButtonText: { fontSize: 10, fontWeight: '800', color: '#fff' }, collapseButton: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 7, backgroundColor: '#e2e8f0' }, collapseButtonText: { fontSize: 10, fontWeight: '800', color: '#475569' }, subgroupCard: { position: 'relative', overflow: 'visible', marginTop: 10, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc' }, subgroupHeader: { width: '100%', minWidth: 0, flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: 6 }, subgroupHeaderSpacer: { flex: 1, minWidth: 0 }, subgroupNameInput: { flexGrow: 1, flexShrink: 1, flexBasis: 100, minWidth: 42, minHeight: 32, paddingHorizontal: 8, borderWidth: 1, borderColor: '#99f6e4', borderRadius: 7, backgroundColor: '#fff', fontSize: 12, fontWeight: '800', color: '#115e59' }, subgroupTotalBadge: { minWidth: 0, maxWidth: 88, flexShrink: 1, minHeight: 26, justifyContent: 'center', paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#ecfdf5' }, subgroupTotalText: { fontSize: 9, fontWeight: '900', color: '#047857' }, subgroupGroupSelectWrap: { position: 'relative', zIndex: 20 }, subgroupGroupSelect: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 6, backgroundColor: '#f5f3ff' }, subgroupGroupSelectText: { fontSize: 9, fontWeight: '800', color: '#5b21b6' }, subgroupGroupSelectChevron: { fontSize: 11, color: '#6d28d9' }, subgroupGroupOptions: { position: 'absolute', top: 33, left: 0, minWidth: 85, overflow: 'hidden', borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 7, backgroundColor: '#fff', ...shadow }, subgroupGroupOption: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 9, borderBottomWidth: 1, borderBottomColor: '#f5f3ff' }, subgroupGroupOptionActive: { backgroundColor: '#ede9fe' }, subgroupGroupOptionText: { fontSize: 10, color: '#475569' }, subgroupGroupOptionTextActive: { fontWeight: '800', color: '#5b21b6' }, difficultySelect: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 2 }, difficultyLabel: { fontSize: 8, color: '#64748b' }, difficultyOption: { minWidth: 20, minHeight: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 5, backgroundColor: '#fff' }, difficultyOptionActive: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' }, difficultyOptionText: { fontSize: 9, fontWeight: '700', color: '#64748b' }, difficultyOptionTextActive: { color: '#b45309', fontWeight: '900' }, subgroupMeta: { fontSize: 10, color: '#64748b' }, subgroupToggle: { minHeight: 30, flexShrink: 0, justifyContent: 'center', paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#e2e8f0' }, subgroupToggleText: { fontSize: 9, fontWeight: '800', color: '#475569' }, emptySubgroup: { marginTop: 10, padding: 16, alignItems: 'center', borderRadius: 9, backgroundColor: '#f8fafc' }, emptySubgroupText: { fontSize: 11, color: '#64748b' },
  globalAllowanceRow: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, backgroundColor: '#f0fdfa' }, allowanceEditor: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 7, borderTopWidth: 1, borderTopColor: '#ccfbf1', backgroundColor: '#f0fdfa' }, allowanceEditorLabel: { fontSize: 10, fontWeight: '800', color: '#115e59' }, allowanceBadge: { minHeight: 28, minWidth: 38, flexShrink: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 6, backgroundColor: '#ccfbf1' }, allowanceBadgeText: { fontSize: 9, fontWeight: '900', color: '#0f766e' }, allowanceApplyButton: { minHeight: 30, flexShrink: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9, borderRadius: 6, backgroundColor: '#0f766e' }, allowanceApplyButtonText: { fontSize: 9, fontWeight: '900', color: '#fff' },
  overallDimensionsToggle: { minHeight: 42, marginTop: 7, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 8, backgroundColor: '#f0f9ff' }, overallDimensionsTitle: { fontSize: 10, fontWeight: '900', color: '#0c4a6e' }, overallDimensionsSummary: { marginTop: 2, fontSize: 9, color: '#64748b' }, overallDimensionsChevron: { fontSize: 16, fontWeight: '800', color: '#0284c7' }, overallDimensionsBody: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, padding: 9, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: '#f0f9ff' }, overallDimensionField: { flexGrow: 1, flexBasis: 105, minWidth: 92 }, overallDimensionLabel: { marginBottom: 3, fontSize: 9, fontWeight: '800', color: '#475569' }, overallDimensionInputWrap: { height: 34, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#bae6fd', borderRadius: 7, backgroundColor: '#fff' }, overallDimensionInput: { flex: 1, minWidth: 0, height: 32, paddingHorizontal: 8, textAlign: 'right', fontSize: 11, fontWeight: '800', color: '#0f172a' }, overallDimensionUnit: { paddingRight: 7, fontSize: 9, color: '#64748b' }, overallDimensionsHint: { width: '100%', fontSize: 9, lineHeight: 14, color: '#0369a1' },
  groupRows: { gap: 6, marginTop: 10, overflow: 'visible' }, groupRow: { position: 'relative', overflow: 'visible', minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 6, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, backgroundColor: '#fff' }, groupRowActive: { borderColor: '#6d28d9', backgroundColor: '#f5f3ff' }, groupRowSelect: { flex: 1, minWidth: 48, minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 5 }, compactBrandField: { flexGrow: 0, flexShrink: 0, position: 'relative', zIndex: 30 }, compactSelectButton: { minHeight: 32, paddingHorizontal: 7, borderRadius: 6 }, compactOptionList: { position: 'absolute', top: 38, left: 0, right: 'auto', width: 190, marginTop: 0, zIndex: 100 }, groupProductInput: { width: 130, minWidth: 88, height: 32, flexShrink: 1, paddingHorizontal: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, fontSize: 10, fontWeight: '700', color: '#0f172a', backgroundColor: '#fff' }, patternFixedControl: { width: 58, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }, patternFixedLabel: { fontSize: 9, fontWeight: '800', color: '#475569' }, groupRowAction: { width: 24, height: 38, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }, addPieceBottomButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 8, backgroundColor: '#0f766e' },
  mergedPreviewNotice: { flex: 1, minHeight: 360, marginTop: 14, padding: 18, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa' }, mergedPreviewNoticeTitle: { fontSize: 16, fontWeight: '900', color: '#115e59', textAlign: 'center' }, mergedPreviewNoticeText: { maxWidth: 420, marginTop: 8, fontSize: 12, lineHeight: 19, color: '#0f766e', textAlign: 'center' },
  page: { flex: 1, backgroundColor: '#f1f5f9' }, pageContent: { width: '100%', maxWidth: 1400, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 32, paddingBottom: 72 }, pageContentSmall: { paddingHorizontal: 12, paddingTop: 20 },
  header: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 18, marginBottom: 24 }, headerCopy: { flex: 1, minWidth: 240 }, headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9 },
  eyebrow: { fontSize: 11, letterSpacing: 1.8, fontWeight: '800', color: '#6d28d9' }, title: { marginTop: 6, fontSize: 32, lineHeight: 40, fontWeight: '800', letterSpacing: -0.8, color: '#0f172a' }, description: { marginTop: 7, fontSize: 14, lineHeight: 21, color: '#64748b' },
  modeBadge: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, backgroundColor: '#ede9fe' }, modeText: { fontSize: 12, fontWeight: '800', color: '#5b21b6' }, resetButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' }, resetText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  message: { marginBottom: 18, padding: 13, borderRadius: 10, borderWidth: 1 }, messageInfo: { borderColor: '#ddd6fe', backgroundColor: '#f5f3ff' }, messageError: { borderColor: '#fecaca', backgroundColor: '#fff1f2' }, messageInfoText: { color: '#4c1d95' }, messageErrorText: { color: '#991b1b' },
  workspace: { gap: 20 }, workspaceWide: { flexDirection: 'row', alignItems: 'stretch' }, panel: { minWidth: 0, padding: 21, borderRadius: 20, backgroundColor: '#fff', ...shadow }, inputPanelWide: { width: 450, flexShrink: 0 }, previewPanel: { flex: 1, minHeight: 560 },
  panelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 20 }, panelHeaderCopy: { flex: 1 }, panelTitle: { fontSize: 20, fontWeight: '800', color: '#0f172a' }, panelSubtitle: { marginTop: 5, fontSize: 12, lineHeight: 18, color: '#64748b' }, stepBadge: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#f5f3ff' }, stepBadgeDark: { backgroundColor: '#0f172a' }, stepText: { fontSize: 12, fontWeight: '800', color: '#6d28d9' }, stepTextLight: { color: '#fff' },
  projectContext: { marginTop: 12, marginBottom: 6, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#ede9fe', backgroundColor: '#f5f3ff' }, projectContextLabel: { fontSize: 11, fontWeight: '700', color: '#64748b' }, projectContextName: { marginTop: 3, fontSize: 17, fontWeight: '800', color: '#1e3a8a' }, projectContextHint: { marginTop: 4, fontSize: 11, color: '#475569' }, identityGrid: { position: 'relative', zIndex: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, textField: { minWidth: 170, flex: 1 }, brandField: { minWidth: 170, flex: 1, position: 'relative', zIndex: 30 }, label: { marginBottom: 6, fontSize: 12, fontWeight: '700', color: '#475569' }, textInput: { minHeight: 46, paddingHorizontal: 12, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, fontSize: 15, fontWeight: '700', color: '#0f172a', backgroundColor: '#f8fafc' }, selectButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, backgroundColor: '#f8fafc' }, selectText: { fontSize: 15, fontWeight: '700', color: '#0f172a' }, selectPlaceholder: { color: '#94a3b8' }, selectChevron: { fontSize: 18, color: '#64748b' }, optionList: { position: 'relative', zIndex: 100, width: '100%', marginTop: 6, overflow: 'hidden', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, backgroundColor: '#fff', ...shadow }, optionRow: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: '#fff' }, option: { flex: 1, minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }, optionSelected: { backgroundColor: '#f5f3ff' }, optionText: { fontSize: 14, color: '#334155' }, optionTextSelected: { color: '#5b21b6', fontWeight: '800' }, brandDeleteButton: { width: 42, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#fff' }, brandDeleteText: { fontSize: 20, lineHeight: 22, color: '#dc2626' }, brandAddRow: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, backgroundColor: '#f8fafc' }, brandAddInput: { flex: 1, minHeight: 36, paddingHorizontal: 9, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 7, fontSize: 12, color: '#0f172a', backgroundColor: '#fff' }, brandAddButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 7, backgroundColor: '#6d28d9' }, brandAddButtonText: { fontSize: 11, fontWeight: '800', color: '#fff' }, brandError: { paddingHorizontal: 9, paddingBottom: 7, fontSize: 10, color: '#b91c1c', backgroundColor: '#f8fafc' },
  mergeControl: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#ede9fe' }, mergeControlLabel: { fontSize: 10, fontWeight: '800', color: '#475569' }, mergeControlButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 7, backgroundColor: '#fff' }, mergeControlButtonActive: { borderColor: '#0f766e', backgroundColor: '#0f766e' }, mergeControlText: { fontSize: 11, fontWeight: '800', color: '#64748b' }, mergeControlTextActive: { color: '#fff' }, mergeControlHint: { flex: 1, minWidth: 150, fontSize: 10, color: '#64748b' },
  groupInputPanel: { marginBottom: 17, padding: 12, borderRadius: 13, borderWidth: 1, borderColor: '#ede9fe', backgroundColor: '#f8fbff' }, groupInputHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, groupInputTitle: { fontSize: 14, fontWeight: '800', color: '#1e3a8a' }, groupInputHint: { marginTop: 3, fontSize: 10, color: '#64748b' }, hierarchyRole: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, marginBottom: 8 }, hierarchyBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: '#ede9fe', color: '#5b21b6', fontSize: 9, fontWeight: '800' }, hierarchyRoleText: { flex: 1, fontSize: 10, color: '#475569' }, addGroupButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#6d28d9' }, addGroupButtonText: { fontSize: 11, fontWeight: '800', color: '#fff' }, groupChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 }, groupChip: { minHeight: 48, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, backgroundColor: '#fff' }, groupChipActive: { borderColor: '#6d28d9', backgroundColor: '#f5f3ff' }, groupChipMain: { minWidth: 120, maxWidth: 190, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 9, paddingRight: 4 }, groupChipIndex: { width: 19, height: 19, textAlign: 'center', borderRadius: 10, backgroundColor: '#e2e8f0', fontSize: 10, lineHeight: 19, fontWeight: '800', color: '#475569' }, groupChipIndexActive: { backgroundColor: '#6d28d9', color: '#fff' }, groupChipCopy: { flex: 1, minWidth: 0 }, groupChipText: { flexShrink: 1, fontSize: 11, fontWeight: '700', color: '#475569' }, groupChipTextActive: { color: '#5b21b6' }, groupChipMeta: { marginTop: 2, fontSize: 9, color: '#64748b' }, groupChipAction: { width: 24, height: 43, alignItems: 'center', justifyContent: 'center' }, groupDeleteText: { fontSize: 17, color: '#ef4444' }, groupNameInput: { minWidth: 86, height: 30, paddingHorizontal: 5, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 5, fontSize: 11, backgroundColor: '#fff' }, groupIdInput: { width: 32, height: 30, paddingHorizontal: 2, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 5, fontSize: 11, textAlign: 'center', color: '#1e3a8a', backgroundColor: '#fff' },
  pieceInputPanel: { marginBottom: 15, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' }, pieceInputHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, pieceInputTitle: { fontSize: 13, fontWeight: '800', color: '#334155' }, pieceInputUnitHint: { marginTop: 2, fontSize: 10, fontWeight: '800', color: '#0f766e' }, pieceInputHint: { marginTop: 3, fontSize: 10, color: '#64748b' }, addPieceButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#0f766e' }, addPieceButtonText: { fontSize: 11, fontWeight: '800', color: '#fff' }, pieceRows: { gap: 6, marginTop: 10 }, pieceRowCard: { minHeight: 46, overflow: 'hidden', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, backgroundColor: '#f8fafc' }, pieceRowCardActive: { borderColor: '#0f766e', backgroundColor: '#f0fdfa' }, pieceRowContent: { flexGrow: 1, minHeight: 46, minWidth: '100%', flexDirection: 'row', alignItems: 'center' }, pieceRowMain: { flex: 1, flexBasis: 100, minWidth: 78, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 5 }, pieceIndex: { width: 18, height: 18, textAlign: 'center', borderRadius: 9, backgroundColor: '#e2e8f0', fontSize: 9, lineHeight: 18, fontWeight: '800', color: '#64748b' }, pieceIndexActive: { backgroundColor: '#0f766e', color: '#fff' }, pieceCopy: { flex: 1, minWidth: 0 }, pieceName: { fontSize: 10, fontWeight: '700', color: '#475569' }, pieceNameActive: { color: '#115e59' }, pieceMeta: { marginTop: 2, fontSize: 9, color: '#64748b' }, pieceGroupIdLabel: { marginRight: 1, fontSize: 9, fontWeight: '800', color: '#64748b' }, pieceGroupIdInput: { width: 26, height: 30, flexShrink: 0, paddingHorizontal: 1, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 5, fontSize: 10, textAlign: 'center', color: '#1e3a8a', backgroundColor: '#fff' }, pieceEditButton: { width: 24, height: 36, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }, pieceEditButtonText: { fontSize: 12, fontWeight: '800', color: '#0f766e' }, pieceEditRow: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7 }, pieceEditPrefix: { minHeight: 34, justifyContent: 'center', paddingLeft: 2 }, pieceEditPrefixText: { fontSize: 12, fontWeight: '800', color: '#115e59' }, pieceIdInput: { flex: 1, minWidth: 55, minHeight: 34, paddingHorizontal: 8, borderWidth: 1, borderColor: '#5eead4', borderRadius: 7, backgroundColor: '#fff', fontSize: 12, color: '#0f172a' }, pieceEditAction: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 6, backgroundColor: '#0f766e' }, pieceEditActionText: { fontSize: 10, fontWeight: '800', color: '#fff' }, pieceEditCancel: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 5 }, pieceEditCancelText: { fontSize: 10, color: '#64748b' }, pieceEditError: { width: '100%', paddingHorizontal: 9, paddingBottom: 6, fontSize: 10, color: '#b91c1c' }, pieceCardFields: { flex: 3, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 1 }, compactField: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 1 }, compactFieldLabel: { fontSize: 9, fontWeight: '800', color: '#64748b' }, compactInputWrap: { flex: 1, minWidth: 0, height: 32, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, backgroundColor: '#fff' }, compactInput: { flex: 1, minWidth: 14, height: 30, paddingHorizontal: 0, fontSize: 11, fontWeight: '700', color: '#0f172a', textAlign: 'center' }, compactUnit: { paddingHorizontal: 0, fontSize: 8, fontWeight: '700', color: '#94a3b8' }, compactStepperButton: { width: 17, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 4, backgroundColor: '#e2e8f0' }, compactStepperText: { fontSize: 13, lineHeight: 15, color: '#334155' }, pieceDelete: { width: 24, height: 40, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }, pieceDeleteText: { fontSize: 18, color: '#ef4444' },
  group: { marginTop: 18, paddingTop: 17, borderTopWidth: 1, borderTopColor: '#e2e8f0' }, groupTitle: { marginBottom: 11, fontSize: 14, fontWeight: '800', color: '#1e293b' }, stepHint: { fontSize: 10, fontWeight: '600', color: '#94a3b8' }, fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, field: { minWidth: 130, flexGrow: 1, flexBasis: '46%' }, inputWrap: { minHeight: 46, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, backgroundColor: '#f8fafc' }, input: { flex: 1, minHeight: 44, minWidth: 36, paddingHorizontal: 7, fontSize: 15, fontWeight: '700', color: '#0f172a', textAlign: 'center' }, unit: { paddingHorizontal: 3, fontSize: 10, fontWeight: '700', color: '#94a3b8' }, stepperButton: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#e2e8f0' }, stepperText: { fontSize: 20, lineHeight: 22, color: '#334155' }, fixedConditions: { marginTop: 18, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#f5f3ff' }, fixedConditionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, editableBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: '#ede9fe', color: '#5b21b6', fontSize: 10, fontWeight: '800' }, fixedConditionText: { marginTop: 5, fontSize: 11, color: '#4c1d95' }, marginSettingsRow: { flexDirection: 'row', gap: 8, marginTop: 11 }, marginSettingField: { flex: 1 }, marginSettingLabel: { marginBottom: 4, fontSize: 10, fontWeight: '800', color: '#4c1d95' }, marginSettingInputWrap: { minHeight: 42, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 9, backgroundColor: '#fff' }, marginSettingInput: { flex: 1, minWidth: 44, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, fontWeight: '800', color: '#0f172a', textAlign: 'right' }, marginSettingUnit: { paddingRight: 10, fontSize: 11, fontWeight: '700', color: '#64748b' }, marginSettingHint: { marginTop: 8, fontSize: 10, lineHeight: 15, color: '#64748b' }, switchCard: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 13, marginTop: 15, padding: 14, borderRadius: 12, backgroundColor: '#f0fdfa' }, historySwitchCard: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 13, marginTop: 10, padding: 14, borderRadius: 12, backgroundColor: '#f5f3ff' }, switchCopy: { flex: 1 }, switchTitle: { fontSize: 13, fontWeight: '800', color: '#115e59' }, switchDescription: { marginTop: 3, fontSize: 10, lineHeight: 15, color: '#0f766e' }, historySwitchTitle: { fontSize: 13, fontWeight: '800', color: '#1e3a8a' }, historySwitchDescription: { marginTop: 3, fontSize: 10, lineHeight: 15, color: '#5b21b6' }, primaryButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 16, borderRadius: 12, backgroundColor: '#6d28d9' }, primaryButtonText: { fontSize: 14, fontWeight: '800', color: '#fff' }, arrow: { fontSize: 19, color: '#ddd6fe' }, disabled: { opacity: 0.45 },
  resultSection: { marginTop: 22, padding: 22, borderRadius: 20, backgroundColor: '#fff', ...shadow }, resultHeading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }, resultHeadingActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }, planningLink: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#f5f3ff' }, planningLinkText: { fontSize: 10, fontWeight: '800', color: '#5b21b6' }, resultTitle: { marginTop: 4, fontSize: 23, fontWeight: '800', color: '#0f172a' }, statusBadge: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 }, statusText: { fontSize: 12, fontWeight: '800' }, statusDetail: { marginTop: 8, fontSize: 12, lineHeight: 18, color: '#64748b' }, resultMovedNotice: { marginTop: 16, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#f5f3ff' }, resultMovedTitle: { fontSize: 14, fontWeight: '800', color: '#1e3a8a' }, resultMovedText: { marginTop: 5, fontSize: 11, lineHeight: 17, color: '#5b21b6' }, resultMovedButton: { alignSelf: 'flex-start', marginTop: 12, minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#6d28d9' }, resultMovedButtonText: { fontSize: 12, fontWeight: '800', color: '#fff' }, resultBatchLink: { marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#f8fafc' }, resultBatchLinkText: { fontSize: 11, lineHeight: 17, color: '#475569' }, workflowCard: { marginTop: 16, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' }, workflowTitle: { fontSize: 14, fontWeight: '800', color: '#334155' }, workflowText: { marginTop: 4, fontSize: 11, lineHeight: 17, color: '#64748b' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 }, metric: { minWidth: 170, flex: 1, padding: 15, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' }, metricAccent: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 4 }, metricLabel: { marginLeft: 3, fontSize: 11, color: '#64748b' }, metricValue: { marginTop: 6, marginLeft: 3, fontSize: 19, fontWeight: '800', color: '#0f172a' }, batchSummary: { marginTop: 14, padding: 13, borderRadius: 11, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa' }, batchSummaryHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, batchSummaryTitle: { fontSize: 12, fontWeight: '800', color: '#115e59' }, batchSummaryMeta: { fontSize: 10, color: '#0f766e' }, batchSummaryLine: { marginTop: 5, fontSize: 10, lineHeight: 15, color: '#475569' }, useList: { marginTop: 14, gap: 5 }, useLine: { fontSize: 11, lineHeight: 17, color: '#475569' }, batchConfirmButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, backgroundColor: '#0f766e' }, batchConfirmButtonText: { fontSize: 10, fontWeight: '800', color: '#fff' }, batchWarning: { marginTop: 10, padding: 9, borderRadius: 8, fontSize: 10, lineHeight: 15, color: '#92400e', backgroundColor: '#fffbeb' },
  candidateCard: { marginTop: 14, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#fde68a', backgroundColor: '#fffbeb' }, candidateHeader: { marginBottom: 8 }, candidateTitle: { fontSize: 12, fontWeight: '800', color: '#92400e' }, candidateHint: { marginTop: 3, fontSize: 10, lineHeight: 15, color: '#a16207' }, candidateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 6, padding: 9, borderRadius: 8, backgroundColor: '#fff' }, candidateRowBest: { borderWidth: 1, borderColor: '#f59e0b', backgroundColor: '#fef3c7' }, candidateName: { minWidth: 70, fontSize: 11, fontWeight: '800', color: '#78350f' }, candidateValue: { flex: 1, minWidth: 150, fontSize: 10, color: '#57534e' }, candidateSaving: { fontSize: 10, fontWeight: '700', color: '#b45309' }, candidateSavingBest: { color: '#92400e' },
  mergedSourceNotice: { marginTop: 14, padding: 13, borderRadius: 11, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa' }, mergedSourceNoticeTitle: { fontSize: 12, fontWeight: '800', color: '#115e59' }, mergedSourceNoticeText: { marginTop: 4, fontSize: 11, lineHeight: 17, color: '#0f766e' }, confirmBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 17, padding: 14, borderRadius: 12, borderWidth: 1 }, tentativeBar: { borderColor: '#fbbf24', backgroundColor: '#fffbeb' }, confirmedBar: { borderColor: '#6ee7b7', backgroundColor: '#ecfdf5' }, completeBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, padding: 14, borderRadius: 12, borderWidth: 1 }, completeBarPending: { borderColor: '#cbd5e1', backgroundColor: '#f8fafc' }, completeBarDone: { borderColor: '#86efac', backgroundColor: '#f0fdf4' }, confirmCopy: { flex: 1, minWidth: 210 }, confirmTitle: { fontSize: 14, fontWeight: '800', color: '#1e293b' }, confirmMeta: { marginTop: 3, fontSize: 11, lineHeight: 17, color: '#64748b' }, confirmButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 10, backgroundColor: '#0f172a' }, confirmButtonText: { fontSize: 13, fontWeight: '800', color: '#fff' }, completeButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 10, backgroundColor: '#047857' }, completeButtonText: { fontSize: 13, fontWeight: '800', color: '#fff' }, exportRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 12 }, secondaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, backgroundColor: '#fff' }, secondaryButtonText: { fontSize: 12, fontWeight: '800', color: '#334155' }, libraryGrid: { gap: 20, marginTop: 22 }, libraryGridWide: { flexDirection: 'row', alignItems: 'flex-start' },
  overlayGroupPanel: { position: 'relative', zIndex: 40, elevation: 40, overflow: 'visible' },
  overlayPiecePanel: { position: 'relative', zIndex: 20, elevation: 20, overflow: 'visible' },
  compactPieceRowMain: { flexBasis: 78, minWidth: 58, gap: 3, paddingHorizontal: 3 },
  expandedPieceCardFields: { flex: 3.8, gap: 4, paddingHorizontal: 2 },
  groupRowWrap: { flexWrap: 'wrap', paddingVertical: 3 },
  groupRowSelectFitted: { minWidth: 108 },
  wrappingHeader: { flexWrap: 'wrap' },
  headerCopyFlexible: { flexGrow: 1, flexShrink: 1, minWidth: 130 },
  headerActionsWrap: { flexWrap: 'wrap' },
  subgroupHeaderWrap: { flexWrap: 'wrap' },
  subgroupNameInputFitted: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  pieceRowContentNarrow: { flexWrap: 'wrap' },
  pieceCardFieldsNarrow: { flexGrow: 0, flexShrink: 0, flexBasis: '100%', width: '100%', minHeight: 38, paddingHorizontal: 6, paddingBottom: 5 },
  compactTrailingUnit: { flexShrink: 0, fontSize: 9, fontWeight: '800', color: '#64748b' },
  dropdownHeader: { position: 'relative', zIndex: 100, elevation: 100 },
  dropdownRows: { position: 'relative', zIndex: 1, elevation: 1 },
  topmostDropdown: { zIndex: 1000, elevation: 1000 },
});
