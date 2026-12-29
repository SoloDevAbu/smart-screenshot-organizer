import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { AlbumScreen } from './album-screen';
import { CollectionsScreen } from './collections-screen';
import { addToNewGroup, listGroups } from './groups';

jest.mock('expo-media-library', () => ({}));
const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: (target: unknown) => mockPush(target) },
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
  Stack: { Screen: 'StackScreen' },
}));
let mockDatabase: Database;
jest.mock('@/db/database', () => ({ getDatabase: async () => mockDatabase }));

let close: () => void;
beforeEach(async () => {
  jest.clearAllMocks();
  const opened = await openTestDatabase();
  mockDatabase = opened.db;
  close = opened.close;
  await migrate(mockDatabase);
  await mockDatabase.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (id, asset_id, uri, taken_at)
      VALUES (1, 'a', 'uri1', ${new Date(2026, 10, 2).getTime()}),
        (2, 'b', 'uri2', ${new Date(2026, 11, 28).getTime()})`),
  );
});
afterEach(() => close());

it('creates a collection and shows it', async () => {
  await render(<CollectionsScreen />);
  expect(await screen.findByText('No collections yet')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'New collection' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Please type a name.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId('group-name'), 'Trips');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Trips, 0 screenshots' }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/album/[kind]',
    params: { kind: 'collection', id: 1 },
  });
  expect(screen.queryByTestId('group-name')).toBeNull();
});

it('shows collections in one column when the text of the phone is very large', async () => {
  await addToNewGroup(mockDatabase, 'collection', 'Trips', [1]);
  const useSize = jest.spyOn(jest.requireActual('react-native'), 'useWindowDimensions');
  useSize.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
  await render(<CollectionsScreen />);
  expect((await screen.findByTestId('collection')).props.className).toContain('max-w-[50%]');
  useSize.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 3.1 });
  await screen.rerender(<CollectionsScreen />);
  expect(screen.getByTestId('collection').props.className).not.toContain('max-w-[50%]');
  useSize.mockRestore();
});

it('takes screenshots out of a collection, moves them, and deletes only the collection', async () => {
  await addToNewGroup(mockDatabase, 'collection', 'Trips', [1, 2]);
  await addToNewGroup(mockDatabase, 'collection', 'Work', []);
  mockParams = { kind: 'collection', id: '1' };
  await render(<AlbumScreen />);
  expect(await screen.findByText('2 screenshots')).toBeOnTheScreen();

  await fireEvent(await screen.findByLabelText(/Nov 2, 2026/), 'longPress');
  await fireEvent.press(screen.getByRole('button', { name: 'Take out' }));
  expect(await screen.findByText('1 screenshot')).toBeOnTheScreen();

  await fireEvent(screen.getByLabelText(/Dec 28, 2026/), 'longPress');
  await fireEvent.press(screen.getByRole('button', { name: 'Move' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Work' }));
  expect(await screen.findByText('Nothing here yet')).toBeOnTheScreen();
  expect(await listGroups(mockDatabase, 'collection')).toMatchObject([
    { name: 'Trips', count: 0 },
    { name: 'Work', count: 1 },
  ]);

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(await listGroups(mockDatabase, 'collection')).toHaveLength(1);
});
