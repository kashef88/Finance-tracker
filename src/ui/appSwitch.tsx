import React from 'react';
import { Platform, Switch, SwitchProps, View } from 'react-native';

/** Keep the thumb on the track in Arabic on web, where RTL can pull it off. */
export function AppSwitch(props: SwitchProps) {
  return (
    <View style={Platform.OS === 'web' ? ({ direction: 'ltr' } as object) : undefined}>
      <Switch {...props} />
    </View>
  );
}
