import { Alert, Linking, Platform } from 'react-native';

import { Body, Button, Card, Page } from '@/components/ui';
import { RemindersSettings } from '@/features/reminders/reminders-settings';
import { StorageCard } from '@/features/cleanup/storage-card';
import { EngineCheck } from '@/features/settings/engine-check';

const PRIVACY_POLICY =
  'https://github.com/SoloDevAbu/smart-screenshot-organizer/blob/main/docs/privacy-policy.md';

const openPrivacyPolicy = () =>
  Linking.openURL(PRIVACY_POLICY).catch(() => Alert.alert('Privacy policy', PRIVACY_POLICY));

export default function SettingsScreen() {
  return (
    <Page title="Settings">
      <Card title="Everything stays on this phone">
        <Body>
          Your screenshots, their text and your collections are processed and stored only on this
          phone. There is no account, no server and no tracking.
        </Body>
        {Platform.OS === 'android' ? (
          <Body>
            This app does not have internet permission, so Android itself prevents it from sending
            anything.
          </Body>
        ) : null}
        <Button label="Privacy policy" onPress={() => void openPrivacyPolicy()} />
        <Body>Opens in your browser.</Body>
      </Card>
      <RemindersSettings />
      <StorageCard />
      <EngineCheck />
    </Page>
  );
}
