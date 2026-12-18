// What the phone remembers, all in the iOS Keychain (expo-secure-store). The token never leaves
// the Keychain except to go to the PC it came from.

import * as SecureStore from 'expo-secure-store';

import type { MusicApp } from '../core/protocol.ts';

const OPTS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export type Pairing = { host: string; token: string };

export type Settings = {
  mic: 'headphones' | 'phone';
  music: MusicApp;
  amazonSite: 'music.amazon.co.uk' | 'music.amazon.com';
  // 'play': run the "Jammy Play" shortcut so Amazon Music plays it; 'open': open the search
  amazonMode: 'play' | 'open';
};

export const DEFAULT_SETTINGS: Settings = {
  mic: 'headphones', music: 'amazon', amazonSite: 'music.amazon.co.uk', amazonMode: 'open',
};

export async function loadPairing(): Promise<Pairing | null> {
  const [host, token] = await Promise.all([
    SecureStore.getItemAsync('jammy.host', OPTS),
    SecureStore.getItemAsync('jammy.token', OPTS),
  ]);
  return host && token ? { host, token } : null;
}

export async function savePairing(p: Pairing): Promise<void> {
  await SecureStore.setItemAsync('jammy.host', p.host, OPTS);
  await SecureStore.setItemAsync('jammy.token', p.token, OPTS);
}

export async function forgetPairing(): Promise<void> {
  await SecureStore.deleteItemAsync('jammy.token', OPTS);
}

export async function lastHost(): Promise<string> {
  return (await SecureStore.getItemAsync('jammy.host', OPTS)) ?? '';
}

// NEXUS (through PORTAL on the PC) has its own key, separate from JARVIS's.

export async function loadNexusKey(): Promise<string | null> {
  return SecureStore.getItemAsync('jammy.nexus', OPTS);
}

export async function saveNexusKey(key: string): Promise<void> {
  await SecureStore.setItemAsync('jammy.nexus', key, OPTS);
}

export async function forgetNexusKey(): Promise<void> {
  await SecureStore.deleteItemAsync('jammy.nexus', OPTS);
  await SecureStore.deleteItemAsync('jammy.nexus.project', OPTS);
}

/** The NEXUS project jobs go to, as on the PC's NEXUS. */
export async function loadNexusProject(): Promise<string | null> {
  return SecureStore.getItemAsync('jammy.nexus.project', OPTS);
}

export async function saveNexusProject(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync('jammy.nexus.project', id, OPTS);
  else await SecureStore.deleteItemAsync('jammy.nexus.project', OPTS);
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await SecureStore.getItemAsync('jammy.settings', OPTS);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await SecureStore.setItemAsync('jammy.settings', JSON.stringify(s), OPTS);
}
