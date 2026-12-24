import React, { useState } from 'react';
import { ScrollView, ScrollViewProps, View } from 'react-native';

/**
 * Scroll area for a sheet with a pinned footer.
 * Give it an explicit height so web does not grow the scroller under the actions.
 */
export function SheetScroll({
  maxHeight,
  children,
  contentContainerStyle,
  onContentSizeChange,
  ...rest
}: ScrollViewProps & { maxHeight: number }) {
  const [contentH, setContentH] = useState(0);
  const height = contentH > 0 ? Math.min(contentH, maxHeight) : undefined;

  return (
    <View style={{ maxHeight, height, minHeight: 0, flexShrink: 1, overflow: 'hidden' }}>
      <ScrollView
        {...rest}
        style={height != null ? { height, maxHeight } : { maxHeight }}
        contentContainerStyle={contentContainerStyle}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={(w, h) => {
          const next = Math.ceil(h);
          setContentH((prev) => (next > 0 && Math.abs(next - prev) > 1 ? next : prev));
          onContentSizeChange?.(w, h);
        }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
