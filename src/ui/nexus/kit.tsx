// Shared pieces of the NEXUS screens: the same dark, quiet look as the rest of Jammy, with each
// NEXUS mode's own colour used only where it marks that mode.

import { createContext, useContext } from 'react';
import {
  ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle,
} from 'react-native';

import { type Span, parseMarkdown } from '../../core/markdown.ts';
import type { NexusClient, NexusJob, Project, Result } from '../../core/nexus.ts';
import { C } from '../theme.ts';

export const MONO = 'Menlo';

export type Nexus = {
  client: NexusClient;
  up: boolean;
  jobs: NexusJob[];
  /** Asks PORTAL again now (after sending a job, or pulling to refresh). */
  reload: () => Promise<void>;
  addJob: (j: NexusJob) => void;
  projects: Project[];
  project: Project | null;
  setProject: (id: string | null) => void;
  reloadProjects: () => Promise<void>;
  /** A call came back saying this phone is no longer paired. */
  unpaired: (r: Result<unknown>) => boolean;
};

export const NexusCtx = createContext<Nexus | null>(null);
export function useNexus(): Nexus {
  const n = useContext(NexusCtx);
  if (!n) throw new Error('useNexus outside NEXUS');
  return n;
}

export function Card({ children, style, accent }: { children: React.ReactNode; style?: ViewStyle; accent?: string }) {
  return <View style={[s.card, accent ? { borderColor: `${accent}55` } : null, style]}>{children}</View>;
}

export function Button({ label, onPress, color = '#5CC8FF', busy, disabled, ghost, small }: {
  label: string; onPress: () => void; color?: string; busy?: boolean; disabled?: boolean; ghost?: boolean; small?: boolean;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off, busy }}
      style={({ pressed }) => [
        s.button, small && s.small,
        ghost ? { borderWidth: 1, borderColor: C.line, backgroundColor: C.surface } : { backgroundColor: color },
        pressed && { opacity: 0.6 }, disabled && { opacity: 0.4 },
      ]}
    >
      {busy ? <ActivityIndicator color={ghost ? C.dim : C.bg} /> : (
        <Text style={[s.buttonText, small && { fontSize: 14 }, { color: ghost ? C.text : C.bg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { tall?: boolean; mono?: boolean }) {
  const { tall, mono, style, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={C.faint} {...rest}
      style={[s.input, tall && s.tall, mono && { fontFamily: MONO, fontSize: 14 }, style]}
    />
  );
}

export function Heading({ title, sub, color }: { title: string; sub?: string; color?: string }) {
  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={[s.h1, color ? { color } : null]} accessibilityRole="header">{title}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

export function Section({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionText} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  );
}

export function Problem({ text }: { text: string | null | undefined }) {
  return text ? <Text style={s.error} accessibilityRole="alert">{text}</Text> : null;
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <Text style={s.hint}>{children}</Text>;
}

export function Meter({ pct, color }: { pct: number; color: string }) {
  const hot = pct > 85;
  return (
    <View style={s.track}>
      <View style={[s.fill, { width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: hot ? C.no : color }]} />
    </View>
  );
}

/** A choice of a few, drawn as one segmented row. */
export function Segments<T extends string>({ value, options, onChange, color = '#5CC8FF' }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; color?: string;
}) {
  return (
    <View style={s.segments} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id} onPress={() => onChange(o.id)} style={[s.segment, on && { backgroundColor: `${color}26` }]}
            accessibilityRole="tab" accessibilityState={{ selected: on }}
          >
            <Text style={[s.segmentText, on && { color, fontWeight: '600' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Markdown

function Inline({ spans, style }: { spans: Span[]; style: object }) {
  return (
    <Text style={style} selectable>
      {spans.map((p, i) => (
        <Text
          key={i}
          style={[p.bold && { fontWeight: '700', color: C.text }, p.italic && { fontStyle: 'italic' }, p.code && s.inlineCode, p.href && s.link]}
          onPress={p.href ? () => void Linking.openURL(p.href!) : undefined}
        >
          {p.text}
        </Text>
      ))}
    </Text>
  );
}

export function Markdown({ text, color = '#5CC8FF' }: { text: string; color?: string }) {
  const blocks = parseMarkdown(text);
  return (
    <View style={{ gap: 10 }}>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'heading':
            return <Inline key={i} spans={b.spans} style={[s.mdH, b.level === 1 && { fontSize: 21 }, b.level === 3 && { fontSize: 16, color: C.dim }]} />;
          case 'para':
            return <Inline key={i} spans={b.spans} style={s.mdP} />;
          case 'item':
            return (
              <View key={i} style={[s.mdItem, { paddingLeft: b.depth * 16 }]}>
                <Text style={[s.mdBullet, { color }]}>{b.ordered ? `${b.n}.` : '•'}</Text>
                <Inline spans={b.spans} style={[s.mdP, { flex: 1 }]} />
              </View>
            );
          case 'quote':
            return <View key={i} style={[s.mdQuote, { borderLeftColor: color }]}><Inline spans={b.spans} style={s.mdP} /></View>;
          case 'code':
            return <Text key={i} style={s.mdCode} selectable>{b.text}</Text>;
          case 'rule':
            return <View key={i} style={s.rule} />;
        }
      })}
    </View>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.line, gap: 10 },
  button: { borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  small: { paddingVertical: 9, paddingHorizontal: 14, minHeight: 40, borderRadius: 12 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  input: {
    backgroundColor: '#0A0F1A', color: C.text, fontSize: 16, borderRadius: 12, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  tall: { minHeight: 104, textAlignVertical: 'top', lineHeight: 22 },
  h1: { color: C.text, fontSize: 26, fontWeight: '700', letterSpacing: 0.3 },
  sub: { color: C.dim, fontSize: 15, marginTop: 2, lineHeight: 21 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  sectionText: { color: C.text, fontSize: 18, fontWeight: '600' },
  error: { color: C.no, fontSize: 15, lineHeight: 21 },
  hint: { color: C.dim, fontSize: 14, lineHeight: 20 },
  track: { height: 6, borderRadius: 3, backgroundColor: '#1A2234', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  segments: { flexDirection: 'row', backgroundColor: '#0A0F1A', borderRadius: 12, padding: 3, borderWidth: 1, borderColor: C.line },
  segment: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segmentText: { color: C.dim, fontSize: 14 },
  inlineCode: { fontFamily: MONO, fontSize: 14, color: '#C9D4E8', backgroundColor: '#18203A' },
  link: { color: '#5CC8FF', textDecorationLine: 'underline' },
  mdH: { color: C.text, fontSize: 18, fontWeight: '700', marginTop: 4 },
  mdP: { color: '#C9D1DE', fontSize: 16, lineHeight: 24 },
  mdItem: { flexDirection: 'row', gap: 8 },
  mdBullet: { fontSize: 16, lineHeight: 24, minWidth: 16 },
  mdQuote: { borderLeftWidth: 3, paddingLeft: 12 },
  mdCode: {
    fontFamily: MONO, fontSize: 13, lineHeight: 19, color: '#D6DEEC', backgroundColor: '#070B14',
    borderRadius: 10, padding: 12, borderWidth: 1, borderColor: C.line,
  },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: C.line },
});
