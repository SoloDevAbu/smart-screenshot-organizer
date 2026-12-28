import { Alert } from 'react-native';

import { useVault } from './vault-store';

const count = (n: number) => (n === 1 ? 'this screenshot' : `${n} screenshots`);

/** Asks first, because nothing brings a deleted vault item back. */
export function confirmDelete(ids: string[], onDone?: () => void) {
  Alert.alert(`Delete ${count(ids.length)}?`, 'This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: () => void useVault.getState().remove(ids).then(onDone),
    },
  ]);
}

export function confirmMoveOut(ids: string[], onDone?: () => void) {
  Alert.alert(
    `Move ${count(ids.length)} to your photo library?`,
    'Other apps that can see your photos will see it again.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Move', onPress: () => void useVault.getState().moveOut(ids).then(onDone) },
    ],
  );
}
