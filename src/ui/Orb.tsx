// The 2D orb: a glow, a core and a highlight. Each state has its own colour and movement:
// idle breathes slowly, listening follows your voice, thinking turns a ring, speaking pulses,
// disconnected holds still. Reduced Motion keeps the colours and drops the movement.

import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

import type { OrbState } from '../core/protocol.ts';
import { ORB } from './theme.ts';

const SIZE = 168;

export function Orb({ state, level }: { state: OrbState; level: number }) {
  const breathe = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const voice = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    breathe.stopAnimation();
    spin.stopAnimation();
    breathe.setValue(0);
    spin.setValue(0);
    if (still || state === 'disconnected' || state === 'listening') return;
    const period = state === 'speaking' ? 520 : state === 'processing' ? 900 : 2800;
    const loops = [
      Animated.loop(Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: period, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: period, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])),
    ];
    if (state === 'processing') {
      loops.push(Animated.loop(Animated.timing(spin, {
        toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true,
      })));
    }
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [state, still, breathe, spin]);

  useEffect(() => {
    // the mic level is quiet speech at ~0.02 and loud at ~0.2
    Animated.timing(voice, {
      toValue: state === 'listening' && !still ? Math.min(1, level * 6) : 0,
      duration: 90,
      useNativeDriver: true,
    }).start();
  }, [level, state, still, voice]);

  const c = ORB[state];
  const amp = state === 'speaking' ? 0.06 : state === 'processing' ? 0.03 : 0.025;
  const coreScale = Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + amp] }),
    voice.interpolate({ inputRange: [0, 1], outputRange: [0, 0.14] }),
  );
  const glowScale = Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + amp * 2.2] }),
    voice.interpolate({ inputRange: [0, 1], outputRange: [0, 0.3] }),
  );
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`JARVIS: ${c.label}`}
    >
      <Animated.View
        style={[styles.glow, { backgroundColor: c.glow, shadowColor: c.core, transform: [{ scale: glowScale }] }]}
      />
      {state === 'processing' && (
        <Animated.View style={[styles.ring, { borderColor: c.core, transform: [{ rotate }] }]} />
      )}
      <Animated.View
        style={[styles.core, { backgroundColor: c.core, shadowColor: c.core, transform: [{ scale: coreScale }] },
          state === 'disconnected' && styles.dead]}
      >
        <View style={styles.highlight} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: SIZE * 1.9, height: SIZE * 1.9, alignItems: 'center', justifyContent: 'center' },
  glow: {
    position: 'absolute', width: SIZE * 1.45, height: SIZE * 1.45, borderRadius: SIZE, opacity: 0.22,
    shadowOpacity: 0.9, shadowRadius: 60, shadowOffset: { width: 0, height: 0 },
  },
  ring: {
    position: 'absolute', width: SIZE * 1.18, height: SIZE * 1.18, borderRadius: SIZE, borderWidth: 1.5,
    borderStyle: 'dashed', opacity: 0.55,
  },
  core: {
    width: SIZE, height: SIZE, borderRadius: SIZE / 2, opacity: 0.92,
    shadowOpacity: 0.85, shadowRadius: 28, shadowOffset: { width: 0, height: 0 },
  },
  dead: { opacity: 0.45, shadowOpacity: 0 },
  highlight: {
    position: 'absolute', top: SIZE * 0.14, left: SIZE * 0.2, width: SIZE * 0.34, height: SIZE * 0.22,
    borderRadius: SIZE, backgroundColor: '#FFFFFF', opacity: 0.18, transform: [{ rotate: '-24deg' }],
  },
});
