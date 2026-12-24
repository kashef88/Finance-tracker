import React, { useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  Platform,
  Pressable,
  PressableProps,
  RefreshControl,
  ScrollView,
  StyleProp,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  MoneyKind,
  Palette,
  kindColors,
  radius,
  space,
  tabular,
  type,
  usePalette,
  useThemedStyles,
} from './theme';
import { columnsFor, useLayout } from './layout';
import { dirIcon, isRTL } from '@/src/i18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function Screen({
  children,
  onRefresh,
  contentStyle,
  clearFabs = false,
}: {
  children: React.ReactNode;
  onRefresh?: () => Promise<void>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Tab screens keep the last row fully visible above the tab bar. */
  clearFabs?: boolean;
}) {
  const c = usePalette();
  const { gutter, contentWidth, hasSidebar } = useLayout();
  const [refreshing, setRefreshing] = useState(false);
  // The tab scene already ends above the tab bar. Keep a little end padding so
  // the last row can scroll fully above that bar.
  const fabPad = !hasSidebar && clearFabs ? 28 : 0;

  const handleRefresh = onRefresh
    ? async () => {
        setRefreshing(true);
        try {
          await onRefresh();
        } finally {
          setRefreshing(false);
        }
      }
    : undefined;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{
        paddingHorizontal: gutter,
        paddingTop: space.sm,
        paddingBottom: space.xxl + fabPad,
        alignItems: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={
        handleRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={c.tint} />
        ) : undefined
      }
    >
      <View style={[{ width: contentWidth, gap: space.xl }, contentStyle]}>{children}</View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Grid: columns sized from the width it actually receives             */
/* ------------------------------------------------------------------ */

export function Grid({
  children,
  min = 320,
  max = 3,
  gap = space.md,
}: {
  children: React.ReactNode;
  min?: number;
  max?: number;
  gap?: number;
}) {
  const [w, setW] = useState(0);
  const cols = w ? columnsFor(w, min, max) : 1;
  const itemW = w ? Math.floor((w - gap * (cols - 1)) / cols) : undefined;
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}
    >
      {items.map((child, i) => (
        <View key={i} style={{ width: itemW ?? '100%' }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** Two areas side by side when there is room, stacked otherwise. */
export function Split({
  children,
  min = 360,
  ratio = [1, 1],
}: {
  children: [React.ReactNode, React.ReactNode];
  min?: number;
  ratio?: [number, number];
}) {
  const [w, setW] = useState(0);
  const side = w >= min * 2 + space.lg;
  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={{ flexDirection: side ? 'row' : 'column', gap: side ? space.lg : space.xl, alignItems: 'flex-start' }}
    >
      <View style={side ? { flex: ratio[0], minWidth: 0 } : { width: '100%' }}>{children[0]}</View>
      <View style={side ? { flex: ratio[1], minWidth: 0 } : { width: '100%' }}>{children[1]}</View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

export function Section({
  title,
  detail,
  action,
  children,
  style,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useThemedStyles(sectionStyles);
  return (
    <View style={[{ gap: space.sm }, style]}>
      <View style={s.head}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 120 }}>
          <Text style={s.title} accessibilityRole="header">
            {title}
          </Text>
          {detail ? <Text style={s.detail}>{detail}</Text> : null}
        </View>
        {action ? <View style={{ flexShrink: 0, maxWidth: '100%' }}>{action}</View> : null}
      </View>
      {children}
    </View>
  );
}

const sectionStyles = (c: Palette) => ({
  head: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    paddingHorizontal: 2,
    minHeight: 36,
  },
  title: { ...type.title2, color: c.ink },
  detail: { ...type.footnote, color: c.ink3, marginTop: 2 },
});

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

/** Flat grouped surface. Never nest one Card inside another. */
export function Card({
  children,
  style,
  padded = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const c = usePalette();
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: c.separator,
          overflow: 'hidden',
        },
        padded && { padding: space.md },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const c = usePalette();
  return <View style={{ height: 1, backgroundColor: c.separator, marginLeft: inset }} />;
}

/* ------------------------------------------------------------------ */
/* Balance Hero Strip (Transit Timetable enamel card + inset KPIs)     */
/* ------------------------------------------------------------------ */

/**
 * The screen's primary headline figure set on a crisp alabaster enamel card
 * with inset KPI wells beneath.
 */
export function NoteHero({
  label,
  value,
  valueColor,
  badge,
  children,
  bg,
  footer,
}: {
  label: string;
  value: string;
  valueColor?: string;
  badge?: React.ReactNode;
  children?: React.ReactNode;
  bg?: string;
  footer?: React.ReactNode;
}) {
  const c = usePalette();
  const { isCompact, hasSidebar } = useLayout();
  const s = useThemedStyles(heroStyles);
  const base = isCompact ? 34 : 42;
  const fit = hasSidebar ? 22 : 13;
  const fontSize = value.length > fit ? Math.max(26, Math.floor((base * fit) / value.length)) : base;
  const accent = bg ?? c.tint;
  return (
    <View style={s.note}>
      <View style={s.topRow}>
        <View style={s.labelRow}>
          <View style={[s.labelDot, { backgroundColor: accent }]} />
          <Text style={s.label}>{label}</Text>
        </View>
        {badge}
      </View>
      <Text
        style={[s.value, { fontSize }, valueColor ? { color: valueColor } : null]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        accessibilityRole="header"
      >
        {value}
      </Text>
      {children ? <View style={s.stats}>{children}</View> : null}
      {footer}
    </View>
  );
}

const heroStyles = (c: Palette) => ({
  note: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.separator,
    padding: space.md,
    overflow: 'hidden' as const,
  },
  topRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.sm,
    flexWrap: 'wrap' as const,
  },
  labelRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  labelDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  label: { ...type.callout, color: c.ink2 },
  value: { ...type.display, ...tabular, color: c.ink, marginTop: space.xs },
  stats: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    marginTop: space.md,
    gap: space.xs,
  },
});

/** Inset KPI well inside the hero strip. */
export function NoteStat({ label, value, color }: { label: string; value: string; color?: string }) {
  const c = usePalette();
  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: 88,
        minWidth: 0,
        backgroundColor: c.well,
        borderRadius: radius.md - 2,
        paddingHorizontal: 8,
        paddingVertical: 10,
      }}
    >
      <Text style={{ ...type.caption, color: c.ink2 }} numberOfLines={2}>
        {label}
      </Text>
      <Text
        style={{
          ...type.bodyStrong,
          ...tabular,
          fontWeight: '700',
          color: color ?? c.ink,
          marginTop: 2,
          fontSize: value.length > 11 ? 12 : 15,
        }}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
      >
        {value}
      </Text>
    </View>
  );
}

