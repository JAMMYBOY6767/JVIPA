// OVERWATCH, as in NEXUS's own app: the PC's live load, its busiest processes and open windows,
// and launching an installed app on it.

import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { MODE_INFO, type Proc, type SystemInfo, type Win } from '../../core/nexus.ts';
import { C } from '../theme.ts';
import { Composer, Jobs } from './Ask.tsx';
import { Card, Field, Heading, Hint, Meter, Problem, Section, Segments, useNexus } from './kit.tsx';

const color = MODE_INFO.overwatch.color;
const EVERY_MS = 3000;

function Gauge({ label, pct, sub }: { label: string; pct: number; sub: string }) {
  return (
    <Card style={{ flexBasis: '47%', flexGrow: 1, gap: 8, padding: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: C.dim, fontSize: 13 }}>{label}</Text>
        <Text style={{ color: pct > 85 ? C.no : C.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{Math.round(pct)}%</Text>
      </View>
      <Meter pct={pct} color={color} />
      <Text style={{ color: C.faint, fontSize: 12 }} numberOfLines={1}>{sub}</Text>
    </Card>
  );
}

export function OverwatchScreen({ visible }: { visible: boolean }) {
  const n = useNexus();
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [procs, setProcs] = useState<Proc[]>([]);
  const [wins, setWins] = useState<Win[]>([]);
  const [sort, setSort] = useState<'memory' | 'cpu'>('memory');
  const [problem, setProblem] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [apps, setApps] = useState<string[]>([]);
  const [launched, setLaunched] = useState<string | null>(null);

  // Live while this screen is showing, as on the PC.
  useEffect(() => {
    if (!visible || !n.up) return;
    let live = true;
    const tick = async () => {
      const [a, b, c] = await Promise.all([n.client.system(), n.client.processes(sort), n.client.windows()]);
      if (!live) return;
      if (n.unpaired(a)) return;
      if (a.ok) setSys(a.value);
      if (b.ok) setProcs(b.value);
      if (c.ok) setWins(c.value);
      setProblem(!a.ok ? a.why : null);
    };
    void tick();
    const t = setInterval(() => void tick(), EVERY_MS);
    return () => { live = false; clearInterval(t); };
  }, [visible, n.up, n.client, n.unpaired, sort]);

  useEffect(() => {
    if (!n.up) return;
    const t = setTimeout(() => void n.client.apps(q).then((r) => r.ok && setApps(r.value)), 250);
    return () => clearTimeout(t);
  }, [q, n.up, n.client]);

  const open = (name: string) =>
    Alert.alert(`Open ${name} on the PC?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open', onPress: async () => {
          const r = await n.client.openApp(name);
          setLaunched(r.ok ? `Opened ${r.value.launched} on the PC` : r.why);
          setTimeout(() => setLaunched(null), 4000);
        },
      },
    ]);

  const disk = sys?.disks.find((d) => d.total_gb > 0);

  return (
    <View style={{ gap: 14 }}>
      <Heading title="OVERWATCH" color={color} sub={sys ? `${sys.host} · ${sys.os} · up ${sys.uptime_hours} h` : 'Desktop Intelligence: the PC, live'} />
      {!n.up && <Hint>Start NEXUS to watch the PC.</Hint>}
      <Problem text={problem} />
      {sys && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Gauge label="CPU" pct={sys.cpu_percent} sub={`${sys.cpu_cores} logical cores`} />
          <Gauge label="Memory" pct={sys.mem_percent} sub={`${sys.mem_used_gb} of ${sys.mem_total_gb} GB`} />
          {disk && <Gauge label={`Disk ${disk.mount}`} pct={disk.percent} sub={`${disk.used_gb} of ${disk.total_gb} GB`} />}
          {sys.battery && <Gauge label="Battery" pct={sys.battery.percent} sub={sys.battery.plugged ? 'Plugged in' : 'On battery'} />}
        </View>
      )}

      <Section title="Top processes" />
      <Segments<'memory' | 'cpu'> value={sort} onChange={setSort} color={color} options={[{ id: 'memory', label: 'By memory' }, { id: 'cpu', label: 'By CPU' }]} />
      <Card style={{ gap: 8 }}>
        {procs.length === 0 ? <Hint>Waiting for the PC…</Hint> : procs.map((p) => (
          <View key={p.pid} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ color: C.text, fontSize: 15, flex: 1 }} numberOfLines={1}>{p.name}</Text>
            <Text style={{ color: C.dim, fontSize: 14, fontVariant: ['tabular-nums'] }}>
              {sort === 'cpu' ? `${p.cpu.toFixed(1)}%` : `${Math.round(p.mem_mb)} MB`}
            </Text>
          </View>
        ))}
      </Card>

      <Section title={`Open windows (${wins.length})`} />
      <Card style={{ gap: 10 }}>
        {wins.length === 0 ? <Hint>None yet.</Hint> : wins.slice(0, 25).map((w, i) => (
          <View key={`${w.pid}-${i}`}>
            <Text style={{ color: C.text, fontSize: 15 }} numberOfLines={1}>{w.title}</Text>
            <Text style={{ color: C.faint, fontSize: 13 }}>{w.process}</Text>
          </View>
        ))}
      </Card>

      <Section title="Open an app on the PC" />
      <Field value={q} onChangeText={setQ} placeholder="Search installed apps" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search installed apps" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {apps.slice(0, 24).map((a) => (
          <Pressable
            key={a} onPress={() => open(a)} accessibilityRole="button"
            style={({ pressed }) => [{ borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, paddingHorizontal: 12, paddingVertical: 8 }, pressed && { opacity: 0.6 }]}
          >
            <Text style={{ color: C.text, fontSize: 14 }}>{a}</Text>
          </Pressable>
        ))}
      </View>
      {launched && <Text style={{ color: C.yes, fontSize: 15 }}>{launched}</Text>}

      <Section title="Ask OVERWATCH" />
      <Composer mode="overwatch" compact />
      <Jobs mode="overwatch" title="OVERWATCH jobs" />
    </View>
  );
}
