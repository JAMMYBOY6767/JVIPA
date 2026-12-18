import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import {
  DEFAULT_SETTINGS, type Pairing, type Settings, forgetPairing, lastHost, loadPairing, loadSettings, savePairing,
  saveSettings,
} from './src/state/store.ts';
import { useJarvis } from './src/state/useJarvis.ts';
import { NexusSheet } from './src/ui/Nexus.tsx';
import { Orb } from './src/ui/Orb.tsx';
import { Pair } from './src/ui/Pair.tsx';
import { Conversation, SettingsSheet } from './src/ui/Sheets.tsx';
import { C, ORB } from './src/ui/theme.ts';

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [host, setHost] = useState('');
  const [why, setWhy] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [p, s, h] = await Promise.all([loadPairing(), loadSettings(), lastHost()]);
      setPairing(p);
      setSettings(s);
      setHost(h);
      setLoaded(true);
    })();
  }, []);

  const unpaired = useCallback((reason: string) => {
    void forgetPairing();
    setWhy(reason);
    setPairing(null);
  }, []);

  if (!loaded) {
    return <View style={styles.page}><ActivityIndicator color={C.dim} style={{ marginTop: 200 }} /></View>;
  }
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {pairing ? (
        <Home
          pairing={pairing} settings={settings} onUnpaired={unpaired}
          onSettings={(s) => {
            setSettings(s);
            void saveSettings(s);
          }}
        />
      ) : (
        <Pair
          initialHost={host} why={why}
          onPaired={(p) => {
            void savePairing(p);
            setHost(p.host);
            setWhy(null);
            setPairing(p);
          }}
        />
      )}
    </SafeAreaProvider>
  );
}

