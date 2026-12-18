// NEXUS on the phone: all of NEXUS's own app, through PORTAL on the PC (src/core/nexus.ts). Pairing
// uses a code from JAMMYOS › Settings › Phone. Then a row of NEXUS's screens runs along the top:
// Reasoning, its five modes, and Projects, Memory and History.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, type ScrollViewInstance, StyleSheet,
  Text, View,
} from 'react-native';

import { MODE_INFO, type Mode, NexusClient, type NexusJob, type NexusStatus, type Project, type Result, portalUrl } from '../core/nexus.ts';
import { forgetNexusKey, loadNexusKey, loadNexusProject, saveNexusKey, saveNexusProject } from '../state/store.ts';
import { AskScreen } from './nexus/Ask.tsx';
import { Button, Field, Hint, type Nexus, NexusCtx, Problem } from './nexus/kit.tsx';
import { MentorScreen } from './nexus/Mentor.tsx';
import { HistoryScreen, MemoryScreen, ProjectsScreen } from './nexus/More.tsx';
import { OverwatchScreen } from './nexus/Overwatch.tsx';
import { Sheet } from './Sheets.tsx';
import { C } from './theme.ts';

type Tab = Mode | 'projects' | 'memory' | 'history';
const TABS: { id: Tab; label: string; color: string }[] = [
  ...(['nexus', 'atlas', 'overwatch', 'scout', 'autopilot', 'mentor'] as const).map((m) => ({ id: m, label: MODE_INFO[m].name, color: MODE_INFO[m].color })),
  { id: 'projects', label: 'Projects', color: '#22D3EE' },
  { id: 'memory', label: 'Memory', color: '#5CC8FF' },
  { id: 'history', label: 'History', color: '#5CC8FF' },
];
const POLL_MS = 4000;

export function NexusSheet({ visible, onClose, host }: { visible: boolean; onClose: () => void; host: string }) {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (visible) void loadNexusKey().then(setKey);
  }, [visible]);

  const forget = useCallback(() => {
    void forgetNexusKey();
    setKey(null);
  }, []);

  return (
    <Sheet title="NEXUS" visible={visible} onClose={onClose}>
      {key === undefined ? (
        <ActivityIndicator color={C.dim} style={{ marginTop: 60 }} />
      ) : key === null ? (
        <PairNexus host={host} onPaired={(k) => {
          void saveNexusKey(k);
          setKey(k);
        }} />
      ) : (
        <Shell host={host} nexusKey={key} visible={visible} onUnpaired={forget} />
      )}
    </Sheet>
  );
}

function PairNexus({ host, onPaired }: { host: string; onPaired: (key: string) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await new NexusClient(portalUrl(host), null).pair(code, 'iPhone');
    setBusy(false);
    if (r.ok) onPaired(r.value.key);
    else setError(r.why);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ padding: 20, gap: 14 }}>
      <Text style={styles.lead}>
        On the PC, open JAMMYOS › Settings › Phone and press Show a pairing code. Type the 6 digits here.
      </Text>
      <Field
        style={styles.code} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
        placeholder="000000" keyboardType="number-pad" textContentType="oneTimeCode" accessibilityLabel="NEXUS pairing code"
      />
      <Problem text={error} />
      <Button label="Pair NEXUS" busy={busy} disabled={code.length !== 6} onPress={go} />
      <Hint>
        Uses the same PC as JARVIS ({host}), on port 8443. The PC needs, once:
        tailscale serve --bg --https=8443 http://127.0.0.1:4810
      </Hint>
    </KeyboardAvoidingView>
  );
}

