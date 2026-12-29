import { router } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';

import { Body, Button, Card } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { ScreenshotStatus, type ScreenshotRow } from '@/db/types';
import { useReminders } from '@/features/reminders/reminders';

import { moveToVault } from './move-to-vault';
import { messageOf } from './vault-store';
import { ErrorText } from './vault-ui';

/** The action on the detail screen that hides a screenshot in the vault. */
export function MoveToVaultCard({ row, onMoved }: { row: ScreenshotRow; onMoved: () => void }) {
  const reminders = useReminders(
    (state) => state.items.filter((item) => item.screenshot_id === row.id).length,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const move = async () => {
    setIsBusy(true);
    setError(null);
    try {
      const result = await moveToVault(await getDatabase(), row);
      if (result === 'moved') onMoved();
      else if (result === 'not-ready') router.push('/vault');
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setIsBusy(false);
    }
  };
  return (
    <Card title="Private vault">
      <Body>
        Encrypts this screenshot and removes it from your photo library and from search.
        {Platform.OS === 'ios'
          ? ' Edits you made in Photos can no longer be undone. Photos keeps the screenshot under Recently Deleted until you clear it there.'
          : ''}
      </Body>
      {reminders === 0 ? null : (
        <Body>
          {reminders === 1
            ? 'Its reminder will be deleted.'
            : `Its ${reminders} reminders will be deleted.`}
        </Body>
      )}
      {error === null ? null : <ErrorText>{error}</ErrorText>}
      {row.status === ScreenshotStatus.Pending ? (
        // Its text could arrive after the move, and would then stay on the phone unencrypted.
        <Body>You can move it as soon as its text has been read.</Body>
      ) : (
        <Button
          testID="move-to-vault"
          label="Move to vault"
          busy={isBusy}
          onPress={() => void move()}
        />
      )}
    </Card>
  );
}
