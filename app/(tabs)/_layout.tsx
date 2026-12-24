import React, { useState } from 'react';
import { Tabs, usePathname, useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFinance } from '@/src/context/FinanceContext';
import { Palette, radius, softShadow, space, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { SIDEBAR_WIDTH, useLayout } from '@/src/ui/layout';
import { Button, IconButton } from '@/src/ui/kit';
import { Sheet } from '@/src/ui/controls';
import { useOverlayOpen } from '@/src/ui/overlay';
import { displayName, t } from '@/src/i18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const NAV: {
  name: 'index' | 'accounts' | 'installments';
  href: string;
  match: string;
  tab: string;
  title: string;
  icon: IconName;
  iconOn: IconName;
}[] = [
  { name: 'index', href: '/', match: '/', tab: t('Home'), title: t('Home'), icon: 'home-outline', iconOn: 'home' },
  { name: 'accounts', href: '/accounts', match: '/accounts', tab: t('Money'), title: t('Money'), icon: 'wallet-outline', iconOn: 'wallet' },
  { name: 'installments', href: '/installments', match: '/installments', tab: t('Plans'), title: t('Monthly Plans'), icon: 'calendar-outline', iconOn: 'calendar' },
];

function cleanSpaceName(name?: string) {
  return displayName(name || 'Personal');
}

