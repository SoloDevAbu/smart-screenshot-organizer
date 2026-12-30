import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { Body } from '@/components/ui';

import {
  CODE,
  discardBackup,
  exportBackup,
  item,
  resetVault,
  setScreenProtected,
  vault,
} from './fake-vault';
import { VaultGate } from './vault-gate';
import { VaultGrid } from './vault-grid';
import { VaultOptions } from './vault-options';
import { useVault } from './vault-store';
import { VaultViewer } from './vault-viewer';

jest.mock('@vault', () => jest.requireActual('./fake-vault'));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
}));

const button = (name: string) => screen.findByRole('button', { name });
const press = async (name: string) => fireEvent.press(await button(name));
const typeCode = async (code: string) =>
  fireEvent.changeText(await screen.findByLabelText('Recovery code'), code);

/** Answers the next confirmation by pressing the button with this label. */
function answerAlert(label: string) {
  jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons) => {
    buttons?.find(({ text }) => text === label)?.onPress?.();
  });
}

async function open(content = <VaultGrid />) {
  await render(<VaultGate>{content}</VaultGate>);
  await press('Unlock');
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  resetVault();
  useVault.setState(useVault.getInitialState(), true);
});

it('sets up a vault and shows the recovery code before anything else', async () => {
  await render(<VaultGate>{<Body>Inside</Body>}</VaultGate>);
  await press('Set up the vault');
  expect(await screen.findByTestId('recovery-code')).toHaveTextContent(
    '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV',
  );
  expect(screen.queryByText('Inside')).toBeNull();

  // Leaving to write it down locks the vault, but the code comes back until it is confirmed.
  await act(() => useVault.getState().lock());
  await press('Unlock');
  await press('I saved the code');
  expect(await screen.findByText('Inside')).toBeOnTheScreen();
});

it('asks for a screen lock when the phone has none', async () => {
  resetVault({ canAuthenticate: false });
  await render(<VaultGate>{null}</VaultGate>);
  expect(await screen.findByText('Set a screen lock first')).toBeOnTheScreen();
});

it('stays locked, without an error, when the person cancels', async () => {
  resetVault({ exists: true, confirms: false });
  await open();
  await waitFor(() => expect(useVault.getState().isBusy).toBe(false));
  expect(useVault.getState()).toMatchObject({ phase: 'locked', error: null });
});

it('hides everything as soon as the vault locks', async () => {
  resetVault({ exists: true, items: [item('a')] });
  await open();
  expect(await screen.findByTestId('picture-a')).toBeOnTheScreen();
  await act(() => useVault.getState().lock());
  expect(screen.queryByTestId('picture-a')).toBeNull();
  expect(useVault.getState().items).toEqual([]);
  expect(await button('Unlock')).toBeOnTheScreen();
});

it('locks when the person leaves the vault, and protects the screen only inside', async () => {
  resetVault({ exists: true });
  await open();
  await screen.findByText('The vault is empty');
  expect(setScreenProtected).toHaveBeenLastCalledWith(true);
  await screen.unmount();
  expect(vault.isOpen).toBe(false);
  expect(setScreenProtected).toHaveBeenLastCalledWith(false);
});

it('opens with the recovery code when the key is lost', async () => {
  resetVault({ exists: true, isKeyLost: true, items: [item('a')] });
  await open();
  await typeCode('wrong');
  await press('Open the vault');
  expect(await screen.findByTestId('vault-error')).toHaveTextContent(
    'This recovery code does not match',
  );
  await typeCode(CODE);
  await press('Open the vault');
  expect(await screen.findByTestId('picture-a')).toBeOnTheScreen();
});

it('shows the newest first, and damaged items without a picture', async () => {
  const items = [
    item('old', { takenAt: 1 }),
    item('new'),
    item('bad', { isDamaged: true, takenAt: 0 }),
  ];
  resetVault({ exists: true, items });
  await open();
  const labels = (await screen.findAllByTestId('vault-item')).map(
    ({ props }) => props.accessibilityLabel as string,
  );
  expect(labels).toEqual([
    'Screenshot from Dec 1, 2026',
    expect.stringMatching(/^Screenshot from/),
    'Damaged item',
  ]);
  expect(screen.queryByTestId('picture-bad')).toBeNull();
});

it('moves out what it can, and keeps the rest', async () => {
  resetVault({ exists: true, items: [item('a'), item('b'), item('c')], failFor: 'b' });
  await open();
  await press('Select');
  for (const tile of await screen.findAllByRole('checkbox')) await fireEvent.press(tile);
  answerAlert('Move');
  await press('Move out');
  expect(await screen.findByTestId('vault-error')).toHaveTextContent('No space left');
  expect(vault.photos).toEqual(['a']);
  expect(vault.items.map(({ id }) => id)).toEqual(['b', 'c']);
});

it('deletes only after a confirmation, and then leaves the picture', async () => {
  resetVault({ exists: true, items: [item('a')] });
  await open(<VaultViewer id="a" />);
  await press('Delete');
  expect(vault.items).toHaveLength(1);
  answerAlert('Delete');
  await press('Delete');
  await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/vault'));
  expect(vault.items).toEqual([]);
});

it('deletes nothing when the vault locked behind the confirmation', async () => {
  resetVault({ exists: true, items: [item('a')] });
  await open(<VaultViewer id="a" />);
  await press('Delete');
  await act(() => useVault.getState().lock());
  const [, , buttons] = jest.mocked(Alert.alert).mock.calls[0]!;
  await act(async () => buttons?.find(({ text }) => text === 'Delete')?.onPress?.());
  expect(vault.items).toHaveLength(1);
});

it('saves a backup, and says nothing when the person cancels', async () => {
  resetVault({ exists: true });
  await open(<VaultOptions />);
  await press('Save a backup');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
  expect(exportBackup).toHaveBeenCalledWith(
    expect.stringMatching(/^screenshot-vault-\d{4}-\d\d-\d\d\.ssovault$/),
  );
  vault.confirms = false;
  await press('Save a backup');
  await waitFor(() => expect(useVault.getState().isBusy).toBe(false));
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('vault-error')).toBeNull();
});

it('restores a backup, although choosing the file locks the vault', async () => {
  resetVault({ exists: true });
  await open(<VaultOptions />);
  await press('Restore a backup');
  await press('Unlock');
  await typeCode(CODE);
  await press('Restore');
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Backup restored',
      '1 restored. 2 already in this vault.',
    ),
  );
  expect(useVault.getState()).toMatchObject({ backupUri: null, items: [{ id: 'restored' }] });
});

it('does not keep the copy of a backup that is not restored', async () => {
  resetVault({ exists: true });
  await open(<VaultOptions />);
  await press('Restore a backup');
  expect(discardBackup).not.toHaveBeenCalled();
  await act(async () => useVault.getState().cancelRestore());
  expect(discardBackup).toHaveBeenCalledTimes(1);
});
