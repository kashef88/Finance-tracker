import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

type OverlayApi = {
  open: boolean;
  push: () => void;
  pop: () => void;
};

const OverlayContext = createContext<OverlayApi>({
  open: false,
  push: () => {},
  pop: () => {},
});

/** Tracks open sheets so the tab FABs can hide instead of covering Save. */
export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [count, setCount] = useState(0);
  const push = useCallback(() => setCount((n) => n + 1), []);
  const pop = useCallback(() => setCount((n) => Math.max(0, n - 1)), []);
  const value = useMemo(() => ({ open: count > 0, push, pop }), [count, push, pop]);
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

export function useOverlayOpen() {
  return useContext(OverlayContext).open;
}

export function useHideFabsWhileVisible(visible: boolean) {
  const { push, pop } = useContext(OverlayContext);
  useEffect(() => {
    if (!visible) return;
    push();
    return pop;
  }, [visible, push, pop]);
}
