import { Linking } from 'react-native';

import { Body, Button, Card } from '@/components/ui';
import { askForAccess, useLibrary } from '@/features/library/library-store';

/** Without access, the app only knows how the library was before. */
export const useHasAccess = (): boolean =>
  useLibrary((state) => state.access !== 'ask' && state.access !== 'off');

export function AccessNeeded() {
  const canAsk = useLibrary((state) => state.access === 'ask');
  return (
    <Card title="Photo access is off">
      <Body>
        Without it, the app cannot measure or delete screenshots. Everything stays on this phone.
      </Body>
      <Button
        label={canAsk ? 'Continue' : 'Open settings'}
        onPress={() => void (canAsk ? askForAccess() : Linking.openSettings())}
      />
    </Card>
  );
}
