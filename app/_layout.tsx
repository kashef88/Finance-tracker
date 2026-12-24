import { useFonts } from "expo-font";
import {
  DarkTheme,
  DefaultTheme,
  LocaleProvider,
  Stack,
  ThemeProvider,
  router,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import {
  AppState,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import "react-native-reanimated";

import { FinanceProvider, useFinance } from "@/src/context/FinanceContext";
import {
  Palette,
  radius,
  space,
  type,
  usePalette,
  useThemedStyles,
} from "@/src/ui/theme";
import { Button } from "@/src/ui/kit";
import { AppearanceProvider } from "@/src/ui/appearance";
import { OverlayProvider } from "@/src/ui/overlay";
import { ToastProvider } from "@/src/ui/toast";
import { STARTUP_SCREEN_MS, StartupScreen } from "@/src/ui/StartupScreen";
import { OnboardingFlow } from "@/src/components/OnboardingFlow";
import { alignLayoutDirection, isRTL, t } from "@/src/i18n";
import { subscribeToReminderTaps } from "@/src/services/systemService";
import { runAutoBackup } from "@/src/services/autoBackup";

export { ErrorBoundary } from "expo-router";

export const unstable_settings = {
  anchor: "(tabs)",
};

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
  });

  // Arabic needs right-to-left layout; line it up once if it doesn't match.
  useEffect(() => {
    alignLayoutDirection().catch(() => {});
  }, []);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <AppearanceProvider>
      <FinanceProvider>
        <ToastProvider>
          <OverlayProvider>
            <RootLayoutNav />
          </OverlayProvider>
        </ToastProvider>
      </FinanceProvider>
    </AppearanceProvider>
  );
}

