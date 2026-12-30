import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  addListener,
  getPermissionsAsync,
  presentPermissionsPicker,
  requestPermissionsAsync,
} from 'expo-media-library';
import { AppState } from 'react-native';

import { getLibraryState, listImported, listScreenshots, shareImages } from '@engine';
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { listMemberships } from '@/features/collections/groups';
import { openTestDatabase } from '@/test/node-database';

import { LibraryScreen } from './library-screen';
import { loadMore, refreshLibrary, useLibrary } from './library-store';
import { withMonths } from './screenshot-grid';

jest.mock('expo-media-library', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  presentPermissionsPicker: jest.fn(async () => undefined),
  addListener: jest.fn(),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
let mockDatabase: Database;
jest.mock('@/db/database', () => ({ getDatabase: async () => mockDatabase }));

const permission = (granted: boolean, accessPrivileges: string, canAskAgain = true) =>
  ({ granted, canAskAgain, accessPrivileges }) as Awaited<ReturnType<typeof getPermissionsAsync>>;
const december = new Date(2026, 11, 28, 18, 10).getTime();
const november = new Date(2026, 10, 2, 9, 0).getTime();

let close: () => void;
/** What the phone calls when its photos change. The app listens only once. */
let reportChange: () => void;
beforeEach(async () => {
  const listener = jest.mocked(addListener).mock.lastCall?.[0] as (() => void) | undefined;
  if (listener) reportChange = listener;
  jest.clearAllMocks();
  useLibrary.setState({ access: null, items: [], isReady: false, hasFailed: false });
  const opened = await openTestDatabase();
  mockDatabase = opened.db;
  close = opened.close;
  await migrate(mockDatabase);
  jest.mocked(getLibraryState).mockResolvedValue('one');
  jest.mocked(listImported).mockResolvedValue('[]');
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

it('selects several screenshots and changes them together', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  await refreshLibrary();
  await render(<LibraryScreen />);
  await fireEvent(screen.getByLabelText(/Dec 28, 2026/), 'longPress');
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(/Nov 2, 2026/));
  expect(screen.getByText('2 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(/Nov 2, 2026/));
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  expect(mockPush).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Select all' }));
  expect(await screen.findByText('2 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Tags' }));
  await fireEvent.changeText(await screen.findByTestId('group-name'), '#Work');
  await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
  expect(await screen.findByRole('checkbox', { name: '#Work', checked: true })).toBeOnTheScreen();
  expect(await listMemberships(mockDatabase, 'tag', [1, 2])).toMatchObject([{ count: 2 }]);
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByTestId('selection-bar')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
  await fireEvent.press(screen.getByLabelText(/Nov 2, 2026/));
  await fireEvent.press(screen.getByRole('button', { name: 'Favorite' }));
  expect(await screen.findByLabelText(/Nov 2, 2026.*, favorite/)).toBeOnTheScreen();
  expect(screen.queryByTestId('selection-bar')).toBeNull();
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

it('looks at the photos once after several reports of a change, and not while it is away', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  jest.mocked(getLibraryState).mockResolvedValue(null);
  await refreshLibrary();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  const original = AppState.currentState;
  try {
    for (let i = 0; i < 5; i += 1) reportChange();
    await jest.advanceTimersByTimeAsync(5_000);
    AppState.currentState = 'background';
    reportChange();
    await jest.advanceTimersByTimeAsync(5_000);
  } finally {
    AppState.currentState = original;
    jest.useRealTimers();
  }
  await waitFor(() => expect(listScreenshots).toHaveBeenCalledTimes(2));
});

it('does not count scrolling as a change of the library', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  jest.mocked(listScreenshots).mockResolvedValue({
    items: JSON.stringify(
      Array.from({ length: 300 }, (_, i) => [`${i}`, december - i, 1, 1080, 2400, 10, '']),
    ),
    volumes: [''],
    index: 'a',
  });
  await refreshLibrary();
  const { revision, items } = useLibrary.getState();
  expect(items).toHaveLength(120);
  await loadMore();
  expect(useLibrary.getState()).toMatchObject({ revision });
  expect(useLibrary.getState().items).toHaveLength(240);
  await refreshLibrary();
  expect(useLibrary.getState().revision).toBe(revision);
});

it('puts one title above each month', () => {
  const times = [
    new Date(2027, 0, 1, 0, 0).getTime(),
    new Date(2026, 11, 31, 23, 59).getTime(),
    new Date(2026, 11, 1, 0, 0).getTime(),
    new Date(2026, 10, 30, 23, 59).getTime(),
    new Date(2025, 10, 30).getTime(),
    0,
  ];
  const rows = withMonths(times.map((taken_at, id) => ({ id, taken_at }) as never));
  expect(rows.map((row) => ('month' in row ? row.month : row.id))).toEqual([
    'January 2027',
    0,
    'December 2026',
    1,
    2,
    'November 2026',
    3,
    'November 2025',
    4,
    new Date(0).getFullYear() === 1970 ? 'January 1970' : 'December 1969',
    5,
  ]);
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

it('shows images from other apps without access to photos', async () => {
  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(true, 'all'));
  jest.mocked(listImported).mockResolvedValue(JSON.stringify([['imported://a.png', december, 5]]));
  await refreshLibrary();
  await refreshLibrary();
  await render(<LibraryScreen />);
  expect(screen.getAllByTestId('screenshot-tile')).toHaveLength(3);

  jest.mocked(getPermissionsAsync).mockResolvedValue(permission(false, 'none', false));
  await act(() => refreshLibrary());
  expect(screen.getByText('Photo access is off')).toBeOnTheScreen();
  expect(screen.getAllByTestId('screenshot-tile')).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Select' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Select all' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Share' }));
  await waitFor(() => expect(shareImages).toHaveBeenCalledWith(['imported://a.png']));

  jest.mocked(listImported).mockResolvedValue('[]');
  await act(() => refreshLibrary());
  expect(screen.queryByTestId('screenshot-tile')).toBeNull();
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
