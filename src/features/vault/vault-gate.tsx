import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { LinkButton } from '@/components/link-button';
import { Body, Button, Card, Page } from '@/components/ui';
import { setScreenProtected } from '@vault';

import { RecoveryCode, RecoveryCodeForm } from './recovery-code';
import { RestorePage } from './restore-page';
import { useVault } from './vault-store';
import { VaultErrorText } from './vault-ui';

/** Shows `children` only while the vault is open. Leaving the vault locks it. */
export function VaultGate({ children }: { children: ReactNode }) {
  const phase = useVault((state) => state.phase);
  const newCode = useVault((state) => state.newCode);
  const backupUri = useVault((state) => state.backupUri);
  const refresh = useVault((state) => state.refresh);
  const lock = useVault((state) => state.lock);

  useEffect(() => {
    void setScreenProtected(true);
    void refresh();
    return () => {
      void lock();
      void setScreenProtected(false);
    };
  }, [lock, refresh]);

  // The person may come back from the phone's settings with a new screen lock.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && useVault.getState().phase !== 'open') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  if (phase === 'loading') return <Page title="Private vault">{null}</Page>;
  if (phase !== 'open') return <ClosedVault />;
  if (newCode !== null) return <NewCode code={newCode} />;
  if (backupUri !== null) return <RestorePage />;
  return children;
}

function ClosedVault() {
  const { phase, isBusy, setUp, unlock, recover } = useVault();
  return (
    <Page title="Private vault">
      <LinkButton label="Close" onPress={() => router.back()} />
      {phase === 'no-screen-lock' ? (
        <Card title="Set a screen lock first">
          <Body>
            The vault opens with your phone&apos;s own lock. Set a PIN, pattern, password or
            passcode in the phone&apos;s settings, then come back.
          </Body>
        </Card>
      ) : null}
      {phase === 'empty' ? (
        <>
          <Card title="A locked place for private screenshots">
            <Body>
              Screenshots you move here are encrypted and removed from your photo library. They open
              only with your fingerprint, face or screen lock.
            </Body>
            <Body>
              {Platform.OS === 'ios'
                ? 'Photos keeps removed pictures under Recently Deleted until you clear them there. '
                : ''}
              Copies that a cloud backup already made are not changed.
            </Body>
          </Card>
          <VaultErrorText />
          <Button label="Set up the vault" busy={isBusy} onPress={() => void setUp()} />
        </>
      ) : null}
      {phase === 'locked' ? (
        <>
          <Body>The vault is locked.</Body>
          <VaultErrorText />
          <Button label="Unlock" busy={isBusy} onPress={() => void unlock()} />
        </>
      ) : null}
      {phase === 'key-lost' ? (
        <>
          <Card title="Enter your recovery code">
            <Body>
              The key for this vault is no longer on this phone. This happens when the screen lock
              was removed. Your screenshots are still here, and the recovery code opens them.
            </Body>
          </Card>
          <RecoveryCodeForm
            label="Open the vault"
            isBusy={isBusy}
            onSubmit={(code) => void recover(code)}
          />
        </>
      ) : null}
    </Page>
  );
}

function NewCode({ code }: { code: string }) {
  const codeSeen = useVault((state) => state.codeSeen);
  return (
    <Page title="Your recovery code">
      <Card title="Write this down now">
        <RecoveryCode code={code} />
        <Body>
          Without it, everything in the vault is lost for good if you remove the phone&apos;s screen
          lock, and backups cannot be opened on another phone. Nobody can reset it for you.
        </Body>
        <Body>Keep it outside this phone. You can see it again in the vault&apos;s options.</Body>
      </Card>
      <Button label="I saved the code" onPress={() => void codeSeen()} />
    </Page>
  );
}
