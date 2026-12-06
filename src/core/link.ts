// The phone's connection to JARVIS. No React Native imports: the same code runs in the app and,
// for tests, under Node against the real Python server.
//
// Rules this keeps:
// - The status shown is the socket's real state. "connected" only after JARVIS said "ready".
// - Nothing is queued while disconnected: send* returns false and the UI says it didn't go.
// - A token the PC refuses (unpaired, forgotten) is not retried; the app asks to pair again.

import {
  APP_VERSION, type ActionRequest, type Autoplay, type DesktopState, type JarvisEvent, PHONE_RATE, type ServerMsg, backoff, chunks, parse,
} from './protocol.ts';

export interface SocketLike {
  binaryType: string;
  readyState: number;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export type MakeSocket = (url: string) => SocketLike;

export interface Speaker {
  play(pcm: Uint8Array, rate: number): unknown;
  finish(): unknown;
  stop(): unknown;
}

export type ActionResult = { ok: boolean; detail: string; playing?: boolean; autoplay?: Autoplay };
export type ActionHandler = (a: ActionRequest) => Promise<ActionResult>;

export type Status = 'connecting' | 'connected' | 'offline' | 'unpaired';

export type LinkListener = {
  status?: (s: Status, why?: string) => void;
  state?: (s: DesktopState) => void;
  event?: (e: JarvisEvent) => void;
  reply?: (m: ServerMsg) => void; // accepted / refused / error / stopped
};

const OPEN = 1;
const PING_MS = 20_000;
const PONG_WAIT_MS = 10_000;

function toArrayBuffer(b: Uint8Array): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

function bytesOf(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

export class JarvisLink {
  status: Status = 'offline';
  desktop: DesktopState | null = null;
  phoneName = '';
  private music = '';
  private ws: SocketLike | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private pongBy = 0;
  private stopped = true;
  private listeners = new Set<LinkListener>();
  // reply audio being received: a header, then exactly `bytes` bytes in binary frames
  private incoming: { turn: string; rate: number; need: number; parts: Uint8Array[]; got: number } | null = null;
  private dropTurn: string | null = null; // a reply we stopped: its leftover pieces are ignored
  private lastTurn: string | null = null; // the reply whose audio arrived last

  private url: string;
  private token: string;
  private makeSocket: MakeSocket;
  private speaker: Speaker;
  private onAction: ActionHandler;

  constructor(url: string, token: string, makeSocket: MakeSocket, speaker: Speaker, onAction: ActionHandler) {
    this.url = url;
    this.token = token;
    this.makeSocket = makeSocket;
    this.speaker = speaker;
    this.onAction = onAction;
  }

  listen(l: LinkListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  /** Disconnect and stay disconnected (leaving the app's settings, unpairing). */
  close(): void {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, 'bye');
    this.setStatus('offline');
  }

  /** Try now instead of waiting for the next retry (the app came back to the foreground). */
  reconnectNow(): void {
    if (this.stopped || this.status === 'connected' || this.status === 'unpaired') return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.attempt = 0;
    this.open();
  }

  // ---------- sending: false means it did not go ----------
  sendText(text: string): boolean {
    return this.send({ type: 'command', text });
  }

  /** One push-to-talk recording, 16 kHz mono little-endian int16. */
  sendAudio(pcm: Uint8Array): boolean {
    if (!this.isOpen()) return false;
    const ws = this.ws!;
    ws.send(JSON.stringify({ type: 'audio_start', rate: PHONE_RATE }));
    for (const c of chunks(pcm)) ws.send(toArrayBuffer(c));
    ws.send(JSON.stringify({ type: 'audio_end' }));
    return true;
  }

  answer(yes: boolean): boolean {
    return this.send({ type: 'answer', yes });
  }

  /** The kill switch: JARVIS stops whatever it's doing, and the phone stops talking now. */
  stop(): boolean {
    this.silence();
    return this.send({ type: 'stop' });
  }

  /** Stop the reply playing on the phone (without telling JARVIS). */
  silence(): void {
    // between two pieces nothing is half-received, so remember the reply itself: its next
    // pieces may already be on their way
    const turn = this.incoming?.turn ?? this.lastTurn;
    if (turn) this.dropTurn = turn;
    this.incoming = null;
    this.speaker.stop();
  }

  // ---------- internals ----------
  /** Which music app this phone uses: the PC plays Spotify itself, so it needs to know. */
  setMusic(music: string): void {
    if (music === this.music) return;
    this.music = music;
    this.send({ type: 'prefs', music });  // sent again in every hello, so a closed socket loses nothing
  }

  private isOpen(): boolean {
    return this.status === 'connected' && this.ws !== null && this.ws.readyState === OPEN;
  }

  private send(obj: object): boolean {
    if (!this.isOpen()) return false;
    this.ws!.send(JSON.stringify(obj));
    return true;
  }

  private emit<K extends keyof LinkListener>(k: K, ...args: Parameters<NonNullable<LinkListener[K]>>): void {
    for (const l of this.listeners) {
      const f = l[k] as ((...a: unknown[]) => void) | undefined;
      f?.(...args);
    }
  }

  private setStatus(s: Status, why?: string): void {
    if (s === this.status && !why) return;
    this.status = s;
    this.emit('status', s, why);
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    this.retry = null;
    this.ping = null;
  }

  private open(): void {
    this.clearTimers();
    this.setStatus('connecting');
    let ws: SocketLike;
    try {
      ws = this.makeSocket(this.url);
    } catch {
      this.lost();
      return;
    }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({
      type: 'hello', phone_token: this.token, app: APP_VERSION, ...(this.music ? { music: this.music } : {}),
    }));
    ws.onmessage = (e) => {
      if (this.ws === ws) this.received(e.data);
    };
    ws.onerror = () => {};
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.incoming) this.silence();
      if (e.code === 4003) {
        // the PC doesn't know this phone (forgotten, or the token is wrong): don't keep knocking
        this.stopped = true;
        this.clearTimers();
        this.setStatus('unpaired', 'The PC no longer knows this phone. Pair it again.');
        return;
      }
      this.lost();
    };
  }

  private lost(): void {
    this.clearTimers();
    this.desktop = null;
    if (this.stopped) {
      this.setStatus('offline');
      return;
    }
    this.setStatus('offline');
    this.retry = setTimeout(() => this.open(), backoff(this.attempt++));
  }

  private received(data: unknown): void {
    const bytes = bytesOf(data);
    if (bytes) {
      this.audioBytes(bytes);
      return;
    }
    if (typeof data !== 'string') return;
    const m = parse(data);
    if (!m) return;
    switch (m.type) {
      case 'ready':
        this.attempt = 0;
        this.phoneName = m.phone;
        this.desktop = m.status.state;
        this.setStatus('connected');
        this.emit('state', m.status.state);
        this.pongBy = 0;
        this.ping = setInterval(() => this.heartbeat(), PING_MS);
        break;
      case 'pong':
        this.pongBy = 0;
        break;
      case 'event':
        if (m.event === 'state' && typeof m.data.state === 'string') {
          this.desktop = m.data.state as DesktopState;
          this.emit('state', this.desktop);
        }
        this.emit('event', { event: m.event, turn_id: m.turn_id, ts: m.ts, data: m.data });
        break;
      case 'audio':
        this.lastTurn = m.turn_id;
        if (m.turn_id === this.dropTurn) {
          this.incoming = { turn: m.turn_id, rate: m.rate, need: m.bytes, parts: [], got: 0 };
          break; // still read its bytes off the socket, then throw them away
        }
        this.dropTurn = null;
        this.incoming = { turn: m.turn_id, rate: m.rate, need: m.bytes, parts: [], got: 0 };
        if (m.bytes === 0) this.incoming = null;
        break;
      case 'audio_done':
        if (m.turn_id !== this.dropTurn) this.speaker.finish();
        break;
      case 'audio_stop':
        this.silence();
        break;
      case 'action':
        void this.runAction(m);
        break;
      case 'accepted':
      case 'refused':
      case 'error':
      case 'stopped':
        this.emit('reply', m);
        break;
      default:
        break;
    }
  }

  private audioBytes(b: Uint8Array): void {
    const inc = this.incoming;
    if (!inc) return;
    inc.parts.push(b);
    inc.got += b.length;
    if (inc.got < inc.need) return;
    this.incoming = null;
    if (inc.turn === this.dropTurn) return;
    const all = new Uint8Array(inc.got);
    let at = 0;
    for (const p of inc.parts) {
      all.set(p, at);
      at += p.length;
    }
    this.speaker.play(all, inc.rate);
  }

  private async runAction(a: ActionRequest): Promise<void> {
    let res: ActionResult;
    try {
      res = await this.onAction(a);
    } catch (e) {
      res = { ok: false, detail: e instanceof Error ? e.message : 'It failed on the phone.' };
    }
    this.send({
      type: 'action_result', id: a.id, ok: res.ok, detail: res.detail, playing: res.playing === true,
      ...(res.autoplay ? { autoplay: res.autoplay } : {}),
    });
  }

  private heartbeat(): void {
    if (!this.isOpen()) return;
    const now = Date.now();
    if (this.pongBy && now > this.pongBy) {
      // no answer: the connection is dead even if the socket hasn't noticed
      const ws = this.ws;
      this.ws = null;
      ws?.close(4000, 'no pong');
      this.lost();
      return;
    }
    if (!this.pongBy) this.pongBy = now + PONG_WAIT_MS;
    this.ws!.send(JSON.stringify({ type: 'ping' }));
  }
}

/** Pair once with the 6-digit code shown on the PC. Resolves the phone's token, or why not. */
export function pair(
  url: string, code: string, name: string, makeSocket: MakeSocket, timeoutMs = 10_000,
): Promise<{ ok: true; token: string } | { ok: false; why: string }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: { ok: true; token: string } | { ok: false; why: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, why: "The PC didn't answer. Is JARVIS running and Tailscale on?" }), timeoutMs);
    let ws: SocketLike;
    try {
      ws = makeSocket(url);
    } catch {
      clearTimeout(timer);
      resolve({ ok: false, why: "Couldn't reach the PC at that address." });
      return;
    }
    ws.onopen = () => ws.send(JSON.stringify({ type: 'pair', code: code.trim(), name }));
    ws.onmessage = (e) => {
      const m = typeof e.data === 'string' ? parse(e.data) : null;
      if (m?.type === 'paired') finish({ ok: true, token: m.token });
      else if (m?.type === 'pair_failed') finish({ ok: false, why: m.why });
    };
    ws.onerror = () => {};
    ws.onclose = () => finish({ ok: false, why: "Couldn't reach the PC. Check the address, and that Tailscale is on." });
  });
}