export default function TabLayout() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { hasSidebar } = useLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const { activeVault, vaultProfiles, switchVault } = useFinance();
  const overlayOpen = useOverlayOpen();
  const spaceName = cleanSpaceName(activeVault?.name);
  const showSpaceSwitcher = vaultProfiles.length > 1;
  const [showSpaces, setShowSpaces] = useState(false);

  const isActive = (match: string) =>
    match === '/' ? pathname === '/' || pathname === '/index' : pathname.startsWith(match);

  const SpaceButton = showSpaceSwitcher ? (
    <Pressable
      onPress={() => setShowSpaces(true)}
      accessibilityRole="button"
      accessibilityLabel={t('Space: {a}. Switch space', { a: spaceName })}
      hitSlop={6}
      style={({ pressed }) => [s.spacePill, pressed && { opacity: 0.7 }]}
    >
      <View style={[s.spaceDot, { backgroundColor: c.tint }]} />
      <Text style={s.spacePillText} numberOfLines={1}>
        {spaceName}
      </Text>
    </Pressable>
  ) : null;

  const tabBarHeight = (Platform.OS === 'web' ? 92 : 68 + insets.bottom);
  const fabBottom = tabBarHeight + space.md;

  return (
    <View style={[s.root, { flexDirection: hasSidebar ? 'row' : 'column' }]}>
      {hasSidebar && (
        <View style={s.sidebar}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, padding: space.md, gap: space.lg }}>
            <View style={s.brand}>
              <View style={s.brandMark}>
                <Ionicons name="wallet" size={18} color="#FFFFFF" />
              </View>
              <Text style={s.brandName}>{t('Finance Tracker')}</Text>
            </View>

            <Button label={t('Add entry')} icon="add" onPress={() => router.push('/modal')} full />
            <Button
              label={t('Add by voice')}
              icon="mic-outline"
              variant="secondary"
              onPress={() => router.push({ pathname: '/modal', params: { voice: '1' } })}
              full
            />

            <View style={{ gap: 2 }} accessibilityRole="tablist">
              {NAV.map((item) => {
                const on = isActive(item.match);
                return (
                  <Pressable
                    key={item.name}
                    onPress={() => router.push(item.href as never)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={({ pressed }) => [
                      s.navItem,
                      on && { backgroundColor: c.tintSoft },
                      pressed && !on && { backgroundColor: c.well },
                    ]}
                  >
                    <Ionicons name={on ? item.iconOn : item.icon} size={20} color={on ? c.tint : c.ink2} />
                    <Text style={[s.navText, on && { color: c.tint, fontWeight: '600' }]}>{item.title}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flex: 1 }} />

            {showSpaceSwitcher ? (
              <View style={{ gap: 2 }}>
                <Text style={s.sideHeading}>{t('Spaces')}</Text>
                {vaultProfiles.map((space_) => {
                  const on = activeVault?.id === space_.id;
                  return (
                    <Pressable
                      key={space_.id}
                      onPress={() => switchVault(space_.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={({ pressed }) => [s.navItem, pressed && { backgroundColor: c.well }]}
                    >
                      <View style={[s.spaceDot, { backgroundColor: on ? c.tint : c.border }]} />
                      <Text style={[s.navText, on && { color: c.ink, fontWeight: '600' }]} numberOfLines={1}>
                        {cleanSpaceName(space_.name)}
                      </Text>
                      {on ? <Ionicons name="checkmark" size={18} color={c.tint} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              style={({ pressed }) => [s.navItem, pressed && { backgroundColor: c.well }]}
            >
              <Ionicons name="settings-outline" size={20} color={c.ink2} />
              <Text style={s.navText}>{t('Settings')}</Text>
            </Pressable>
          </ScrollView>
        </View>
      )}

      <View style={{ flex: 1 }}>
        <Tabs
          screenOptions={{
            sceneStyle: { backgroundColor: c.bg },
            tabBarActiveTintColor: c.tint,
            tabBarInactiveTintColor: c.ink3,
            tabBarLabelStyle: { fontSize: 11, fontWeight: '600', lineHeight: 18, marginTop: 2, marginBottom: 0 },
            tabBarItemStyle: { paddingTop: 6, paddingBottom: 10, overflow: 'visible' },
            tabBarStyle: hasSidebar
              ? { display: 'none' }
              : {
                  backgroundColor: c.surface,
                  borderTopColor: c.separator,
                  borderTopWidth: 1,
                  height: tabBarHeight,
                  paddingTop: 6,
                  paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 14 : 8),
                  overflow: 'visible',
                },
            headerStyle: {
              backgroundColor: c.bg,
              borderBottomWidth: 0,
              elevation: 0,
              shadowOpacity: 0,
            },
            headerShadowVisible: false,
            headerTitleAlign: 'left',
            headerTitleStyle: { ...type.title1, color: c.ink },
            headerRight: () =>
              hasSidebar ? null : (
                <View style={s.headerActions}>
                  {SpaceButton}
                  <IconButton
                    icon="settings-outline"
                    label={t('Settings')}
                    onPress={() => router.push('/settings')}
                  />
                </View>
              ),
          }}
        >
          {NAV.map((item) => (
            <Tabs.Screen
              key={item.name}
              name={item.name}
              options={{
                title: hasSidebar ? item.title : item.tab,
                tabBarLabel: ({ color }) => (
                  <Text style={{ color, fontSize: 11, fontWeight: '600', lineHeight: 18, textAlign: 'center' }} numberOfLines={1}>
                    {item.tab}
                  </Text>
                ),
                tabBarIcon: ({ color, focused }) => (
                  <Ionicons name={focused ? item.iconOn : item.icon} size={23} color={String(color)} />
                ),
              }}
            />
          ))}
        </Tabs>

        {!hasSidebar && !overlayOpen ? (
          <>
            <Pressable
              onPress={() => router.push({ pathname: '/modal', params: { voice: '1' } })}
              accessibilityRole="button"
              accessibilityLabel={t('Add by voice')}
              style={({ pressed }) => [
                s.voiceFab,
                { bottom: fabBottom + 4, backgroundColor: c.surface, borderColor: c.border },
                softShadow(c),
                pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
              ]}
            >
              <Ionicons name="mic" size={22} color={c.tint} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/modal')}
              accessibilityRole="button"
              accessibilityLabel={t('Add entry')}
              style={({ pressed }) => [
                s.fab,
                { bottom: fabBottom, backgroundColor: c.tint },
                softShadow(c),
                pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
              ]}
            >
              <Ionicons name="add" size={28} color={c.onTint} />
            </Pressable>
          </>
        ) : null}
      </View>

      <Sheet visible={showSpaces} title={t('Switch space')} onClose={() => setShowSpaces(false)}>
        <View style={{ gap: 2, marginHorizontal: -space.sm }}>
          {vaultProfiles.map((space_) => {
            const on = activeVault?.id === space_.id;
            return (
              <Pressable
                key={space_.id}
                onPress={async () => {
                  setShowSpaces(false);
                  if (!on) await switchVault(space_.id);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [s.navItem, on && { backgroundColor: c.tintSoft }, pressed && !on && { backgroundColor: c.well }]}
              >
                <View style={[s.spaceDot, { backgroundColor: on ? c.tint : c.border }]} />
                <Text style={[s.navText, on && { color: c.ink, fontWeight: '600' }]} numberOfLines={1}>
                  {cleanSpaceName(space_.name)}
                </Text>
                {on ? <Ionicons name="checkmark" size={18} color={c.tint} /> : null}
              </Pressable>
            );
          })}
        </View>
        <Button
          variant="secondary"
          icon="settings-outline"
          label={t('Manage spaces')}
          onPress={() => {
            setShowSpaces(false);
            router.push('/settings');
          }}
        />
      </Sheet>
    </View>
  );
}

const styles = (c: Palette) => ({
  root: { flex: 1, backgroundColor: c.bg },
  sidebar: {
    width: SIDEBAR_WIDTH,
    backgroundColor: c.surfaceAlt,
    borderRightWidth: 1,
    borderRightColor: c.separator,
  },
  brand: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingHorizontal: 4, paddingTop: 8 },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: c.tint,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  brandName: { ...type.title3, color: c.ink },
  navItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
  navText: { ...type.callout, color: c.ink2, flex: 1 },
  sideHeading: { ...type.footnote, fontWeight: '600' as const, color: c.ink3, paddingHorizontal: 12, marginBottom: 4 },
  headerActions: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, marginRight: 16 },
  spacePill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    height: 36,
    maxWidth: 132,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  spaceDot: { width: 8, height: 8, borderRadius: 4 },
  spacePillText: { ...type.subhead, fontWeight: '600' as const, color: c.ink, flexShrink: 1 },
  fab: {
    position: 'absolute' as const,
    end: space.md,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  voiceFab: {
    position: 'absolute' as const,
    end: space.md + 56 + space.xs,
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
