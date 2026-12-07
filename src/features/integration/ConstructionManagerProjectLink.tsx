import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CURRENT_PROJECT_CONTEXT_STORAGE_KEY, serializeCurrentProjectContext } from '../library/currentProjectContext';
import { createAppLibraryRepository } from '../library/libraryRepositoryFactory';
import type { SavedProject } from '../library/models';
import { createEmptyProject } from '../library/projectCreation';
import {
  CONSTRUCTION_MANAGER_CONTEXT_KEY,
  CONSTRUCTION_MANAGER_LINK_PENDING_KEY,
  parseConstructionManagerContext,
  resolveConstructionManagerProject,
  uniqueProjectName,
  type ConstructionManagerContext,
} from './constructionManager';

const repository = createAppLibraryRepository();

async function openProject(project: Pick<SavedProject, 'id' | 'name'>) {
  await AsyncStorage.setItem(CURRENT_PROJECT_CONTEXT_STORAGE_KEY, serializeCurrentProjectContext({ id: project.id, name: project.name }));
  router.replace({ pathname: '/input', params: { projectId: project.id } });
}

/**
 * 건설매니저에서 필름견적을 열었을 때, 그 프로젝트에 연결된 필름 프로젝트를 엽니다.
 * 연결된 프로젝트가 없으면 새로 만들거나 기존 프로젝트를 골라 연결하는 창을 띄웁니다.
 */
