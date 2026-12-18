// Giving NEXUS an objective in one of its modes, and that mode's jobs with their answers. This is
// the whole of Reasoning, ATLAS, SCOUT and AUTOPILOT (as in NEXUS's own app), and the "Ask" part of
// OVERWATCH and MENTOR.

import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';

import { JOB_WORDS, MODE_INFO, type Mode, type NexusJob, readable } from '../../core/nexus.ts';
import { C } from '../theme.ts';
import { Button, Card, Field, Heading, Hint, Markdown, Problem, Section, s, useNexus } from './kit.tsx';

export function AskScreen({ mode }: { mode: Mode }) {
  const m = MODE_INFO[mode];
  return (
    <View style={{ gap: 14 }}>
      <Heading title={m.name} sub={m.sub} color={mode === 'nexus' ? C.text : m.color} />
      <Text style={s.hint}>{m.blurb}</Text>
      <Composer mode={mode} />
      <Jobs mode={mode} />
    </View>
  );
}

export function Composer({ mode, compact }: { mode: Mode; compact?: boolean }) {
  const n = useNexus();
  const m = MODE_INFO[mode];
  const [text, setText] = useState('');
  // Reasoning may be let loose; AUTOPILOT and OVERWATCH always change things; the rest never do.
  const [allow, setAllow] = useState(false);
  const changes = mode === 'nexus' ? allow : m.changes;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (objective = text) => {
    setBusy(true);
    setProblem(null);
    const r = await n.client.submit(objective, changes, mode, n.project?.id ?? null);
    setBusy(false);
    if (n.unpaired(r)) return;
    if (!r.ok) return setProblem(r.why);
    setText('');
    setAllow(false);
    n.addJob(r.value);
  };

  return (
    <Card accent={mode === 'nexus' ? undefined : m.color}>
      {n.project && <Text style={[s.hint, { fontSize: 13 }]}>For project {n.project.name}</Text>}
      <Field
        tall value={text} onChangeText={setText} multiline maxLength={2000}
        placeholder={compact ? `Ask ${m.name}…` : m.examples[0]} accessibilityLabel={`Objective for ${m.name}`}
      />
      {mode === 'nexus' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontSize: 15 }}>Let it change files and apps</Text>
            <Hint>{allow ? 'It may also write code, run commands and open apps on the PC.' : 'Off: research, notes and learning only.'}</Hint>
          </View>
          <Switch value={allow} onValueChange={setAllow} trackColor={{ true: '#7A3B33', false: C.line }} accessibilityLabel="Let NEXUS change files and apps" />
        </View>
      ) : m.changes ? (
        <Hint>{m.name} works on the PC itself: it may change files, run commands and open apps.</Hint>
      ) : null}
      <Button
        label={`Run with ${m.name}`} color={mode === 'nexus' ? '#5CC8FF' : m.color} busy={busy}
        disabled={!text.trim() || !n.up} onPress={() => void send()}
      />
      {!n.up && <Hint>NEXUS isn't running on the PC. Start it from the top of this screen.</Hint>}
      <Problem text={problem} />
      {!compact && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {m.examples.map((x) => (
            <Pressable
              key={x} onPress={() => setText(x)} accessibilityRole="button" accessibilityHint="Puts this example in the box"
              style={({ pressed }) => [{ borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 8, maxWidth: 280 }, pressed && { opacity: 0.6 }]}
            >
              <Text style={{ color: C.dim, fontSize: 14 }} numberOfLines={2}>{x}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </Card>
  );
}

export function Jobs({ mode, title = 'Jobs' }: { mode?: Mode; title?: string }) {
  const n = useNexus();
  const list = mode ? n.jobs.filter((j) => (j.mode ?? 'nexus') === mode) : n.jobs;
  return (
    <View style={{ gap: 10 }}>
      <Section title={title} />
      {list.length === 0 ? (
        <Hint>{mode ? `Jobs you give ${MODE_INFO[mode].name} show up here with their answers.` : 'Nothing yet.'}</Hint>
      ) : list.map((j) => <JobCard key={j.id} job={j} showMode={!mode} />)}
    </View>
  );
}

export function JobCard({ job, showMode }: { job: NexusJob; showMode?: boolean }) {
  const [open, setOpen] = useState(job.status === 'running');
  const m = MODE_INFO[job.mode ?? 'nexus'];
  const r = readable(job.message);
  const color = job.status === 'done' ? C.yes : job.status === 'running' ? m.color : job.status === 'failed' ? C.no : C.dim;
  return (
    <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {showMode && <Text style={{ color: m.color, fontSize: 12, fontWeight: '700' }}>{m.name}</Text>}
          <Text style={{ color, fontSize: 13, fontWeight: '600' }}>{JOB_WORDS[job.status]}</Text>
          <Text style={{ color: C.faint, fontSize: 13, marginLeft: 'auto' }}>
            {new Date(job.created).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </Text>
        </View>
        <Text style={{ color: C.text, fontSize: 16, lineHeight: 22 }} numberOfLines={open ? undefined : 2}>{job.objective}</Text>
        {job.changes && <Text style={{ color: C.faint, fontSize: 12 }}>Allowed to change files and apps</Text>}
        {open && (
          <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, gap: 12 }}>
            {job.status === 'running' ? <Hint>{job.message || 'Planning…'}</Hint>
              : r.steps.length === 0 ? <Markdown text={job.message} color={m.color} />
              : r.steps.map((st, i) => (
                <View key={i} style={{ gap: 6 }}>
                  <Text style={{ color: st.state === 'completed' ? C.dim : C.no, fontSize: 13, fontWeight: '600' }}>
                    {st.name}{st.state !== 'completed' ? ` (${st.state})` : ''}
                  </Text>
                  {st.text ? <Markdown text={st.text} color={m.color} /> : null}
                </View>
              ))}
          </View>
        )}
      </Card>
    </Pressable>
  );
}
