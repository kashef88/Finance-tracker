import { Stack, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '@/src/ui/kit';
import { space, type, usePalette } from '@/src/ui/theme';
import { t } from '@/src/i18n';

export default function NotFoundScreen() {
  const c = usePalette();
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: t('Not found') }} />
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
        <Text style={{ ...type.title2, color: c.ink, textAlign: 'center' }}>{t('This page doesn’t exist')}</Text>
        <Text style={{ ...type.body, color: c.ink2, textAlign: 'center', marginBottom: space.sm }}>
          {t('The link may be old or mistyped.')}
        </Text>
        <Button label={t('Go to Home')} icon="home-outline" onPress={() => router.replace('/')} />
      </View>
    </>
  );
}
