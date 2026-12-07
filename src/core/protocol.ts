// What JARVIS's local API sends and takes (see jammyvoice/api/server.py and api/phones.py).
// Pure functions only: no React Native imports, so this runs under plain Node for tests.

export type DesktopState =
  | 'starting' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'confirming' | 'countdown' | 'followup' | 'muted';

export type JarvisEvent = {
  event: string;
  turn_id: string | null;
  ts: number;
  data: Record<string, unknown>;
};

/** Sent in hello so the PC's log says which app a phone runs. Keep in step with app.json. */
export const APP_VERSION = '1.3.0';

/** Why a song was only opened, not played: set to open the search, or an app that can't be told to play. */
export type Autoplay = 'off' | 'unsupported';

export type ActionRequest = { type: 'action'; id: string; action: string; [k: string]: unknown };

export type ServerMsg =
  | { type: 'ready'; status: { state: DesktopState; busy: boolean }; phone: string }
  | { type: 'event'; event: string; turn_id: string | null; ts: number; data: Record<string, unknown> }
  | { type: 'audio'; turn_id: string; seq: number; rate: number; bytes: number }
  | { type: 'audio_done'; turn_id: string }
  | { type: 'audio_stop'; turn_id: string }
  | ActionRequest
  | { type: 'accepted' }
  | { type: 'refused'; why: string }
  | { type: 'stopped' }
  | { type: 'pong'; status: { state: DesktopState; busy: boolean } }
  | { type: 'error'; error: string }
  | { type: 'paired'; token: string }
  | { type: 'pair_failed'; why: string };

export const PHONE_RATE = 16000;
export const AUDIO_CHUNK = 32 * 1024; // the PC caps a frame at 64 KB

/** The PC's Tailscale name, from whatever was typed or pasted. Only *.ts.net names: the phone's
 * token is never sent anywhere else. */
