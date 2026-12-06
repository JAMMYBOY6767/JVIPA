import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type SocketLike, pair } from '../core/link.ts';
import { eventsUrl, normaliseHost } from '../core/protocol.ts';
import type { Pairing } from '../state/store.ts';
import { C } from './theme.ts';

const makeSocket = (url: string) => new WebSocket(url) as unknown as SocketLike;

export function Pair({ initialHost, why, onPaired }: {
  initialHost: string; why: string | null; onPaired: (p: Pairing) => void;
}) {
  const [host, setHost] = useState(initialHost);
  const [code, setCode] = useState('');
  const [name, setName] = useState('iPhone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(why);

  const go = async () => {
    const h = normaliseHost(host);
    if (!h) {
      setError("That isn't a Tailscale address. It ends in .ts.net, like laptop.tail1234.ts.net.");
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('The code is the 6 digits JARVIS shows on the PC.');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await pair(eventsUrl(h), code, name.trim() || 'iPhone', makeSocket);
    setBusy(false);
    if (r.ok) onPaired({ host: h, token: r.token });
    else setError(r.why);
  };

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView behavior="padding" style={styles.body}>
        <Text style={styles.title}>Pair with JARVIS</Text>
        <Text style={styles.lead}>
          On the PC, say "Jarvis, pair my phone" and answer yes. A 6-digit code appears for five minutes.
        </Text>

        <Text style={styles.label}>PC address (from Tailscale)</Text>
        <TextInput
          style={styles.input} value={host} onChangeText={setHost} placeholder="laptop.tail1234.ts.net"
          placeholderTextColor={C.faint} autoCapitalize="none" autoCorrect={false} keyboardType="url"
          accessibilityLabel="PC address"
        />
        <Text style={styles.label}>Pairing code</Text>
        <TextInput
          style={[styles.input, styles.code]} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
          placeholder="000000" placeholderTextColor={C.faint} keyboardType="number-pad" textContentType="oneTimeCode"
          accessibilityLabel="Pairing code"
        />
        <Text style={styles.label}>This phone's name (shown on the PC)</Text>
        <TextInput
          style={styles.input} value={name} onChangeText={setName} maxLength={40} accessibilityLabel="Phone name"
        />

        {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}

        <Pressable
          style={({ pressed }) => [styles.button, (busy || pressed) && styles.pressed]} onPress={go} disabled={busy}
          accessibilityRole="button"
        >
          {busy ? <ActivityIndicator color={C.bg} /> : <Text style={styles.buttonText}>Pair</Text>}
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  body: { flex: 1, paddingHorizontal: 24, paddingTop: 40 },
  title: { color: C.text, fontSize: 28, fontWeight: '600', letterSpacing: -0.4 },
  lead: { color: C.dim, fontSize: 16, lineHeight: 23, marginTop: 10, marginBottom: 28 },
  label: { color: C.dim, fontSize: 13, marginBottom: 6, marginTop: 14 },
  input: {
    backgroundColor: C.surface, color: C.text, fontSize: 17, borderRadius: 12, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  code: { fontSize: 26, letterSpacing: 8, fontVariant: ['tabular-nums'] },
  error: { color: C.no, fontSize: 15, lineHeight: 21, marginTop: 18 },
  button: {
    marginTop: 28, backgroundColor: '#5CC8FF', borderRadius: 14, paddingVertical: 15, alignItems: 'center',
  },
  pressed: { opacity: 0.6 },
  buttonText: { color: C.bg, fontSize: 17, fontWeight: '600' },
});
