// NEXUS from the phone, through PORTAL on the PC (JammyCORE Core's gateway, port 4810, served to
// your tailnet by `tailscale serve --bg --https=8443 http://127.0.0.1:4810`). NEXUS itself has no
// login, so the phone never talks to it directly: PORTAL checks this phone's own key first.
// No React Native imports: `npm test` runs this under Node.

export const PORTAL_PORT = 8443;

export type NexusStatus = { running: boolean; detail: string };

/** NEXUS's modes, as its own app names them. `nexus` is plain Reasoning: NEXUS picks. */
export const MODES = ['nexus', 'atlas', 'overwatch', 'scout', 'autopilot', 'mentor'] as const;
export type Mode = (typeof MODES)[number];

export const MODE_INFO: Record<Mode, {
  name: string; sub: string; color: string; blurb: string; examples: string[]; changes: boolean;
}> = {
  nexus: {
    name: 'Reasoning', sub: 'Give NEXUS an objective', color: '#5CC8FF', changes: false,
    blurb: 'Nemotron plans it, hands the parts to the right capabilities and reports back.',
    examples: ['Plan my week around finishing PORTAL', 'What did I work on in NEXUS this month?'],
  },
  atlas: {
    name: 'ATLAS', sub: 'Personal Intelligence', color: '#38BDF8', changes: false,
    blurb: 'Memory, file indexing and search across everything you work on.',
    examples: ['Index my NEXUS project and summarize its structure', 'Search my notes for anything about authentication'],
  },
  overwatch: {
    name: 'OVERWATCH', sub: 'Desktop Intelligence', color: '#F59E0B', changes: true,
    blurb: 'Live system monitor, windows and processes, and app launching on the PC.',
    examples: ['List the apps currently running', 'Check what is using the most memory'],
  },
  scout: {
    name: 'SCOUT', sub: 'Research Intelligence', color: '#A78BFA', changes: false,
    blurb: 'Web research, GitHub analysis and technical comparisons, with sources.',
    examples: ['Compare LanceDB and Chroma for local vector search', 'Research best practices for Tauri auto-updates'],
  },
  autopilot: {
    name: 'AUTOPILOT', sub: 'Autonomous Development', color: '#34D399', changes: true,
    blurb: 'Writes code, runs commands and tests, and scaffolds projects on the PC.',
    examples: ['Scaffold a FastAPI service with a health endpoint and tests', 'Run the test suite and fix failures'],
  },
  mentor: {
    name: 'MENTOR', sub: 'Personal Learning', color: '#FB7185', changes: false,
    blurb: 'Curricula, lessons, exercises and tracked progress.',
    examples: ['Build me a 4-week plan to learn Rust', 'Quiz me on async programming'],
  },
};

export type Project = { id: string; name: string; description: string; status: string; created_at: string };

export type CurriculumSummary = {
  id: string; topic: string; level: string; weeks: number;
  modules_total: number; modules_done: number; avg_score: number | null;
};
export type ModuleSummary = { id: string; title: string; goals: string[]; status: string; best_score: number | null };
export type Curriculum = CurriculumSummary & { summary?: string; modules: ModuleSummary[] };
export type Exercise = {
  id: string; kind: string; prompt: string; last_score?: number | null; last_feedback?: string | null;
};
export type Module = { id: string; title: string; status: string; lesson?: string | null; exercises: Exercise[] };
export type Graded = { score: number; feedback: string; module_completed?: boolean };

export type SystemInfo = {
  os: string; host: string; cpu_percent: number; cpu_cores: number;
  mem_percent: number; mem_used_gb: number; mem_total_gb: number;
  disks: { mount: string; total_gb: number; used_gb: number; percent: number }[];
  battery: { percent: number; plugged: boolean } | null;
  uptime_hours: number;
};
export type Proc = { pid: number; name: string; mem_mb: number; cpu: number };
export type Win = { title: string; process: string; pid: number };

