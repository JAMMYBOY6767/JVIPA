// The PC plays Spotify itself, so the phone tells it which music app is chosen: in every hello,
// and whenever Settings change.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { JarvisLink, type SocketLike } from '../src/core/link.ts';

test('the music choice goes in the hello and follows Settings changes', () => {
  const sent: string[] = [];
  const ws: SocketLike = {
    binaryType: 'blob', readyState: 1, send: (d) => sent.push(String(d)), close: () => {},
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  const speaker = { play: () => {}, finish: () => {}, stop: () => {} };
  const link = new JarvisLink('ws://x', 't'.repeat(43), () => ws, speaker, async () => ({ ok: true, detail: '' }));
  link.setMusic('spotify');  // before connecting: nothing to send yet
  link.start();
  ws.onopen?.({});
  assert.equal(JSON.parse(sent[0]).music, 'spotify');
  ws.onmessage?.({ data: JSON.stringify({ type: 'ready', status: { state: 'idle', busy: false }, phone: 'p' }) });
  link.setMusic('amazon');
  link.setMusic('amazon');  // no change: nothing sent
  assert.deepEqual(sent.slice(1).map((s) => JSON.parse(s)), [{ type: 'prefs', music: 'amazon' }]);
  link.close();
});