function Shell({ host, nexusKey, visible, onUnpaired }: {
  host: string; nexusKey: string; visible: boolean; onUnpaired: () => void;
}) {
  const client = useMemo(() => new NexusClient(portalUrl(host), nexusKey), [host, nexusKey]);
  const [tab, setTab] = useState<Tab>('nexus');
  const [status, setStatus] = useState<NexusStatus | null>(null);
  const [jobs, setJobs] = useState<NexusJob[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const unpaired = useCallback((r: Result<unknown>) => {
    if (!r.ok && r.unpaired) {
      onUnpaired();
      return true;
    }
    return false;
  }, [onUnpaired]);

  const reload = useCallback(async () => {
    const [s, j] = await Promise.all([client.status(), client.jobs()]);
    if (unpaired(s) || unpaired(j)) return;
    if (s.ok) setStatus(s.value);
    if (j.ok) setJobs(j.value);
    setProblem(!s.ok ? s.why : !j.ok ? j.why : null);
  }, [client, unpaired]);

  const reloadProjects = useCallback(async () => {
    const r = await client.projects();
    if (r.ok) setProjects(r.value);
  }, [client]);

  const up = status?.running === true;
  useEffect(() => { void loadNexusProject().then(setProjectId); }, []);
  useEffect(() => { if (up) void reloadProjects(); }, [up, reloadProjects]);

  // Follow NEXUS while a job runs or it is starting; otherwise look each time the sheet opens.
  const busy = jobs.some((j) => j.status === 'running') || starting;
  useEffect(() => {
    if (!visible) return;
    void reload();
    if (!busy) return;
    const t = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(t);
  }, [visible, busy, reload]);

  const start = async () => {
    setStarting(true);
    const r = await client.start();
    if (!r.ok) setProblem(r.why);
    // NEXUS takes a few seconds to come up: look until it answers, for up to a minute.
    for (let i = 0; i < 20; i++) {
      await new Promise((res) => setTimeout(res, 3000));
      const s = await client.status();
      if (s.ok) setStatus(s.value);
      if (s.ok && s.value.running) break;
    }
    setStarting(false);
  };

  const setProject = useCallback((id: string | null) => {
    setProjectId(id);
    void saveNexusProject(id);
  }, []);

  const unpair = async () => {
    await client.unpair();
    onUnpaired();
  };

  const project = projects.find((p) => p.id === projectId) ?? null;
  const ctx: Nexus = {
    client, up, jobs, reload,
    addJob: (j) => setJobs((js) => [j, ...js.filter((x) => x.id !== j.id)]),
    projects, project, setProject, reloadProjects, unpaired,
  };
  const running = jobs.filter((j) => j.status === 'running').length;

  return (
    <NexusCtx.Provider value={ctx}>
      <View style={styles.status}>
        <View style={[styles.dot, { backgroundColor: up ? C.yes : status ? C.no : '#FFD27A' }]} />
        <Text style={styles.statusText} numberOfLines={1}>
          {starting ? 'Starting NEXUS…' : status ? (up ? 'NEXUS is running' : 'NEXUS is not running') : 'Checking…'}
          {running ? ` · ${running} working` : ''}
        </Text>
        {status && !up && !starting && (
          <Pressable onPress={start} hitSlop={10} accessibilityRole="button">
            <Text style={styles.start}>Start it</Text>
          </Pressable>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsWrap} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <Pressable
              key={t.id} accessibilityRole="tab" accessibilityState={{ selected: on }}
              onPress={() => {
                setTab(t.id);
                scroll.current?.scrollTo({ y: 0, animated: false });
              }}
              style={[styles.tab, on && { backgroundColor: `${t.color}22`, borderColor: `${t.color}77` }]}
            >
              <Text style={[styles.tabText, on && { color: t.color, fontWeight: '700' }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={60}>
        <ScrollView
          ref={scroll} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.dim} onRefresh={async () => {
            setRefreshing(true);
            await Promise.all([reload(), reloadProjects()]);
            setRefreshing(false);
          }} />}
        >
          <Problem text={problem} />
          {tab === 'mentor' ? <MentorScreen />
            : tab === 'overwatch' ? <OverwatchScreen visible={visible} />
            : tab === 'projects' ? <ProjectsScreen />
            : tab === 'memory' ? <MemoryScreen />
            : tab === 'history' ? <HistoryScreen onUnpair={unpair} />
            : <AskScreen key={tab} mode={tab} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </NexusCtx.Provider>
  );
}

const styles = StyleSheet.create({
  lead: { color: C.dim, fontSize: 16, lineHeight: 23 },
  code: { fontSize: 28, letterSpacing: 10, textAlign: 'center', fontVariant: ['tabular-nums'] },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: C.dim, fontSize: 15, flex: 1 },
  start: { color: '#A394FF', fontSize: 15, fontWeight: '600' },
  tabsWrap: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  tabs: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: C.line },
  tabText: { color: C.dim, fontSize: 14, letterSpacing: 0.3 },
  page: { padding: 20, paddingBottom: 60, gap: 14 },
});
