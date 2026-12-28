import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  getPermissionsAsync,
  presentPermissionsPicker,
  requestPermissionsAsync,
} from 'expo-media-library';

import { getLibraryState, listScreenshots } from '@engine';
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { LibraryScreen } from './library-screen';
import { refreshLibrary, useLibrary } from './library-store';

jest.mock('expo-media-library', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  presentPermissionsPicker: jest.fn(async () => undefined),
  addListener: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
let mockDatabase: Database;
jest.mock('@/db/database', () => ({ getDatabase: async () => mockDatabase }));

const permission = (granted: boolean, accessPrivileges: string, canAskAgain = true) =>
  ({ granted, canAskAgain, accessPrivileges }) as Awaited<ReturnType<typeof getPermissionsAsync>>;
const december = new Date(2026, 11, 28, 18, 10).getTime();
const november = new Date(2026, 10, 2, 9, 0).getTime();

let close: () => void;
beforeEach(async () => {
  jest.clearAllMocks();
  useLibrary.setState({ access: null, items: [], isReady: false, hasFailed: false });
  const opened = await openTestDatabase();
  mockDatabase = opened.db;
  close = opened.close;
  await migrate(mockDatabase);
  jest.mocked(getLibraryState).mockResolvedValue('one');
  jest.mocked(listScreenshots).mockResolvedValue({
    items: JSON.stringify([
      ['1', november, 1, 1080, 2400, 10, ''],
      ['2', december, 1, 1080, 2400, 20, ''],
    ]),
    volumes: [''],
    index: 'a',
  });
});
afterEach(() => close());

it('explains the question first and then shows the screenshots by month', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(false, 'none'));
  await refreshLibrary();
  await render(<LibraryScreen />);
  expect(screen.getByText(/Everything stays on this phone/)).toBeOnTheScreen();
  expect(requestPermissionsAsync).not.toHaveBeenCalled();
  expect(listScreenshots).not.toHaveBeenCalled();

  jest.mocked(requestPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(requestPermissionsAsync).toHaveBeenCalledWith(false, ['photo']);
  expect(await screen.findByText('December 2026')).toBeOnTheScreen();
  expect(screen.getByText('November 2026')).toBeOnTheScreen();

  await fireEvent.press(screen.getByLabelText(/Dec 28, 2026/));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/screenshot/[id]', params: { id: 2 } });
});

it('reads the photo library again only after a change', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  await refreshLibrary();
  await refreshLibrary();
  expect(listScreenshots).toHaveBeenCalledTimes(1);
  jest.mocked(getLibraryState).mockResolvedValue('two');
  await refreshLibrary();
  expect(listScreenshots).toHaveBeenCalledTimes(2);
});

it('offers a new selection when only some photos are shared', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'limited'));
  await refreshLibrary();
  await render(<LibraryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));
  expect(presentPermissionsPicker).toHaveBeenCalledWith(['photo']);
  await waitFor(() => expect(listScreenshots).toHaveBeenCalledTimes(2));
});

it('points to the settings when the system will not ask again', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(false, 'none', false));
  await refreshLibrary();
  await render(<LibraryScreen />);
  expect(screen.getByRole('button', { name: 'Open settings' })).toBeOnTheScreen();
});

it('says so when the library cannot be updated, and recovers', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  jest.mocked(listScreenshots).mockRejectedValueOnce(new Error('disk full'));
  await refreshLibrary();
  await render(<LibraryScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByText('Could not update your library')).toBeNull());
  expect(screen.getAllByTestId('screenshot-tile')).toHaveLength(2);
});
