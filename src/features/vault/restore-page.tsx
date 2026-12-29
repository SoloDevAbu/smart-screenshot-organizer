import { Alert } from 'react-native';

import { LinkButton } from '@/components/link-button';
import { Body, Page } from '@/components/ui';
import type { RestoreResult } from '@vault';

import { RecoveryCodeForm } from './recovery-code';
import { useVault } from './vault-store';

export function describeRestore({ added, skipped, damaged }: RestoreResult): string {
  const parts = [`${added} restored.`];
  if (skipped > 0) parts.push(`${skipped} already in this vault.`);
  if (damaged > 0) parts.push(`${damaged} damaged and left out.`);
  return parts.join(' ');
}

export function RestorePage() {
  const isBusy = useVault((state) => state.isBusy);
  const restore = useVault((state) => state.restore);
  const cancelRestore = useVault((state) => state.cancelRestore);

  async function submit(code: string) {
    const result = await restore(code);
    if (result !== null) Alert.alert('Backup restored', describeRestore(result));
  }

  return (
    <Page title="Restore a backup">
      <Body>Enter the recovery code of the vault that the backup was made from.</Body>
      <RecoveryCodeForm label="Restore" isBusy={isBusy} onSubmit={(code) => void submit(code)} />
      <LinkButton label="Cancel" disabled={isBusy} onPress={cancelRestore} />
    </Page>
  );
}
