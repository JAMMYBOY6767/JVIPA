import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APP_VERSION, EndOfSpeech, isTalkUrl, musicHomeUrl, playResult, shortcutCallback, shortcutUrl,
  backoff, base64ToBytes, chunks, entryFor, linksIn, musicUrl, normaliseHost, openResult, orbState,
} from '../src/core/protocol.ts';

test('the version the app reports is the one it ships as', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = JSON.parse(await readFile(new URL('../app.json', import.meta.url), 'utf8'));
  assert.equal(APP_VERSION, app.expo.version);
});

test('the widget link', () => {
  assert.ok(isTalkUrl('jammy://talk'));
  assert.ok(isTalkUrl('jammy://talk/'));
  assert.ok(!isTalkUrl('jammy://music/ok'));
  assert.ok(!isTalkUrl('https://evil.example/jammy://talk'));
});

/** Feed a level every 100 ms: [rms, how many ms of it]. Returns what was decided, and when. */
function run(parts: [number, number][]): { heard: string; at: number } {
  const e = new EndOfSpeech(0);
  let t = 0;
  for (const [rms, ms] of parts) {
    for (let i = 0; i < ms; i += 100) {
      t += 100;
      const h = e.feed(rms, t);
      if (h !== 'listening') return { heard: h, at: t };
    }
  }
  return { heard: 'listening', at: t };
}

test('hands-free listening ends after you stop talking, not before', () => {
  // a quiet room, two seconds of speech with a short breath in the middle, then quiet
  const r = run([[0.003, 500], [0.08, 1000], [0.004, 400], [0.07, 800], [0.003, 3000]]);
  assert.equal(r.heard, 'end');
  assert.ok(r.at >= 2700 + EndOfSpeech.PAUSE_MS && r.at <= 2700 + EndOfSpeech.PAUSE_MS + 200, String(r.at));
  // a noisy room: the floor is higher, and speech still has to stand out from it
  assert.equal(run([[0.02, 500], [0.12, 1000], [0.02, 2000]]).heard, 'end');
});

test('hands-free listening gives up when nothing is said, and never runs forever', () => {
  assert.deepEqual(run([[0.003, 10000]]), { heard: 'nothing', at: EndOfSpeech.GIVE_UP_MS });
  assert.equal(run([[0.003, 300], [0.06, 100], [0.003, 9000]]).heard, 'nothing');  // a click isn't a request
  assert.deepEqual(run([[0.003, 300], [0.09, 30000]]), { heard: 'end', at: EndOfSpeech.MAX_MS });
});

test('only a Tailscale name is accepted as the PC address', () => {
  assert.equal(normaliseHost(' https://Laptop.tail12ab.ts.net/ '), 'laptop.tail12ab.ts.net');
  assert.equal(normaliseHost('laptop.tail12ab.ts.net:443'), 'laptop.tail12ab.ts.net');
  assert.equal(normaliseHost('evil.example.com'), null);
  assert.equal(normaliseHost('ts.net.evil.com'), null);
  assert.equal(normaliseHost(''), null);
});

test('music links', () => {
  assert.equal(musicHomeUrl('amazon'), 'https://music.amazon.co.uk/');
  assert.equal(musicHomeUrl('youtube'), 'https://music.youtube.com/');
  assert.equal(musicHomeUrl('spotify'), 'spotify:');
  assert.equal(musicUrl('spotify', 'Chon & co'), 'spotify:search:Chon%20%26%20co');
  assert.equal(musicUrl('youtube', 'Chon & friends'), 'https://music.youtube.com/search?q=Chon%20%26%20friends');
  assert.equal(musicUrl('amazon', 'Muse'), 'https://music.amazon.co.uk/search/Muse');
  assert.equal(musicUrl('amazon', 'Muse', 'music.amazon.com'), 'https://music.amazon.com/search/Muse');
});

test('what the phone reports never claims more than happened', () => {
  assert.deepEqual(openResult('youtube', true, false), { ok: true, detail: 'YouTube Music' });
  assert.deepEqual(openResult('amazon', false, true), { ok: true, detail: 'the Amazon Music website' });
  assert.equal(openResult('amazon', false, false).ok, false);
});

test('the Amazon Music shortcut', () => {
  assert.equal(
    shortcutUrl('Jammy Play', ' Chon & co '),
    'shortcuts://x-callback-url/run-shortcut?name=Jammy%20Play&input=text&text=Chon%20%26%20co'
      + '&x-success=jammy%3A%2F%2Fmusic%2Fok&x-error=jammy%3A%2F%2Fmusic%2Ferror&x-cancel=jammy%3A%2F%2Fmusic%2Fcancel',
  );
  assert.deepEqual(shortcutCallback('jammy://music/ok'), { outcome: 'ok', message: '' });
  assert.deepEqual(shortcutCallback('jammy://music/error?errorMessage=Not+found%21'), { outcome: 'error', message: 'Not found!' });
  assert.equal(shortcutCallback('https://evil.example/music/ok'), null);
  assert.deepEqual(playResult('ok'), { ok: true, detail: 'Amazon Music', playing: true });
  for (const o of ['error', 'cancel', 'timeout', 'no-shortcuts'] as const) {
    const r = playResult(o);
    assert.equal(r.ok, false);
    assert.equal(r.playing, false); // never "playing" unless Shortcuts said so
  }
});

test('orb states', () => {
  const l = { connected: true, recording: false, playing: false, error: false, music: false };
  assert.equal(orbState('idle', { ...l, connected: false }), 'disconnected');
  assert.equal(orbState('speaking', { ...l, recording: true }), 'listening');
  assert.equal(orbState('thinking', l), 'processing');
  assert.equal(orbState('idle', { ...l, playing: true }), 'speaking');
  assert.equal(orbState('idle', { ...l, error: true }), 'error');
  assert.equal(orbState('idle', { ...l, music: true }), 'music');
  assert.equal(orbState('idle', l), 'idle');
});

test('conversation entries', () => {
  const ev = (event: string, data: Record<string, unknown>) => ({ event, turn_id: 't', ts: 0, data });
  assert.deepEqual(entryFor(ev('transcript', { text: 'hi' })), { kind: 'you', text: 'hi', turn: 't' });
  assert.deepEqual(entryFor(ev('confirm', { readback: 'Restart?', mine: true })),
    { kind: 'confirm', text: 'Restart?', turn: 't', answered: false, mine: true });
  assert.equal((entryFor(ev('confirm', { readback: 'Restart?' })) as { mine: boolean }).mine, false);
  assert.equal(entryFor(ev('state', { state: 'idle' })), null);
  assert.deepEqual(linksIn('see https://a.b/c, and (http://x.y)'), ['https://a.b/c,', 'http://x.y']);
});

test('bytes and backoff', () => {
  assert.deepEqual(base64ToBytes(btoa('\x01\x02\xff')), new Uint8Array([1, 2, 255]));
  assert.deepEqual(chunks(new Uint8Array(70_000)).map((c) => c.length), [32768, 32768, 4464]);
  assert.deepEqual([0, 1, 4, 9].map(backoff), [1000, 2000, 16000, 30000]);
});
