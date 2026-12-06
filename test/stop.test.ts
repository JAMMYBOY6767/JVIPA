// Stopping JARVIS between two pieces of his reply: pieces already on their way must not play.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { JarvisLink, type SocketLike } from '../src/core/link.ts';

function fakeSocket() {
  const sent: unknown[] = [];
  const ws: SocketLike = {
    binaryType: 'blob', readyState: 1, send: (d) => sent.push(d), close: () => {},
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  return { ws, sent, recv: (data: unknown) => ws.onmessage?.({ data }) };
}

test('pieces of a stopped reply that arrive afterwards are dropped; the next reply plays', () => {
  const f = fakeSocket();
  const played: string[] = [];
  const speaker = { play: (p: Uint8Array) => played.push(String(p.length)), finish: () => {}, stop: () => played.push('stop') };
  const link = new JarvisLink('ws://x', 't'.repeat(43), () => f.ws, speaker, async () => ({ ok: true, detail: '' }));
  link.start();
  f.ws.onopen?.({});
  f.recv(JSON.stringify({ type: 'ready', status: { state: 'speaking', busy: true }, phone: 'p' }));
  const piece = (turn: string, n: number) => {
    f.recv(JSON.stringify({ type: 'audio', turn_id: turn, seq: 0, rate: 24000, bytes: n }));
    f.recv(new Uint8Array(n).buffer);
  };
  piece('a', 4);
  assert.ok(link.stop()); // between pieces: nothing half-received
  piece('a', 6); // was already on its way
  f.recv(JSON.stringify({ type: 'audio_done', turn_id: 'a' }));
  piece('b', 8); // the next reply
  assert.deepEqual(played, ['4', 'stop', '8']);
  link.close();
});
