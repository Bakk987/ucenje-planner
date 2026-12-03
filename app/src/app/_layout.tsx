import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors } from '@/theme';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.primary,
          headerTitleStyle: { color: colors.text, fontWeight: '700' },
          contentStyle: { backgroundColor: colors.bg },
          headerBackTitle: 'Nazad',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Moji vodiči' }} />
        <Stack.Screen name="new" options={{ title: 'Novi vodič' }} />
        <Stack.Screen name="guide/[id]" options={{ title: 'Vodič' }} />
        <Stack.Screen name="edit/[id]" options={{ title: 'Uredi dio', presentation: 'modal' }} />
        <Stack.Screen name="privacy" options={{ title: 'Privatnost i podaci' }} />
      </Stack>
    </>
  );
}
