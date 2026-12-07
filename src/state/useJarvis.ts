// Everything the screens need: the link to the PC, the audio, the conversation and the orb state.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import JammyAudio from '../../modules/jammy-audio/index.ts';
import { JarvisLink, type SocketLike, type Status } from '../core/link.ts';
import {
  type ActionRequest, type Autoplay, type DesktopState, EndOfSpeech, type Entry, isTalkUrl, MUSIC_APPS, type OrbState,
  SHORTCUT_NAME, type ShortcutOutcome,
  base64ToBytes, entryFor, eventsUrl, musicHomeUrl, musicUrl, openResult, orbState, playResult, shortcutCallback, shortcutUrl,
} from '../core/protocol.ts';
import type { Pairing, Settings } from './store.ts';

export type LastMusic = { query: string; where: string; url: string };

const makeSocket = (url: string) => new WebSocket(url) as unknown as SocketLike;
const MAX_ENTRIES = 200;
const SHORTCUT_WAIT_MS = 25_000;

/** Run the "Jammy Play" shortcut with this query and wait for Shortcuts to call back. */
async function runShortcut(query: string): Promise<{ outcome: ShortcutOutcome | 'timeout' | 'no-shortcuts'; message: string }> {
  let sub: { remove: () => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const answer = new Promise<{ outcome: ShortcutOutcome | 'timeout'; message: string }>((resolve) => {
    sub = Linking.addEventListener('url', ({ url }) => {
      const cb = shortcutCallback(url);
      if (cb) resolve(cb);
    });
    timer = setTimeout(() => resolve({ outcome: 'timeout', message: '' }), SHORTCUT_WAIT_MS);
  });
  try {
    if (!(await JammyAudio.openURL(shortcutUrl(SHORTCUT_NAME, query), false))) {
      return { outcome: 'no-shortcuts', message: '' };
    }
    return await answer;
  } finally {
    (sub as { remove: () => void } | null)?.remove();
    if (timer) clearTimeout(timer);
  }
}

export function useJarvis(pairing: Pairing | null, settings: Settings, onUnpaired: (why: string) => void) {
  const [status, setStatus] = useState<Status>('offline');
  const [desktop, setDesktop] = useState<DesktopState | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [music, setMusic] = useState<LastMusic | null>(null);
  const [musicFresh, setMusicFresh] = useState(false);
  const [level, setLevel] = useState(0);
  const [handsFree, setHandsFree] = useState(false);  // listening from the widget: no button to hold
  const [wantTalk, setWantTalk] = useState(false);  // the widget opened us: listen once connected
  const ending = useRef<EndOfSpeech | null>(null);
  const stopRef = useRef<() => Promise<void>>(async () => {});
  const cancelRef = useRef<() => Promise<void>>(async () => {});
  const linkRef = useRef<JarvisLink | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((text: string, error = false) => {
    setNotice({ text, error });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), error ? 6000 : 4000);
  }, []);

  // music: the one thing JARVIS asks the phone to do
  const onAction = useCallback(async (a: ActionRequest) => {
    if (a.action !== 'open_music') return { ok: false, detail: "The phone doesn't know how to do that." };
    const s = settingsRef.current;
    const query = String(a.query ?? '').trim();
    if (a.kind === 'app' && s.music === 'spotify') {  // the PC wants Spotify running, to play on it
      const opened = await JammyAudio.openURL(musicHomeUrl('spotify'), false);
      return opened ? { ok: true, detail: MUSIC_APPS.spotify } : { ok: false, detail: "The phone couldn't open Spotify. Is it installed?" };
    }
    if (a.kind === 'app') {  // "open Amazon Music": the app itself
      const home = musicHomeUrl(s.music, s.amazonSite);
      const inApp = await JammyAudio.openURL(home, true);
      return openResult(s.music, inApp, inApp ? false : await JammyAudio.openURL(home, false));
    }
    if (!query) return { ok: false, detail: 'There was nothing to search for.' };
    const url = musicUrl(s.music, query, s.amazonSite);
    if (s.music === 'amazon' && s.amazonMode === 'play') {
      const r = await runShortcut(query);
      const res = playResult(r.outcome, r.message);
      if (res.playing) {
        setMusic({ query, where: 'Amazon Music (playing)', url });
        setMusicFresh(true);
        setTimeout(() => setMusicFresh(false), 8000);
      }
      return res;
    }
    const inApp = await JammyAudio.openURL(url, true);
    const inBrowser = inApp ? false : await JammyAudio.openURL(url, false);
    const res = {
      ...openResult(s.music, inApp, inBrowser),
      autoplay: (s.music === 'amazon' ? 'off' : 'unsupported') as Autoplay,  // tells JARVIS why it didn't play
    };
    if (res.ok) {
      setMusic({ query, where: res.detail, url });
      setMusicFresh(true);
      setTimeout(() => setMusicFresh(false), 8000);
    }
    return res;
  }, []);

  useEffect(() => {
    if (!pairing) return;
    const speaker = {
      play: (pcm: Uint8Array, rate: number) => {
        setPlaying(true);
        JammyAudio.play(pcm, rate).catch(() => flash("Couldn't play JARVIS's reply.", true));
      },
      finish: () => void JammyAudio.finishPlayback(),
      stop: () => {
        setPlaying(false);
        void JammyAudio.stopPlayback();
      },
    };
    const link = new JarvisLink(eventsUrl(pairing.host), pairing.token, makeSocket, speaker, onAction);
    link.setMusic(settingsRef.current.music);
    linkRef.current = link;
    const off = link.listen({
      status: (s, why) => {
        setStatus(s);
        if (s !== 'connected') setDesktop(null);
        if (s === 'unpaired') onUnpaired(why ?? 'Pair this phone again.');
      },
      state: setDesktop,
      event: (e) => {
        const entry = entryFor(e);
        if (entry) setEntries((xs) => [...xs, entry].slice(-MAX_ENTRIES));
        if (e.event === 'error' && typeof e.data.text === 'string') flash(e.data.text, true);
      },
      reply: (m) => {
        if (m.type === 'refused') flash(m.why, true);
        else if (m.type === 'error') flash(m.error, true);
      },
    });
    const subs = [
      JammyAudio.addListener('onPlaybackDone', () => setPlaying(false)),
      JammyAudio.addListener('onLevel', (e) => {
        setLevel(e.rms);
        const heard = ending.current?.feed(e.rms, Date.now());
        if (heard === 'end') void stopRef.current();
        else if (heard === 'nothing') {
          void cancelRef.current();
          flash("I didn't hear anything, so nothing was sent.");
        }
      }),
      JammyAudio.addListener('onRouteChange', (e) => {
        if (e.lost) flash('Headphones disconnected.');
      }),
      JammyAudio.addListener('onInterruption', (e) => {
        if (e.began) {
          setRecording(false);
          setPlaying(false);
        }
      }),
    ];
    const app = AppState.addEventListener('change', (st) => {
      if (st === 'active') link.reconnectNow();
    });
    link.start();
    return () => {
      off();
      subs.forEach((s) => s.remove());
      app.remove();
      link.close();
      linkRef.current = null;
    };
  }, [pairing, onAction, onUnpaired, flash]);

  useEffect(() => {
    void JammyAudio.setMicMode(settings.mic);
  }, [settings.mic]);

  useEffect(() => {
    linkRef.current?.setMusic(settings.music);
  }, [settings.music]);

  // ---------- push-to-talk ----------
  const startTalking = useCallback(async (): Promise<boolean> => {
    const link = linkRef.current;
    if (!link || link.status !== 'connected') {
      flash("Not connected to the PC, so nothing would be sent.", true);
      return false;
    }
    if (!(await JammyAudio.requestMicPermission())) {
      flash('Jammy needs the microphone. Allow it in Settings › Jammy.', true);
      return false;
    }
    if (playing || link.desktop === 'thinking' || link.desktop === 'speaking') link.stop(); // interrupt
    try {
      await JammyAudio.startRecording();
      setRecording(true);
      return true;
    } catch (e) {
      flash(e instanceof Error ? e.message : "The microphone didn't start.", true);
      return false;
    }
  }, [flash, playing]);

  const stopTalking = useCallback(async () => {
    ending.current = null;
    setHandsFree(false);
    if (!recording) return;
    setRecording(false);
    setLevel(0);
    const b64 = await JammyAudio.stopRecording();
    const pcm = b64 ? base64ToBytes(b64) : new Uint8Array(0);
    if (pcm.length < 16000 * 2 * 0.3) {
      flash('Hold the button while you speak.');
      return;
    }
    if (!linkRef.current?.sendAudio(pcm)) flash("Lost the connection; that didn't go. Try again.", true);
  }, [recording, flash]);

  const cancelTalking = useCallback(async () => {
    ending.current = null;
    setHandsFree(false);
    setRecording(false);
    await JammyAudio.cancelRecording();
  }, []);
  stopRef.current = stopTalking;
  cancelRef.current = cancelTalking;

  // ---------- hands-free, from the home screen widget ----------
  const talkHandsFree = useCallback(async () => {
    if (recording) return;
    if (await startTalking()) {
      ending.current = new EndOfSpeech(Date.now());
      setHandsFree(true);
    }
  }, [recording, startTalking]);

  useEffect(() => {
    const opened = (url: string | null | undefined) => {
      if (url && isTalkUrl(url)) setWantTalk(true);
    };
    void Linking.getInitialURL().then(opened);
    const sub = Linking.addEventListener('url', ({ url }) => opened(url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!wantTalk) return;
    if (status === 'connected') {
      setWantTalk(false);
      void talkHandsFree();
      return;
    }
    const t = setTimeout(() => {
      setWantTalk(false);
      flash("Couldn't reach the PC, so I'm not listening. Is Tailscale on?", true);
    }, 12000);
    return () => clearTimeout(t);
  }, [wantTalk, status, talkHandsFree, flash]);

  const sendText = useCallback((text: string) => {
    const t = text.trim();
    if (!t) return true;
    const ok = linkRef.current?.sendText(t) ?? false;
    if (!ok) flash("Not connected; that didn't go.", true);
    return ok;
  }, [flash]);

  const answer = useCallback((yes: boolean) => {
    if (!linkRef.current?.answer(yes)) {
      flash("Not connected; the answer didn't go.", true);
      return; // the question is still open
    }
    // if the PC turns it down (the question already ended), the refusal is shown
    setEntries((xs) => xs.map((x) => (x.kind === 'confirm' && !x.answered ? { ...x, answered: true } : x)));
  }, [flash]);

  const stop = useCallback(() => {
    linkRef.current?.silence();
    if (!linkRef.current?.stop()) setPlaying(false);
  }, []);

  const orb: OrbState = orbState(desktop, {
    connected: status === 'connected',
    recording,
    playing,
    error: notice?.error ?? false,
    music: musicFresh,
  });
  const confirmPending = desktop === 'confirming'
    ? [...entries].reverse().find((e) => e.kind === 'confirm' && !e.answered) ?? null
    : null;

  return {
    status, desktop, entries, orb, level, recording, handsFree, playing, notice, music, confirmPending,
    startTalking, stopTalking, cancelTalking, sendText, answer, stop,
    reopenMusic: () => music && JammyAudio.openURL(music.url, false),
  };
}
