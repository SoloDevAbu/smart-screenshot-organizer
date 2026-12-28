import { Stack } from 'expo-router';

import { VaultGate } from '@/features/vault/vault-gate';

export default function VaultLayout() {
  return (
    <VaultGate>
      <Stack screenOptions={{ headerShown: false }} />
    </VaultGate>
  );
}
