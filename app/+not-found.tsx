import { Stack, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '@/src/ui/kit';
import { space, type, usePalette } from '@/src/ui/theme';

export default function NotFoundScreen() {
  const c = usePalette();
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: space.xl,
          gap: space.sm,
          backgroundColor: c.bg,
        }}
      >
        <Ionicons name="compass-outline" size={36} color={c.ink3} />
        <Text style={{ ...type.title2, color: c.ink, textAlign: 'center' }}>This page doesn’t exist</Text>
        <Text style={{ ...type.body, color: c.ink2, textAlign: 'center', marginBottom: space.sm }}>
          The link may be old or mistyped.
        </Text>
        <Button label="Go to Home" icon="home-outline" onPress={() => router.replace('/')} />
      </View>
    </>
  );
}
