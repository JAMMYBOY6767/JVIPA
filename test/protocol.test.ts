import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  backoff, base64ToBytes, chunks, entryFor, linksIn, musicUrl, normaliseHost, openResult, orbState,
} from '../src/core/protocol.ts';

test('only a Tailscale name is accepted as the PC address', () => {
  assert.equal(normaliseHost(' https://Laptop.tail12ab.ts.net/ '), 'laptop.tail12ab.ts.net');
  assert.equal(normaliseHost('laptop.tail12ab.ts.net:443'), 'laptop.tail12ab.ts.net');
  assert.equal(normaliseHost('evil.example.com'), null);
  assert.equal(normaliseHost('ts.net.evil.com'), null);
  assert.equal(normaliseHost(''), null);
});

test('music links', () => {
  assert.equal(musicUrl('youtube', 'Chon & friends'), 'https://music.youtube.com/search?q=Chon%20%26%20friends');
  assert.equal(musicUrl('amazon', 'Muse'), 'https://music.amazon.co.uk/search/Muse');
  assert.equal(musicUrl('amazon', 'Muse', 'music.amazon.com'), 'https://music.amazon.com/search/Muse');
});

test('what the phone reports never claims more than happened', () => {
  assert.deepEqual(openResult('youtube', true, false), { ok: true, detail: 'YouTube Music' });
  assert.deepEqual(openResult('amazon', false, true), { ok: true, detail: 'the Amazon Music website' });
  assert.equal(openResult('amazon', false, false).ok, false);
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