export type NexusJob = {
  id: string;
  objective: string;
  /** NEXUS was allowed to change files and apps for this job. */
  changes: boolean;
  /** Older jobs have none: they were plain Reasoning jobs. */
  mode?: Mode;
  projectId?: string | null;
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
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      // Lessons, curricula and grading wait on Nemotron on the PC.
      signal: AbortSignal.timeout(method === 'POST' ? 200_000 : 20_000),
    });
  } catch {
    return { ok: false, why: "Can't reach the PC. Is Tailscale on, and is the PC awake?" };
  }
  const v = (await r.json().catch(() => ({}))) as { error?: string; code?: string; portalError?: string };
  // A slow call (it waits on Nemotron) always answers 200 to keep the connection alive; a failure
  // comes inside it. See PORTAL in JammyCORE, services/core/src/portal.ts.
  if (r.ok && v && typeof v === 'object' && typeof v.portalError === 'string') {
    return { ok: false, why: v.portalError, down: v.code === 'nexus_down' };
  }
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

  async submit(objective: string, changes: boolean, mode: Mode = 'nexus', projectId: string | null = null): Promise<Result<NexusJob>> {
    const text = objective.trim();
    if (!text) return { ok: false, why: 'Say what NEXUS should do.' };
    const r = await call<{ job: NexusJob }>(this.f, this.base, 'POST', '/v1/nexus/jobs', this.key, { objective: text, changes, mode, projectId });
    return r.ok ? { ok: true, value: r.value.job } : r;
  }

  /** One of NEXUS's own API calls, through PORTAL (which lists the ones a phone may make). */
  api<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Result<T>> {
    return call<T>(this.f, this.base, method, `/v1/nexus${path}`, this.key, method === 'POST' ? (body ?? {}) : undefined);
  }

  // ---------- the NEXUS screens

  projects = () => this.api<Project[]>('GET', '/api/projects');
  createProject = (name: string, description: string) =>
    this.api<Project>('POST', '/api/projects', { name: name.trim(), description: description.trim(), capabilities: [] });
  memoryStats = () => this.api<Record<string, unknown>>('GET', '/api/memory/stats');
  recall = (objective: string, projectId: string | null) =>
    this.api<Record<string, unknown>>('POST', '/api/context', { objective, project_id: projectId, capabilities: null });
  settings = () => this.api<{ has_key: boolean; key_hint: string; model: string }>('GET', '/api/settings');

  curricula = () => this.api<CurriculumSummary[]>('GET', '/api/mentor/curricula');
  createCurriculum = (topic: string, level: string, weeks: number) =>
    this.api<Curriculum>('POST', '/api/mentor/curricula', { topic: topic.trim(), level, weeks });
  curriculum = (id: string) => this.api<Curriculum>('GET', `/api/mentor/curricula/${encodeURIComponent(id)}`);
  deleteCurriculum = (id: string) => this.api<{ ok: true }>('DELETE', `/api/mentor/curricula/${encodeURIComponent(id)}`);
  module = (id: string) => this.api<Module>('GET', `/api/mentor/modules/${encodeURIComponent(id)}`);
  lesson = (id: string) => this.api<unknown>('POST', `/api/mentor/modules/${encodeURIComponent(id)}/lesson`);
  exercise = (id: string, kind: string) => this.api<Exercise>('POST', `/api/mentor/modules/${encodeURIComponent(id)}/exercises`, { kind });
  answer = (id: string, answer: string) => this.api<Graded>('POST', `/api/mentor/exercises/${encodeURIComponent(id)}/answer`, { answer });

  system = () => this.api<SystemInfo>('GET', '/api/overwatch/system');
  processes = (sort: 'memory' | 'cpu', limit = 10) => this.api<Proc[]>('GET', `/api/overwatch/processes?limit=${limit}&sort=${sort}`);
  windows = () => this.api<Win[]>('GET', '/api/overwatch/windows');
  apps = (q: string) => this.api<string[]>('GET', `/api/overwatch/apps?q=${encodeURIComponent(q)}`);
  openApp = (name: string) => this.api<{ launched: string }>('POST', '/api/overwatch/open', { name });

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
