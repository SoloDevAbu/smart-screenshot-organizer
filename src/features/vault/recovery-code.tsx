import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { LinkButton } from '@/components/link-button';
import { announce, Body, Button } from '@/components/ui';
import { copySecret } from '@vault';

import { VaultErrorText } from './vault-ui';

const CODE_SIZE = 28;

/** "ABCD-EFGH-…", which is easier to write down. The vault ignores the dashes. */
export const formatCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? '';

export function RecoveryCode({ code }: { code: string }) {
  const [isCopied, setCopied] = useState(false);
  const formatted = formatCode(code);

  const copy = async () => {
    await copySecret(formatted);
    setCopied(true);
    announce('Copied');
  };
  // Not selectable: the system's own "Copy" would also offer the code to other devices nearby.
  return (
    <View className="gap-1">
      <Text
        testID="recovery-code"
        className="text-xl font-semibold tracking-wider text-ink dark:text-ink-dark"
      >
        {formatted}
      </Text>
      <LinkButton label={isCopied ? 'Copied' : 'Copy code'} onPress={() => void copy()} />
    </View>
  );
}

export function RecoveryCodeForm({
  label,
  isBusy,
  onSubmit,
}: {
  label: string;
  isBusy: boolean;
  onSubmit: (code: string) => void;
}) {
  const [code, setCode] = useState('');
  const size = code.replace(/[^0-9a-z]/gi, '').length;
  return (
    <View className="gap-3">
      <TextInput
        testID="recovery-code-input"
        accessibilityLabel="Recovery code"
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        multiline
        className="placeholder:text-muted dark:placeholder:text-muted-dark min-h-12 rounded-xl border border-muted p-3 text-lg text-ink dark:border-muted-dark dark:text-ink-dark"
      />
      <Body>
        {size === CODE_SIZE ? 'All characters entered.' : `${size} of ${CODE_SIZE} characters`}
      </Body>
      <VaultErrorText />
      <Button label={label} busy={isBusy} onPress={() => onSubmit(code)} />
    </View>
  );
}
