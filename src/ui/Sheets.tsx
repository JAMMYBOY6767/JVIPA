import { useEffect, useRef } from 'react';
import { Linking, Modal, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Status } from '../core/link.ts';
import { type Entry, MUSIC_APPS, linksIn } from '../core/protocol.ts';
import type { Settings } from '../state/store.ts';
import { C } from './theme.ts';

export function Sheet({ title, visible, onClose, children }: {
  title: string; visible: boolean; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['bottom']}>
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={styles.done}>Done</Text>
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}

// ---------- conversation ----------

function Linked({ text, style }: { text: string; style: object }) {
  const links = linksIn(text);
  return (
    <View>
      <Text style={style} selectable>{text}</Text>
      {links.map((u) => (
        <Pressable key={u} onPress={() => Linking.openURL(u)} accessibilityRole="link">
          <Text style={styles.link} numberOfLines={1}>{u}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Line({ e }: { e: Entry }) {
  switch (e.kind) {
    case 'you':
      return <View style={styles.you}><Text style={styles.youText} selectable>{e.text}</Text></View>;
    case 'jarvis':
      return <View style={styles.jarvis}><Linked text={e.text} style={styles.jarvisText} /></View>;
    case 'note':
      return <Linked text={e.text} style={styles.note} />;
    case 'confirm':
      return <Text style={styles.note}>Asked: {e.text}</Text>;
    case 'action': {
      const ok = e.result === 'ok' || e.result === 'done' || e.result === 'success';
      return (
        <Text style={[styles.action, { color: ok ? C.yes : C.dim }]}>
          {e.tool.replace(/_/g, ' ')}: {e.detail || e.result}
        </Text>
      );
    }
  }
}

export function Conversation({ visible, onClose, entries }: { visible: boolean; onClose: () => void; entries: Entry[] }) {
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (visible) setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [visible, entries.length]);
  return (
    <Sheet title="Conversation" visible={visible} onClose={onClose}>
      <ScrollView ref={scroll} contentContainerStyle={styles.list}>
        {entries.length === 0
          ? <Text style={styles.empty}>Hold the button and talk. What you say and what JARVIS answers shows up here.</Text>
          : entries.map((e, i) => <Line key={i} e={e} />)}
      </ScrollView>
    </Sheet>
  );
}

// ---------- settings ----------

function Choice<T extends string>({ label, value, options, onChange, note }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void; note?: string;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.segments} accessibilityRole="radiogroup">
        {options.map(([v, text]) => (
          <Pressable
            key={v} onPress={() => onChange(v)} style={[styles.segment, value === v && styles.segmentOn]}
            accessibilityRole="radio" accessibilityState={{ checked: value === v }}
          >
            <Text style={[styles.segmentText, value === v && styles.segmentTextOn]}>{text}</Text>
          </Pressable>
        ))}
      </View>
      {note && <Text style={styles.hint}>{note}</Text>}
    </View>
  );
}

const STATUS_TEXT: Record<Status, string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  offline: 'Not connected. Retrying.',
  unpaired: 'Not paired',
};

export function SettingsSheet({ visible, onClose, status, host, settings, onChange, onUnpair }: {
  visible: boolean; onClose: () => void; status: Status; host: string; settings: Settings;
  onChange: (s: Settings) => void; onUnpair: () => void;
}) {
  return (
    <Sheet title="Settings" visible={visible} onClose={onClose}>
      <ScrollView contentContainerStyle={styles.list}>
        <View style={styles.group}>
          <Text style={styles.label}>PC</Text>
          <Text style={styles.value} selectable>{host}</Text>
          <Text style={[styles.hint, { color: status === 'connected' ? C.yes : C.dim }]}>{STATUS_TEXT[status]}</Text>
        </View>
        <Choice
          label="Microphone" value={settings.mic} onChange={(mic) => onChange({ ...settings, mic })}
          options={[['headphones', 'Headphone mic'], ['phone', 'Phone mic']]}
          note={settings.mic === 'headphones'
            ? 'Bluetooth headphones switch to call quality while you hold the button. That is how Bluetooth mics work.'
            : "Records with the iPhone's mic, so music in your headphones stays in full quality."}
        />
        <Choice
          label="Music app" value={settings.music} onChange={(music) => onChange({ ...settings, music })}
          options={[['spotify', MUSIC_APPS.spotify], ['amazon', MUSIC_APPS.amazon], ['youtube', MUSIC_APPS.youtube]]}
          note={settings.music === 'spotify'
            ? "'Play…' starts the song in Spotify on this phone. Needs Spotify Premium, and Spotify connected in JARVIS's Settings on the PC."
            : "'Play…' opens a search in this app. You tap play: this app doesn't let Jammy start songs."}
        />
        {settings.music === 'amazon' && (
          <Choice
            label="When you ask for a song" value={settings.amazonMode}
            onChange={(amazonMode) => onChange({ ...settings, amazonMode })}
            options={[['play', 'Play it'], ['open', 'Open the search']]}
            note={settings.amazonMode === 'play'
              ? 'Runs your "Jammy Play" shortcut, which tells Amazon Music to play it. See INSTALL.md for the two-minute setup.'
              : 'Opens the search in Amazon Music; you tap play.'}
          />
        )}
        {settings.music === 'amazon' && (
          <Choice
            label="Amazon Music site" value={settings.amazonSite}
            onChange={(amazonSite) => onChange({ ...settings, amazonSite })}
            options={[['music.amazon.co.uk', 'UK'], ['music.amazon.com', 'US']]}
          />
        )}
        <Pressable style={styles.danger} onPress={onUnpair} accessibilityRole="button">
          <Text style={styles.dangerText}>Unpair this phone</Text>
        </Pressable>
        <Text style={styles.hint}>
          Removes this phone's key. To revoke it on the PC as well, say "Jarvis, forget my phones".
        </Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.bg },
  head: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20,
    paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  title: { color: C.text, fontSize: 17, fontWeight: '600' },
  done: { color: '#5CC8FF', fontSize: 17 },
  list: { padding: 20, gap: 12 },
  empty: { color: C.dim, fontSize: 16, lineHeight: 23, marginTop: 40, textAlign: 'center' },
  you: { alignSelf: 'flex-end', backgroundColor: C.surface, borderRadius: 16, padding: 12, maxWidth: '85%' },
  youText: { color: C.text, fontSize: 16, lineHeight: 22 },
  jarvis: { alignSelf: 'flex-start', maxWidth: '92%' },
  jarvisText: { color: '#BFE9FF', fontSize: 16, lineHeight: 23 },
  note: { color: C.dim, fontSize: 14, lineHeight: 20 },
  action: { fontSize: 14, lineHeight: 20 },
  link: { color: '#5CC8FF', fontSize: 14, marginTop: 4, textDecorationLine: 'underline' },
  group: { marginBottom: 18 },
  label: { color: C.dim, fontSize: 13, marginBottom: 8 },
  value: { color: C.text, fontSize: 16 },
  hint: { color: C.dim, fontSize: 13, lineHeight: 19, marginTop: 8 },
  segments: { flexDirection: 'row', backgroundColor: C.surface, borderRadius: 12, padding: 3 },
  segment: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  segmentOn: { backgroundColor: C.line },
  segmentText: { color: C.dim, fontSize: 15 },
  segmentTextOn: { color: C.text, fontWeight: '600' },
  danger: { marginTop: 12, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: '#5A2A28', alignItems: 'center' },
  dangerText: { color: C.no, fontSize: 16 },
});
