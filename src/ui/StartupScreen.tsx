import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { t } from '@/src/i18n';
import { Palette, space, type, usePalette, useThemedStyles } from '@/src/ui/theme';

/** Same size and spot as the native splash image, so the hand-off doesn't jump. */
export const STARTUP_MARK_SIZE = 88;
/** How long the startup screen stays up before the app opens. */
export const STARTUP_SCREEN_MS = 15000;
const BAR_WIDTH = 120;
// A quick open shows only the logo; the words and bar appear if it takes a moment.
const REVEAL_DELAY_MS = 350;

/**
 * Shown when the app opens. Picks up from the native splash screen (same
 * logo, same place), then adds the name and a bar that fills over durationMs.
 */
export function StartupScreen({ durationMs = STARTUP_SCREEN_MS }: { durationMs?: number }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const [reveal] = useState(() => new Animated.Value(0));
  const [fill] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let cancelled = false;
    // Steady fill, so the bar shows how much of the wait is left.
    Animated.timing(fill, { toValue: 1, duration: durationMs, easing: Easing.linear, useNativeDriver: true }).start();
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        Animated.timing(reveal, {
          toValue: 1,
          duration: reduce ? 0 : 260,
          delay: REVEAL_DELAY_MS,
          useNativeDriver: true,
        }).start();
      });
    return () => {
      cancelled = true;
      fill.stopAnimation();
    };
  }, [reveal, fill, durationMs]);

  // A full-width bar slid in from the left: transform-only, so it runs on the native thread.
  const translateX = fill.interpolate({ inputRange: [0, 1], outputRange: [-BAR_WIDTH, 0] });

  return (
    <View
      style={s.root}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('Opening your money…')}
      accessibilityState={{ busy: true }}
    >
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <View style={s.mark}>
        <Ionicons name="wallet" size={Math.round(STARTUP_MARK_SIZE * 0.53)} color="#FFFFFF" />
      </View>
      {/* Hung below the centred logo so the logo never moves. */}
      <Animated.View
        style={[s.below, { opacity: reveal, transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}
      >
        <Text style={s.name}>{t('Finance Tracker')}</Text>
        <View style={s.track}>
          <Animated.View style={[s.segment, { width: BAR_WIDTH, transform: [{ translateX }] }]} />
        </View>
        <Text style={s.caption}>{t('Opening your money…')}</Text>
      </Animated.View>
    </View>
  );
}

const styles = (c: Palette) => ({
  root: {
    flex: 1,
    backgroundColor: c.bg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  mark: {
    width: STARTUP_MARK_SIZE,
    height: STARTUP_MARK_SIZE,
    borderRadius: Math.round(STARTUP_MARK_SIZE * 0.295),
    backgroundColor: c.tint,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  below: {
    position: 'absolute' as const,
    top: '50%' as const,
    marginTop: STARTUP_MARK_SIZE / 2 + space.lg,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  name: { ...type.title3, color: c.ink },
  track: {
    width: BAR_WIDTH,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.well,
    overflow: 'hidden' as const,
  },
  segment: { height: 4, borderRadius: 2, backgroundColor: c.tint },
  caption: { ...type.footnote, color: c.ink2 },
});
