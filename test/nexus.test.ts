// The NEXUS client against a stand-in for PORTAL's replies (PORTAL itself is tested in JammyCORE,
// services/core/test/portal.test.ts, including against the real NEXUS).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NexusClient, portalUrl, readable } from '../src/core/nexus.ts';

type Seen = { url: string; method: string; headers: Record<string, string>; body?: string };

function fake(reply: (s: Seen) => { status: number; body: unknown } | 'offline') {
  const seen: Seen[] = [];
  const f = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const s = { url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body };
    seen.push(s);
    const r = reply(s);
    if (r === 'offline') throw new TypeError('Network request failed');
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  };
  return { f, seen };
}

test('PORTAL lives on port 8443 of the PC name', () => {
  assert.equal(portalUrl('laptop.tail1234.ts.net'), 'https://laptop.tail1234.ts.net:8443');
});

test('pairing sends the code and name, and returns the key', async () => {
  const { f, seen } = fake(() => ({ status: 201, body: { key: 'pk_abc', device: { id: '1', name: 'Phone' } } }));
  const r = await new NexusClient('https://pc.ts.net:8443', null, f).pair(' 123456 ', 'Phone');
  assert.deepEqual(r, { ok: true, value: { key: 'pk_abc' } });
  assert.equal(seen[0]!.url, 'https://pc.ts.net:8443/v1/pair');
  assert.deepEqual(JSON.parse(seen[0]!.body!), { code: '123456', name: 'Phone' });
  assert.equal(seen[0]!.headers.authorization, undefined);
});

test('a bad code is caught before asking the PC', async () => {
  const { f, seen } = fake(() => ({ status: 500, body: {} }));
  const r = await new NexusClient('b', null, f).pair('12a', 'x');
  assert.equal(r.ok, false);
  assert.equal(seen.length, 0);
});

test('every call carries the key; a job says whether changes are allowed', async () => {
  const { f, seen } = fake(() => ({ status: 201, body: { job: { id: 'j1', status: 'running' } } }));
  const c = new NexusClient('b', 'pk_key', f);
  const r = await c.submit('  Research Expo 58  ', false);
  assert.ok(r.ok);
  assert.equal(seen[0]!.headers.authorization, 'Bearer pk_key');
  assert.deepEqual(JSON.parse(seen[0]!.body!), { objective: 'Research Expo 58', changes: false, mode: 'nexus', projectId: null });
  await c.submit('Compare two libs', false, 'scout', 'p1');
  assert.deepEqual(JSON.parse(seen[1]!.body!), { objective: 'Compare two libs', changes: false, mode: 'scout', projectId: 'p1' });
});

test("the NEXUS screens' calls go through PORTAL's /v1/nexus/api", async () => {
  const { f, seen } = fake(() => ({ status: 200, body: [] }));
  const c = new NexusClient('b', 'k', f);
  await c.processes('cpu', 5);
  await c.answer('ex 1', 'my answer');
  await c.deleteCurriculum('c1');
  assert.deepEqual(seen.map((s) => [s.method, s.url]), [
    ['GET', 'b/v1/nexus/api/overwatch/processes?limit=5&sort=cpu'],
    ['POST', 'b/v1/nexus/api/mentor/exercises/ex%201/answer'],
    ['DELETE', 'b/v1/nexus/api/mentor/curricula/c1'],
  ]);
  assert.deepEqual(JSON.parse(seen[1]!.body!), { answer: 'my answer' });
  assert.equal(seen[2]!.body, undefined);
});

test('401 means unpaired, NEXUS down is flagged, offline is explained', async () => {
  const c1 = new NexusClient('b', 'k', fake(() => ({ status: 401, body: { error: 'This phone is not paired' } })).f);
  const r1 = await c1.jobs();
  assert.ok(!r1.ok && r1.unpaired);
  const c2 = new NexusClient('b', 'k', fake(() => ({ status: 503, body: { error: 'NEXUS is not running. Start it first.', code: 'nexus_down' } })).f);
  const r2 = await c2.submit('x', false);
  assert.ok(!r2.ok && r2.down);
  const c3 = new NexusClient('b', 'k', fake(() => 'offline').f);
  const r3 = await c3.status();
  assert.ok(!r3.ok && /Tailscale/.test(r3.why));
});

test("a slow call's failure, sent inside a 200 to keep the line open, is still a failure", async () => {
  const c = new NexusClient('b', 'k', fake(() => ({ status: 200, body: { portalError: 'No Nemotron API key set.', status: 400 } })).f);
  const r = await c.lesson('m1');
  assert.deepEqual(r, { ok: false, why: 'No Nemotron API key set.', down: false });
});

test('a finished job reads as steps', () => {
  const r = readable('completed\n- Answer [completed]: Tailscale is a VPN.\nSecond line\n- Save note [failed]: disk full');
  assert.equal(r.headline, 'completed');
  assert.deepEqual(r.steps, [
    { name: 'Answer', state: 'completed', text: 'Tailscale is a VPN.\nSecond line' },
    { name: 'Save note', state: 'failed', text: 'disk full' },
  ]);
});
