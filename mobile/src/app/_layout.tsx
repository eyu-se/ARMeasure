import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { color } from '../components/ui';
import { syncNow } from '../lib/store';

export default function Layout() {
  useEffect(() => {
    void syncNow();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void syncNow(); });
    // Picks up again after the connection returns, without needing to watch the network.
    const retry = setInterval(() => { if (AppState.currentState === 'active') void syncNow(); }, 60_000);
    return () => { sub.remove(); clearInterval(retry); };
  }, []);
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTintColor: color.ink, headerStyle: { backgroundColor: '#FFFFFF' }, contentStyle: { backgroundColor: color.ground } }}>
        <Stack.Screen name="index" options={{ title: 'Measurements' }} />
        <Stack.Screen name="account" options={{ title: 'Account and sync' }} />
        <Stack.Screen name="project/[id]" options={{ title: 'Project' }} />
        <Stack.Screen name="room/[id]" options={{ title: 'Room' }} />
        <Stack.Screen name="ai-test/[id]" options={{ title: 'AI test' }} />
        <Stack.Screen name="measure" options={{ title: 'Measure' }} />
      </Stack>
    </>
  );
}
