// NEXUS on the phone: give it a job, follow its jobs, start it if it isn't running. It talks to
// PORTAL on the PC (src/core/nexus.ts), with this phone's own key from JAMMYOS › Settings › Phone.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput,
  View,
} from 'react-native';

import { JOB_WORDS, NexusClient, type NexusJob, type NexusStatus, portalUrl, readable } from '../core/nexus.ts';
import { forgetNexusKey, loadNexusKey, saveNexusKey } from '../state/store.ts';
import { Sheet } from './Sheets.tsx';
import { C } from './theme.ts';

const NEXUS = '#A394FF';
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
        <Work host={host} nexusKey={key} visible={visible} onUnpaired={forget} />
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
    <KeyboardAvoidingView behavior="padding" style={styles.pad}>
      <Text style={styles.lead}>
        On the PC, open JAMMYOS › Settings › Phone and press Show a pairing code. Type the 6 digits here.
      </Text>
      <TextInput
        style={[styles.input, styles.code]} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
        placeholder="000000" placeholderTextColor={C.faint} keyboardType="number-pad" textContentType="oneTimeCode"
        accessibilityLabel="NEXUS pairing code"
      />
      {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <Pressable
        style={({ pressed }) => [styles.button, (busy || pressed) && styles.pressed]} onPress={go}
        disabled={busy || code.length !== 6} accessibilityRole="button"
      >
        {busy ? <ActivityIndicator color={C.bg} /> : <Text style={styles.buttonText}>Pair NEXUS</Text>}
      </Pressable>
      <Text style={styles.hint}>
        Uses the same PC as JARVIS ({host}), on port 8443. The PC needs, once:
        tailscale serve --bg --https=8443 http://127.0.0.1:4810
      </Text>
    </KeyboardAvoidingView>
  );
}

