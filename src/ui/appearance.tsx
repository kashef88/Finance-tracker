import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Appearance, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Appearance preference: follow the device, or force light / dark.
 * Stored on the device (not per space), so every space looks the same.
 */
export type AppearancePref = 'system' | 'light' | 'dark';

const KEY = 'passbook_appearance_v1';

async function readPref(): Promise<AppearancePref> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof localStorage !== 'undefined'
          ? localStorage.getItem(KEY)
          : null
        : await SecureStore.getItemAsync(KEY);
    return raw === 'light' || raw === 'dark' ? raw : 'system';
  } catch {
    return 'system';
  }
}

async function writePref(pref: AppearancePref) {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, pref);
    } else {
      await SecureStore.setItemAsync(KEY, pref);
    }
  } catch {}
}

/** Tell native system UI (alerts, keyboard, date pickers) which scheme to draw. */
function applyNative(pref: AppearancePref) {
  if (Platform.OS === 'web') return;
  try {
    const setter = (Appearance as unknown as { setColorScheme?: (s: string | null) => void }).setColorScheme;
    setter?.(pref === 'system' ? 'unspecified' : pref);
  } catch {}
}

type AppearanceValue = {
  pref: AppearancePref;
  /** 'light' | 'dark' when forced, null when following the device. */
  forced: 'light' | 'dark' | null;
  setPref: (pref: AppearancePref) => void;
};

const AppearanceContext = createContext<AppearanceValue>({
  pref: 'system',
  forced: null,
  setPref: () => {},
});

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [pref, setPrefState] = useState<AppearancePref>('system');

  useEffect(() => {
    readPref().then((p) => {
      setPrefState(p);
      applyNative(p);
    });
  }, []);

  const setPref = useCallback((p: AppearancePref) => {
    setPrefState(p);
    applyNative(p);
    writePref(p);
  }, []);

  return (
    <AppearanceContext.Provider value={{ pref, forced: pref === 'system' ? null : pref, setPref }}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  return useContext(AppearanceContext);
}
