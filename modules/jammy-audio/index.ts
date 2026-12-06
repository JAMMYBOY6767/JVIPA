import { NativeModule, requireNativeModule } from 'expo';

export type Route = { output: string; outputName: string; input: string; inputName: string };

type Events = {
  onLevel: (e: { rms: number }) => void;
  onPlaybackDone: (e: Record<string, never>) => void;
  onRouteChange: (e: Route & { lost: boolean }) => void;
  onInterruption: (e: { began: boolean }) => void;
};

declare class JammyAudioModule extends NativeModule<Events> {
  requestMicPermission(): Promise<boolean>;
  setMicMode(mode: 'headphones' | 'phone'): Promise<void>;
  route(): Promise<Route>;
  startRecording(): Promise<void>;
  /** The whole recording: base64 of 16 kHz mono little-endian int16. */
  stopRecording(): Promise<string>;
  cancelRecording(): Promise<void>;
  /** One piece of the reply: little-endian int16 mono. */
  play(pcm: Uint8Array, rate: number): Promise<void>;
  finishPlayback(): Promise<void>;
  stopPlayback(): Promise<void>;
  /** appOnly: open only in an installed app (universal link). Resolves whether iOS opened it. */
  openURL(url: string, appOnly: boolean): Promise<boolean>;
}

export default requireNativeModule<JammyAudioModule>('JammyAudio');