function Home({ pairing, settings, onSettings, onUnpaired }: {
  pairing: Pairing; settings: Settings; onSettings: (s: Settings) => void; onUnpaired: (why: string) => void;
}) {
  const j = useJarvis(pairing, settings, onUnpaired);
  const [showChat, setShowChat] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showNexus, setShowNexus] = useState(false);
  const [typed, setTyped] = useState('');
  const lastJarvis = [...j.entries].reverse().find((e) => e.kind === 'jarvis');
  const connected = j.status === 'connected';
  const busy = j.playing || j.desktop === 'thinking' || j.desktop === 'speaking';

  return (
    <SafeAreaView style={styles.page}>
     <KeyboardAvoidingView style={styles.page} behavior="padding">
      <View style={styles.top}>
        <View style={styles.pill} accessible accessibilityLabel={`Connection: ${j.status}`}>
          <View
            style={[styles.dot, { backgroundColor: connected ? C.yes : j.status === 'connecting' ? '#FFD27A' : C.faint }]}
          />
          <Text style={styles.pillText}>
            {connected ? 'PC connected' : j.status === 'connecting' ? 'Connecting…' : 'PC not connected'}
          </Text>
        </View>
        <View style={styles.topLinks}>
          <Pressable onPress={() => setShowNexus(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Open NEXUS">
            <Text style={[styles.topLink, { color: '#A394FF' }]}>NEXUS</Text>
          </Pressable>
          <Pressable onPress={() => setShowSettings(true)} hitSlop={12} accessibilityRole="button">
            <Text style={styles.topLink}>Settings</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.center}>
        <Orb state={j.orb} level={j.level} />
        <Text style={styles.stateLabel}>{ORB[j.orb].label}</Text>
        {j.notice ? (
          <Text style={[styles.caption, j.notice.error && { color: C.no }]} accessibilityRole="alert">
            {j.notice.text}
          </Text>
        ) : lastJarvis && lastJarvis.kind === 'jarvis' ? (
          <Text style={styles.caption} numberOfLines={3}>{lastJarvis.text}</Text>
        ) : null}
      </View>

      {j.confirmPending && j.confirmPending.kind === 'confirm' && !j.confirmPending.mine && (
        <View style={styles.confirm} accessibilityRole="alert">
          <Text style={styles.confirmText}>{j.confirmPending.text}</Text>
          <Text style={styles.confirmHint}>JARVIS is waiting for an answer on the PC.</Text>
        </View>
      )}

      {j.confirmPending && j.confirmPending.kind === 'confirm' && j.confirmPending.mine && (
        <View style={styles.confirm} accessibilityRole="alert">
          <Text style={styles.confirmText}>{j.confirmPending.text}</Text>
          <Text style={styles.confirmHint}>Say yes into the phone, or tap.</Text>
          <View style={styles.row}>
            <Pressable style={[styles.answer, styles.cancel]} onPress={() => j.answer(false)} accessibilityRole="button">
              <Text style={[styles.answerText, { color: C.no }]}>Cancel</Text>
            </Pressable>
            <Pressable style={[styles.answer, styles.yes]} onPress={() => j.answer(true)} accessibilityRole="button">
              <Text style={[styles.answerText, { color: C.bg }]}>Yes</Text>
            </Pressable>
          </View>
        </View>
      )}

      {j.music && (
        <Pressable
          style={styles.player} onPress={() => void j.reopenMusic()} accessibilityRole="button"
          accessibilityLabel={`Open ${j.music.query} in ${j.music.where} again`}
        >
          <View style={styles.playerDot} />
          <View style={{ flex: 1 }}>
            <Text style={styles.playerTitle} numberOfLines={1}>{j.music.query}</Text>
            <Text style={styles.playerSub} numberOfLines={1}>Opened in {j.music.where}. Tap to open again.</Text>
          </View>
        </Pressable>
      )}

      <View style={styles.bottom}>
        <View style={styles.row}>
          <Pressable onPress={() => setShowChat(true)} hitSlop={10} accessibilityRole="button">
            <Text style={styles.topLink}>Conversation</Text>
          </Pressable>
          {busy && (
            <Pressable onPress={j.stop} hitSlop={10} accessibilityRole="button" accessibilityLabel="Stop JARVIS">
              <Text style={[styles.topLink, { color: C.no }]}>Stop</Text>
            </Pressable>
          )}
        </View>

        <Pressable
          onPressIn={() => {
            if (!j.handsFree) void j.startTalking();
          }}
          onPressOut={() => void j.stopTalking()}
          disabled={!connected}
          style={[styles.talk, j.recording && styles.talkOn, !connected && styles.talkOff]}
          accessibilityRole="button"
          accessibilityLabel="Hold to talk to JARVIS"
          accessibilityHint="Hold while you speak, let go to send"
        >
          <Text style={[styles.talkText, j.recording && { color: C.bg }]}>
            {j.handsFree ? 'Listening… tap to send' : j.recording ? 'Listening… let go to send' : 'Hold to talk'}
          </Text>
        </Pressable>

        <TextInput
          style={styles.typed} value={typed} onChangeText={setTyped} placeholder="Or type to JARVIS"
          placeholderTextColor={C.faint} returnKeyType="send" editable={connected} maxLength={500}
          onSubmitEditing={() => {
            if (j.sendText(typed)) setTyped('');
          }}
          accessibilityLabel="Type to JARVIS"
        />
      </View>
     </KeyboardAvoidingView>

      <Conversation visible={showChat} onClose={() => setShowChat(false)} entries={j.entries} />
      <NexusSheet visible={showNexus} onClose={() => setShowNexus(false)} host={pairing.host} />
      <SettingsSheet
        visible={showSettings} onClose={() => setShowSettings(false)} status={j.status} host={pairing.host}
        settings={settings} onChange={onSettings}
        onUnpair={() => {
          setShowSettings(false);
          onUnpaired('This phone was unpaired.');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  top: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8,
  },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: C.dim, fontSize: 14 },
  topLinks: { flexDirection: 'row', gap: 20 },
  topLink: { color: '#5CC8FF', fontSize: 15 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  stateLabel: { color: C.dim, fontSize: 14, marginTop: -8, letterSpacing: 0.3 },
  caption: { color: C.text, fontSize: 18, lineHeight: 26, textAlign: 'center', marginTop: 18, maxWidth: 520 },
  confirm: {
    marginHorizontal: 20, marginBottom: 12, padding: 16, borderRadius: 16, backgroundColor: C.surface,
    borderWidth: 1, borderColor: '#4B3DB0',
  },
  confirmText: { color: C.text, fontSize: 17, lineHeight: 24 },
  confirmHint: { color: C.dim, fontSize: 13, marginTop: 6, marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  answer: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
  cancel: { borderWidth: 1, borderColor: '#5A2A28' },
  yes: { backgroundColor: C.yes },
  answerText: { fontSize: 17, fontWeight: '600' },
  player: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginBottom: 12, padding: 12,
    borderRadius: 14, backgroundColor: C.surface,
  },
  playerDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#6FF2B6' },
  playerTitle: { color: C.text, fontSize: 15, fontWeight: '600' },
  playerSub: { color: C.dim, fontSize: 13, marginTop: 2 },
  bottom: { paddingHorizontal: 20, paddingBottom: 10, gap: 14 },
  talk: {
    height: 76, borderRadius: 38, borderWidth: 1.5, borderColor: '#5CC8FF', alignItems: 'center',
    justifyContent: 'center',
  },
  talkOn: { backgroundColor: '#FFD27A', borderColor: '#FFD27A' },
  talkOff: { borderColor: C.line, opacity: 0.5 },
  talkText: { color: C.text, fontSize: 18, fontWeight: '600' },
  typed: {
    backgroundColor: C.surface, color: C.text, fontSize: 16, borderRadius: 12, paddingHorizontal: 14,
    paddingVertical: 11,
  },
});