export function normaliseHost(input: string): string | null {
  let h = input.trim().toLowerCase();
  h = h.replace(/^(https?|wss?):\/\//, '').replace(/\/.*$/, '').replace(/:443$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(h) ? h : null;
}

export function eventsUrl(host: string): string {
  return `wss://${host}/events`;
}

export function parse(raw: string): ServerMsg | null {
  try {
    const m = JSON.parse(raw);
    return m && typeof m === 'object' && typeof m.type === 'string' ? (m as ServerMsg) : null;
  } catch {
    return null;
  }
}

// ---------- music on the phone ----------

// Spotify is played by the PC: it finds the song with your account and starts it on this iPhone's
// Spotify. The phone only tells the PC that Spotify is its choice, and opens Spotify when asked.
export type MusicApp = 'spotify' | 'youtube' | 'amazon';

export const MUSIC_APPS: Record<MusicApp, string> = {
  spotify: 'Spotify',
  youtube: 'YouTube Music',
  amazon: 'Amazon Music',
};

/** The music app itself, with nothing searched. */
export function musicHomeUrl(app: MusicApp, amazonSite = 'music.amazon.co.uk'): string {
  if (app === 'spotify') return 'spotify:';
  return app === 'amazon' ? `https://${amazonSite}/` : 'https://music.youtube.com/';
}

/** A search link in the chosen app. Plain web links: the app opens if it claims them. */
export function musicUrl(app: MusicApp, query: string, amazonSite = 'music.amazon.co.uk'): string {
  const q = encodeURIComponent(query.trim());
  if (app === 'spotify') return `spotify:search:${q}`;
  return app === 'amazon' ? `https://${amazonSite}/search/${q}` : `https://music.youtube.com/search?q=${q}`;
}

// Amazon Music can't be told to play by another app, but an iOS Shortcut can use its "play"
// action. Jammy runs the user's shortcut by name with the song as its input, and Shortcuts calls
// back jammy://music/ok (or error / cancel) when it's done: that's how we know what happened.
export const SHORTCUT_NAME = 'Jammy Play';

export type ShortcutOutcome = 'ok' | 'error' | 'cancel';

export function shortcutUrl(name: string, query: string): string {
  const e = encodeURIComponent;
  return `shortcuts://x-callback-url/run-shortcut?name=${e(name)}&input=text&text=${e(query.trim())}`
    + `&x-success=${e('jammy://music/ok')}&x-error=${e('jammy://music/error')}`
    + `&x-cancel=${e('jammy://music/cancel')}`;
}

/** Shortcuts' callback, or null if the URL isn't one. */
export function shortcutCallback(url: string): { outcome: ShortcutOutcome; message: string } | null {
  const m = /^jammy:\/\/music\/(ok|error|cancel)(?:\?(.*))?$/.exec(url);
  if (!m) return null;
  let message = '';
  for (const part of (m[2] ?? '').split('&')) {
    const [k, v] = part.split('=');
    if (k === 'errorMessage' && v) {
      try {
        message = decodeURIComponent(v.replace(/\+/g, ' '));
      } catch {
        message = v;
      }
    }
  }
  return { outcome: m[1] as ShortcutOutcome, message };
}

/** What to tell JARVIS after running the shortcut. "playing" only when Shortcuts said it worked. */
export function playResult(
  outcome: ShortcutOutcome | 'timeout' | 'no-shortcuts', message = '',
): { ok: boolean; detail: string; playing: boolean } {
  switch (outcome) {
    case 'ok':
      return { ok: true, detail: MUSIC_APPS.amazon, playing: true };
    case 'cancel':
      return { ok: false, detail: 'The shortcut was cancelled.', playing: false };
    case 'error':
      return {
        ok: false, playing: false,
        detail: message ? `The "${SHORTCUT_NAME}" shortcut failed: ${message}` : `The "${SHORTCUT_NAME}" shortcut failed.`,
      };
    case 'no-shortcuts':
      return { ok: false, detail: "The phone couldn't open the Shortcuts app.", playing: false };
    case 'timeout':
      return { ok: false, detail: `The "${SHORTCUT_NAME}" shortcut didn't report back.`, playing: false };
  }
}

/** What to tell JARVIS after trying to open music. Never claims more than happened. */
export function openResult(app: MusicApp, inApp: boolean, inBrowser: boolean): { ok: boolean; detail: string } {
  if (inApp) return { ok: true, detail: MUSIC_APPS[app] };
  if (inBrowser) return { ok: true, detail: `the ${MUSIC_APPS[app]} website` };
  return { ok: false, detail: `The phone couldn't open ${MUSIC_APPS[app]}.` };
}

// ---------- hands-free, from the home screen widget ----------

/** The widget opens jammy://talk: Jammy starts listening straight away. */
export function isTalkUrl(url: string): boolean {
  return /^jammy:\/\/talk\/?(\?.*)?$/.test(url);
}

export type Heard = 'listening' | 'end' | 'nothing';

/**
 * Decides when a hands-free recording is over, from the mic level the phone already measures
 * (RMS, 0..1, a few times a second). It learns how quiet the room is, counts speech as anything
 * clearly louder, and ends after a pause once you've said something. No speech at all: nothing.
 */
export class EndOfSpeech {
  static readonly PAUSE_MS = 1200;  // this long quiet after speaking: you're done
  static readonly MIN_SPEECH_MS = 250;  // less than this isn't a request
  static readonly GIVE_UP_MS = 7000;  // nothing said by now: stop listening
  static readonly MAX_MS = 20000;  // never record longer than this

  private readonly started: number;
  private last: number;
  private floor = 1;
  private spokeMs = 0;
  private lastSpeech = 0;

  constructor(now: number) {
    this.started = now;
    this.last = now;
  }

  feed(rms: number, now: number): Heard {
    const dt = Math.min(Math.max(now - this.last, 0), 500);
    this.last = now;
    this.floor = Math.min(this.floor, Math.max(rms, 0.001));
    const loud = rms > Math.max(0.015, this.floor * 4);
    if (loud) {
      this.spokeMs += dt;
      this.lastSpeech = now;
    }
    const spoke = this.spokeMs >= EndOfSpeech.MIN_SPEECH_MS;
    const elapsed = now - this.started;
    if (spoke && !loud && now - this.lastSpeech >= EndOfSpeech.PAUSE_MS) return 'end';
    if (elapsed >= EndOfSpeech.MAX_MS) return spoke ? 'end' : 'nothing';
    if (!spoke && elapsed >= EndOfSpeech.GIVE_UP_MS) return 'nothing';
    return 'listening';
  }
}

// ---------- the orb ----------

export type OrbState = 'idle' | 'listening' | 'processing' | 'speaking' | 'music' | 'disconnected' | 'error';

export type Local = {
  connected: boolean;
  recording: boolean;
  playing: boolean;
  error: boolean; // a refusal or failure shown for a moment
  music: boolean; // music was just opened
};

export function orbState(desktop: DesktopState | null, l: Local): OrbState {
  if (!l.connected) return 'disconnected';
  if (l.recording) return 'listening';
  if (l.error) return 'error';
  if (l.playing) return 'speaking';
  if (desktop === 'thinking' || desktop === 'confirming' || desktop === 'starting') return 'processing';
  if (l.music) return 'music';
  return 'idle';
}

// ---------- the conversation ----------

export type Entry =
  | { kind: 'you'; text: string; turn: string | null }
  | { kind: 'jarvis'; text: string; turn: string | null }
  | { kind: 'note'; text: string; turn: string | null }
  | { kind: 'action'; tool: string; result: string; detail: string; turn: string | null }
  // mine: this phone's own request asked it, so only this phone can answer it
  | { kind: 'confirm'; text: string; turn: string | null; answered: boolean; mine: boolean };

/** One JARVIS event as a line in the conversation, or null if it isn't one. */
export function entryFor(ev: JarvisEvent): Entry | null {
  const d = ev.data ?? {};
  const text = typeof d.text === 'string' ? d.text : '';
  switch (ev.event) {
    case 'transcript':
      return text ? { kind: 'you', text, turn: ev.turn_id } : null;
    case 'say':
      return text ? { kind: 'jarvis', text, turn: ev.turn_id } : null;
    case 'show':
    case 'error':
      return text ? { kind: 'note', text, turn: ev.turn_id } : null;
    case 'action':
      return {
        kind: 'action', turn: ev.turn_id, tool: String(d.tool ?? ''), result: String(d.result ?? ''),
        detail: String(d.detail ?? ''),
      };
    case 'confirm':
      return { kind: 'confirm', text: String(d.readback ?? ''), turn: ev.turn_id, answered: false, mine: d.mine === true };
    default:
      return null;
  }
}

export function linksIn(text: string): string[] {
  return text.match(/https?:\/\/[^\s)>\]]+/g) ?? [];
}

// ---------- bytes ----------

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function chunks(data: Uint8Array, size = AUDIO_CHUNK): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += size) out.push(data.subarray(i, i + size));
  return out;
}

/** Reconnect delays: 1, 2, 4, 8, 16, then every 30 s. */
export function backoff(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));
}
