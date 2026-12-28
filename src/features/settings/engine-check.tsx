import { Asset } from 'expo-asset';
import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { getMemoryUsage, processImage } from '@engine';
import sample from '@/assets/images/engine-check.png';
import { Body, Button, Card } from '@/components/ui';

/** Words in the sample image. Two are enough: recognition is not always perfect. */
const EXPECTED = ['payment', 'bookshop', 'order'];

type Outcome = { ok: boolean; text: string };

export async function runEngineCheck(): Promise<Outcome> {
  try {
    const asset = await Asset.fromModule(sample).downloadAsync();
    if (!asset.localUri) throw new Error('The sample image is missing.');
    const startedAt = Date.now();
    const { text } = await processImage(asset.localUri);
    const elapsed = Date.now() - startedAt;
    const found = EXPECTED.filter((word) => text.toLowerCase().includes(word));
    if (found.length < 2) return { ok: false, text: 'The sample text was not recognized.' };
    const megabytes = Math.round((await getMemoryUsage()) / 1024 / 1024);
    return { ok: true, text: `Read in ${elapsed} ms, using ${megabytes} MB of memory.` };
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : 'Unknown error' };
  }
}

const describe = ({ ok, text }: Outcome) => `${ok ? 'Working.' : 'Not working.'} ${text}`;

/** Lets people confirm that text recognition works on their phone, for example in airplane mode. */
export function EngineCheck() {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const check = async () => {
    setBusy(true);
    const result = await runEngineCheck();
    setOutcome(result);
    setBusy(false);
    AccessibilityInfo.announceForAccessibility(describe(result));
  };

  return (
    <Card title="Text recognition">
      <Body>Reads a sample image on this phone. It also works in airplane mode.</Body>
      <Button
        testID="engine-check"
        label="Check text recognition"
        busy={busy}
        onPress={() => void check()}
      />
      {outcome ? <Body testID="engine-check-result">{describe(outcome)}</Body> : null}
    </Card>
  );
}
