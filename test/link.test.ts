// The app's connection code against the real JARVIS server (test/harness.py), over a real socket.
// Run: npm test   (needs JammyVoice's Python; see JAMMYVOICE_PYTHON below)

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { type ActionResult, JarvisLink, type SocketLike, pair } from '../src/core/link.ts';
import type { ServerMsg } from '../src/core/protocol.ts';

// JammyVoice's Python, e.g. ../jammyvoice/.venv/Scripts/python.exe. Without it this test is skipped.
const PY = process.env.JAMMYVOICE_PYTHON ?? '';
const HAVE_PY = PY !== '' && existsSync(PY);
const make = (u: string) => new WebSocket(u) as unknown as SocketLike;

let child: ReturnType<typeof spawn>;
let url = '';
let code = '';

before(async () => {
  if (!HAVE_PY) return;
  child = spawn(PY, [path.join(import.meta.dirname, 'harness.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const line: string = await new Promise((res, rej) => {
    createInterface({ input: child.stdout! }).once('line', res);
    child.once('exit', () => rej(new Error('harness exited')));
  });
  const info = JSON.parse(line);
  url = `ws://127.0.0.1:${info.port}/events`;
  code = info.code;
});

after(() => {
  if (!HAVE_PY) return;
  child.stdin!.end();
  child.kill();
});

function until(pred: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  return new Promise((res, rej) => {
    const tick = () => (pred() ? res() : Date.now() > end ? rej(new Error('timed out')) : setTimeout(tick, 20));
    tick();
  });
}

test('pairing, talking, music, stop and being forgotten', { skip: HAVE_PY ? false : 'needs JammyVoice (set JAMMYVOICE_PYTHON)' }, async () => {
  const wrong = code === '000000' ? '111111' : '000000';
  const bad = await pair(url, wrong, 'Test iPhone', make);
  assert.equal(bad.ok, false);

  const good = await pair(url, code, 'Test iPhone', make);
  assert.ok(good.ok);
  const token = good.ok ? good.token : '';

  const played: Uint8Array[] = [];
  let finished = 0;
  const speaker = { play: (p: Uint8Array) => played.push(p), finish: () => finished++, stop: () => {} };
  const actions: unknown[] = [];
  const answers: ActionResult[] = [
    { ok: true, detail: 'Amazon Music', playing: true },
    { ok: true, detail: 'Amazon Music', autoplay: 'off' }, // set to open the search: it says why
  ];
  const link = new JarvisLink(url, token, make, speaker, async (a) => {
    actions.push(a);
    return answers.shift()!;
  });
  const statuses: string[] = [];
  const said: string[] = [];
  const replies: ServerMsg[] = [];
  link.listen({
    status: (s) => statuses.push(s),
    event: (e) => e.event === 'say' && said.push(String(e.data.text)),
    reply: (m) => replies.push(m),
  });

  assert.equal(link.sendText('too early'), false); // never queued
  link.start();
  await until(() => link.status === 'connected');
  assert.equal(link.phoneName, 'Test iPhone');
  assert.equal(link.desktop, 'idle');

  // push-to-talk: 1.5 s of tone goes up whole and comes back as the reply's audio
  const pcm = new Int16Array(24000).map((_, i) => Math.round(Math.sin(i / 7) * 8000));
  const bytes = new Uint8Array(pcm.buffer);
  assert.ok(link.sendAudio(bytes));
  await until(() => replies.some((r) => r.type === 'accepted'));
  await until(() => finished === 1, 6000);
  const back = Buffer.concat(played.map((p) => Buffer.from(p)));
  assert.deepEqual(new Uint8Array(back), bytes);

  // music: JARVIS asks the phone, and reports exactly what the phone answered
  assert.ok(link.sendText('music Muse'));
  await until(() => said.length > 0);
  assert.deepEqual(JSON.parse(said[0]), { ok: true, detail: 'Amazon Music', playing: true, autoplay: null });
  assert.equal((actions[0] as { action: string }).action, 'open_music');
  assert.ok(link.sendText('music Chon'));
  await until(() => said.length > 1);
  assert.deepEqual(JSON.parse(said[1]), { ok: true, detail: 'Amazon Music', playing: false, autoplay: 'off' });

  // a refusal arrives as a refusal
  link.sendText('busy');
  await until(() => replies.some((r) => r.type === 'refused'));

  assert.ok(link.stop());
  await until(() => replies.some((r) => r.type === 'stopped'));

  // "forget my phones" on the PC: the phone is told it's unpaired and doesn't keep retrying
  link.sendText('forget');
  await until(() => link.status === 'unpaired');
  assert.equal(link.sendText('hello'), false);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(link.status, 'unpaired');

  // and its token no longer works
  const again = new JarvisLink(url, token, make, speaker, async () => ({ ok: false, detail: '' }));
  again.start();
  await until(() => again.status === 'unpaired');
  again.close();
});