/** Status pill on the hero strip. */
export function NoteBadge({ label, icon }: { label: string; icon?: IconName }) {
  const c = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: c.tintSoft,
        borderRadius: radius.sm,
        paddingHorizontal: 10,
        paddingVertical: 5,
      }}
    >
      {icon ? <Ionicons name={icon} size={13} color={c.tint} /> : null}
      <Text style={{ ...type.caption, color: c.tint }}>{label}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Obsidian Departure Board (signature Transit Timetable component)    */
/* ------------------------------------------------------------------ */

export function DepartureBoard({
  title,
  countLabel,
  children,
  footer,
}: {
  title: string;
  countLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const s = useThemedStyles(boardStyles);
  return (
    <View style={s.board}>
      <View style={s.head}>
        <Text style={s.title} accessibilityRole="header">
          {title}
        </Text>
        {countLabel ? <Text style={s.count}>{countLabel}</Text> : null}
      </View>
      <View>{children}</View>
      {footer}
    </View>
  );
}

export function DepartureRow({
  badgeLabel,
  badgeTone,
  title,
  subtitle,
  amount,
  amountColor,
  actionLabel,
  actionLoading,
  onAction,
  onPress,
  first,
}: {
  badgeLabel: string;
  badgeTone: 'urgent' | 'soon' | 'normal' | 'income';
  title: string;
  subtitle: string;
  amount: string;
  amountColor?: string;
  actionLabel?: string;
  actionLoading?: boolean;
  onAction?: () => void;
  onPress?: () => void;
  first?: boolean;
}) {
  const c = usePalette();
  const s = useThemedStyles(boardStyles);
  const badgeBg =
    badgeTone === 'urgent'
      ? '#E11D48'
      : badgeTone === 'soon'
      ? '#D97706'
      : badgeTone === 'income'
      ? '#059669'
      : c.boardSurface;
  const badgeFg = badgeTone === 'normal' ? '#CBD5E1' : '#FFFFFF';

  return (
    <View style={[s.row, !first && s.rule]}>
      <View style={s.rowTop}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          style={({ pressed }) => [s.rowMain, onPress && pressed && { opacity: 0.72 }]}
        >
          <View style={[s.badge, { backgroundColor: badgeBg }]}>
            <Text style={[s.badgeText, { color: badgeFg }]} numberOfLines={1}>
              {badgeLabel}
            </Text>
          </View>
          <Text
            style={[s.rowTitle, s.mid, isRTL() ? { writingDirection: 'rtl', textAlign: 'right' } : null]}
            numberOfLines={2}
          >
            {title}
          </Text>
        </Pressable>
      </View>
      <View style={s.rowBottom}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          style={({ pressed }) => [s.mid, onPress && pressed && { opacity: 0.72 }]}
        >
          <Text
            style={[s.rowSub, isRTL() ? { writingDirection: 'rtl', textAlign: 'right' } : null]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        </Pressable>
        <View style={s.right}>
          <Text style={[s.amount, amountColor ? { color: amountColor } : null]} numberOfLines={1}>
            {amount}
          </Text>
          {onAction && actionLabel ? (
            <Pressable
              onPress={onAction}
              disabled={actionLoading}
              accessibilityRole="button"
              hitSlop={6}
              style={({ pressed }) => [
                s.payBtn,
                badgeTone === 'income' && { backgroundColor: 'rgba(52,211,153,0.18)' },
                pressed && { opacity: 0.72 },
              ]}
            >
              {actionLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[s.payBtnText, badgeTone === 'income' && { color: '#6EE7B7' }]}>
                  {actionLabel}
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const boardStyles = (c: Palette) => ({
  board: {
    backgroundColor: c.board,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  head: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: space.xs,
  },
  title: { ...type.title3, color: c.boardInk },
  count: { ...type.caption, ...tabular, color: c.boardInk2, letterSpacing: 0.4 },
  row: {
    gap: 6,
    paddingVertical: 10,
    minHeight: 60,
  },
  rowTop: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  rowBottom: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
  },
  rule: { borderTopWidth: 1, borderTopColor: c.boardLine },
  badge: {
    minWidth: 66,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    flexShrink: 0,
  },
  badgeText: { fontSize: 11, fontWeight: '700' as const, ...tabular, letterSpacing: 0.2 },
  mid: { flex: 1, minWidth: 0 },
  rowTitle: { ...type.bodyStrong, color: c.boardInk },
  rowSub: { ...type.caption, ...tabular, color: c.boardInk2, marginTop: 2, fontWeight: '400' as const },
  right: { alignItems: 'flex-end' as const, gap: 6, flexShrink: 0, maxWidth: '46%' as const },
  amount: { ...type.bodyStrong, ...tabular, fontWeight: '700' as const, color: c.boardInk, flexShrink: 0 },
  payBtn: {
    backgroundColor: c.boardSurface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    minHeight: 28,
    justifyContent: 'center' as const,
  },
  payBtnText: { fontSize: 12, fontWeight: '600' as const, color: '#E2E8F0' },
});

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

/** Leading tile in the colour of the money's kind. */
export function KindTile({ kind, icon, size = 40 }: { kind: MoneyKind; icon: IconName; size?: number }) {
  const c = usePalette();
  const k = kindColors(c, kind);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        backgroundColor: k.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name={icon} size={size * 0.5} color={k.fg} />
    </View>
  );
}

export function Row({
  leading,
  title,
  subtitle,
  subtitleColor,
  trailing,
  trailingSub,
  trailingColor,
  onPress,
  action,
  first,
  accessibilityLabel,
}: {
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  subtitleColor?: string;
  trailing?: string;
  trailingSub?: string;
  trailingColor?: string;
  onPress?: () => void;
  action?: React.ReactNode;
  first?: boolean;
  accessibilityLabel?: string;
}) {
  const c = usePalette();
  const s = useThemedStyles(rowStyles);
  const body = (
    <View style={[s.row, !first && s.rule]}>
      {leading}
      <View style={s.center}>
        <Text
          style={[s.title, isRTL() ? { writingDirection: 'rtl', textAlign: 'right' } : null]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[
              s.subtitle,
              subtitleColor ? { color: subtitleColor } : null,
              isRTL() ? { writingDirection: 'rtl', textAlign: 'right' } : null,
            ]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing || action ? (
        <View style={s.right}>
          {trailing ? (
            <Text style={[s.amount, { color: trailingColor ?? c.ink }]} numberOfLines={1}>
              {trailing}
            </Text>
          ) : null}
          {trailingSub ? <Text style={s.amountSub}>{trailingSub}</Text> : null}
          {action}
        </View>
      ) : null}
      {onPress && !action ? <Ionicons name={dirIcon('chevron-forward')} size={18} color={c.ink3} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => pressed && { backgroundColor: c.well }}
    >
      {body}
    </Pressable>
  );
}

const rowStyles = (c: Palette) => ({
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  rule: { borderTopWidth: 1, borderTopColor: c.separator },
  center: { flex: 1, minWidth: 0 },
  title: { ...type.bodyStrong, color: c.ink },
  subtitle: { ...type.footnote, ...tabular, color: c.ink3, marginTop: 2 },
  right: { alignItems: 'flex-end' as const, gap: 6, flexShrink: 0, maxWidth: '48%' as const },
  amount: { ...type.bodyStrong, ...tabular },
  amountSub: { ...type.caption, ...tabular, color: c.ink3 },
});

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'secondary' | 'plain' | 'danger' | 'income';

export function Button({
  label,
  icon,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  loading,
  full,
  color,
  style,
  accessibilityLabel,
}: {
  label: string;
  icon?: IconName;
  onPress?: PressableProps['onPress'];
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const c = usePalette();
  const solid =
    variant === 'primary'
      ? color ?? c.tint
      : variant === 'danger'
      ? c.due
      : variant === 'income'
      ? c.income
      : undefined;
  const bg = solid ?? (variant === 'secondary' ? c.tintSoft : 'transparent');
  const fg = solid
    ? c.scheme === 'dark'
      ? c.bg
      : '#FFFFFF'
    : color ?? c.tint;
  const h = size === 'sm' ? 40 : size === 'lg' ? 52 : 46;
  const font: TextStyle = size === 'sm' ? { fontSize: 14, fontWeight: '600' } : { fontSize: 16, fontWeight: '600' };

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || loading) }}
      hitSlop={size === 'sm' ? 4 : 1}
      style={({ pressed }) => [
        {
          minHeight: h,
          borderRadius: size === 'sm' ? radius.sm + 2 : radius.md,
          backgroundColor: bg,
          paddingHorizontal: size === 'sm' ? 12 : 18,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        full && { alignSelf: 'stretch', width: '100%' },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Ionicons name={dirIcon(icon)} size={size === 'sm' ? 16 : 19} color={fg} />
      ) : null}
      <Text style={[font, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  variant = 'primary',
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  variant?: 'primary' | 'plain';
}) {
  const c = usePalette();
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: primary ? c.tint : 'transparent',
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Ionicons name={icon} size={22} color={primary ? (c.scheme === 'dark' ? c.bg : '#FFFFFF') : c.tint} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control + filter chips                                    */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const c = usePalette();
  return (
    <View
      accessibilityRole="tablist"
      style={[
        { flexDirection: 'row', backgroundColor: c.well, borderRadius: radius.md, padding: 3, gap: 3, minHeight: 46 },
        style,
      ]}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{
              flex: 1,
              minHeight: 40,
              borderRadius: radius.sm + 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 6,
              backgroundColor: on ? c.surface : 'transparent',
              ...(on
                ? {
                    shadowColor: c.shadow,
                    shadowOpacity: 0.08,
                    shadowRadius: 4,
                    shadowOffset: { width: 0, height: 1 },
                    elevation: 1,
                  }
                : null),
            }}
          >
            <Text
              style={{ ...type.subhead, fontWeight: on ? '600' : '500', color: on ? c.ink : c.ink2 }}
              numberOfLines={2}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Filter chips wrap onto the next line so the last chip stays fully visible. */
export function ChipRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityLabel={o.count !== undefined ? `${o.label}, ${o.count}` : o.label}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{
              minHeight: 44,
              paddingHorizontal: 14,
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              backgroundColor: on ? c.ink : c.surface,
              borderWidth: 1,
              borderColor: on ? c.ink : c.border,
            }}
          >
            <Text style={{ ...type.subhead, fontWeight: '600', color: on ? c.bg : c.ink2 }}>{o.label}</Text>
            {o.count !== undefined ? (
              <Text style={{ ...type.caption, ...tabular, color: on ? c.bg : c.ink3 }}>{o.count}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Meters, pills, empty state, fields                                  */
/* ------------------------------------------------------------------ */

/**
 * Progress drawn to true length: pass `span` (e.g. term in months) and the
 * longest span on screen as `maxSpan`, so a 24-month loan draws twice as long
 * as a 12-month plan.
 */
export function Meter({
  value,
  color,
  span,
  maxSpan,
  height = 8,
}: {
  value: number; // 0..1 of its own track
  color: string;
  span?: number;
  maxSpan?: number;
  height?: number;
}) {
  const c = usePalette();
  const trackPct = span && maxSpan ? Math.max(0.15, Math.min(1, span / maxSpan)) : 1;
  const v = Math.max(0, Math.min(1, value));
  return (
    <View style={{ width: `${trackPct * 100}%`, height, borderRadius: height, backgroundColor: c.well, overflow: 'hidden' }}>
      <View style={{ width: `${v * 100}%`, height, borderRadius: height, backgroundColor: color }} />
    </View>
  );
}

/** Stacked segments of one bar (e.g. card: bill / new / held by plans). */
export function StackBar({
  parts,
  total,
  height = 8,
}: {
  parts: { value: number; color: string }[];
  total: number;
  height?: number;
}) {
  const c = usePalette();
  const t = Math.max(1, total);
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height, backgroundColor: c.well, overflow: 'hidden', gap: 2 }}>
      {parts
        .filter((p) => p.value > 0)
        .map((p, i) => (
          <View key={i} style={{ width: `${Math.min(100, (p.value / t) * 100)}%`, backgroundColor: p.color }} />
        ))}
    </View>
  );
}

export function Pill({ label, kind = 'neutral', icon }: { label: string; kind?: MoneyKind; icon?: IconName }) {
  const c = usePalette();
  const k = kindColors(c, kind);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 4,
        backgroundColor: k.bg,
        borderRadius: radius.pill,
        paddingHorizontal: 9,
        paddingVertical: 3,
      }}
    >
      {icon ? <Ionicons name={icon} size={12} color={k.fg} /> : null}
      <Text style={{ ...type.caption, fontWeight: '600', color: k.fg }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xl, paddingHorizontal: space.lg, gap: space.xs }}>
      <Ionicons name={icon} size={32} color={c.ink3} />
      <Text style={{ ...type.bodyStrong, color: c.ink, textAlign: 'center' }}>{title}</Text>
      {body ? <Text style={{ ...type.subhead, color: c.ink3, textAlign: 'center', maxWidth: 340 }}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </View>
  );
}

