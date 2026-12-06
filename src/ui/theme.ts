import type { OrbState } from '../core/protocol.ts';

// Night sky over a dark room: the orb is the only light source, so the page stays quiet.
export const C = {
  bg: '#060912',
  surface: '#0E1422',
  line: '#1C2538',
  text: '#E4EAF4',
  dim: '#7D889C',
  faint: '#465066',
  yes: '#5FE0A8',
  no: '#FF7A6E',
};

export const ORB: Record<OrbState, { core: string; glow: string; label: string }> = {
  idle: { core: '#5CC8FF', glow: '#1F6FA8', label: 'Ready' },
  listening: { core: '#FFD27A', glow: '#B07A1E', label: 'Listening' },
  processing: { core: '#A394FF', glow: '#4B3DB0', label: 'Thinking' },
  speaking: { core: '#7DF0FF', glow: '#1A9DB3', label: 'Speaking' },
  music: { core: '#6FF2B6', glow: '#1E9467', label: 'Music opened' },
  disconnected: { core: '#4A5368', glow: '#1A2030', label: 'Not connected' },
  error: { core: '#FF7A6E', glow: '#A3342B', label: 'Something went wrong' },
};
