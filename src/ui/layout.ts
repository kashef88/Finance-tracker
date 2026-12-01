import { useWindowDimensions } from 'react-native';

export const SIDEBAR_BREAKPOINT = 768;
export const SIDEBAR_WIDTH = 248;
export const MAX_CONTENT = 1120;

/**
 * Window-level layout facts. Screens size their columns from the space they
 * actually get (see <Grid>), not from the window, so a sidebar never squeezes
 * a two-column layout into overflow.
 */
export function useLayout() {
  const { width, height } = useWindowDimensions();
  const hasSidebar = width >= SIDEBAR_BREAKPOINT;
  const isCompact = width < 360;
  const gutter = width >= 1100 ? 32 : hasSidebar ? 24 : isCompact ? 14 : 16;
  const stageWidth = width - (hasSidebar ? SIDEBAR_WIDTH : 0);
  const contentWidth = Math.min(MAX_CONTENT, stageWidth - gutter * 2);
  return { width, height, hasSidebar, isCompact, gutter, contentWidth };
}

/** Column count that keeps every column at least `min` wide. */
export function columnsFor(available: number, min = 320, max = 3) {
  return Math.max(1, Math.min(max, Math.floor((available + 16) / (min + 16))));
}
