// MENTOR, as in NEXUS's own app: curricula → modules → a lesson and exercises NEXUS grades.

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { type Curriculum, type CurriculumSummary, type Exercise, type Graded, MODE_INFO, type Module } from '../../core/nexus.ts';
import { C } from '../theme.ts';
import { Composer, Jobs } from './Ask.tsx';
import { Button, Card, Field, Heading, Hint, Markdown, Meter, MONO, Problem, Section, Segments, useNexus } from './kit.tsx';

const color = MODE_INFO.mentor.color;
type Level = 'beginner' | 'intermediate' | 'advanced';

export function MentorScreen() {
  const [open, setOpen] = useState<{ curriculum: string; module?: string } | null>(null);
  if (open?.module) return <ModuleView id={open.module} onBack={() => setOpen({ curriculum: open.curriculum })} />;
  if (open) return <CurriculumView id={open.curriculum} onBack={() => setOpen(null)} onModule={(m) => setOpen({ curriculum: open.curriculum, module: m })} />;
  return <Curricula onOpen={(id) => setOpen({ curriculum: id })} />;
}

function Back({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 16 }}>‹ {label}</Text>
    </Pressable>
  );
}

function Curricula({ onOpen }: { onOpen: (id: string) => void }) {
  const n = useNexus();
  const [list, setList] = useState<CurriculumSummary[] | null>(null);
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState<Level>('beginner');
  const [weeks, setWeeks] = useState('4');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await n.client.curricula();
    if (n.unpaired(r)) return;
    if (r.ok) setList(r.value);
    else setProblem(r.why);
  }, [n.client, n.unpaired]);
  useEffect(() => { if (n.up) void load(); }, [n.up, load]);

  const create = async () => {
    setBusy(true);
    setProblem(null);
    const w = Math.max(1, Math.min(26, Number(weeks) || 4));
    const r = await n.client.createCurriculum(topic, level, w);
    setBusy(false);
    if (n.unpaired(r)) return;
    if (!r.ok) return setProblem(r.why);
    setTopic('');
    onOpen(r.value.id);
  };

  const remove = (c: CurriculumSummary) =>
    Alert.alert(`Delete "${c.topic}"?`, 'Its lessons, exercises and scores go too. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await n.client.deleteCurriculum(c.id); void load(); } },
    ]);

  return (
    <View style={{ gap: 14 }}>
      <Heading title="MENTOR" sub="Personal Learning: curricula, lessons, exercises and progress." color={color} />
      <Card accent={color}>
        <Field value={topic} onChangeText={setTopic} placeholder="What do you want to learn?" accessibilityLabel="Topic to learn" returnKeyType="done" />
        <Segments<Level>
          value={level} onChange={setLevel} color={color}
          options={[{ id: 'beginner', label: 'Beginner' }, { id: 'intermediate', label: 'Intermediate' }, { id: 'advanced', label: 'Advanced' }]}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ color: C.dim, fontSize: 15 }}>Weeks</Text>
          <Field value={weeks} onChangeText={(t) => setWeeks(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" style={{ width: 72, textAlign: 'center' }} accessibilityLabel="Weeks" />
          <View style={{ flex: 1 }}>
            <Button label={busy ? 'Designing…' : 'Create curriculum'} color={color} busy={busy} disabled={!topic.trim() || !n.up} onPress={create} />
          </View>
        </View>
        {busy && <Hint>NEXUS is designing it with Nemotron. This takes up to a minute.</Hint>}
        <Problem text={problem} />
      </Card>

      <Section title="Your curricula" />
      {list === null ? (n.up ? <ActivityIndicator color={C.dim} /> : <Hint>Start NEXUS to see your curricula.</Hint>)
        : list.length === 0 ? <Hint>No curricula yet. Create one above.</Hint>
        : list.map((c) => (
          <Pressable key={c.id} onPress={() => onOpen(c.id)} onLongPress={() => remove(c)} accessibilityRole="button" accessibilityHint="Long press to delete">
            <Card>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{c.topic}</Text>
              <Text style={{ color: C.dim, fontSize: 14 }}>{c.level}, {c.weeks} weeks</Text>
              <Meter pct={c.modules_total ? (c.modules_done / c.modules_total) * 100 : 0} color={color} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: C.faint, fontSize: 13 }}>{c.modules_done} of {c.modules_total} modules</Text>
                <Text style={{ color: C.faint, fontSize: 13 }}>{c.avg_score != null ? `average ${Math.round(c.avg_score)}` : 'no attempts yet'}</Text>
              </View>
            </Card>
          </Pressable>
        ))}
      {list && list.length > 0 && <Hint>Press and hold a curriculum to delete it.</Hint>}

      <Section title={`Ask ${MODE_INFO.mentor.name}`} />
      <Composer mode="mentor" compact />
      <Jobs mode="mentor" title="MENTOR jobs" />
    </View>
  );
}

