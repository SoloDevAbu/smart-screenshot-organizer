import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { useLibrary } from '@/features/library/library-store';
import { deleteScreenshots } from '@/features/library/originals';
import { openTestDatabase } from '@/test/node-database';

import { ReviewScreen } from './review-screen';
import { StorageScreen } from './storage-screen';

const mockPush = jest.fn();
let mockSection = 'copies';
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ section: mockSection }),
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
}));
let mockDatabase: Database;
jest.mock('@/db/database', () => ({ getDatabase: async () => mockDatabase }));
jest.mock('@/features/library/library-store', () => {
  const { create } = jest.requireActual('zustand');
  const useLibrary = create(() => ({ access: 'all', hasFailed: false, items: [] }));
  return { refreshLibrary: jest.fn(async () => undefined), useLibrary };
});
jest.mock('@/features/library/originals', () => ({ deleteScreenshots: jest.fn() }));

let close: () => void;
beforeEach(async () => {
  jest.clearAllMocks();
  const opened = await openTestDatabase();
  mockDatabase = opened.db;
  close = opened.close;
  await migrate(mockDatabase);
  await mockDatabase.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots
      (id, asset_id, uri, taken_at, width, height, byte_size, phash, status) VALUES
      (1, '1', 'same', 1000, 720, 1560, 2000000, '8040c0a0f0e08c12', 1),
      (2, '2', 'same', 2000, 720, 1560, 2000000, '8040c0a0f0e08c12', 1),
      (3, '3', 'same', 3000, 720, 1560, 2000000, '8040c0a0f0e08c12', 1)`),
  );
  jest.mocked(deleteScreenshots).mockImplementation(async (db, rows) => {
    for (const { id } of rows) {
      await db.write((tx) => tx.runAsync('DELETE FROM screenshots WHERE id = ?', [id]));
    }
    return true;
  });
});
afterEach(() => close());

const checked = () =>
  screen.getAllByTestId('review-tile').map((tile) => tile.props.accessibilityState.checked);

it('selects extra copies only, says why, and deletes them', async () => {
  mockSection = 'copies';
  await render(<ReviewScreen />);
  expect(await screen.findByText(/the same, byte for byte/)).toBeOnTheScreen();
  expect(checked()).toEqual([false, true, true]);
  expect(screen.getByText('Best to keep')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete 2 screenshots (4 MB)' }));
  expect(await screen.findByText('All done')).toBeOnTheScreen();
  const rows = jest.mocked(deleteScreenshots).mock.calls[0]?.[1];
  expect(rows?.map((row) => row.id)).toEqual([2, 3]);
});

it('warns before the last copy goes', async () => {
  mockSection = 'copies';
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_, __, buttons) => {
    buttons?.[0]?.onPress?.();
  });
  await render(<ReviewScreen />);
  await fireEvent.press((await screen.findAllByTestId('review-tile'))[0]!);
  expect(screen.getByText(/None would stay/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('delete-selected'));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(alert.mock.calls[0]?.[1]).toMatch(/none stays/);
  expect(deleteScreenshots).not.toHaveBeenCalled();
});

it('leaves the question about shared-in images to the deletion, and asks only once itself', async () => {
  mockSection = 'copies';
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_, __, buttons) => {
    buttons?.[1]?.onPress?.();
  });
  alert.mockClear();
  await mockDatabase.write((tx) =>
    tx.runAsync('UPDATE screenshots SET asset_id = NULL WHERE id = 2', []),
  );
  await render(<ReviewScreen />);
  expect(await screen.findAllByTestId('review-tile')).toHaveLength(3);
  expect(
    screen.getByText(/shared from other apps are deleted for good. Photos keeps the others/),
  ).toBeOnTheScreen();
  jest.mocked(deleteScreenshots).mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByTestId('delete-selected'));
  await waitFor(() => expect(deleteScreenshots).toHaveBeenCalledTimes(1));
  expect(alert).not.toHaveBeenCalled();
  expect(jest.mocked(deleteScreenshots).mock.calls[0]?.[2]).toEqual({ isConfirmed: false });
  // All of them: the app asks here, so the deletion must not ask the same again.
  await waitFor(() => expect(screen.getByTestId('delete-selected')).toBeEnabled());
  await fireEvent.press(screen.getAllByTestId('review-tile')[0]!);
  await fireEvent.press(screen.getByTestId('delete-selected'));
  await waitFor(() => expect(deleteScreenshots).toHaveBeenCalledTimes(2));
  expect(alert).toHaveBeenCalledTimes(1);
  expect(jest.mocked(deleteScreenshots).mock.calls[1]?.[2]).toEqual({ isConfirmed: true });
});

it('goes back to the safe selection when the list has changed meanwhile', async () => {
  mockSection = 'copies';
  await render(<ReviewScreen />);
  expect(await screen.findAllByTestId('review-tile')).toHaveLength(3);
  await mockDatabase.write((tx) => tx.runAsync('DELETE FROM screenshots WHERE id = 1', []));
  await fireEvent.press(screen.getByTestId('delete-selected'));
  expect(await screen.findByText(/Your library has changed/)).toBeOnTheScreen();
  expect(deleteScreenshots).not.toHaveBeenCalled();
  await waitFor(() => expect(checked()).toEqual([false, true]));
});

it('never selects a copy again that the person unselected', async () => {
  mockSection = 'copies';
  await render(<ReviewScreen />);
  await fireEvent.press((await screen.findAllByTestId('review-tile'))[1]!);
  await fireEvent.press(screen.getByTestId('delete-selected'));
  await waitFor(() => expect(checked()).toEqual([false, false]));
});

it('asks for photo access instead of showing old numbers', async () => {
  useLibrary.setState({ access: 'off' });
  await render(<ReviewScreen />);
  expect(screen.getByRole('button', { name: 'Open settings' })).toBeOnTheScreen();
  await screen.unmount();
  await render(<StorageScreen />);
  expect(screen.getByText('Photo access is off')).toBeOnTheScreen();
  useLibrary.setState({ access: 'all' });
});

it('selects nothing by itself among old ones, and can keep them', async () => {
  mockSection = 'old';
  await render(<ReviewScreen />);
  expect(await screen.findByText('Nothing selected.')).toBeOnTheScreen();
  expect(checked()).toEqual([false, false, false]);
  await fireEvent.press(screen.getByText('Select all'));
  expect(checked()).toEqual([true, true, true]);
  await fireEvent.press(screen.getByText('Keep them, do not suggest again'));
  expect(await screen.findByText('All done')).toBeOnTheScreen();
  expect(deleteScreenshots).not.toHaveBeenCalled();
});

it('shows the space used and leads to each reason', async () => {
  await render(<StorageScreen />);
  expect(await screen.findByTestId('storage-total')).toHaveTextContent('6 MB');
  await fireEvent.press(await screen.findByLabelText('Exact copies: 2 screenshots, 4 MB'));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/cleanup/[section]',
    params: { section: 'copies' },
  });
  expect(screen.getByLabelText('Other: 3 screenshots, 6 MB')).toBeOnTheScreen();
});