function RootLayoutNav() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const {
    isLoading,
    loadError,
    isLocked,
    unlockApp,
    refreshAll,
    settings,
    debitAccounts,
    creditCards,
    recentTransactions,
  } = useFinance();
  const [unlocking, setUnlocking] = useState(false);
  const [unlockFailed, setUnlockFailed] = useState(false);

  // Single-page web output never renders +html.tsx, so theme the browser's own
  // surfaces (page ground, scrollbars, selection) from the palette at runtime.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    let tag = document.getElementById(
      "passbook-surfaces",
    ) as HTMLStyleElement | null;
    if (!tag) {
      tag = document.createElement("style");
      tag.id = "passbook-surfaces";
      document.head.appendChild(tag);
    }
    tag.textContent = `
      :root { color-scheme: ${c.scheme}; }
      html, body { background-color: ${c.bg}; color: ${c.ink}; }
      * { scrollbar-color: ${c.border} transparent; scrollbar-width: thin; }
      ::selection { background: ${c.tintSoft}; color: ${c.ink}; }
      input, textarea { caret-color: ${c.tint}; }
      :focus-visible { outline: 2px solid ${c.tint}; outline-offset: 2px; }
    `;
  }, [c]);

  const base = c.scheme === "dark" ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: c.tint,
      background: c.bg,
      card: c.bg,
      text: c.ink,
      border: c.separator,
      notification: c.due,
    },
  };

  if (isLoading) {
    return <StartupScreen durationMs={STARTUP_SCREEN_MS} />;
  }

  if (loadError) {
    return (
      <View style={s.center}>
        <StatusBar style={c.scheme === "dark" ? "light" : "dark"} />
        <View style={s.lockBox}>
          <View style={s.lockBadge}>
            <Ionicons name="alert-circle" size={30} color={c.due} />
          </View>
          <Text style={s.lockTitle}>{t("Can’t open your data")}</Text>
          <Text style={s.lockBody}>{loadError}</Text>
          <Button
            label={t("Try again")}
            icon="refresh"
            onPress={refreshAll}
            size="lg"
            full
          />
        </View>
      </View>
    );
  }

  if (isLocked) {
    const onUnlock = async () => {
      setUnlocking(true);
      setUnlockFailed(false);
      const ok = await unlockApp();
      setUnlocking(false);
      if (!ok) setUnlockFailed(true);
    };
    return (
      <View style={s.center}>
        <StatusBar style={c.scheme === "dark" ? "light" : "dark"} />
        <View style={s.lockBox}>
          <View style={s.lockBadge}>
            <Ionicons name="lock-closed" size={30} color={c.tint} />
          </View>
          <Text style={s.lockTitle}>{t("Finance Tracker is locked")}</Text>
          <Text style={s.lockBody}>
            {t("Unlock to see your balances, bills and plans.")}
          </Text>
          {unlockFailed ? (
            <Text style={s.lockError}>
              {t("That didn’t work. Try again or use your device passcode.")}
            </Text>
          ) : null}
          <Button
            label={t("Unlock")}
            icon="scan-outline"
            onPress={onUnlock}
            loading={unlocking}
            size="lg"
            full
          />
        </View>
      </View>
    );
  }

  const showOnboarding =
    !settings.onboarding_completed &&
    debitAccounts.length === 0 &&
    creditCards.length === 0 &&
    recentTransactions.length === 0;

  if (showOnboarding) {
    return (
      <LocaleProvider direction={isRTL() ? "rtl" : "ltr"}>
        <ThemeProvider value={navTheme}>
          <StatusBar style={c.scheme === "dark" ? "light" : "dark"} />
          <OnboardingFlow />
        </ThemeProvider>
      </LocaleProvider>
    );
  }

  return (
    <LocaleProvider direction={isRTL() ? "rtl" : "ltr"}>
      <ThemeProvider value={navTheme}>
        <StatusBar style={c.scheme === "dark" ? "light" : "dark"} />
        <ReminderTapRouter />
        <AutoBackupRunner />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.tint,
            headerTitleStyle: { color: c.ink, fontWeight: "600" },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: c.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="history"
            options={{ title: t("History"), headerBackTitle: t("Home") }}
          />
          <Stack.Screen
            name="settings"
            options={{ title: t("Settings"), headerBackTitle: t("Back") }}
          />
          <Stack.Screen
            name="modal"
            options={({ navigation }) => ({
              presentation: "modal",
              title: t("New entry"),
              headerLeft: () =>
                Platform.OS === "ios" ? (
                  <Pressable
                    onPress={() => navigation.goBack()}
                    accessibilityRole="button"
                    hitSlop={10}
                  >
                    <Text style={{ ...type.body, color: c.tint }}>
                      {t("Cancel")}
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => navigation.goBack()}
                    accessibilityRole="button"
                    accessibilityLabel={t("Close")}
                    hitSlop={10}
                    style={{
                      marginRight: space.md,
                      marginLeft: Platform.OS === "web" ? space.md : 0,
                    }}
                  >
                    <Ionicons name="close" size={24} color={c.ink} />
                  </Pressable>
                ),
            })}
          />
        </Stack>
      </ThemeProvider>
    </LocaleProvider>
  );
}

/**
 * Makes the automatic backup when one is due: shortly after opening, and when
 * the app goes to the background (so the day's changes are captured).
 * Mounted only once unlocked.
 */
function AutoBackupRunner() {
  useEffect(() => {
    const first = setTimeout(() => runAutoBackup(), 3000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") runAutoBackup();
    });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, []);
  return null;
}

/** Opens the bill a tapped reminder points at. Mounted only once unlocked. */
function ReminderTapRouter() {
  useEffect(
    () => subscribeToReminderTaps((url) => router.push(url as never)),
    [],
  );
  return null;
}

const styles = (c: Palette) => ({
  center: {
    flex: 1,
    backgroundColor: c.bg,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    padding: space.xl,
  },
  lockBox: {
    width: "100%" as const,
    maxWidth: 380,
    alignItems: "center" as const,
    gap: space.sm,
  },
  lockBadge: {
    width: 68,
    height: 68,
    borderRadius: radius.xl,
    backgroundColor: c.tintSoft,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    marginBottom: space.xs,
  },
  lockTitle: { ...type.title2, color: c.ink },
  lockBody: {
    ...type.body,
    color: c.ink2,
    textAlign: "center" as const,
    marginBottom: space.md,
  },
  lockError: {
    ...type.subhead,
    color: c.due,
    textAlign: "center" as const,
    marginBottom: space.xs,
  },
});
