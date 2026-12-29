import { render, screen } from '@testing-library/react-native';

import CollectionsScreen from '@/app/(tabs)/collections';
import SettingsScreen from '@/app/(tabs)/settings';
import { ScreenshotStatus, type ScreenshotRow } from '@/db/types';
import { DetailScreen } from '@/features/library/detail-screen';
import { useScreenshot } from '@/features/library/use-screenshot';
import { ViewerScreen } from '@/features/library/viewer-screen';
import { RecoveryCodeForm } from '@/features/vault/recovery-code';
import { RestorePage } from '@/features/vault/restore-page';

// Shows the screens that no other test shows. jest.setup.ts then checks that everybody can use them.

// Its animations need native code. The emulator tests show the real one.
jest.mock('@/features/library/zoomable-image', () => ({ ZoomableImage: () => null }));
jest.mock('@vault', () => jest.requireActual('@/features/vault/fake-vault'));
jest.mock('@/features/library/use-screenshot', () => ({ useScreenshot: jest.fn() }));
jest.mock('@/db/database', () => ({ getDatabase: () => new Promise(() => undefined) }));
jest.mock('expo-media-library', () => ({ addListener: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useNavigation: () => ({ isFocused: () => true }),
  useLocalSearchParams: () => ({ id: '1' }),
  Stack: { Screen: () => null },
}));

const row: ScreenshotRow = {
  id: 1,
  asset_id: '1',
  uri: 'file:///1.png',
  taken_at: 1,
  modified_at: 1,
  width: 1080,
  height: 2400,
  byte_size: 1000,
  phash: null,
  text: 'Payment successful',
  category: 'payments',
  is_favorite: 0,
  status: ScreenshotStatus.Indexed,
  is_available: 1,
};

it('shows the settings', async () => {
  await render(<SettingsScreen />);
  expect(screen.getByText('Everything stays on this phone')).toBeOnTheScreen();
});

it('shows the collections', async () => {
  await render(<CollectionsScreen />);
  expect(screen.getByRole('button', { name: 'Open the vault' })).toBeOnTheScreen();
});

it.each([
  ['a screenshot with text', row, 'Copy text'],
  [
    'one that is still being read',
    { ...row, text: '', status: ScreenshotStatus.Pending },
    /^Not read yet/,
  ],
  ['one that is gone', null, 'Not available'],
])('shows %s', async (_, shown, text) => {
  jest.mocked(useScreenshot).mockReturnValue(shown);
  await render(<DetailScreen />);
  expect(screen.getByText(text)).toBeOnTheScreen();
});

it.each([
  ['a screenshot', row],
  ['a message without one', null],
])('fills the screen with %s', async (_, shown) => {
  jest.mocked(useScreenshot).mockReturnValue(shown);
  await render(<ViewerScreen />);
  expect(screen.getByRole('button', { name: 'Close' })).toBeOnTheScreen();
});

it('asks for the recovery code', async () => {
  await render(<RecoveryCodeForm label="Open the vault" isBusy={false} onSubmit={jest.fn()} />);
  expect(screen.getByLabelText('Recovery code')).toBeOnTheScreen();
});

it('asks for the code of a backup', async () => {
  await render(<RestorePage />);
  expect(screen.getByText('Restore a backup')).toBeOnTheScreen();
});
