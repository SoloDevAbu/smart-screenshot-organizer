import { useLocalSearchParams } from 'expo-router';

import { VaultViewer } from '@/features/vault/vault-viewer';

export default function VaultItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VaultViewer id={id} />;
}
