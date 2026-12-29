import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { LinkButton } from '@/components/link-button';
import { Body, Button, Card, Page } from '@/components/ui';
import { getRecoveryCode } from '@vault';

import { RecoveryCode } from './recovery-code';
import { useVault } from './vault-store';
import { VaultErrorText } from './vault-ui';

export function VaultOptions() {
  const { isBusy, saveBackup, chooseBackup } = useVault();
  const [code, setCode] = useState<string | null>(null);

  async function backUp() {
    const damaged = await saveBackup();
    if (damaged === null) return;
    const warning = damaged > 0 ? ` It does not contain ${damaged} damaged items.` : '';
    Alert.alert('Backup saved', `Only the recovery code opens it. Keep the two apart.${warning}`);
  }

  return (
    <Page title="Vault options">
      <LinkButton label="Back" onPress={() => router.back()} />
      <VaultErrorText />
      <Card title="Recovery code">
        <Body>
          Opens the vault if you remove the phone&apos;s screen lock, and opens backups on another
          phone.
        </Body>
        {code === null ? (
          <LinkButton
            label="Show the code"
            onPress={() => void getRecoveryCode().then(setCode, () => undefined)}
          />
        ) : (
          <RecoveryCode code={code} />
        )}
      </Card>
      <Card title="Encrypted backup">
        <Body>
          Saves everything in the vault as one encrypted file, wherever you choose. The app never
          uploads it.
        </Body>
        <Button label="Save a backup" busy={isBusy} onPress={() => void backUp()} />
        <LinkButton
          label="Restore a backup"
          disabled={isBusy}
          onPress={() => void chooseBackup()}
        />
      </Card>
    </Page>
  );
}
