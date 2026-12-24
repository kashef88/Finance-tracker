import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatDayLabel, shiftDaysYMD, todayYMD } from '@/src/utils/format';
import { IconButton } from '@/src/ui/kit';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { dirIcon, t } from '@/src/i18n';
import { useHideFabsWhileVisible } from '@/src/ui/overlay';
import { SheetScroll } from '@/src/ui/sheetScroll';
import { useLayout } from '@/src/ui/layout';

/** Centered dialog sheet with a title and close button. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const s = useThemedStyles(styles);
  const { height } = useLayout();
  useHideFabsWhileVisible(visible);
  const [headH, setHeadH] = useState(64);
  const [footH, setFootH] = useState(footer ? 72 : 0);
  const sheetMax = Math.min(Math.round(height * 0.96), Math.max(320, height - space.md * 2));
  // Keep the scroll area inside the sheet's max height, above the pinned actions.
  // Do not size it from the sheet's current height: that height shrinks with the scroll area.
  const scrollMax = Math.max(160, sheetMax - headH - (footer ? footH : 0) - 6);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <Pressable style={s.fill} onPress={onClose} accessibilityLabel={t('Close')} />
        <View style={[s.sheet, { maxHeight: sheetMax, flexDirection: 'column' }]}>
          <View
            style={[s.headPad, { flexShrink: 0 }]}
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== headH) setHeadH(h);
            }}
          >
            <View style={s.head}>
              <Text style={s.title} accessibilityRole="header" numberOfLines={2}>
                {title}
              </Text>
              <IconButton icon="close" variant="plain" label={t('Close')} onPress={onClose} />
            </View>
          </View>
          <SheetScroll
            maxHeight={scrollMax}
            contentContainerStyle={[s.inner, footer ? { paddingBottom: space.xxl } : null]}
          >
            {children}
          </SheetScroll>
          {footer ? (
            <View
              style={[s.foot, { flexShrink: 0 }]}
              onLayout={(e) => {
                const h = Math.round(e.nativeEvent.layout.height);
                if (h > 0 && h !== footH) setFootH(h);
              }}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Day picker without a native dependency: step back/forward a day, with a
 * quick jump to today. Future dates are blocked unless `allowFuture`.
 */
export function DateStepper({
  label = t('Date'),
  value,
  onChange,
  allowFuture = false,
}: {
  label?: string;
  value: string;
  onChange: (ymd: string) => void;
  allowFuture?: boolean;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const today = todayYMD();
  const canGoForward = allowFuture || value < today;

  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.stepper}>
        <Pressable
          onPress={() => onChange(shiftDaysYMD(value, -1))}
          accessibilityRole="button"
          accessibilityLabel={t('Previous day')}
          hitSlop={6}
          style={({ pressed }) => [s.stepBtn, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name={dirIcon('chevron-back')} size={20} color={c.ink} />
        </Pressable>
        <View style={s.stepMid} accessibilityLiveRegion="polite">
          <Ionicons name="calendar-outline" size={16} color={c.ink2} />
          <Text style={s.stepText}>{formatDayLabel(value)}</Text>
        </View>
        <Pressable
          onPress={() => canGoForward && onChange(shiftDaysYMD(value, 1))}
          disabled={!canGoForward}
          accessibilityRole="button"
          accessibilityLabel={t('Next day')}
          accessibilityState={{ disabled: !canGoForward }}
          hitSlop={6}
          style={({ pressed }) => [s.stepBtn, !canGoForward && { opacity: 0.3 }, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name={dirIcon('chevron-forward')} size={20} color={c.ink} />
        </Pressable>
        {value !== today ? (
          <Pressable
            onPress={() => onChange(today)}
            accessibilityRole="button"
            hitSlop={6}
            style={({ pressed }) => [s.todayBtn, pressed && { opacity: 0.6 }]}
          >
            <Text style={s.todayText}>{t('Today')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = (c: Palette) => ({
  fill: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 },
  backdrop: {
    flex: 1,
    backgroundColor: c.overlay,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    padding: space.md,
  },
  sheet: {
    width: '100%' as const,
    maxWidth: 520,
    maxHeight: '94%' as const,
    backgroundColor: c.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: c.separator,
    overflow: 'hidden' as const,
  },
  inner: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md },
  headPad: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  foot: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: c.separator,
  },
  head: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.sm,
    marginRight: -space.xs,
  },
  title: { ...type.title2, color: c.ink, flex: 1 },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  stepper: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.xs,
    minHeight: 48,
    paddingHorizontal: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  stepBtn: { width: 44, height: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  stepMid: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
  },
  stepText: { ...type.bodyStrong, ...tabular, color: c.ink },
  todayBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: c.tintSoft,
    justifyContent: 'center' as const,
    marginRight: 4,
  },
  todayText: { ...type.subhead, fontWeight: '600' as const, color: c.tint },
});