function CurriculumView({ id, onBack, onModule }: { id: string; onBack: () => void; onModule: (id: string) => void }) {
  const n = useNexus();
  const [cur, setCur] = useState<Curriculum | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void n.client.curriculum(id).then((r) => {
      if (n.unpaired(r)) return;
      if (r.ok) setCur(r.value);
      else setProblem(r.why);
    });
  }, [id, n.client, n.unpaired]);

  return (
    <View style={{ gap: 14 }}>
      <Back label="All curricula" onPress={onBack} />
      <Problem text={problem} />
      {!cur ? <ActivityIndicator color={C.dim} style={{ marginTop: 40 }} /> : (
        <>
          <Heading
            title={cur.topic} color={color}
            sub={`${cur.level}, ${cur.weeks} weeks · ${cur.modules_done} of ${cur.modules_total} done${cur.avg_score != null ? ` · average ${Math.round(cur.avg_score)}` : ''}`}
          />
          {cur.summary ? <Text style={{ color: '#C9D1DE', fontSize: 16, lineHeight: 24 }}>{cur.summary}</Text> : null}
          {cur.modules.map((m, i) => (
            <Pressable key={m.id} onPress={() => onModule(m.id)} accessibilityRole="button">
              <Card>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={[{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, marginTop: 1, alignItems: 'center', justifyContent: 'center' },
                    m.status === 'done' ? { borderColor: C.yes, backgroundColor: C.yes } : { borderColor: C.faint }]}>
                    {m.status === 'done' && <Text style={{ color: C.bg, fontSize: 13, fontWeight: '800' }}>✓</Text>}
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{i + 1}. {m.title}</Text>
                    {m.goals.slice(0, 3).map((g, j) => <Text key={j} style={{ color: C.dim, fontSize: 14 }} numberOfLines={1}>• {g}</Text>)}
                  </View>
                  {m.best_score != null && <Text style={{ color: C.dim, fontSize: 13 }}>best {Math.round(m.best_score)}</Text>}
                </View>
              </Card>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}

function ModuleView({ id, onBack }: { id: string; onBack: () => void }) {
  const n = useNexus();
  const [mod, setMod] = useState<Module | null>(null);
  const [busy, setBusy] = useState<'' | 'lesson' | string>('');
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await n.client.module(id);
    if (n.unpaired(r)) return;
    if (r.ok) setMod(r.value);
    else setProblem(r.why);
  }, [id, n.client, n.unpaired]);
  useEffect(() => { void load(); }, [load]);

  const run = async (label: string, fn: () => Promise<{ ok: boolean; why?: string }>) => {
    setBusy(label);
    setProblem(null);
    const r = await fn();
    if (!r.ok) setProblem(r.why ?? 'That did not work.');
    await load();
    setBusy('');
  };

  if (!mod) return <View style={{ gap: 14 }}><Back label="Modules" onPress={onBack} /><Problem text={problem} /><ActivityIndicator color={C.dim} style={{ marginTop: 40 }} /></View>;

  return (
    <View style={{ gap: 14 }}>
      <Back label="Modules" onPress={onBack} />
      <Heading title={mod.title} sub={mod.status === 'done' ? 'Completed' : 'In progress'} color={color} />
      <Problem text={problem} />
      {mod.lesson ? (
        <Card><Markdown text={mod.lesson} color={color} /></Card>
      ) : (
        <Card>
          <Hint>No lesson yet. NEXUS writes one for this module when you ask.</Hint>
          <Button label="Teach me this module" color={color} busy={busy === 'lesson'} disabled={!!busy} onPress={() => run('lesson', () => n.client.lesson(id))} />
        </Card>
      )}

      <Section title="Exercises" />
      <Hint>Add one: a short answer, a quiz, or a coding task. NEXUS grades what you write.</Hint>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([['short_answer', 'Short'], ['quiz', 'Quiz'], ['coding', 'Code']] as const).map(([k, l]) => (
          <View key={k} style={{ flex: 1 }}>
            <Button small ghost label={`+ ${l}`} busy={busy === k} disabled={!!busy} onPress={() => run(k, () => n.client.exercise(id, k))} />
          </View>
        ))}
      </View>
      {mod.exercises.length === 0 && <Hint>No exercises yet. Add one above.</Hint>}
      {mod.exercises.map((ex) => <ExerciseCard key={ex.id} ex={ex} onGraded={load} />)}
    </View>
  );
}

function ExerciseCard({ ex, onGraded }: { ex: Exercise; onGraded: () => void }) {
  const n = useNexus();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [graded, setGraded] = useState<Graded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const score = graded?.score ?? ex.last_score;
  const feedback = graded?.feedback ?? ex.last_feedback;

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    const r = await n.client.answer(ex.id, answer);
    setBusy(false);
    if (n.unpaired(r)) return;
    if (!r.ok) return setProblem(r.why);
    setGraded(r.value);
    onGraded();
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{ex.kind.replace('_', ' ')}</Text>
        {score != null && <Text style={{ color: score >= 70 ? C.yes : '#FFD27A', fontSize: 15, fontWeight: '700' }}>{Math.round(score)}/100</Text>}
      </View>
      <Markdown text={ex.prompt} color={color} />
      <Field
        tall mono={ex.kind === 'coding'} value={answer} onChangeText={setAnswer} multiline placeholder="Your answer…"
        autoCapitalize={ex.kind === 'coding' ? 'none' : 'sentences'} autoCorrect={ex.kind !== 'coding'} accessibilityLabel="Your answer"
        style={ex.kind === 'coding' ? { fontFamily: MONO } : undefined}
      />
      <Button label="Submit for grading" color={color} busy={busy} disabled={!answer.trim()} onPress={submit} />
      <Problem text={problem} />
      {feedback ? (
        <View style={{ backgroundColor: '#0A0F1A', borderRadius: 12, padding: 12, gap: 8 }}>
          <Markdown text={feedback} color={color} />
          {graded?.module_completed && <Text style={{ color: C.yes, fontSize: 15, fontWeight: '600' }}>Module completed.</Text>}
        </View>
      ) : null}
    </Card>
  );
}
