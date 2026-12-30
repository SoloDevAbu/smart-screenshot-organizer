import '../global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, useColorScheme } from 'react-native';

import { Body, Button, Page } from '@/components/ui';
import { ReminderObserver } from '@/features/reminders/reminder-observer';
import { useDatabaseStatus } from '@/features/startup/database-status';

// What shows for a moment while a screen opens. The default is light, also in dark mode.
const LIGHT = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: '#FFFFFF' } };
const DARK = { ...DarkTheme, colors: { ...DarkTheme.colors, background: '#111318' } };

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { status, start, resume, leave } = useDatabaseStatus();
  const isDark = useColorScheme() === 'dark';

  useEffect(() => {
    void start();
  }, [start]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void resume();
      if (state === 'background') void leave();
    });
    return () => subscription.remove();
  }, [resume, leave]);

  useEffect(() => {
    if (status !== 'opening') SplashScreen.hide();
  }, [status]);

  if (status === 'opening') return null;
  if (status !== 'ready') {
    return (
      <Page title="Could not open your library">
        <Body>
          {status === 'too-new'
            ? 'Your library was saved by a newer version of the app. Please update the app.'
            : 'Your screenshots are safe in your photo library. Free some storage, then try again.'}
        </Body>
        <Button label="Try again" onPress={() => void start()} />
      </Page>
    );
  }
  const withHeader = {
    headerShown: true,
    headerBackTitle: 'Back',
    headerTintColor: isDark ? '#F3F4F6' : '#111827',
    headerStyle: { backgroundColor: isDark ? '#111318' : '#FFFFFF' },
  };
  return (
    <ThemeProvider value={isDark ? DARK : LIGHT}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="screenshot/[id]" options={withHeader} />
        <Stack.Screen name="reminder/[id]" options={{ ...withHeader, title: 'Remind me' }} />
        <Stack.Screen name="reminders" options={{ ...withHeader, title: 'Reminders' }} />
        <Stack.Screen name="cleanup/index" options={withHeader} />
        <Stack.Screen name="cleanup/[section]" options={withHeader} />
        <Stack.Screen name="album/[kind]" options={withHeader} />
        <Stack.Screen name="viewer/[id]" options={{ animation: 'fade' }} />
      </Stack>
      <ReminderObserver />
    </ThemeProvider>
  );
}
