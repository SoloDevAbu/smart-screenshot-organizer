import { Platform } from 'react-native';

import { Body, Card, Page } from '@/components/ui';
import { RemindersSettings } from '@/features/reminders/reminders-settings';
import { EngineCheck } from '@/features/settings/engine-check';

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
      </Card>
      <RemindersSettings />
      <EngineCheck />
    </Page>
  );
}
