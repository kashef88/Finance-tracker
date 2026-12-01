import React, { useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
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
import Svg, { Circle, Ellipse, G } from 'react-native-svg';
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

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function Screen({
  children,
  onRefresh,
  contentStyle,
}: {
  children: React.ReactNode;
  onRefresh?: () => Promise<void>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const c = usePalette();
  const { gutter, contentWidth } = useLayout();
  const [refreshing, setRefreshing] = useState(false);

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
        paddingTop: space.md,
        paddingBottom: space.xxl,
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
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} accessibilityRole="header">
            {title}
          </Text>
          {detail ? <Text style={s.detail}>{detail}</Text> : null}
        </View>
        {action ? <View style={{ flexShrink: 0 }}>{action}</View> : null}
      </View>
      {children}
    </View>
  );
}

const sectionStyles = (c: Palette) => ({
  head: {
    flexDirection: 'row' as const,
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
/* Guilloche + Note hero                                               */
/* ------------------------------------------------------------------ */

/** Fine-line security-print rosette. Only ever sits behind a headline figure. */
export function Guilloche({ color, size = 260 }: { color: string; size?: number }) {
  const rings = [44, 38, 32, 26];
  const petals = [0, 30, 60, 90, 120, 150];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" pointerEvents="none">
      <G fill="none" stroke={color} strokeWidth={0.35}>
        {rings.map((r) => (
          <Circle key={r} cx={50} cy={50} r={r} />
        ))}
        {petals.map((a) => (
          <Ellipse key={a} cx={50} cy={50} rx={46} ry={13} transform={`rotate(${a} 50 50)`} />
        ))}
        {petals.map((a) => (
          <Ellipse key={`i${a}`} cx={50} cy={50} rx={30} ry={8} transform={`rotate(${a + 15} 50 50)`} />
        ))}
      </G>
    </Svg>
  );
}

/**
 * The one dominant figure of a screen, printed on a tinted note field.
 * `bg` defaults to the note green; pass a noteArt hue for other screens.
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
  // adjustsFontSizeToFit is a no-op on web, so step the size down by length.
  const base = isCompact ? 36 : 44;
  const fit = hasSidebar ? 22 : 13;
  const fontSize = value.length > fit ? Math.max(26, Math.floor((base * fit) / value.length)) : base;
  return (
    <View style={[s.note, { backgroundColor: bg ?? c.note }]}>
      <View style={s.rosette} pointerEvents="none">
        <Guilloche color={c.noteLine} size={300} />
      </View>
      <View style={s.topRow}>
        <Text style={s.label}>{label}</Text>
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
    borderRadius: radius.xl,
    padding: space.lg,
    paddingTop: space.lg,
    overflow: 'hidden' as const,
  },
  rosette: { position: 'absolute' as const, right: -90, top: -80 },
  topRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: space.sm,
    flexWrap: 'wrap' as const,
  },
  label: { ...type.callout, color: c.noteInk2 },
  value: { ...type.display, ...tabular, color: c.noteInk, marginTop: space.xs },
  stats: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    marginTop: space.lg,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: c.noteLine,
    rowGap: space.sm,
  },
});

/** A figure inside the note field's stat row. */
export function NoteStat({ label, value, color }: { label: string; value: string; color?: string }) {
  const c = usePalette();
  return (
    <View style={{ flexGrow: 1, flexBasis: 96, paddingRight: space.sm }}>
      <Text style={{ ...type.footnote, color: c.noteInk2 }} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={{ ...type.title3, ...tabular, color: color ?? c.noteInk, marginTop: 2 }}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >
        {value}
      </Text>
    </View>
  );
}

/** Small pill on a note field. */
export function NoteBadge({ label, icon }: { label: string; icon?: IconName }) {
  const c = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: 'rgba(255,255,255,0.14)',
        borderRadius: radius.pill,
        paddingHorizontal: 10,
        paddingVertical: 5,
      }}
    >
      {icon ? <Ionicons name={icon} size={13} color={c.noteInk} /> : null}
      <Text style={{ ...type.caption, color: c.noteInk }}>{label}</Text>
    </View>
  );
}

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
        <Text style={s.title} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[s.subtitle, subtitleColor ? { color: subtitleColor } : null]} numberOfLines={1}>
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
      {onPress && !action ? <Ionicons name="chevron-forward" size={18} color={c.ink3} /> : null}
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
        full && { alignSelf: 'stretch' },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Ionicons name={icon} size={size === 'sm' ? 16 : 19} color={fg} />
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
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Horizontally scrolling filter chips; bleeds to the screen edge so nothing looks clipped. */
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
  const { gutter } = useLayout();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -gutter, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: gutter, gap: space.xs }}
    >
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
    </ScrollView>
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
  ...props
}: TextInputProps & { label?: string; hint?: string; inputStyle?: StyleProp<TextStyle> }) {
  const c = usePalette();
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      {label ? <Text style={{ ...type.footnote, fontWeight: '600', color: c.ink2 }}>{label}</Text> : null}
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
          },
          inputStyle,
        ]}
        {...props}
      />
      {hint ? <Text style={{ ...type.caption, color: c.ink3 }}>{hint}</Text> : null}
    </View>
  );
}

/** Wrapping choice chips (category, account, provider pickers). */
export function ChoiceChips<T extends string>({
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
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
              paddingHorizontal: 14,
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
