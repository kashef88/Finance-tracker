import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, radius, space, type, useThemedStyles, usePalette } from '@/src/ui/theme';

type ToastFn = (message: string) => void;

const ToastContext = createContext<ToastFn>(() => {});

/** Short confirmation after a save, e.g. "Expense saved". */
export function useToast(): ToastFn {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<string | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<ToastFn>(
    (text) => {
      if (timer.current) clearTimeout(timer.current);
      setMessage(text);
      AccessibilityInfo.announceForAccessibility(text);
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setMessage(null));
      }, 2200);
    },
    [opacity]
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {message ? (
        <View pointerEvents="none" style={[s.wrap, { bottom: insets.bottom + 72 }]}>
          <Animated.View style={[s.toast, { opacity }]}>
            <Ionicons name="checkmark-circle" size={18} color={c.income} />
            <Text style={s.text} numberOfLines={2}>
              {message}
            </Text>
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = (c: Palette) => ({
  wrap: { position: 'absolute' as const, left: 0, right: 0, alignItems: 'center' as const, paddingHorizontal: space.md },
  toast: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.xs,
    maxWidth: 420,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: c.ink,
  },
  text: { ...type.subhead, fontWeight: '600' as const, color: c.bg, flexShrink: 1 },
});