function Work({ host, nexusKey, visible, onUnpaired }: {
  host: string; nexusKey: string; visible: boolean; onUnpaired: () => void;
}) {
  const client = useMemo(() => new NexusClient(portalUrl(host), nexusKey), [host, nexusKey]);
  const [status, setStatus] = useState<NexusStatus | null>(null);
  const [jobs, setJobs] = useState<NexusJob[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [objective, setObjective] = useState('');
  const [changes, setChanges] = useState(false);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, j] = await Promise.all([client.status(), client.jobs()]);
    for (const r of [s, j]) {
      if (!r.ok && r.unpaired) return onUnpaired();
    }
    if (s.ok) setStatus(s.value);
    if (j.ok) setJobs(j.value);
    setProblem(!s.ok ? s.why : !j.ok ? j.why : null);
  }, [client, onUnpaired]);

  const running = jobs.some((j) => j.status === 'running') || starting;
  useEffect(() => {
    if (!visible) return;
    void load();
    if (!running) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [visible, running, load]);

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

  const send = async () => {
    setSending(true);
    const r = await client.submit(objective, changes);
    setSending(false);
    if (!r.ok) {
      if (r.unpaired) return onUnpaired();
      setProblem(r.why);
      return;
    }
    setObjective('');
    setChanges(false);
    setProblem(null);
    setJobs((js) => [r.value, ...js.filter((j) => j.id !== r.value.id)]);
    setOpen(r.value.id);
  };

  const unpair = async () => {
    await client.unpair();
    onUnpaired();
  };

  const up = status?.running === true;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.dim} onRefresh={async () => {
          setRefreshing(true);
          await load();
          setRefreshing(false);
        }} />}
      >
        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: up ? C.yes : status ? C.faint : '#FFD27A' }]} />
          <Text style={styles.statusText}>
            {starting ? 'Starting NEXUS…' : status ? (up ? 'NEXUS is running' : 'NEXUS is not running') : 'Checking…'}
          </Text>
          {status && !up && !starting && (
            <Pressable onPress={start} hitSlop={10} accessibilityRole="button">
              <Text style={styles.link}>Start it</Text>
            </Pressable>
          )}
        </View>

        <TextInput
          style={[styles.input, styles.objective]} value={objective} onChangeText={setObjective} multiline maxLength={2000}
          placeholder="What should NEXUS do? Research, plan, find in your notes…" placeholderTextColor={C.faint}
          accessibilityLabel="Job for NEXUS"
        />
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Let it change files and apps</Text>
            <Text style={styles.hint}>
              {changes
                ? 'NEXUS may also write code, run commands and open apps on the PC for this job.'
                : 'Off: NEXUS is offered only research, notes and learning. It is the safer default.'}
            </Text>
          </View>
          <Switch
            value={changes} onValueChange={setChanges} trackColor={{ true: '#7A3B33', false: C.line }}
            accessibilityLabel="Let NEXUS change files and apps"
          />
        </View>
        <Pressable
          style={({ pressed }) => [styles.button, { backgroundColor: NEXUS }, (sending || pressed) && styles.pressed,
            (!objective.trim() || !up) && styles.off]}
          onPress={send} disabled={sending || !objective.trim() || !up} accessibilityRole="button"
        >
          {sending ? <ActivityIndicator color={C.bg} /> : <Text style={styles.buttonText}>Send to NEXUS</Text>}
        </Pressable>
        {problem && <Text style={styles.error} accessibilityRole="alert">{problem}</Text>}

        <Text style={styles.section} accessibilityRole="header">Jobs</Text>
        {jobs.length === 0 ? (
          <Text style={styles.hint}>Jobs you give NEXUS from this phone show up here, with their answers.</Text>
        ) : jobs.map((j) => (
          <JobCard key={j.id} job={j} open={open === j.id} onToggle={() => setOpen(open === j.id ? null : j.id)} />
        ))}

        <Pressable style={styles.danger} onPress={unpair} accessibilityRole="button">
          <Text style={styles.dangerText}>Unpair NEXUS</Text>
        </Pressable>
        <Text style={styles.hint}>JARVIS stays paired. The PC can also forget this phone in JAMMYOS › Settings › Phone.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function JobCard({ job, open, onToggle }: { job: NexusJob; open: boolean; onToggle: () => void }) {
  const r = readable(job.message);
  const color = job.status === 'done' ? C.yes : job.status === 'running' ? NEXUS : job.status === 'failed' ? C.no : C.dim;
  return (
    <Pressable style={styles.card} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <View style={styles.cardHead}>
        <Text style={[styles.badge, { color }]}>{JOB_WORDS[job.status]}</Text>
        <Text style={styles.when}>
          {new Date(job.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          {job.changes ? ' · may change things' : ''}
        </Text>
      </View>
      <Text style={styles.objectiveText} numberOfLines={open ? undefined : 2}>{job.objective}</Text>
      {open && (
        <View style={styles.result}>
          {job.status === 'running' && <Text style={styles.hint}>{job.message || 'Planning…'}</Text>}
          {job.status !== 'running' && r.steps.length === 0 && <Text style={styles.resultText} selectable>{job.message}</Text>}
          {job.status !== 'running' && r.steps.map((s, i) => (
            <View key={i} style={{ marginTop: i ? 10 : 0 }}>
              <Text style={styles.stepName}>{s.name}{s.state !== 'completed' ? ` (${s.state})` : ''}</Text>
              {s.text ? <Text style={styles.resultText} selectable>{s.text}</Text> : null}
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 20 },
  list: { padding: 20, gap: 12, paddingBottom: 40 },
  lead: { color: C.dim, fontSize: 16, lineHeight: 23, marginBottom: 18 },
  input: {
    backgroundColor: C.surface, color: C.text, fontSize: 16, borderRadius: 12, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  code: { fontSize: 26, letterSpacing: 8, fontVariant: ['tabular-nums'] },
  objective: { minHeight: 96, textAlignVertical: 'top', lineHeight: 22 },
  error: { color: C.no, fontSize: 15, lineHeight: 21 },
  button: { marginTop: 4, backgroundColor: '#5CC8FF', borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.4 },
  buttonText: { color: C.bg, fontSize: 17, fontWeight: '600' },
  hint: { color: C.dim, fontSize: 13, lineHeight: 19, marginTop: 6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: C.dim, fontSize: 15, flex: 1 },
  link: { color: NEXUS, fontSize: 15, fontWeight: '600' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  switchLabel: { color: C.text, fontSize: 15 },
  section: { color: C.text, fontSize: 17, fontWeight: '600', marginTop: 18 },
  card: { backgroundColor: C.surface, borderRadius: 14, padding: 14 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  badge: { fontSize: 13, fontWeight: '600' },
  when: { color: C.faint, fontSize: 13 },
  objectiveText: { color: C.text, fontSize: 16, lineHeight: 22 },
  result: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  stepName: { color: C.dim, fontSize: 13, marginBottom: 4 },
  resultText: { color: '#D9D4FF', fontSize: 15, lineHeight: 22 },
  danger: {
    marginTop: 28, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: '#5A2A28', alignItems: 'center',
  },
  dangerText: { color: C.no, fontSize: 16 },
});
