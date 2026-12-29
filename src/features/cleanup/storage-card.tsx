import { router } from 'expo-router';

import { Body, Button, Card } from '@/components/ui';

/** The way to storage insights and cleanup. */
export function StorageCard() {
  return (
    <Card title="Storage and cleanup">
      <Body>
        See how much space your screenshots take, and review copies, old ones and others that you
        may not need any more.
      </Body>
      <Button
        testID="open-storage"
        label="Review storage"
        onPress={() => router.push('/cleanup')}
      />
    </Card>
  );
}
