// NEXUS from the phone, through PORTAL on the PC (JammyCORE Core's gateway, port 4810, served to
// your tailnet by `tailscale serve --bg --https=8443 http://127.0.0.1:4810`). NEXUS itself has no
// login, so the phone never talks to it directly: PORTAL checks this phone's own key first.
// No React Native imports: `npm test` runs this under Node.

export const PORTAL_PORT = 8443;

export type NexusStatus = { running: boolean; detail: string };

export type NexusJob = {
  id: string;
  objective: string;
  /** NEXUS was allowed to change files and apps for this job. */
  changes: boolean;
  device: string;
  created: string;
  status: 'running' | 'done' | 'failed' | 'lost';
  message: string;
  finished: string | null;
};

export type Result<T> = { ok: true; value: T } | { ok: false; why: string; unpaired?: boolean; down?: boolean };

export function portalUrl(host: string): string {
  return `https://${host}:${PORTAL_PORT}`;
}

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean; status: number; json(): Promise<unknown>;
}>;

async function call<T>(f: Fetch, base: string, method: string, path: string, key: string | null, body?: unknown): Promise<Result<T>> {
  const headers: Record<string, string> = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let r: Awaited<ReturnType<Fetch>>;
  try {
    r = await f(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, why: "Can't reach the PC. Is Tailscale on, and is the PC awake?" };
  }
  const v = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
  if (r.ok) return { ok: true, value: v as T };
  if (r.status === 401) return { ok: false, why: 'This phone is no longer paired for NEXUS.', unpaired: true };
  if (r.status === 404 && !v.error) {
    return { ok: false, why: "The PC answered, but PORTAL isn't there. Update JammyCORE on the PC." };
  }
  return { ok: false, why: v.error ?? `The PC answered ${r.status}.`, down: v.code === 'nexus_down' };
}

export class NexusClient {
  private readonly base: string;
  private readonly key: string | null;
  private readonly f: Fetch;

  constructor(base: string, key: string | null, f: Fetch = fetch as unknown as Fetch) {
    this.base = base;
    this.key = key;
    this.f = f;
  }

  /** Trades the 6-digit code from JAMMYOS › Settings › Phone for this phone's own key. */
  async pair(code: string, name: string): Promise<Result<{ key: string }>> {
    if (!/^\d{6}$/.test(code.trim())) return { ok: false, why: 'The code is the 6 digits JAMMYOS shows on the PC.' };
    const r = await call<{ key: string }>(this.f, this.base, 'POST', '/v1/pair', null, { code: code.trim(), name: name.trim() || 'iPhone' });
    return r.ok ? { ok: true, value: { key: r.value.key } } : r;
  }

  status(): Promise<Result<NexusStatus>> {
    return call(this.f, this.base, 'GET', '/v1/nexus', this.key);
  }

  start(): Promise<Result<{ ok: true }>> {
    return call(this.f, this.base, 'POST', '/v1/nexus/start', this.key);
  }

  async jobs(): Promise<Result<NexusJob[]>> {
    const r = await call<{ jobs: NexusJob[] }>(this.f, this.base, 'GET', '/v1/nexus/jobs', this.key);
    return r.ok ? { ok: true, value: r.value.jobs } : r;
  }

  async submit(objective: string, changes: boolean): Promise<Result<NexusJob>> {
    const text = objective.trim();
    if (!text) return { ok: false, why: 'Say what NEXUS should do.' };
    const r = await call<{ job: NexusJob }>(this.f, this.base, 'POST', '/v1/nexus/jobs', this.key, { objective: text, changes });
    return r.ok ? { ok: true, value: r.value.job } : r;
  }

  /** Tells the PC to forget this phone. */
  unpair(): Promise<Result<{ ok: true }>> {
    return call(this.f, this.base, 'DELETE', '/v1/me', this.key);
  }
}

/** NEXUS reports a finished job as a status line, then one "- step [state]: output" line per step. */
export function readable(message: string): { headline: string; steps: { name: string; state: string; text: string }[] } {
  const lines = message.split('\n');
  const steps: { name: string; state: string; text: string }[] = [];
  const rest: string[] = [];
  for (const l of lines) {
    const m = l.match(/^- (.+?) \[([a-z_]+)\](?:: ([\s\S]*))?$/);
    if (m) steps.push({ name: m[1]!, state: m[2]!, text: m[3] ?? '' });
    else if (steps.length && l.trim()) steps[steps.length - 1]!.text += `\n${l}`;
    else if (l.trim()) rest.push(l.trim());
  }
  return { headline: rest.join(' '), steps };
}

export const JOB_WORDS: Record<NexusJob['status'], string> = {
  running: 'Working',
  done: 'Done',
  failed: "Didn't finish",
  lost: 'Lost',
};
