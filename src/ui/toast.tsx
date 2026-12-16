import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, radius, space, type, useThemedStyles, usePalette } from '@/src/ui/theme';
import { t } from '@/src/i18n';

type ToastOptions = {
  /** Shows an Undo button; runs this when tapped. The toast then stays up longer. */
  undo?: () => Promise<void> | void;
};
type ToastFn = (message: string, options?: ToastOptions) => void;

const ToastContext = createContext<ToastFn>(() => {});

/** Short confirmation after a save, e.g. "Expense saved", optionally with Undo. */
export function useToast(): ToastFn {
  return useContext(ToastContext);
}

const PLAIN_MS = 2200;
const UNDO_MS = 6000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ message: string; undo?: ToastOptions['undo']; failed?: boolean } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setToast(null));
  }, [opacity]);

  const show = useCallback<ToastFn>(
    (text, options) => {
      if (timer.current) clearTimeout(timer.current);
      setUndoing(false);
      setToast({ message: text, undo: options?.undo });
      AccessibilityInfo.announceForAccessibility(options?.undo ? `${text}. ${t('Undo available')}` : text);
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
      timer.current = setTimeout(hide, options?.undo ? UNDO_MS : PLAIN_MS);
    },
    [opacity, hide]
  );

  const runUndo = async () => {
    const action = toast?.undo;
    if (!action || undoing) return;
    if (timer.current) clearTimeout(timer.current);
    setUndoing(true);
    try {
      await action();
      show(t('Undone'));
    } catch {
      setToast({ message: t('Could not undo that'), failed: true });
      timer.current = setTimeout(hide, PLAIN_MS);
    } finally {
      setUndoing(false);
    }
  };

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={[s.wrap, { bottom: insets.bottom + 72 }]}>
          <Animated.View style={[s.toast, { opacity }]} pointerEvents={toast.undo ? 'auto' : 'none'}>
            <Ionicons
              name={toast.failed ? 'alert-circle' : 'checkmark-circle'}
              size={18}
              color={toast.failed ? c.due : c.income}
            />
            <Text style={s.text} numberOfLines={2}>
              {toast.message}
            </Text>
            {toast.undo ? (
              <Pressable
                onPress={runUndo}
                disabled={undoing}
                accessibilityRole="button"
                accessibilityLabel={t('Undo')}
                hitSlop={10}
                style={({ pressed }) => [s.undo, (pressed || undoing) && { opacity: 0.6 }]}
              >
                <Text style={s.undoText}>{t('Undo')}</Text>
              </Pressable>
            ) : null}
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
    maxWidth: 460,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: c.ink,
  },
  text: { ...type.subhead, fontWeight: '600' as const, color: c.bg, flexShrink: 1 },
  undo: { paddingHorizontal: space.xs, minHeight: 32, justifyContent: 'center' as const, marginStart: space.xxs },
  // Toast sits on the ink colour, so the action uses the background colour for contrast in both themes.
  undoText: { ...type.subhead, fontWeight: '700' as const, color: c.bg, textDecorationLine: 'underline' as const },
});
