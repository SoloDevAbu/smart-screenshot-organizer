import '../global.css';

import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { Body, Button, Page } from '@/components/ui';
import { useDatabaseStatus } from '@/features/startup/database-status';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { status, start, resume } = useDatabaseStatus();

  useEffect(() => {
    void start();
  }, [start]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void resume();
    });
    return () => subscription.remove();
  }, [resume]);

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
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
