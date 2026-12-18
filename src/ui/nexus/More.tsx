// Projects, Memory and History, as in NEXUS's own app.

import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { C } from '../theme.ts';
import { Jobs } from './Ask.tsx';
import { Button, Card, Field, Heading, Hint, MONO, Problem, Section, useNexus } from './kit.tsx';

export function ProjectsScreen() {
  const { client, projects, project, setProject, reloadProjects, unpaired, up } = useNexus();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setProblem(null);
    const r = await client.createProject(name, desc);
    setBusy(false);
    if (unpaired(r)) return;
    if (!r.ok) return setProblem(r.why);
    setName('');
    setDesc('');
    await reloadProjects();
    setProject(r.value.id);
  };

  return (
    <View style={{ gap: 14 }}>
      <Heading title="Projects" sub="Workspaces NEXUS keeps context for. Jobs you give it go to the active one." />
      <Card>
        <Field value={name} onChangeText={setName} placeholder="Project name" accessibilityLabel="Project name" />
        <Field value={desc} onChangeText={setDesc} placeholder="Description (optional)" accessibilityLabel="Project description" />
        <Button label="Create project" busy={busy} disabled={!name.trim() || !up} onPress={create} />
        <Problem text={problem} />
      </Card>
      {project && (
        <Pressable onPress={() => setProject(null)} accessibilityRole="button">
          <Text style={{ color: '#5CC8FF', fontSize: 15 }}>Stop using {project.name}</Text>
        </Pressable>
      )}
      {projects.length === 0 ? <Hint>{up ? 'No projects yet.' : 'Start NEXUS to see your projects.'}</Hint> : projects.map((p) => {
        const on = p.id === project?.id;
        return (
          <Pressable key={p.id} onPress={() => setProject(on ? null : p.id)} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Card style={on ? { borderColor: '#22D3EE' } : undefined}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: C.text, fontSize: 17, fontWeight: '600', flex: 1 }}>{p.name}</Text>
                {on && <Text style={{ color: '#22D3EE', fontSize: 13, fontWeight: '700' }}>Active</Text>}
              </View>
              <Text style={{ color: C.dim, fontSize: 14 }} numberOfLines={2}>{p.description || 'No description'}</Text>
            </Card>
          </Pressable>
        );
      })}
    </View>
  );
}

function show(v: unknown): string {
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
}

export function MemoryScreen() {
  const { client, project, unpaired, up } = useNexus();
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [q, setQ] = useState('');
  const [out, setOut] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (up) void client.memoryStats().then((r) => r.ok && setStats(r.value));
  }, [client, up]);

  const recall = async () => {
    setBusy(true);
    setProblem(null);
    const r = await client.recall(q.trim(), project?.id ?? null);
    setBusy(false);
    if (unpaired(r)) return;
    if (r.ok) setOut(r.value);
    else setProblem(r.why);
  };

  return (
    <View style={{ gap: 14 }}>
      <Heading title="Memory" sub="Semantic, episodic and graph memory NEXUS can recall." />
      {stats && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {Object.entries(stats).slice(0, 3).map(([k, v]) => (
            <Card key={k} style={{ flex: 1, padding: 12, gap: 4 }}>
              <Text style={{ color: C.faint, fontSize: 12 }}>{k.replace(/_/g, ' ')}</Text>
              <Text style={{ color: C.text, fontSize: 13 }} numberOfLines={4}>{show(v)}</Text>
            </Card>
          ))}
        </View>
      )}
      <Field value={q} onChangeText={setQ} placeholder="Recall context for…" onSubmitEditing={recall} returnKeyType="search" accessibilityLabel="What to recall" />
      <Button label="Recall" busy={busy} disabled={!q.trim() || !up} onPress={recall} />
      <Problem text={problem} />
      {out && (
        <Card>
          {Object.entries(out).map(([k, v]) => (
            <View key={k} style={{ gap: 4 }}>
              <Text style={{ color: C.dim, fontSize: 13, fontWeight: '600' }}>{k.replace(/_/g, ' ')}</Text>
              <Text style={{ color: '#C9D1DE', fontSize: 13, fontFamily: MONO }} selectable>
                {typeof v === 'string' ? v : JSON.stringify(v, null, 2)}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

export function HistoryScreen({ onUnpair }: { onUnpair: () => void }) {
  const { client } = useNexus();
  const [ai, setAi] = useState<{ has_key: boolean; key_hint: string; model: string } | null>(null);
  useEffect(() => { void client.settings().then((r) => r.ok && setAi(r.value)); }, [client]);
  return (
    <View style={{ gap: 14 }}>
      <Heading title="History" sub="Everything this phone has asked NEXUS to do, newest first." />
      <Jobs />
      <Section title="This phone" />
      <Card>
        {ai && <Hint>NEXUS thinks with {ai.model}{ai.has_key ? '' : ', but it has no API key yet: add one in NEXUS on the PC'}.</Hint>}
        <Hint>The model and key are set in NEXUS › Settings on the PC, never from a phone.</Hint>
        <Button ghost label="Unpair NEXUS" onPress={onUnpair} />
        <Hint>JARVIS stays paired. The PC can also forget this phone in JAMMYOS › Settings › Phone.</Hint>
      </Card>
    </View>
  );
}
