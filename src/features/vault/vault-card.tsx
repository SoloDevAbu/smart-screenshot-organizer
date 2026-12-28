import { router } from 'expo-router';

import { Body, Button, Card } from '@/components/ui';

/** The way into the vault. It does not say how much is inside. */
export function VaultCard() {
  return (
    <Card title="Private vault">
      <Body>Encrypted, and opened only with your fingerprint, face or screen lock.</Body>
      <Button label="Open the vault" onPress={() => router.push('/vault')} />
    </Card>
  );
}
