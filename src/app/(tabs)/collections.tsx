import { Body, Card, Page } from '@/components/ui';
import { VaultCard } from '@/features/vault/vault-card';

export default function CollectionsScreen() {
  return (
    <Page title="Collections">
      <Card title="No collections yet">
        <Body>Group screenshots you want to keep together.</Body>
      </Card>
      <VaultCard />
    </Page>
  );
}