export function ConstructionManagerProjectLink({ trigger }: { trigger: string }) {
  const [context, setContext] = useState<ConstructionManagerContext | null>(null);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [newName, setNewName] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // 건설매니저에서 막 열린 경우에만 확인합니다. (평소 새로고침 때는 묻지 않음)
      const [pending, raw] = await Promise.all([AsyncStorage.getItem(CONSTRUCTION_MANAGER_LINK_PENDING_KEY), AsyncStorage.getItem(CONSTRUCTION_MANAGER_CONTEXT_KEY)]).catch(() => [null, null]);
      if (!pending) return;
      let parsed: ConstructionManagerContext | null = null;
      try { parsed = raw ? parseConstructionManagerContext(JSON.parse(raw)) : null; } catch { parsed = null; }
      if (!parsed || parsed.canonicalProjectId !== pending) { await AsyncStorage.removeItem(CONSTRUCTION_MANAGER_LINK_PENDING_KEY).catch(() => undefined); return; }
      if (handled.current === pending) return;
      handled.current = pending;
      const loaded = (await repository.load()).document.projects ?? [];
      if (cancelled) return;
      const match = resolveConstructionManagerProject(loaded, parsed);
      if (match.kind === 'linked') {
        await AsyncStorage.removeItem(CONSTRUCTION_MANAGER_LINK_PENDING_KEY).catch(() => undefined);
        // 이미 연결된 프로젝트: 재단 계산 화면이면 바로 열고, 다른 화면이면 현재 프로젝트로만 지정합니다.
        if (trigger === '/input') await openProject(match.project);
        else await AsyncStorage.setItem(CURRENT_PROJECT_CONTEXT_STORAGE_KEY, serializeCurrentProjectContext({ id: match.project.id, name: match.project.name }));
        return;
      }
      setProjects(match.candidates);
      setSelectedId(match.suggested?.id ?? null);
      setNewName(uniqueProjectName(parsed.projectName, loaded.map((project) => project.name)));
      setContext(parsed);
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [trigger]);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ko-KR');
    return normalized ? projects.filter((project) => project.name.toLocaleLowerCase('ko-KR').includes(normalized)) : projects;
  }, [projects, query]);

  const finish = useCallback(async () => {
    await AsyncStorage.removeItem(CONSTRUCTION_MANAGER_LINK_PENDING_KEY).catch(() => undefined);
    setContext(null); setError(null);
  }, []);
  const close = useCallback(() => { void finish(); }, [finish]);

  const create = async () => {
    if (!context) return;
    setBusy(true); setError(null);
    try {
      const latest = (await repository.load()).document.projects ?? [];
      const name = newName.trim();
      if (!name) throw new Error('프로젝트 이름을 입력해 주세요.');
      if (latest.some((project) => project.name.trim().toLocaleLowerCase('ko-KR') === name.toLocaleLowerCase('ko-KR'))) {
        throw new Error('같은 이름의 프로젝트가 이미 있습니다. 아래 목록에서 선택하거나 다른 이름을 입력해 주세요.');
      }
      const now = new Date().toISOString();
      const project = { ...createEmptyProject(name, now, latest.map((item) => item.id)), constructionManagerProjectId: context.canonicalProjectId };
      await repository.saveProjectBundle(project, [], []);
      await finish();
      await openProject(project);
    } catch (caught) { setError(caught instanceof Error ? caught.message : '프로젝트를 만들지 못했습니다.'); }
    finally { setBusy(false); }
  };

  const link = async () => {
    if (!context || !selectedId) return;
    const project = projects.find((item) => item.id === selectedId);
    if (!project) return;
    setBusy(true); setError(null);
    try {
      await repository.linkProjectToConstructionManager(project.id, context.canonicalProjectId, new Date().toISOString());
      await finish();
      await openProject(project);
    } catch (caught) { setError(caught instanceof Error ? caught.message : '프로젝트를 연결하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  if (!context) return null;
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View style={styles.backdrop}>
      <View style={styles.card} accessibilityViewIsModal accessibilityLabel="건설매니저 프로젝트 연결">
        <Text style={styles.eyebrow}>건설매니저 연결</Text>
        <Text style={styles.title}>{context.projectName ? `"${context.projectName}"` : '이 프로젝트'}에 연결된 필름 프로젝트가 없습니다</Text>
        <Text style={styles.body}>새 필름 프로젝트를 만들거나 기존 프로젝트를 골라 연결하세요. 연결하면 다음부터 건설매니저에서 바로 이 프로젝트가 열리고, 견적도 이 현장으로 제출됩니다.</Text>

        <Text style={styles.section}>새 프로젝트 만들기</Text>
        <View style={styles.row}>
          <TextInput accessibilityLabel="새 필름 프로젝트 이름" value={newName} onChangeText={setNewName} editable={!busy} style={styles.input} placeholder="프로젝트 이름" placeholderTextColor="#94a3b8" />
          <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => void create()} style={[styles.primary, busy && styles.disabled]}><Text style={styles.primaryText}>＋ 만들고 연결</Text></TouchableOpacity>
        </View>

        <Text style={styles.section}>기존 프로젝트에 연결 ({projects.length})</Text>
        {projects.length === 0 ? <Text style={styles.muted}>저장된 필름 프로젝트가 없습니다.</Text> : <>
          {projects.length > 6 && <TextInput accessibilityLabel="프로젝트 검색" value={query} onChangeText={setQuery} style={[styles.input, styles.search]} placeholder="프로젝트 검색" placeholderTextColor="#94a3b8" />}
          <ScrollView style={styles.list}>
            {visible.map((project) => {
              const selected = project.id === selectedId;
              const linkedElsewhere = Boolean(project.constructionManagerProjectId);
              return <TouchableOpacity key={project.id} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setSelectedId(project.id)} style={[styles.item, selected && styles.itemSelected]}>
                <Text style={[styles.radio, selected && styles.radioOn]}>{selected ? '●' : '○'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{project.name}</Text>
                  <Text style={styles.itemMeta}>수정 {project.updatedAt.slice(0, 10)} · 작업 {project.jobIds.length + project.mergedJobIds.length}건{linkedElsewhere ? ' · 다른 건설매니저 현장과 연결됨' : ''}</Text>
                </View>
              </TouchableOpacity>;
            })}
            {visible.length === 0 && <Text style={styles.muted}>검색 결과가 없습니다.</Text>}
          </ScrollView>
          <TouchableOpacity accessibilityRole="button" disabled={busy || !selectedId} onPress={() => void link()} style={[styles.secondary, (busy || !selectedId) && styles.disabled]}><Text style={styles.secondaryText}>선택한 프로젝트에 연결</Text></TouchableOpacity>
        </>}

        {error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.footer}>
          {busy && <ActivityIndicator color="#6d28d9" />}
          <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={close}><Text style={styles.later}>나중에</Text></TouchableOpacity>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 520, maxHeight: '92%', backgroundColor: '#ffffff', borderRadius: 16, padding: 20, gap: 8 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: '#6d28d9', letterSpacing: 0.5 },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  body: { fontSize: 13, color: '#475569', lineHeight: 19 },
  section: { marginTop: 10, fontSize: 13, fontWeight: '800', color: '#0f172a' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: '#0f172a' },
  search: { flex: 0 },
  primary: { backgroundColor: '#6d28d9', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  primaryText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  secondary: { borderWidth: 1, borderColor: '#6d28d9', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  secondaryText: { color: '#6d28d9', fontWeight: '800', fontSize: 13 },
  disabled: { opacity: 0.45 },
  list: { maxHeight: 260, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10 },
  item: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  itemSelected: { backgroundColor: '#f5f3ff' },
  radio: { fontSize: 14, color: '#94a3b8' },
  radioOn: { color: '#6d28d9' },
  itemName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  itemMeta: { fontSize: 11, color: '#64748b', marginTop: 2 },
  muted: { fontSize: 13, color: '#64748b', padding: 8 },
  error: { fontSize: 13, color: '#b91c1c', fontWeight: '700' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 6 },
  later: { fontSize: 13, color: '#64748b', fontWeight: '700', padding: 6 },
});