export function Field({
  label,
  hint,
  style,
  inputStyle,
  labelLines,
  slot = 'all',
  ...props
}: TextInputProps & {
  label?: string;
  hint?: string;
  inputStyle?: StyleProp<TextStyle>;
  labelLines?: number;
  /** Used by paired rows so labels, inputs, and hints stay on the same lines. */
  slot?: 'all' | 'label' | 'control' | 'hint';
}) {
  const c = usePalette();
  const rtl = isRTL();
  const numeric =
    props.keyboardType === 'numeric' ||
    props.keyboardType === 'number-pad' ||
    props.keyboardType === 'decimal-pad' ||
    props.keyboardType === 'phone-pad';
  const labelNode = label ? (
    <Text
      style={{
        ...type.footnote,
        fontWeight: '600',
        color: c.ink2,
        textAlign: rtl ? 'right' : 'left',
      }}
      numberOfLines={labelLines}
    >
      {label}
    </Text>
  ) : null;
  const inputNode = (
    <TextInput
      placeholderTextColor={c.ink3}
      selectionColor={c.tint}
      style={[
        {
          ...type.body,
          color: c.ink,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: radius.md,
          paddingHorizontal: 14,
          paddingVertical: 12,
          minHeight: 48,
          textAlign: rtl && !numeric ? 'right' : 'left',
          writingDirection: rtl && !numeric ? 'rtl' : 'ltr',
          ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', direction: rtl && !numeric ? 'rtl' : 'ltr' } as object) : null),
        },
        inputStyle,
      ]}
      {...props}
    />
  );
  const hintNode = hint ? (
    <Text style={{ ...type.caption, color: c.ink3, textAlign: rtl ? 'right' : 'left', writingDirection: rtl ? 'rtl' : 'ltr' }}>
      {hint}
    </Text>
  ) : null;
  if (slot === 'label') return labelNode ?? <View />;
  if (slot === 'control') return inputNode;
  if (slot === 'hint') return hintNode ?? <View />;
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      {labelNode}
      {inputNode}
      {hintNode}
    </View>
  );
}

/** Wrapping choice chips (category, account, provider pickers). */
export function ChoiceChips<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; sub?: string }[];
  value: T | null | undefined;
  onChange: (v: T) => void;
}) {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{
              minHeight: 44,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: on ? c.tint : c.border,
              backgroundColor: on ? c.tintSoft : c.surface,
              justifyContent: 'center',
              maxWidth: '100%',
            }}
          >
            <Text style={{ ...type.subhead, fontWeight: '600', color: on ? c.tint : c.ink }} numberOfLines={1}>
              {o.label}
            </Text>
            {o.sub ? (
              <Text style={{ ...type.caption, ...tabular, color: on ? c.tint : c.ink3 }} numberOfLines={1}>
                {o.sub}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Label/value pair for detail grids. */
export function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  const c = usePalette();
  return (
    <View style={{ flexGrow: 1, flexBasis: 120, minWidth: 0 }}>
      <Text style={{ ...type.footnote, color: c.ink3 }} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={{ ...type.title3, ...tabular, color: color ?? c.ink, marginTop: 2 }}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >
        {value}
      </Text>
    </View>
  );
}
